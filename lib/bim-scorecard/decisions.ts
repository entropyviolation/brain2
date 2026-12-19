/**
 * lib/bim-scorecard/decisions.ts — One record per BIM chat turn, with what happened next (L0 of `docs/LEARN_AND_PRUNE_PLAN.md`)
 *
 * Pure. Every live turn already leaves a whole Trace in the disk archive (`lib/agents/trace-store.ts`, kind
 * `trace`). This reads them as decisions (the lane that took the line, its tier, the gate's pick, whether fan-out
 * and the router ran) and joins each one to its outcome:
 *
 * - `corrected`: the next turn, within `CORRECT_MS`, was a correction (`correct` decision `ok`), or a route verdict
 *   for the same words was kept within a day (`lib/bim-flow/route-verdicts.ts`).
 * - `rephrased`: the next turn came within `REPHRASE_MS` and shares most of its words. The person tried again.
 * - `left`: nothing above, and the turn is older than `SETTLE_MS`. A weak "right": silence is not a yes.
 * - `pending`: too new to say.
 *
 * Undo and move-after-filing are not on the Trace yet, so they are not counted (**Planned**).
 */

import { takenBy, type Trace } from "@/lib/agents/trace"
import { gateTraceOf, type GateTrace } from "@/lib/bim-gate/trace-gate"
import { LANE_TIERS, type LaneTier } from "@/lib/ingest/bim-lane-tiers"
import { normLine } from "@/lib/verdict-replay/find"

export const CORRECT_MS = 10 * 60_000
export const REPHRASE_MS = 60_000
export const SETTLE_MS = 24 * 60 * 60_000
/** Share of words two lines must share to count as a rephrase. */
export const REPHRASE_OVERLAP = 0.5

export type Outcome = "corrected" | "rephrased" | "left" | "pending"

export interface Decision {
  id: string
  at: number
  text: string
  /** The actor that took the line; `correct` for a correction turn. Null when nothing did. */
  lane: string | null
  tier: LaneTier | "other"
  gate?: GateTrace
  /** The fan-out step's status on this turn, when it ran. */
  fanout?: "ok" | "pass" | "skip" | "error"
  /** A router model was asked on this turn. */
  router: boolean
  /** This turn was itself a correction of the turn before. */
  correction: boolean
}

export interface RouteVerdictRecord {
  text: string
  at: number
}

export function decisionOf(trace: Trace): Decision {
  const lane = takenBy(trace)
  const fan = trace.events.find((e) => e.kind === "decision" && e.actor === "fanout")
  const gate = gateTraceOf(trace)
  return {
    id: trace.run.id,
    at: Date.parse(trace.run.start),
    text: trace.run.input,
    lane,
    tier: (lane && (LANE_TIERS as Record<string, LaneTier | undefined>)[lane]) || "other",
    ...(gate ? { gate } : {}),
    ...(fan ? { fanout: fan.status } : {}),
    router: trace.events.some((e) => /(^|:)router$/.test(e.actor)),
    correction: trace.events.some((e) => e.kind === "decision" && e.actor === "correct" && e.status === "ok"),
  }
}

const wordsOf = (s: string) => new Set(normLine(s).split(/\s+/).filter(Boolean))

/** Shared words over the smaller line's words. */
export function wordOverlap(a: string, b: string): number {
  const wa = wordsOf(a)
  const wb = wordsOf(b)
  if (!wa.size || !wb.size) return 0
  let shared = 0
  for (const w of wa) if (wb.has(w)) shared++
  return shared / Math.min(wa.size, wb.size)
}

export interface Judged extends Decision {
  outcome: Outcome
}

/**
 * Outcomes for a set of turns, oldest first. A correction turn is judged too (a correction can itself be
 * corrected). Turns from different chats are not told apart yet: the archive has no chat id, so the next turn is the
 * next in time on any chat.
 */
export function judgeDecisions(decisions: readonly Decision[], verdicts: readonly RouteVerdictRecord[] = [], now = Date.now()): Judged[] {
  const sorted = [...decisions].filter((d) => Number.isFinite(d.at)).sort((a, b) => a.at - b.at)
  const byText = new Map<string, number[]>()
  for (const v of verdicts) {
    const k = normLine(v.text)
    byText.set(k, [...(byText.get(k) ?? []), v.at])
  }
  return sorted.map((d, i) => {
    const next = sorted[i + 1]
    const gap = next ? next.at - d.at : Infinity
    const verdicted = (byText.get(normLine(d.text)) ?? []).some((t) => t >= d.at && t - d.at <= SETTLE_MS)
    let outcome: Outcome
    if ((next && next.correction && gap <= CORRECT_MS) || verdicted) outcome = "corrected"
    else if (next && gap <= REPHRASE_MS && wordOverlap(d.text, next.text) >= REPHRASE_OVERLAP) outcome = "rephrased"
    else if (now - d.at > SETTLE_MS) outcome = "left"
    else outcome = "pending"
    return { ...d, outcome }
  })
}

export interface OutcomeTally {
  group: string
  turns: number
  corrected: number
  rephrased: number
  left: number
  pending: number
}

function tallyOf(group: string, js: readonly Judged[]): OutcomeTally {
  const t: OutcomeTally = { group, turns: js.length, corrected: 0, rephrased: 0, left: 0, pending: 0 }
  for (const j of js) t[j.outcome]++
  return t
}

export interface DecisionReport {
  all: OutcomeTally
  byTier: OutcomeTally[]
  byLane: OutcomeTally[]
  /** Turns where the gate recorded a pick: sure enough to act, or not. */
  byGate: OutcomeTally[]
}

export function decisionReport(judged: readonly Judged[]): DecisionReport {
  const groupBy = (key: (j: Judged) => string | null) => {
    const m = new Map<string, Judged[]>()
    for (const j of judged) {
      const k = key(j)
      if (k == null) continue
      m.set(k, [...(m.get(k) ?? []), j])
    }
    return [...m.entries()].map(([g, js]) => tallyOf(g, js))
  }
  const tierOrder = ["core", "mixed", "personal", "other"]
  return {
    all: tallyOf("all", judged),
    byTier: groupBy((j) => j.tier).sort((a, b) => tierOrder.indexOf(a.group) - tierOrder.indexOf(b.group)),
    byLane: groupBy((j) => j.lane ?? "(none)").sort((a, b) => b.corrected + b.rephrased - (a.corrected + a.rephrased) || b.turns - a.turns),
    byGate: groupBy((j) => (j.gate ? (j.gate.acted ? "gate sure" : "gate unsure") : null)),
  }
}

const pct = (a: number, n: number) => (n ? `${Math.round((a / n) * 100)}%` : "–")

function row(t: OutcomeTally): string {
  const settled = t.turns - t.pending
  return `| ${t.group} | ${t.turns} | ${t.corrected} | ${t.rephrased} | ${t.left} | ${t.pending} | ${pct(t.corrected + t.rephrased, settled)} |`
}

/** Markdown with lane ids and counts only, no line text. Still written under gitignored `data/`. */
export function formatDecisionReport(rep: DecisionReport, head: string[] = []): string {
  const header = ["| Group | Turns | Corrected | Rephrased | Left alone | Pending | Missed (of settled) |", "|---|---:|---:|---:|---:|---:|---:|"]
  return (
    [
      "# BIM chat decisions and outcomes (L0)",
      "",
      ...head,
      "",
      "Each live turn's Trace, joined to what came next. Corrected: the next turn within 10 minutes was a correction, or a route verdict was kept for the same words. Rephrased: the next turn within 60 s shares most words. Left alone: neither, after a day (a weak right). Missed counts corrected and rephrased. Undo and move are not on the Trace yet.",
      "",
      ...header,
      row(rep.all),
      ...rep.byTier.map((t) => row({ ...t, group: `tier: ${t.group}` })),
      ...rep.byGate.map(row),
      "",
      "## By lane",
      "",
      ...header,
      ...rep.byLane.map(row),
    ].join("\n") + "\n"
  )
}
