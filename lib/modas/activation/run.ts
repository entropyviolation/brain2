/**
 * lib/modas/activation/run.ts — Fan-out, re-entry and the budget for one row (pure)
 *
 * M5. `runActivation` activates the row, runs each woken moda's readers, and offers each proposal's cue back to
 * `activate()` as a `machine` row, up to the depth cap. A moda reads a row at most once per run (dedupe on row
 * address plus moda). A small-model reader runs only past `escalate`, only when the caller allows a model (sleep, or
 * a lane that already calls one), and only under the day and per-source caps. Every skip is recorded; nothing is
 * silently dropped. Readers propose; this returns proposals and never places them.
 */
import type { Moda } from "@/lib/modas/moda-type"
import { activate, type ActivateContext } from "./activate"
import { readersFor } from "./readers"
import type { ActivationResult, ActivationRow, ModaProposal, ModaReader } from "./types"

/** Model reads already spent today. Mutated as reads run, so one budget can span many rows. */
export interface ActivationBudget {
  modelReads: number
  bySource: Record<string, number>
}

export interface RunOptions {
  readers: readonly ModaReader[]
  budget?: ActivationBudget
  /** True only inside sleep, or in a lane that already makes a model call today. */
  allowModel?: boolean
}

export interface ReaderRun {
  modaId: string
  readerId: string
  depth: number
  proposals: number
}

export interface CapHit {
  cap: "model-day" | "model-source" | "day-time" | "depth" | "outranked"
  modaId?: string
  readerId?: string
  depth: number
}

export interface ActivationRun {
  address: string
  results: ActivationResult[]
  readers: ReaderRun[]
  proposals: ModaProposal[]
  caps: CapHit[]
  /** Deepest re-entry reached. */
  depth: number
}

export function emptyBudget(): ActivationBudget {
  return { modelReads: 0, bySource: {} }
}

export function runActivation(row: ActivationRow, ctx: ActivateContext, opts: RunOptions): ActivationRun {
  const budget = opts.budget ?? emptyBudget()
  const { settings } = ctx
  const modaById = new Map<string, Moda>(ctx.modas.map((m) => [m.id, m]))
  const read = new Set<string>()
  const run: ActivationRun = { address: row.address, results: [], readers: [], proposals: [], caps: [], depth: 0 }
  const maxDepth = Math.max(0, Math.floor(settings.reentryDepth))

  const step = (r: ActivationRow, depth: number) => {
    const result = activate(r, { ...ctx, depth })
    run.results.push(result)
    run.depth = Math.max(run.depth, depth)
    for (const id of result.outranked) run.caps.push({ cap: "outranked", modaId: id, depth })
    const cues: ModaProposal[] = []
    for (const m of result.modas) {
      if (m.fate !== "woken") continue
      const key = `${row.address}|${m.modaId}`
      if (read.has(key)) continue
      read.add(key)
      const moda = modaById.get(m.modaId)
      if (!moda) continue
      for (const reader of readersFor(moda, opts.readers)) {
        if (reader.model) {
          if (!m.escalated) continue
          if (!opts.allowModel) {
            run.caps.push({ cap: "day-time", modaId: moda.id, readerId: reader.id, depth })
            continue
          }
          if (budget.modelReads >= settings.modelReadsPerDay) {
            run.caps.push({ cap: "model-day", modaId: moda.id, readerId: reader.id, depth })
            continue
          }
          if ((budget.bySource[row.source] ?? 0) >= settings.modelReadsPerSourcePerDay) {
            run.caps.push({ cap: "model-source", modaId: moda.id, readerId: reader.id, depth })
            continue
          }
          budget.modelReads += 1
          budget.bySource[row.source] = (budget.bySource[row.source] ?? 0) + 1
        }
        // The evidence is always the original row, never a cue (law 11).
        const proposals = reader.read(r, moda, ctx).map((p) => ({ ...p, supportedBy: [row.address] }))
        run.readers.push({ modaId: moda.id, readerId: reader.id, depth, proposals: proposals.length })
        run.proposals.push(...proposals)
        cues.push(...proposals.filter((p) => p.cue))
      }
    }
    for (const p of cues) {
      if (depth + 1 > maxDepth) {
        run.caps.push({ cap: "depth", modaId: p.modaId, readerId: p.readerId, depth: depth + 1 })
        continue
      }
      step({ ...row, text: p.cue!.text, itemIds: p.cue!.itemIds, with: undefined, machine: true }, depth + 1)
    }
  }

  step(row, 0)
  return run
}
