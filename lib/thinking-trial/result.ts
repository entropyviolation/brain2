/**
 * lib/thinking-trial/result.ts — The difference between the two ways
 *
 * A mean difference of the day's follow-through share, with a normal
 * interval (1.96 standard errors, Welch). Under five days with a share on
 * either side the card says "not enough yet" and names no winner.
 */

import { daysSoFar, type ThinkingTrial } from "./assign"
import { dayDoneShare, eveningMark, type EveningMark } from "./outcome"
import { thinkingStrategy } from "./strategies"
import type { Ledger } from "@/lib/follow-through/types"

/** Days with a share on each side before a difference is shown. A handful. */
export const MIN_ARM_DAYS = 5

const Z = 1.96

export interface ArmShare {
  arm: string
  share: number | null
  checkIn: EveningMark | null
}

export interface ArmGap {
  enough: boolean
  text: string
  evening: string
  winner: string | null
  /** First arm minus second, in share points. Null when there is not enough. */
  difference: number | null
  /** Low and high of the 95% interval, same units. Null when there is not enough. */
  interval: [number, number] | null
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length

function sampleVar(xs: number[]): number {
  if (xs.length < 2) return 0
  const m = mean(xs)
  return xs.reduce((sum, x) => sum + (x - m) ** 2, 0) / (xs.length - 1)
}

const signed = (x: number) => {
  const n = Math.round(x * 100)
  return n < 0 ? `−${Math.abs(n)}` : String(n)
}

const pct = (x: number) => `${Math.round(x * 100)}%`

function onePlace(xs: number[]): string {
  const m = mean(xs)
  return Number.isInteger(m) ? String(m) : m.toFixed(1)
}

export function armGap(arms: [string, string], days: ArmShare[]): ArmGap {
  const name = (id: string) => thinkingStrategy(id)?.name ?? id
  const shares = (id: string) => days.filter((d) => d.arm === id && d.share !== null).map((d) => d.share!)
  const left = shares(arms[0])
  const right = shares(arms[1])
  const evening = eveningLine(arms, days)
  if (left.length < MIN_ARM_DAYS || right.length < MIN_ARM_DAYS) {
    return {
      enough: false,
      text: `Not enough yet. ${name(arms[0])} has ${left.length} days with a follow-through share, ${name(arms[1])} has ${right.length}.`,
      evening,
      winner: null,
      difference: null,
      interval: null,
    }
  }
  const diff = mean(left) - mean(right)
  const se = Math.sqrt(sampleVar(left) / left.length + sampleVar(right) / right.length)
  const lo = diff - Z * se
  const hi = diff + Z * se
  const winner = lo > 0 ? arms[0] : hi < 0 ? arms[1] : null
  const ahead = winner ? `${name(winner)} is ahead: ${pct(mean(shares(winner)))} of the day's steps done, ${pct(mean(shares(winner === arms[0] ? arms[1] : arms[0])))} for ${name(winner === arms[0] ? arms[1] : arms[0])}. ` : "Neither way is ahead. "
  return {
    enough: true,
    text: `${ahead}${name(arms[0])} minus ${name(arms[1])}: a difference of ${signed(diff)} points (${signed(lo)} to ${signed(hi)}).`,
    evening,
    winner,
    difference: diff,
    interval: [lo, hi],
  }
}

function eveningLine(arms: [string, string], days: ArmShare[]): string {
  const bits = arms.flatMap((id) => {
    const marks = days.filter((d) => d.arm === id && d.checkIn).map((d) => d.checkIn!)
    if (!marks.length) return []
    const energy = marks.map((m) => m.energy).filter((n): n is number => n !== undefined)
    const mood = marks.map((m) => m.mood).filter((n): n is number => n !== undefined)
    const notes = marks.filter((m) => m.note && m.energy === undefined && m.mood === undefined).length
    const name = thinkingStrategy(id)?.name ?? id
    const parts: string[] = []
    if (energy.length) parts.push(`energy ${onePlace(energy)}`)
    if (mood.length) parts.push(`mood ${onePlace(mood)}`)
    if (!parts.length && notes) parts.push(notes === 1 ? "an evening note" : `${notes} evening notes`)
    if (!parts.length) return []
    return [`${name}, ${parts.join(", ")} (${marks.length} ${marks.length === 1 ? "day" : "days"})`]
  })
  return bits.length ? `Evening check-in. ${bits.join("; ")}.` : ""
}

export interface TrialRead {
  daysSoFar: number
  /** Today's strategy, when today is one of the fourteen. */
  today: string | null
  todayLine: string | null
  gap: ArmGap
}

/** Running read: days that have arrived, each with its stored arm. */
export function readTrial(trial: ThinkingTrial, ledger: Ledger, today: string, coachNotes: Record<string, string> = {}): TrialRead {
  const arrived = daysSoFar(trial, today)
  const rows: ArmShare[] = arrived.map((day) => ({
    arm: trial.assignment[day] ?? "",
    share: trial.assignment[day] ? dayDoneShare(ledger, day) : null,
    checkIn: trial.assignment[day] ? eveningMark(ledger, day, coachNotes[day]) : null,
  }))
  const todayStrategy = thinkingStrategy(trial.assignment[today] ?? "")
  return {
    daysSoFar: arrived.length,
    today: todayStrategy?.name ?? null,
    todayLine: todayStrategy?.line ?? null,
    gap: armGap(trial.arms, rows),
  }
}
