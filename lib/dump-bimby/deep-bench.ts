/**
 * lib/dump-bimby/deep-bench.ts — Run the long-message reader on chosen models and score each one
 *
 * The same reader BIM chat uses (`readWhole`), on made-up messages with a known answer (`deep-cases.ts`) or on your own
 * words, which have no known answer and are only timed and shown. Models of one provider run one after the other, since
 * the free tiers count tokens per minute; providers run side by side. Writes nothing.
 */
import { ollamaCall, type ModelCall } from "@/lib/bim-flow/ollama"
import { scoreDeep, type DeepCase } from "./deep-cases"
import { readShares, unread, type DeepItem } from "./deep-read"
import { readWhole } from "./deep-run"

export interface BenchRow {
  model: string
  caseId: string
  ms: number
  items: DeepItem[]
  /** Known facts found, of how many. Null for your own words. */
  found: number | null
  of: number
  missed: string[]
  invented: string[]
  /** Items code threw out: a quote that is not in the message, a repeat. */
  dropped: number
  /** Sentences no item rests on. */
  left: number
  error?: string
}

export interface ModelTotal {
  model: string
  runs: number
  failed: number
  found: number
  of: number
  invented: number
  /** Mean over the runs that answered. */
  ms: number
}

const provider = (model: string) => (/^(groq|cerebras|openrouter)\//.exec(model)?.[1] ?? "local")

export async function benchCase(model: string, c: Pick<DeepCase, "id" | "text"> & Partial<DeepCase>, call: ModelCall): Promise<BenchRow> {
  const read = await readWhole(c.text, model, call, 90_000)
  const failed = read.missedParts > 0 && read.error
  const score = c.want && c.never ? scoreDeep({ ...(c as DeepCase) }, read.items) : null
  return {
    model,
    caseId: c.id,
    ms: read.ms,
    items: read.items,
    found: score && !failed ? score.found.length : null,
    of: c.want?.length ?? 0,
    missed: score?.missed ?? [],
    invented: score?.invented ?? [],
    dropped: read.dropped.length,
    left: unread(c.text, read.items, readShares(c.text)).length,
    ...(failed ? { error: read.error } : {}),
  }
}

export async function runBench(models: readonly string[], cases: readonly (Pick<DeepCase, "id" | "text"> & Partial<DeepCase>)[], onRow: (row: BenchRow) => void, signal: AbortSignal, call: (model: string) => ModelCall = (m) => ollamaCall(m, signal, { fresh: true })): Promise<void> {
  const lanes = new Map<string, string[]>()
  for (const m of models) lanes.set(provider(m), [...(lanes.get(provider(m)) ?? []), m])
  await Promise.all(
    [...lanes.values()].map(async (ms) => {
      for (const model of ms)
        for (const c of cases) {
          if (signal.aborted) return
          const row = await benchCase(model, c, call(model))
          if (signal.aborted) return
          onRow(row)
        }
    }),
  )
}

/** Found over every fact asked for. A run that failed found nothing, so a model that answers one time in three does not lead. */
const score = (t: ModelTotal) => (t.of ? (t.found / t.of) * ((t.runs - t.failed) / t.runs) : 0)

export function totals(rows: readonly BenchRow[]): ModelTotal[] {
  const out = new Map<string, ModelTotal & { sum: number }>()
  for (const r of rows) {
    const t = out.get(r.model) ?? { model: r.model, runs: 0, failed: 0, found: 0, of: 0, invented: 0, ms: 0, sum: 0 }
    t.runs++
    if (r.error) t.failed++
    else {
      t.sum += r.ms
      if (r.found !== null) {
        t.found += r.found
        t.of += r.of
      }
      t.invented += r.invented.length
    }
    out.set(r.model, t)
  }
  return [...out.values()].map(({ sum, ...t }) => ({ ...t, ms: t.runs > t.failed ? Math.round(sum / (t.runs - t.failed)) : 0 })).sort((a, b) => score(b) - score(a) || a.invented - b.invented || a.ms - b.ms)
}
