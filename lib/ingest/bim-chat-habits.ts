/**
 * lib/ingest/bim-chat-habits.ts — “What are my daily habits?” answered from the habit board
 *
 * The board owns that fact (`lib/habits-store.ts`). Before this lane the question went to the Ask flow, which read
 * log rows and took 35.4 s to say “the notes do not record playing guitar specifically for a recent day”
 * (2026-12-04). This reads the habits, today's value against the goal, how many are met, and the longest streak.
 *
 * A day word ("on wednesday", "yesterday") reads that day's cells instead of today's. "Which did I not do" lists
 * only the habits left unmet; "which did I do" only the met ones.
 *
 * Reads only. No model, no write.
 */
"use client"

import { addCalendarDays, formatLocalDateKey } from "@/lib/date-utils"
import { tagText } from "@/lib/habit-helper/tags"
import { bucketFor } from "@/lib/habit-period-write"
import { periodWindowsForFrequency } from "@/lib/habit-period-windows"
import { isPausedOn, visibleHabits } from "@/lib/habit-pause"
import { useHabitsStore } from "@/lib/habits-store"
import { isHabitGoalMet } from "@/lib/habit-utils"
import { TaskType, type HabitFrequency, type TaskCompletion, type WeeklyData, type WeeklyTask } from "@/lib/types"

export type HabitsScope = "daily" | "all"

const HABITS = /\bhabits?\b/i
const ASKS = /^(?:what(?:'s|s| is| are)?|which|do i have|how many|show me|list|give me|tell me|am i|how am i|what do)\b/i
/** These belong to the Habits BIMBY (add, delete, pause), not to a question about the board. */
const COMMANDS = /\b(?:delete|remove|add|create|make|change|rename|pause|unpause|enable|disable|merge)\b/i

/** The scope a line asks about, or null when it is not a question about the habit board at all. */
export function readHabitsAsk(text: string): HabitsScope | null {
  const t = text.trim().replace(/\s+/g, " ")
  if (t.length < 6 || t.length > 160 || t.includes("\n")) return null
  if (!HABITS.test(t) || COMMANDS.test(t)) return null
  if (!ASKS.test(t) && !/\?\s*$/.test(t)) return null
  return /\b(?:daily|today|right now|on track)\b/i.test(t) ? "daily" : "all"
}

/** Which rows the question wants: all of them, only the unmet ones, or only the met ones. */
export type HabitsFilter = "all" | "missed" | "met"

export interface HabitsQuery {
  scope: HabitsScope
  /** `YYYY-MM-DD` when the line names a day that is not today. */
  day?: string
  filter: HabitsFilter
}

/** "which habits did I miss on Wednesday": "miss" and "skip" in the present tense too (2026-12-21). */
const MISSED = /\b(?:didn'?t|did not|not (?:yet )?(?:do|done|complete|completed|finish|finished|met|hit)|haven'?t|miss|missed|skip|skipped|left|undone|incomplete|unfinished|fail|failed)\b/i
const MET = /\b(?:did i (?:do|complete|finish|hit|meet)|completed|finished|done|met|hit|checked off)\b/i

/** The whole question: scope, the day it names, and whether it asks for the misses or the hits. */
export function readHabitsQuery(text: string, now: Date): HabitsQuery | null {
  const scope = readHabitsAsk(text)
  if (!scope) return null
  const today = formatLocalDateKey(now)
  const named = tagText(text, now).tags.find((t) => t.kind === "day")?.day
  const day = named && named !== today ? named : undefined
  const filter: HabitsFilter = MISSED.test(text) ? "missed" : MET.test(text) ? "met" : "all"
  // A past day is a question about daily cells, unless the line names the bigger periods.
  const wide = /\b(?:weekly|monthly|season(?:al)?|all (?:my )?habits)\b/i.test(text)
  return { scope: day && !wide ? "daily" : scope, ...(day ? { day } : {}), filter }
}

const LABEL: Record<HabitFrequency, string> = { daily: "Daily", weekly: "Weekly", monthly: "Monthly", quarterly: "Season" }

/** What one cell reads, in the words the board uses: a check, a number against the goal, or the words. */
function reading(habit: WeeklyTask, cell: TaskCompletion | undefined): string {
  const type = habit.type
  if (type === TaskType.BOOLEAN) return cell?.completed ? "done" : "not yet"
  if (type === TaskType.TEXT) return cell?.text?.trim() ? "written" : "not yet"
  const value = cell?.value ?? 0
  const goal = cell?.goal ?? habit.goal
  const unit = habit.unit ? ` ${habit.unit}` : ""
  return goal ? `${value} of ${goal}${unit}` : `${value}${unit}`
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Days met in a row, through today. A paused day neither counts nor breaks the run. */
function streak(habit: WeeklyTask, weeklyData: WeeklyData, today: Date): number {
  let n = 0
  let day = today
  for (let i = 0; i < 400; i++) {
    const key = formatLocalDateKey(day)
    if (!isPausedOn(habit, key)) {
      if (isHabitGoalMet(habit, weeklyData[key]?.[habit.id])) n++
      // Today still open is not a broken streak; a missed day before it is.
      else if (i > 0) break
    }
    day = addCalendarDays(day, -1)
  }
  return n
}

/** The cell a habit shows for the period around `now`: today for a daily habit, the live week / month / season else. */
function cellFor(habit: WeeklyTask, now: Date): TaskCompletion | undefined {
  const state = useHabitsStore.getState()
  const freq = habit.frequency ?? "daily"
  if (freq === "daily") return state.weeklyData[formatLocalDateKey(now)]?.[habit.id]
  const window = periodWindowsForFrequency(freq, [formatLocalDateKey(now)])[0]
  return window ? bucketFor(habit, state)[window.periodKey]?.[habit.id] : undefined
}

/** "today", "yesterday", "on Wednesday, Dec 16" — the asked day in words. */
function dayLabel(key: string, today: string): string {
  if (key === today) return "today"
  const [y, m, d] = key.split("-").map(Number)
  const date = new Date(y!, m! - 1, d!, 12)
  const named = date.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })
  return key === formatLocalDateKey(addCalendarDays(new Date(`${today}T12:00:00`), -1)) ? `yesterday (${named})` : `on ${named}`
}

function block(habits: WeeklyTask[], at: Date, freq: HabitFrequency, filter: HabitsFilter, when: string): string | null {
  const met = (h: WeeklyTask) => isHabitGoalMet(h, cellFor(h, at))
  const shown = filter === "all" ? habits : habits.filter((h) => (filter === "met" ? met(h) : !met(h)))
  const metCount = habits.filter(met).length
  if (!shown.length && filter !== "all") return null
  const rows = shown.map((h) => `• ${h.name} — ${reading(h, cellFor(h, at))}`)
  const period = freq === "daily" ? when : freq === "weekly" ? "this week" : freq === "monthly" ? "this month" : "this season"
  // The daily score is the closing line; a week or a season is only readable in its own header.
  const count = filter === "all" ? `${habits.length}` : `${shown.length} of ${habits.length}`
  const head = freq === "daily" ? `${LABEL[freq]} (${count})` : `${LABEL[freq]} (${count}) — ${metCount} of ${habits.length} met ${period}`
  return `${head}\n${rows.join("\n")}`
}

/**
 * The whole answer. Empty boards say so instead of listing nothing. `query` may name a past day (its cells are
 * read instead of today's) and a filter (only the misses, or only the hits). A bare scope still works.
 */
export function habitsAnswer(now: Date, query: HabitsScope | HabitsQuery): string {
  const q: HabitsQuery = typeof query === "string" ? { scope: query, filter: "all" } : query
  const tasks = useHabitsStore.getState().tasks
  const today = formatLocalDateKey(now)
  const dayKey = q.day ?? today
  // The asked day at noon, so every cell and period window is read for that day.
  const at = q.day ? new Date(`${q.day}T12:00:00`) : now
  const when = dayLabel(dayKey, today)
  const live = visibleHabits(tasks, dayKey, false)
  if (!live.length) return "You have no habits on the board yet. Say “habits” to open it, or tell me one to keep (“did skincare, stretched, drank water”)."

  const freqs: HabitFrequency[] = q.scope === "daily" ? ["daily"] : ["daily", "weekly", "monthly", "quarterly"]
  const groups = freqs
    .map((f) => ({ freq: f, list: live.filter((h) => (h.frequency ?? "daily") === f) }))
    .filter((g) => g.list.length > 0)

  const daily = groups.find((g) => g.freq === "daily")
  const metOf = (list: WeeklyTask[]) => list.filter((h) => isHabitGoalMet(h, cellFor(h, at))).length
  const dailyMet = daily ? metOf(daily.list) : 0
  const what = q.filter === "missed" ? "not met" : q.filter === "met" ? "met" : ""
  const head =
    q.scope === "daily" && daily
      ? what
        ? `${q.filter === "missed" ? daily.list.length - dailyMet : dailyMet} of ${plural(daily.list.length, "daily habit")} ${what} ${when}, from your habit board:`
        : `${plural(daily.list.length, "daily habit")}, from your habit board ${when}:`
      : `${plural(live.length, "habit")}, from your habit board${q.day ? ` ${when}` : ""}:`
  const blocks = groups.map((g) => block(g.list, at, g.freq, q.filter, when)).filter((b): b is string => !!b)
  if (!blocks.length) {
    return q.filter === "missed" ? `Every habit was met ${when}.` : `None of your habits were met ${when}.`
  }
  const lines = [head, "", ...blocks]

  // One closing line: the daily score, then the longest run on the board (today only: a streak ends now).
  const closers: string[] = []
  if (daily) closers.push(`${dailyMet} of ${daily.list.length} met ${when} (${Math.round((dailyMet / daily.list.length) * 100)}%)`)
  const best =
    daily && !q.day
      ? daily.list.map((h) => ({ name: h.name, days: streak(h, useHabitsStore.getState().weeklyData, now) })).sort((a, b) => b.days - a.days)[0]
      : undefined
  if (best && best.days > 1) closers.push(`Longest streak: ${best.name}, ${plural(best.days, "day")}`)
  if (closers.length) lines.push("", `${closers.join(". ")}.`)
  return lines.join("\n")
}
