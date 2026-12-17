/**
 * lib/bim-gate/trace-gate.ts — The `gate` decision on a turn's Trace
 *
 * C2 of `docs/AGENT_COST_PLAN.md` (G3). The learned gate reads the line and leaves one decision.
 * Shadow does not take the line: the status stays `pass`, so `takenBy` is still the lane that answered.
 * The scorecard reads `data`. The note is the short line a person sees.
 */

import type { KindPick } from "./two-level"

export interface GateTrace {
  kind: string | null
  p: number
  lead: number
  /** Sure enough that the flag would narrow the lanes. */
  acted: boolean
  /** The flag was on, and this turn offered only the kind's lanes. */
  narrowed: boolean
}

/** One short line: the kind, how sure, and whether this turn narrowed. */
export function gateNote(pick: KindPick, narrowed: boolean): string {
  const head = pick.kind == null ? "none" : `${pick.kind} p ${pick.p.toFixed(2)} lead ${pick.lead.toFixed(2)}`
  const word = narrowed ? "act" : pick.acted ? "would-act" : "shadow"
  return `${head} ${word}`
}

const round3 = (n: number) => Math.round(n * 1000) / 1000

/** What the Trace stores. `narrowed` is this turn; `acted` is the sureness, flag or not. */
export function gateData(pick: KindPick, narrowed: boolean): GateTrace {
  return { kind: pick.kind, p: round3(pick.p), lead: round3(pick.lead), acted: pick.acted, narrowed }
}

/** The gate decision on a trace, when the turn recorded one and the data is still an object. */
export function gateTraceOf(trace: { events: readonly { kind: string; actor: string; data?: unknown }[] } | undefined): GateTrace | undefined {
  const data = trace?.events.find((e) => e.kind === "decision" && e.actor === "gate")?.data
  if (!data || typeof data !== "object") return undefined
  const o = data as Record<string, unknown>
  if (typeof o.p !== "number" || typeof o.lead !== "number" || typeof o.acted !== "boolean") return undefined
  return {
    kind: typeof o.kind === "string" ? o.kind : null,
    p: o.p,
    lead: o.lead,
    acted: o.acted,
    narrowed: o.narrowed === true,
  }
}
