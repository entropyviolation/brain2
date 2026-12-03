/**
 * lib/today-bimby/gather.ts — Read today out of the stores into `TodaySources`
 *
 * Read only. To Do today (with its Required and Prioritized marks and this morning's ritual picks), deadlines,
 * calendar events and holidays, the live day plan card, the Plan logs for the day, week and month, last
 * night's "what matters" and goals in focus, and plans said in chat today with open steps.
 */
"use client"

import { taskScheduledOnDay, toLocalCalendarDate } from "@/lib/date-utils"
import { useEventStore } from "@/lib/event-store"
import { followLedger } from "@/lib/follow-through/store"
import { useGoalsStore } from "@/lib/goals-store"
import { withHolidays, isHolidayEvent } from "@/lib/holidays"
import { openTodoToday } from "@/lib/ingest/apply-todos"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import { liveDayPlan } from "@/lib/plan-bimby/day/store"
import { getPlanEntries } from "@/lib/plan-text"
import { nightCarryForMorning } from "@/lib/ritual-carry"
import { countdown, dueWithin, overdue } from "@/lib/ritual-due"
import { getPeriodKey, localDayKey, useReviewsStore } from "@/lib/reviews-store"
import { useTaskStore } from "@/lib/task-store"
import { taskIsPrioritized, taskIsRequired, todoPeriodKey } from "@/lib/todo-commitment"
import type { TodayEvent, TodaySources } from "./types"

const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

function latestPlan(period: "day" | "week" | "month", key: string): string[] {
  try {
    return [...getPlanEntries(period, key)]
      .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))
      .map((e) => e.text.trim())
      .filter(Boolean)
  } catch {
    return []
  }
}

export function gatherToday(now: Date): TodaySources {
  const dayKey = localDayKey(now)
  const todoKey = todoPeriodKey("day", now)
  const morning = useReviewsStore.getState().getMorningReview(dayKey)
  const open = openTodoToday(now).filter((t) => !t.completed)
  const required = new Set(morning?.requiredTaskIds ?? [])
  const todos = open
    .map((t) => ({
      id: t.id,
      title: itemTitleOrUntitled(t),
      required: required.has(t.id) || taskIsRequired(t, "day", todoKey),
      prioritized: taskIsPrioritized(t, "day", todoKey, morning?.priorityTaskIds, now),
    }))
    // Required first, then prioritized, then as listed: the numbers in the brief follow this order.
    .sort((a, b) => Number(b.required) - Number(a.required) || Number(b.prioritized) - Number(a.prioritized))

  const tasks = useTaskStore.getState().tasks
  const doneToday = tasks.filter((t) => t.completed && !t.hiddenFromTodo && taskScheduledOnDay(t, now)).length

  const today = isoOf(now)
  const weekOut = isoOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7))
  const events: TodayEvent[] = []
  const upcoming: TodayEvent[] = []
  for (const e of withHolidays(useEventStore.getState().events, now)) {
    const date = isoOf(toLocalCalendarDate(e.date))
    if (date < today || date > weekOut) continue
    const ev: TodayEvent = { title: e.title, date, ...(e.isAllDay || !e.startTime ? {} : { start: e.startTime }), holiday: isHolidayEvent(e) }
    if (date === today) events.push(ev)
    upcoming.push(ev)
  }
  const byTime = (a: TodayEvent, b: TodayEvent) => a.date.localeCompare(b.date) || (a.start ?? "").localeCompare(b.start ?? "")
  events.sort(byTime)
  upcoming.sort(byTime)

  const live = liveDayPlan(now)
  const plan = live && !live.rejected
    ? { items: live.items.map((i) => ({ title: i.title, tier: i.tier, done: !!(i.doneAt || i.doneWindow) })), filed: !!live.filed, ...(live.from ? { from: live.from } : {}), until: live.until }
    : undefined

  const carry = nightCarryForMorning(useReviewsStore.getState().reviews, now)
  const goals = useGoalsStore.getState().goals
  const focusGoals = goals.filter((g) => carry.focusGoalIds.includes(g.id)).map((g) => g.title)

  const ledger = followLedger()
  const intentions = ledger.intentions
    .filter((i) => i.day === today)
    .map((i) => ({ said: i.said, open: i.steps.filter((s) => s.verdict === "open" && s.standing !== "rejected").map((s) => s.what) }))
    .filter((i) => i.open.length)

  return {
    todos,
    doneToday,
    overdue: overdue(tasks, now).map((t) => itemTitleOrUntitled(t)),
    dueSoon: dueWithin(tasks, now, 7).map((t) => `${itemTitleOrUntitled(t)} (in ${countdown(t.deadline!, now)})`),
    events,
    upcoming,
    ...(plan ? { plan } : {}),
    planLog: latestPlan("day", dayKey),
    weekPlan: latestPlan("week", getPeriodKey("week", now))[0],
    monthPlan: latestPlan("month", getPeriodKey("month", now))[0],
    matters: carry.tomorrowMatters.trim(),
    wakeReminder: carry.wakeReminder.trim(),
    focusGoals,
    intentions,
  }
}
