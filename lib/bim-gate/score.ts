/**
 * lib/bim-gate/score.ts — G1: the gate against today's first-come order, on held-out days
 *
 * Pure. For each test line it asks three things:
 * - **order**: did today's lane order get it right? (the newest scorecard card's own `laneRight` / `chatLaneRight`)
 * - **gate**: is the gate's top lane right? (coarse lanes graded with the scorecard's `ACCEPTS`, chat lanes exactly)
 * - **mixed**: the plan's rule (`docs/BIM_LEARNED_GATE_PLAN.md` §4): the gate acts when its top lane is at least
 *   `take` sure and leads the second by `gap`; otherwise the order answers.
 *
 * Order, gate and mixed are compared only on lines a card holds, so all three see the same lines.
 */

import { ACCEPTS } from "@/lib/bim-scorecard/score"
import { featuresOf } from "./features"
import { dayFolds, splitLastDays, weightOf, type GateRow, type Split } from "./data"
import { predict, train, type Example, type GateModel, type Scored, type TrainOptions } from "./model"

export type Target = "lane" | "chatLane"

export interface ScoreOptions {
  target: Target
  /** Give the gate today's order's pick as a feature (a preview of G2's bids). */
  orderHint?: boolean
  /** The mixed rule's sureness floor. */
  take?: number
  /** The mixed rule's lead over the second lane. */
  gap?: number
  train?: TrainOptions
}

export interface LineResult {
  row: GateRow
  want: string
  top: Scored[]
  gateRight: boolean
  orderRight?: boolean
  mixedRight?: boolean
  gateActed: boolean
}

export const DEFAULT_TAKE = 0.6
export const DEFAULT_GAP = 0.15
export const SWEEP = [0, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.01]

const labelOf = (r: GateRow, t: Target) => (t === "lane" ? r.lane : r.chatLane)
const orderPick = (r: GateRow, t: Target) => (t === "lane" ? r.order?.lane : r.order?.chatLane)
const orderRight = (r: GateRow, t: Target) => (t === "lane" ? r.order?.laneRight : r.order?.chatLaneRight)

export function rightFor(target: Target, want: string, got: string | undefined): boolean {
  if (!got) return false
  if (target === "chatLane") return want === got
  return (ACCEPTS[want] ?? [want]).includes(got)
}

export function featuresFor(r: GateRow, o: Pick<ScoreOptions, "orderHint" | "target">) {
  return featuresOf(r.text, { hour: r.hour, ...(o.orderHint ? { orderLane: orderPick(r, o.target) } : {}) })
}

export function trainGate(rows: GateRow[], o: ScoreOptions): GateModel {
  const asOf = rows.reduce<string | undefined>((m, r) => (r.day && (!m || r.day > m) ? r.day : m), undefined)
  const examples: Example[] = rows.flatMap((r) => {
    const label = labelOf(r, o.target)
    return label ? [{ features: featuresFor(r, o), label, weight: weightOf(r, asOf) }] : []
  })
  return train(examples, o.train)
}

function acts(top: Scored[], take: number, gap: number): boolean {
  if (!top.length) return false
  const lead = top[0].p - (top[1]?.p ?? 0)
  return top[0].p >= take && lead >= gap
}

/** Train on `split.train`, score every `split.test` line that has a label for the target. */
export function scoreSplit(split: Split, o: ScoreOptions): LineResult[] {
  const model = trainGate(split.train, o)
  const take = o.take ?? DEFAULT_TAKE
  const gap = o.gap ?? DEFAULT_GAP
  return split.test.flatMap((row) => {
    const want = labelOf(row, o.target)
    if (!want) return []
    const top = predict(model, featuresFor(row, o)).slice(0, 3)
    const gateRight = rightFor(o.target, want, top[0]?.lane)
    const or = orderRight(row, o.target)
    const gateActed = acts(top, take, gap)
    return [{ row, want, top, gateRight, gateActed, ...(typeof or === "boolean" ? { orderRight: or, mixedRight: gateActed ? gateRight : or } : {}) }]
  })
}

/** Every fold of `dayFolds`, results joined. */
export function scoreFolds(rows: GateRow[], o: ScoreOptions, k = 5): LineResult[] {
  return dayFolds(rows, k).flatMap((s) => scoreSplit(s, o))
}

export function scoreLastDays(rows: GateRow[], o: ScoreOptions, share = 0.2): { results: LineResult[]; testDays: string[] } {
  const split = splitLastDays(rows, share)
  return { results: scoreSplit(split, o), testDays: split.testDays }
}

export interface Tally {
  n: number
  order: number
  gate: number
  mixed: number
  acted: number
}

/** Counts over lines that today's order also scored, so the three columns share one set of lines. */
export function tally(results: LineResult[]): Tally {
  const both = results.filter((r) => typeof r.orderRight === "boolean")
  return {
    n: both.length,
    order: both.filter((r) => r.orderRight).length,
    gate: both.filter((r) => r.gateRight).length,
    mixed: both.filter((r) => r.mixedRight).length,
    acted: both.filter((r) => r.gateActed).length,
  }
}

export function byLane(results: LineResult[]): [string, Tally][] {
  const groups = new Map<string, LineResult[]>()
  for (const r of results) groups.set(r.want, [...(groups.get(r.want) ?? []), r])
  return [...groups.entries()].map(([lane, rs]) => [lane, tally(rs)] as [string, Tally]).filter(([, t]) => t.n > 0).sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]))
}

/** The mixed rule at each `take`, on results already scored (their `top` is kept). */
export function sweep(results: LineResult[], target: Target, takes = SWEEP, gap = DEFAULT_GAP): { take: number; acted: number; right: number; n: number }[] {
  const both = results.filter((r) => typeof r.orderRight === "boolean")
  return takes.map((take) => {
    let acted = 0
    let right = 0
    for (const r of both) {
      const a = acts(r.top, take, take === 0 ? 0 : gap)
      if (a) acted++
      if (a ? rightFor(target, r.want, r.top[0]?.lane) : r.orderRight) right++
    }
    return { take, acted, right, n: both.length }
  })
}

const pct = (a: number, n: number) => (n ? `${Math.round((a / n) * 100)}%` : "–")

/** A markdown table: lane, lines, order, gate, mixed. */
export function formatTable(title: string, results: LineResult[], minN = 1): string {
  const all = tally(results)
  const lines = [
    `### ${title}`,
    "",
    `${all.n} lines that a card also scored (${results.length} with a label). Gate acted on ${all.acted} (${pct(all.acted, all.n)}).`,
    "",
    "| Lane | Lines | Order | Gate | Mixed |",
    "|---|---:|---:|---:|---:|",
    `| **all** | ${all.n} | ${pct(all.order, all.n)} | ${pct(all.gate, all.n)} | ${pct(all.mixed, all.n)} |`,
  ]
  for (const [lane, t] of byLane(results)) {
    if (t.n < minN) continue
    lines.push(`| ${lane} | ${t.n} | ${t.order}/${t.n} | ${t.gate}/${t.n} | ${t.mixed}/${t.n} |`)
  }
  return lines.join("\n")
}

export function formatSweep(results: LineResult[], target: Target): string {
  const rows = sweep(results, target)
  return [
    "| Take | Gate acted | Right |",
    "|---:|---:|---:|",
    ...rows.map((r) => `| ${r.take === 0 ? "0 (gate only)" : r.take > 1 ? "never (order only)" : r.take} | ${pct(r.acted, r.n)} | ${pct(r.right, r.n)} |`),
  ].join("\n")
}
