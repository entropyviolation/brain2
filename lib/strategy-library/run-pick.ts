/**
 * lib/strategy-library/run-pick.ts — Overcome and the coach ask the same picker
 *
 * Overcome already has a barrier from its reader, so this does not call the model.
 * The coach uses `readByRules` (cheap) on an open step. Quiet hours are the coach
 * window the caller passes in. A dropped step is not offered. Silence past the
 * window is scored here when `settleDue` runs.
 */
import { useFollowStore } from "@/lib/follow-through/store"
import { allSteps } from "@/lib/follow-through/types"
import { readByRules } from "@/lib/overcome-bimby/read"
import type { Barrier } from "@/lib/overcome-bimby/types"
import { useWorkSessionStore } from "@/lib/work-session-store"
import { contextKey, pickArm, scoreOutcome, startedInWindow, type StrategyTrace } from "./bandit"
import { offersToday, useStrategyStore } from "./store"
import { STRATEGIES, hourBand, lineAfterMiss, strategyDay, type StrategyPrefs } from "./strategies"

const WINDOW_MS = 30 * 60_000

export interface ChooseInput {
  now: Date
  barrier: Barrier
  stepKind: string
  dropped?: boolean
  idle?: boolean
  quiet?: boolean
  /** Spend the daily cap. A reply the person just asked for leaves this off. */
  capped?: boolean
  rng?: () => number
}

export function chooseStrategy(input: ChooseInput): StrategyTrace | null {
  const state = useStrategyStore.getState()
  const context = contextKey(input.barrier, input.stepKind, hourBand(input.now))
  const pick = pickArm({
    catalog: STRATEGIES,
    prefs: state.prefs,
    scores: state.arms[context] ?? {},
    barrier: input.barrier,
    stepKind: input.stepKind,
    now: input.now,
    rng: input.rng,
    dropped: input.dropped,
    idle: input.idle,
    quiet: input.quiet,
    capped: input.capped,
    offersToday: input.capped ? offersToday(input.now) : 0,
  })
  return pick
}

export function commitStrategy(pick: StrategyTrace, now: Date, stepId?: string): string {
  const id = `st-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  useStrategyStore.getState().commit({ id, at: now.toISOString(), day: strategyDay(now), strategyId: pick.strategyId, context: pick.context, ...(stepId ? { stepId } : {}) })
  return id
}

export interface CoachPick {
  trace: StrategyTrace
  stepId: string
}

/**
 * The coach tick calls this. Quiet hours, the cap, and no open step return nothing.
 * A dropped step is never the one chosen. The offer is recorded only after the text goes out.
 */
export function coachStrategyPick(now: Date, quiet: boolean, rng?: () => number): CoachPick | null {
  if (quiet) {
    chooseStrategy({ now, barrier: "unknown", stepKind: "", quiet: true, capped: true, rng })
    return null
  }
  const ledger = followLedger()
  const step = [...allSteps(ledger)].reverse().find((s) => s.verdict === "open")
  if (!step) {
    chooseStrategy({ now, barrier: "unknown", stepKind: "", idle: true, capped: true, rng })
    return null
  }
  const barrier = readByRules(step.what).barrier
  const trace = chooseStrategy({ now, barrier, stepKind: step.hedge, capped: true, rng })
  return trace ? { trace, stepId: step.id } : null
}

function followLedger() {
  const s = useFollowStore.getState()
  return { intentions: s.intentions, actions: s.actions, feelings: s.feelings }
}

/** Score offers whose window has closed, or whose step already shows a start or a done. */
export function settleDue(now: Date): void {
  const open = useStrategyStore.getState().offers.filter((o) => !o.settled)
  if (!open.length) return
  const ledger = followLedger()
  const timerAt = useWorkSessionStore.getState().session?.startedAt
  const timer = timerAt ? new Date(timerAt).getTime() : null
  for (const offer of open) {
    const at = new Date(offer.at).getTime()
    const step = offer.stepId ? allSteps(ledger).find((s) => s.id === offer.stepId) : undefined
    if (step?.verdict === "dropped") {
      useStrategyStore.getState().settle(offer.id, null)
      continue
    }
    const done = (step?.verdict === "done" || step?.verdict === "late") && now.getTime() - at <= WINDOW_MS
    const started = startedInWindow({
      offeredAt: at,
      stepId: offer.stepId,
      feelings: ledger.feelings,
      actions: ledger.actions,
      timerAt: timer,
    })
    const mark = scoreOutcome({ offeredAt: at, now: now.getTime(), done, started })
    if (!mark.count) continue
    useStrategyStore.getState().settle(offer.id, mark)
  }
}

/** A tap already said how it went. Stuck is a miss. Started inside the window is half. */
export function settleTap(offerId: string, outcome: "started" | "stuck", now: Date): string | null {
  const offer = useStrategyStore.getState().offers.find((o) => o.id === offerId)
  if (!offer || offer.settled) return null
  const at = new Date(offer.at).getTime()
  const mark = scoreOutcome({
    offeredAt: at,
    now: now.getTime(),
    stuck: outcome === "stuck",
    started: outcome === "started" && now.getTime() - at <= WINDOW_MS,
  })
  useStrategyStore.getState().settle(offer.id, mark)
  if (mark.count && mark.reward === 0) return lineAfterMiss(useStrategyStore.getState().prefs)
  return null
}

export function prefsNow(): StrategyPrefs {
  return useStrategyStore.getState().prefs
}

/** Overcome's reply. Does not spend the daily cap: the person just asked. */
export function offerForOvercome(input: { now: Date; barrier: Barrier; stepKind: string; rng?: () => number }): { trace: StrategyTrace; offerId: string } | null {
  const trace = chooseStrategy({ now: input.now, barrier: input.barrier, stepKind: input.stepKind, rng: input.rng })
  if (!trace) return null
  return { trace, offerId: commitStrategy(trace, input.now) }
}
