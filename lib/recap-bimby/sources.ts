/**
 * lib/recap-bimby/sources.ts — Read one day for a recap, from the stores
 *
 * The Day Log BIMBY's `readDaySources` (every Tracking view, iPhone location, calls and texts, Screen Time,
 * Apple Health, sleep, food, BIM chat, Telegram, logs, docs, finished items, calendar, plans, photos and
 * amendments), plus the daily habits' cells for the day and the To Dos planned for it or finished on it.
 * Read only. Client only.
 */
"use client"

import { formatLocalDateKey } from "@/lib/date-utils"
import { readDaySources } from "@/lib/day-log-bimby/sources"
import { cachedDayNarrative } from "@/lib/day-log-bimby/run"
import { briefOf } from "@/lib/habit-helper/accept"
import { goalOn } from "@/lib/habit-helper/compute"
import { useHabitsStore } from "@/lib/habits-store"
import { LOGGED_ACTION_TYPE_ID } from "@/lib/item-types"
import { itemTitle } from "@/lib/item-utils"
import { NOTE_TYPE_ID } from "@/lib/note-types"
import { isSecret } from "@/lib/secrets"
import { secretsShown } from "@/lib/secrets-store"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import type { RecapHabit, RecapSources, RecapTodo } from "./types"

const dayOf = (v: unknown): string => {
  if (!v) return ""
  const d = v instanceof Date ? v : new Date(v as string)
  return Number.isNaN(+d) ? "" : formatLocalDateKey(d)
}

export function readHabitsOn(date: string): Omit<RecapHabit, "ref">[] {
  const { tasks, weeklyData } = useHabitsStore.getState()
  const tags = useTimeTrackingStore.getState().tags ?? []
  const tagName = (id: string) => tags.find((t) => t.id === id)?.name
  const out: Omit<RecapHabit, "ref">[] = []
  for (const t of tasks) {
    if ((t.frequency || "daily") !== "daily") continue
    const b = briefOf(t, weeklyData, tagName, date)
    if (b.since && b.since > date) continue
    if (b.pauses?.some((p) => p.from <= date && (!p.to || p.to >= date))) continue
    const c = b.days[date]
    const goal = b.kind === "goal" ? goalOn(b, date) || undefined : undefined
    out.push({
      id: b.id,
      name: b.shorthand ?? b.name,
      kind: b.kind,
      met: !!c?.met,
      ...(c?.value !== undefined ? { value: c.value } : {}),
      ...(goal ? { goal } : {}),
      ...(b.unit ? { unit: b.unit } : {}),
      ...(c?.text ? { text: c.text } : {}),
      ...(c?.missed ? { missed: true } : {}),
      ...(c?.reason ? { reason: c.reason } : {}),
    })
  }
  return out.sort((a, b) => Number(b.met) - Number(a.met) || a.name.localeCompare(b.name))
}

const SKIP_TYPES = new Set([LOGGED_ACTION_TYPE_ID, "log", NOTE_TYPE_ID])

export function readTodosOn(date: string, includeSecrets = secretsShown("chat")): Omit<RecapTodo, "ref">[] {
  const out: Omit<RecapTodo, "ref">[] = []
  for (const t of useTaskStore.getState().tasks) {
    if (!includeSecrets && isSecret(t)) continue
    if (SKIP_TYPES.has(t.type ?? "") || t.id.startsWith("habit-done-")) continue
    const finishedOn = t.completed ? dayOf(t.completedDate) : ""
    const sched = t.stage !== "list" && dayOf(t.scheduledDate) === date
    const due = t.stage !== "list" && dayOf(t.deadline) === date
    if (!sched && !due && finishedOn !== date) continue
    out.push({
      id: t.id,
      title: itemTitle(t) || "Untitled",
      done: !!t.completed,
      ...(t.completed && t.completedDate ? { doneAt: new Date(t.completedDate as unknown as string).toISOString() } : {}),
      why: sched ? "scheduled" : due ? "deadline" : "finished",
    })
  }
  return out.sort((a, b) => Number(b.done) - Number(a.done) || (a.doneAt ?? "").localeCompare(b.doneAt ?? ""))
}

export function readRecapSources(date: string): RecapSources {
  const brief = cachedDayNarrative(date)?.brief?.trim()
  return { day: readDaySources(date), habits: readHabitsOn(date), todos: readTodosOn(date), ...(brief ? { brief } : {}) }
}

