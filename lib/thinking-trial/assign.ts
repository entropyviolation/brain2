/**
 * lib/thinking-trial/assign.ts — One of the two strategies each calendar day
 *
 * The fortnight is drawn when the trial starts and kept on the trial. Pairs of
 * days each hold both strategies, order random, so a fortnight uses both.
 * A day that already has an assignment is left as stored. A day that is over
 * and was never assigned is left empty: the outcome is already there.
 */

import { addCalendarDays, formatLocalDateKey } from "@/lib/date-utils"
import { thinkingStrategy } from "./strategies"

export const TRIAL_DAYS = 14

export interface ThinkingTrial {
  id: string
  startedOn: string
  days: string[]
  arms: [string, string]
  /** Day key → strategy id. Written once. */
  assignment: Record<string, string>
  seed: number
}

/** Mulberry32. Returns a float in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Fourteen ids, seven of each, in pairs whose order depends on `seed`. */
export function fortnightArms(seed: number, arms: [string, string]): string[] {
  const rand = mulberry32(seed)
  const out: string[] = []
  for (let i = 0; i < TRIAL_DAYS / 2; i++) {
    const flip = rand() < 0.5
    out.push(flip ? arms[0] : arms[1], flip ? arms[1] : arms[0])
  }
  return out
}

export function trialDayKeys(start: Date): string[] {
  const first = addCalendarDays(start, 0)
  return Array.from({ length: TRIAL_DAYS }, (_, i) => formatLocalDateKey(addCalendarDays(first, i)))
}

export function buildTrial(armA: string, armB: string, start: Date, seed: number): ThinkingTrial | null {
  if (armA === armB || !thinkingStrategy(armA) || !thinkingStrategy(armB)) return null
  const days = trialDayKeys(start)
  const order = fortnightArms(seed >>> 0, [armA, armB])
  const assignment: Record<string, string> = {}
  days.forEach((day, i) => {
    assignment[day] = order[i]!
  })
  return {
    id: `trial-${days[0]}-${seed >>> 0}`,
    startedOn: days[0]!,
    days,
    arms: [armA, armB],
    assignment,
    seed: seed >>> 0,
  }
}

/**
 * Write an arm for a day that has none, while that day is still open.
 * An existing assignment is returned unchanged. A closed day with no
 * assignment stays unassigned.
 */
export function keepAssignment(trial: ThinkingTrial, day: string, arm: string, dayOver: boolean): ThinkingTrial {
  if (trial.assignment[day]) return trial
  if (dayOver) return trial
  if (arm !== trial.arms[0] && arm !== trial.arms[1]) return trial
  return { ...trial, assignment: { ...trial.assignment, [day]: arm } }
}

/** Days of the trial that have arrived, today included. */
export function daysSoFar(trial: ThinkingTrial, today: string): string[] {
  return trial.days.filter((day) => day <= today)
}
