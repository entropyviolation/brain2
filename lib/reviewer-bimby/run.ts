/**
 * lib/reviewer-bimby/run.ts — Run reviews by hand, and nightly once you turn it on
 *
 * `runDayReview(date)` and `runWeekReview(monday)` read, call Claude through the hub, and keep the run, hunches and
 * questions. `startReviewerBimby()` (desktop only): every hour, when `auto` is on and it is past 04:00, it reviews
 * any of the last three days with no run, then any finished week (Monday to Sunday) with no week run. A day you
 * did not use Brain2 is kept as a skipped run with no call; its passive material still reaches the week.
 *
 * Engine `claude-code` (the default): a review becomes a packet in the hub's inbox and a run marked `waiting`; a
 * scheduled Claude Code task answers it on your plan, and `collectPackets` (every tick, and from the lab sheet)
 * reads the answer back through the same checks. Engine `api` calls the Claude API through the hub.
 * `runReviewBackfill` walks further back than the nightly three days: fourteen days and six finished weeks.
 */
"use client"

import { formatLocalDateKey } from "@/lib/date-utils"
import { isPhoneWebStorage } from "@/lib/phone-device"
import { useTaskStore } from "@/lib/task-store"
import { afterPersistHydrated } from "@/lib/use-persist-hydrated"
import { landHunchClaims } from "./answer"
import { callClaude, filePacket, packetAnswer, sendPacket } from "./client"
import { applyPacket, dayPacket, readAnswerFile, weekPacket, type Packet, type PacketMeta } from "./packet"
import { blankRun, reviewDay, reviewWeek, type ReviewOut, type WeekMaterial } from "./review"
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
  if (out.run.calls) {
    s.setHunches(out.hunches)
    landHunchClaims(out.hunches)
  }
  if (out.questions.length) s.addQuestions(out.questions)
}

const WAITING = "Waiting for Claude Code to answer the packet"

/** Send a packet, or keep the skipped run. The run waits until `collectPackets` reads the answer. */
async function sendOrSkip(p: Packet | { skipped: string }, scope: "day" | "week", period: string): Promise<ReviewOut> {
  const s = useReviewerStore.getState()
  const run = blankRun(scope, period, new Date().toISOString(), `review-${scope}-${period}`)
  if ("skipped" in p) {
    const out = { run: { ...run, skipped: p.skipped }, hunches: [...s.hunches], questions: [] }
    keep(out)
    return out
  }
  try {
    await sendPacket(p.meta.id, p.markdown)
  } catch (e) {
    const out = { run: { ...run, error: `packet: ${e instanceof Error ? e.message : String(e)}` }, hunches: [...s.hunches], questions: [] }
    keep(out)
    return out
  }
  s.putPacket(p.meta)
  const out = { run: { ...run, waiting: WAITING, convos: p.meta.convos.length }, hunches: [...s.hunches], questions: [] }
  keep(out)
  return out
}

const viaApi = (o: { call?: ReviewerCall }) => !!o.call || useReviewerStore.getState().engine === "api"

export async function runDayReview(date: string, o: { call?: ReviewerCall; onProgress?: (n: string) => void } = {}): Promise<ReviewOut> {
  const s = useReviewerStore.getState()
  const m = await readDayMaterial(date, s.minUseRows)
  if (!viaApi(o)) return sendOrSkip(dayPacket(m, s), "day", date)
  const out = await reviewDay(m, s, o.call ?? callClaude, { onProgress: o.onProgress })
  keep(out)
  return out
}

export async function runWeekReview(monday: string, o: { call?: ReviewerCall; onProgress?: (n: string) => void } = {}): Promise<ReviewOut> {
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i))
  const dayRuns = days.map((d) => reviewRun(`review-day-${d}`)).filter((r) => !!r)
  const reviewed = new Set(dayRuns.filter((r) => !r.skipped && !r.error && !r.waiting && r.summary).map((r) => r.period))
  const passive = await Promise.all(days.filter((d) => !reviewed.has(d)).map((d) => readPassiveDay(d)))
  const w: WeekMaterial = { monday, days, dayRuns, passive }
  if (!viaApi(o)) return sendOrSkip(weekPacket(w, useReviewerStore.getState()), "week", monday)
  const out = await reviewWeek(w, useReviewerStore.getState(), o.call ?? callClaude, { onProgress: o.onProgress })
  keep(out)
  return out
}

/**
 * Read back every answered packet. A bad answer, or a packet the hub lost, leaves an error run with no calls, so
 * the next tick writes a fresh packet. Returns how many answers were applied.
 */
export async function collectPackets(): Promise<number> {
  let applied = 0
  for (const meta of [...useReviewerStore.getState().packets]) {
    const s = useReviewerStore.getState()
    let got
    try {
      got = await packetAnswer(meta.id)
    } catch {
      continue // hub down: try again next tick
    }
    if (got.status !== "answered") {
      if (got.status === "missing") {
        s.dropPacket(meta.id)
        s.putRun({ ...blankRun(meta.scope, meta.period, new Date().toISOString(), meta.id), error: "The packet is gone from the inbox" })
      }
      continue
    }
    try {
      keep(applyPacket(meta, readAnswerFile(got.answer), s))
      applied += 1
    } catch (e) {
      s.putRun({ ...blankRun(meta.scope, meta.period, new Date().toISOString(), meta.id), error: `answer: ${e instanceof Error ? e.message : String(e)}` })
    }
    s.dropPacket(meta.id)
    await filePacket(meta.id).catch(() => {})
  }
  return applied
}

/** Week days still waiting on a day packet: the week waits for them. */
const weekWaits = (monday: string, packets: readonly PacketMeta[]) => {
  const days = new Set(Array.from({ length: 7 }, (_, i) => addDays(monday, i)))
  return packets.some((p) => p.scope === "day" && days.has(p.period))
}

/** How far Catch up walks: two weeks of days, and six finished weeks for patterns. */
export const BACKFILL_DAYS = 14
export const BACKFILL_WEEKS = 6

/**
 * Days and finished weeks with no run, oldest first. `today` is `YYYY-MM-DD`. A week is the Monday of a week
 * that has already ended. Pure over its inputs.
 */
export function backfillPeriods(today: string, has: (id: string) => boolean, o: { days?: number; weeks?: number } = {}): { days: string[]; weeks: string[] } {
  const daysN = Math.max(0, o.days ?? BACKFILL_DAYS)
  const weeksN = Math.max(0, o.weeks ?? BACKFILL_WEEKS)
  const days: string[] = []
  for (let n = daysN; n >= 1; n--) {
    const d = addDays(today, -n)
    if (!has(`review-day-${d}`)) days.push(d)
  }
  const weeks: string[] = []
  let monday = addDays(mondayOf(today), -7 * weeksN)
  for (let i = 0; i < weeksN; i++) {
    if (!has(`review-week-${monday}`)) weeks.push(monday)
    monday = addDays(monday, 7)
  }
  return { days, weeks }
}

/** What a tick would run now. Pure over its inputs. */
export function duePeriods(now: Date, has: (id: string) => boolean): { days: string[]; week: string | null } {
  if (now.getHours() < NIGHT_DONE_HOUR) return { days: [], week: null }
  const today = formatLocalDateKey(now)
  const days = [1, 2, 3].map((n) => addDays(today, -n)).filter((d) => !has(`review-day-${d}`))
  const lastMonday = addDays(mondayOf(today), -7)
  return { days, week: has(`review-week-${lastMonday}`) ? null : lastMonday }
}

/**
 * Review days and finished weeks further back than the nightly tick. Days go oldest first. A week whose days are
 * still waiting on a packet waits with them, so a week is not read before the days it stands on.
 */
export async function runReviewBackfill(o: { days?: number; weeks?: number; onProgress?: (n: string) => void } = {}): Promise<{ days: string[]; weeks: string[] }> {
  await collectPackets()
  const today = formatLocalDateKey(new Date())
  const has = (id: string) => {
    const r = reviewRun(id)
    return !!r && !(r.error && r.calls === 0)
  }
  const due = backfillPeriods(today, has, o)
  const ran = { days: [] as string[], weeks: [] as string[] }
  for (const d of due.days) {
    o.onProgress?.(`Day ${d}`)
    await runDayReview(d, { onProgress: o.onProgress })
    ran.days.push(d)
  }
  for (const w of due.weeks) {
    if (weekWaits(w, useReviewerStore.getState().packets)) continue
    o.onProgress?.(`Week of ${w}`)
    await runWeekReview(w, { onProgress: o.onProgress })
    ran.weeks.push(w)
  }
  return ran
}

export async function reviewerTick(now = new Date()): Promise<void> {
  if (busy) return
  busy = true
  try {
    // Answers are read back whether or not nightly runs are on: a packet sent by hand comes back too.
    if (useReviewerStore.getState().packets.length) await collectPackets()
    if (!useReviewerStore.getState().auto) return
    // A run that failed before any call (hub down, no key) is tried again; one that spent tokens is not.
    const has = (id: string) => {
      const r = reviewRun(id)
      return !!r && !(r.error && r.calls === 0)
    }
    const due = duePeriods(now, has)
    for (const d of due.days.reverse()) await runDayReview(d)
    if (due.week && !weekWaits(due.week, useReviewerStore.getState().packets)) await runWeekReview(due.week)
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
