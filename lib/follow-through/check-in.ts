/**
 * lib/follow-through/check-in.ts — A four-tap check-in when a block ends (P4)
 *
 * Pure. Energy, mood, pull and push, each 0–4, plus an optional line. The row is one after-feeling
 * on the ledger (`checkInFeeling`): pull is `excitement`, push is `resistance`. Asked when an activity
 * block has just ended, at most `CHECK_IN_CAP` times a day. Quiet hours are the coach's own window
 * (`inCoachQuietHours` in `lib/coach-bimby/tick.ts`); this file only receives whether it is quiet.
 * A step dropped on purpose (verdict `dropped`) is not a prompt. A skip in the plan run writes no
 * action, so it never reaches here.
 *
 * Plan: `docs/PREDICT_AND_STEER_PLAN.md` (P4).
 */
import { AFTER_WINDOW_MIN } from "./ask"
import { dayKey } from "./read"
import { allSteps, hashId, type Action, type Feeling, type Ledger, type Scale } from "./types"

/** How many check-ins a day may ask. A save and a "not now" each count as one ask. */
export const CHECK_IN_CAP = 4

export interface CheckInTap {
  energy: Scale
  mood: Scale
  pull: Scale
  push: Scale
  /** One line, optional. */
  note?: string
}

/** A block-end check-in: the four scales are set. Satisfaction is a different question. */
export function isCheckIn(f: Feeling): boolean {
  return f.energy !== undefined && f.mood !== undefined && f.excitement !== undefined && f.resistance !== undefined && f.standing !== "rejected"
}

/** Asks already used today: a saved check-in, or a block set aside without one. */
export function checkInsAsked(l: Ledger, day: string): number {
  const saved = l.feelings.filter((f) => f.day === day && isCheckIn(f))
  const savedActions = new Set(saved.map((f) => f.actionId).filter((id): id is string => !!id))
  const declined = l.actions.filter((a) => a.day === day && a.asked.includes("check-in") && !savedActions.has(a.id)).length
  return saved.length + declined
}

/** The step was dropped, including one the person dropped on purpose. Not a prompt. */
export function droppedOnPurpose(l: Ledger, action: Action): boolean {
  return allSteps(l).some((s) => s.verdict === "dropped" && (s.id === action.stepId || s.actionId === action.id))
}

/**
 * The block to ask about, or null. `quiet` comes from the person's coach hours.
 * The newest block that ended inside the same window as "how was that?" wins.
 */
export function checkInPrompt(l: Ledger, now: Date, quiet: boolean): Action | null {
  if (quiet) return null
  const day = dayKey(now)
  if (checkInsAsked(l, day) >= CHECK_IN_CAP) return null
  return (
    [...l.actions].reverse().find((a) => {
      if (a.day !== day || a.kind !== "activity" || !a.end || a.asked.includes("check-in")) return false
      if (l.feelings.some((f) => f.actionId === a.id && isCheckIn(f))) return false
      if (droppedOnPurpose(l, a)) return false
      const ago = (now.getTime() - new Date(a.end).getTime()) / 60_000
      return ago >= 0 && ago <= AFTER_WINDOW_MIN
    }) ?? null
  )
}

/** One confirmed after-feeling. The day's end and a later predictor read these four integers. */
export function checkInFeeling(action: Action, tap: CheckInTap, now: Date): Feeling {
  const note = (tap.note ?? "").replace(/\s+/g, " ").trim().slice(0, 160)
  return {
    id: hashId("fc", action.id, now.toISOString()),
    at: now.toISOString(),
    day: action.day || dayKey(now),
    phase: "after",
    actionId: action.id,
    ...(action.stepId ? { stepId: action.stepId } : {}),
    energy: tap.energy,
    mood: tap.mood,
    excitement: tap.pull,
    resistance: tap.push,
    words: note,
    by: "asked",
    standing: "confirmed",
  }
}
