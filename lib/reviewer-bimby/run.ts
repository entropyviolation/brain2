/**
 * lib/reviewer-bimby/run.ts — Run reviews by hand, and nightly once you turn it on
 *
 * `runDayReview(date)` and `runWeekReview(monday)` read, call Claude through the hub, and keep the run, hunches and
 * questions. `startReviewerBimby()` (desktop only): every hour, when `auto` is on and it is past 04:00, it reviews
 * any of the last three days with no run, then any finished week (Monday to Sunday) with no week run. A day you
 * did not use Brain2 is kept as a skipped run with no call; its passive material still reaches the week.
 */
"use client"

import { formatLocalDateKey } from "@/lib/date-utils"
import { isPhoneWebStorage } from "@/lib/phone-device"
import { useTaskStore } from "@/lib/task-store"
import { afterPersistHydrated } from "@/lib/use-persist-hydrated"
import { callClaude } from "./client"
import { reviewDay, reviewWeek, type ReviewOut } from "./review"
import { readDayMaterial, readPassiveDay } from "./sources"
import { reviewRun, useReviewerStore } from "./store"
import type { ReviewerCall } from "./types"

const EVERY_MS = 60 * 60 * 1000
const FIRST_RUN_DELAY_MS = 5 * 60 * 1000
const NIGHT_DONE_HOUR = 4
let busy = false

const addDays = (date: string, n: number) => {
  const [y, m, d] = date.split("-").map(Number)
  return formatLocalDateKey(new Date(y!, m! - 1, d! + n))
}

/** The Monday of the week holding `date`. */
export function mondayOf(date: string): string {
  const [y, m, d] = date.split("-").map(Number)
  const dow = (new Date(y!, m! - 1, d!).getDay() + 6) % 7
  return addDays(date, -dow)
}

function keep(out: ReviewOut): void {
  const s = useReviewerStore.getState()
  s.putRun(out.run)
  if (out.run.calls) s.setHunches(out.hunches)
  if (out.questions.length) s.addQuestions(out.questions)
}

export async function runDayReview(date: string, o: { call?: ReviewerCall; onProgress?: (n: string) => void } = {}): Promise<ReviewOut> {
  const s = useReviewerStore.getState()
  const m = await readDayMaterial(date, s.minUseRows)
  const out = await reviewDay(m, s, o.call ?? callClaude, { onProgress: o.onProgress })
  keep(out)
  return out
}

export async function runWeekReview(monday: string, o: { call?: ReviewerCall; onProgress?: (n: string) => void } = {}): Promise<ReviewOut> {
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i))
  const dayRuns = days.map((d) => reviewRun(`review-day-${d}`)).filter((r) => !!r)
  const reviewed = new Set(dayRuns.filter((r) => !r.skipped && !r.error && r.summary).map((r) => r.period))
  const passive = await Promise.all(days.filter((d) => !reviewed.has(d)).map((d) => readPassiveDay(d)))
  const out = await reviewWeek({ monday, days, dayRuns, passive }, useReviewerStore.getState(), o.call ?? callClaude, { onProgress: o.onProgress })
  keep(out)
  return out
}

/** What a tick would run now. Pure over its inputs. */
export function duePeriods(now: Date, has: (id: string) => boolean): { days: string[]; week: string | null } {
  if (now.getHours() < NIGHT_DONE_HOUR) return { days: [], week: null }
  const today = formatLocalDateKey(now)
  const days = [1, 2, 3].map((n) => addDays(today, -n)).filter((d) => !has(`review-day-${d}`))
  const lastMonday = addDays(mondayOf(today), -7)
  return { days, week: has(`review-week-${lastMonday}`) ? null : lastMonday }
}

export async function reviewerTick(now = new Date()): Promise<void> {
  if (busy || !useReviewerStore.getState().auto) return
  busy = true
  try {
    // A run that failed before any call (hub down, no key) is tried again; one that spent tokens is not.
    const has = (id: string) => {
      const r = reviewRun(id)
      return !!r && !(r.error && r.calls === 0)
    }
    const due = duePeriods(now, has)
    for (const d of due.days.reverse()) await runDayReview(d)
    if (due.week) await runWeekReview(due.week)
  } catch (e) {
    console.warn("[reviewer-bimby]", e)
  } finally {
    busy = false
  }
}

export function startReviewerBimby(): () => void {
  if (typeof window === "undefined" || isPhoneWebStorage()) return () => {}
  let timer: ReturnType<typeof setInterval> | undefined
  let first: ReturnType<typeof setTimeout> | undefined
  const stopHydrate = afterPersistHydrated(useTaskStore.persist, () => {
    first = setTimeout(() => void reviewerTick(), FIRST_RUN_DELAY_MS)
    timer = setInterval(() => void reviewerTick(), EVERY_MS)
  })
  return () => {
    stopHydrate()
    if (first) clearTimeout(first)
    if (timer) clearInterval(timer)
  }
}
