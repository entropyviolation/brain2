/**
 * lib/waking-day.ts — Which day "today" means after midnight
 *
 * Someone still up at 12:55 AM who says "yesterday I only ate wings" means the day before the one they woke
 * on, not the calendar day before. So before `LATE_NIGHT_END_HOUR`, with no wake logged on the new calendar
 * day, the person's day is still the one they woke on. A wake logged today before now means they slept, and
 * the calendar day is theirs.
 *
 * Why: on 2026-12-13 a 12:58 AM chat put "yesterday" (wings) on Dec 12 and "the day before" (chocolate) on
 * Dec 11, a day late each, and a coffee "around the time I woke up" on Dec 13 at 12:58 AM.
 *
 * `stillUpFrom` is pure. `readWakingDay` reads the sleep log.
 */

import { formatLocalDateKey } from "@/lib/date-utils"
import { resolveNights } from "@/lib/sleep-inference"
import { useSleepStore } from "@/lib/sleep-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"

/** Before this hour, a person who has not slept is still on the day they woke. Same line the food prompt used. */
export const LATE_NIGHT_END_HOUR = 5

export interface WakingDay {
  /** Noon on the person's day: the calendar day, or the day before when still up after midnight. */
  base: Date
  /** Still up after midnight from the day before. */
  stillUp: boolean
  /** When they woke on `base`'s day, minutes past midnight, when the log knows. */
  wakeMin?: number
}

const minuteOf = (d: Date) => d.getHours() * 60 + d.getMinutes()

const noonOf = (d: Date, shift = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + shift, 12)

/** Pure: the waking day for `now`, given the wake logged on today's calendar date and on the day before. */
export function stillUpFrom(now: Date, wokeToday?: number, wokeYesterday?: number): WakingDay {
  const slept = wokeToday !== undefined && wokeToday <= minuteOf(now)
  if (now.getHours() >= LATE_NIGHT_END_HOUR || slept) {
    return { base: noonOf(now), stillUp: false, ...(slept ? { wakeMin: wokeToday } : {}) }
  }
  return { base: noonOf(now, -1), stillUp: true, ...(wokeYesterday !== undefined ? { wakeMin: wokeYesterday } : {}) }
}

/** The waking day from the sleep log (a logged or tracked wake). Calendar day when the log cannot be read. */
export function readWakingDay(now: Date): WakingDay {
  try {
    const today = formatLocalDateKey(now)
    const yesterday = formatLocalDateKey(noonOf(now, -1))
    const { scopes, entries } = useTimeTrackingStore.getState()
    const nights = resolveNights(useSleepStore.getState().nights, { scopes, entries }, [yesterday, today])
    return stillUpFrom(now, nights[today]?.wokeMin, nights[yesterday]?.wokeMin)
  } catch {
    return stillUpFrom(now, minuteOf(now))
  }
}

/** "Sat, Dec 12". */
export function shortDay(d: Date): string {
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
}
