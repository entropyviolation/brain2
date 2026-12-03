/**
 * lib/bim-scorecard/neurons.ts — Read a saved scorecard's neurons: per-actor totals and run-to-run line changes (pure)
 *
 * A neuron is one step of a turn's Trace (`Neuron` in `card.ts`): a lane tried, the router, a model call, the
 * executor's write. `neuronMap` adds them up over the rows of one run, so the Test runs page can show which
 * parts of BIM fired, how often they took the line, how long they took and which lines they touched.
 * `lineChanges` lines two runs up by case id. Nothing here runs BIM.
 */

import type { Neuron, SavedCard } from "./card"

export type CardRow = SavedCard["rows"][number]

export interface NeuronStat {
  actor: string
  /** Times it ran (any status but skip). */
  fired: number
  /** Times it did its work (`ok`). For a top-level lane, that is taking the line. */
  ok: number
  pass: number
  skip: number
  error: number
  /** Model calls under this actor. */
  calls: number
  ms: number
  maxMs: number
  /** Rows it fired on whose lane was wrong: where it may have misled. */
  onMisses: number
  /** Row ids it took (`ok` at top level). */
  took: string[]
}

export function neuronMap(rows: CardRow[]): NeuronStat[] {
  const by = new Map<string, NeuronStat>()
  for (const r of rows) {
    for (const n of r.neurons ?? []) {
      const s = by.get(n.actor) ?? { actor: n.actor, fired: 0, ok: 0, pass: 0, skip: 0, error: 0, calls: 0, ms: 0, maxMs: 0, onMisses: 0, took: [] }
      const d = Math.max(0, n.t1 - n.t0)
      if (n.status === "skip") s.skip++
      else {
        s.fired++
        s.ms += d
        s.maxMs = Math.max(s.maxMs, d)
        if (!r.laneRight) s.onMisses++
      }
      if (n.status === "ok") s.ok++
      if (n.status === "pass") s.pass++
      if (n.status === "error") s.error++
      if (n.kind === "model-reply") s.calls++
      if (n.status === "ok" && !n.parent && n.kind === "decision") s.took.push(r.id)
      by.set(n.actor, s)
    }
  }
  return [...by.values()].sort((a, b) => b.fired - a.fired || b.ms - a.ms)
}

export type Change = "gained" | "lost" | "same-right" | "same-wrong" | "new" | "gone"

/** How each line moved on the lane check from `before` to `after`. */
export function lineChanges(before: CardRow[], after: CardRow[]): Map<string, Change> {
  const old = new Map(before.map((r) => [r.id, r]))
  const out = new Map<string, Change>()
  for (const r of after) {
    const o = old.get(r.id)
    out.set(r.id, !o ? "new" : o.laneRight === r.laneRight ? (r.laneRight ? "same-right" : "same-wrong") : r.laneRight ? "gained" : "lost")
  }
  for (const id of old.keys()) if (!out.has(id)) out.set(id, "gone")
  return out
}

/** Neurons as a tree in time order: each with its depth, for the timeline. */
export function neuronTree(neurons: Neuron[]): { n: Neuron; depth: number }[] {
  const kids = new Map<string | undefined, Neuron[]>()
  for (const n of neurons) {
    const key = n.parent && neurons.some((m) => m.id === n.parent) ? n.parent : undefined
    kids.set(key, [...(kids.get(key) ?? []), n])
  }
  const out: { n: Neuron; depth: number }[] = []
  const walk = (parent: string | undefined, depth: number) => {
    for (const n of (kids.get(parent) ?? []).sort((a, b) => a.t0 - b.t0)) {
      out.push({ n, depth })
      walk(n.id, depth + 1)
    }
  }
  walk(undefined, 0)
  return out
}
