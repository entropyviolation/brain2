/**
 * lib/thinking-trial/outcome.ts — What a trial day is scored on
 *
 * The share matches follow-through's day share: confirmed steps that are no
 * longer open, and among those the ones done or late. Null when the day has
 * none. The evening mark is a confirmed check-in already on the ledger
 * (energy and mood), or a coach note passed in for that day. This module
 * does not write either.
 */

import { isCheckIn } from "@/lib/follow-through/check-in"
import type { Feeling, Ledger } from "@/lib/follow-through/types"

export interface EveningMark {
  energy?: number
  mood?: number
  note?: string
}

export function dayDoneShare(ledger: Ledger, day: string): number | null {
  const steps = ledger.intentions
    .filter((i) => i.day === day)
    .flatMap((i) => i.steps)
    .filter((s) => s.standing === "confirmed" && s.verdict !== "open")
  if (!steps.length) return null
  return steps.filter((s) => s.verdict === "done" || s.verdict === "late").length / steps.length
}

function latest(feelings: Feeling[]): Feeling | undefined {
  return [...feelings].sort((a, b) => a.at.localeCompare(b.at)).at(-1)
}

/** The day's evening check-in, when one is already stored. */
export function eveningMark(ledger: Ledger, day: string, coachNote?: string | null): EveningMark | null {
  const checks = ledger.feelings.filter((f) => f.day === day && f.standing === "confirmed" && isCheckIn(f))
  const evening = checks.filter((f) => new Date(f.at).getHours() >= 17)
  const pick = latest(evening.length ? evening : checks)
  if (pick) {
    const note = pick.words.trim()
    return { energy: pick.energy, mood: pick.mood, ...(note ? { note } : {}) }
  }
  const note = coachNote?.trim()
  return note ? { note } : null
}
