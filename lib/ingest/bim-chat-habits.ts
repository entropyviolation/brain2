/**
 * lib/ingest/bim-chat-habits.ts — “What are my daily habits?” answered from the habit board
 *
 * The board owns that fact (`lib/habits-store.ts`). Before this lane the question went to the Ask flow, which read
 * log rows and took 35.4 s to say “the notes do not record playing guitar specifically for a recent day”
 * (2026-12-04). This reads the habits, today's value against the goal, how many are met, and the longest streak.
 *
 * Reads only. No model, no write.
 */
"use client"

import { addCalendarDays, formatLocalDateKey } from "@/lib/date-utils"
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

function block(habits: WeeklyTask[], now: Date, freq: HabitFrequency, today: Date): { text: string; met: number } {
  const rows = habits.map((h) => `• ${h.name} — ${reading(h, cellFor(h, now))}`)
  const met = habits.filter((h) => isHabitGoalMet(h, cellFor(h, now))).length
  const when = freq === "daily" ? "today" : freq === "weekly" ? "this week" : freq === "monthly" ? "this month" : "this season"
  // The daily score is the closing line; a week or a season is only readable in its own header.
  const head = freq === "daily" ? `${LABEL[freq]} (${habits.length})` : `${LABEL[freq]} (${habits.length}) — ${met} of ${habits.length} met ${when}`
  return { text: `${head}\n${rows.join("\n")}`, met }
}

/** The whole answer. Empty boards say so instead of listing nothing. */
export function habitsAnswer(now: Date, scope: HabitsScope): string {
  const tasks = useHabitsStore.getState().tasks
  const today = formatLocalDateKey(now)
  const live = visibleHabits(tasks, today, false)
  if (!live.length) return "You have no habits on the board yet. Say “habits” to open it, or tell me one to keep (“did skincare, stretched, drank water”)."

  const freqs: HabitFrequency[] = scope === "daily" ? ["daily"] : ["daily", "weekly", "monthly", "quarterly"]
  const groups = freqs
    .map((f) => ({ freq: f, list: live.filter((h) => (h.frequency ?? "daily") === f) }))
    .filter((g) => g.list.length > 0)

  const daily = groups.find((g) => g.freq === "daily")
  const head = scope === "daily" && daily ? `${plural(daily.list.length, "daily habit")}, from your habit board today:` : `${plural(live.length, "habit")}, from your habit board:`
  const blocks = groups.map((g) => block(g.list, now, g.freq, now).text)
  const lines = [head, "", ...blocks]

  // One closing line: the daily score, then the longest run on the board.
  const closers: string[] = []
  if (daily) {
    const met = daily.list.filter((h) => isHabitGoalMet(h, cellFor(h, now))).length
    closers.push(`${met} of ${daily.list.length} met today (${Math.round((met / daily.list.length) * 100)}%)`)
  }
  const best = daily
    ? daily.list
        .map((h) => ({ name: h.name, days: streak(h, useHabitsStore.getState().weeklyData, now) }))
        .sort((a, b) => b.days - a.days)[0]
    : undefined
  if (best && best.days > 1) closers.push(`Longest streak: ${best.name}, ${plural(best.days, "day")}`)
  if (closers.length) lines.push("", `${closers.join(". ")}.`)
  return lines.join("\n")
}
