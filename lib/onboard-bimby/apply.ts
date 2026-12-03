/**
 * lib/onboard-bimby/apply.ts — What Add on a setup card writes, through the stores' own doors
 *
 * - Values → Objectives on Home → Goals (`useGoalsStore.addObjective`); a value that already is one is reused.
 * - Beliefs and people → notes BIM knows about you (`useMeStore`, `said`), read by the Coach BIMBY and the chat lane.
 * - Goals → Goals on Home → Goals (`addGoal`), each serving the objective it shares the most words with, else the
 *   first value you gave in setup, else a "My goals" objective made once.
 * - Habits → Home → Habits (`useHabitsStore.addTask`) at the row's frequency; "read 10 pages" is a goal habit.
 * - To Dos → Home → To Do (`createScheduledTodoTask`, the To Do panel's own record) on the row's day, week or month.
 * - List items → Lists, on the named list (`ensureCaptureTarget` makes it when missing, as capture does).
 *
 * Nothing already there is written twice. Each write is returned as `Created`, so `undoCreated` can take it back.
 */
"use client"

import { createScheduledTodoTask } from "@/components/Home/ToDo/todo-utils"
import { ensureCaptureTarget } from "@/lib/capture-target"
import { useGoalsStore } from "@/lib/goals-store"
import { useHabitsStore } from "@/lib/habits-store"
import { createListItem, withCategoryDefaults } from "@/lib/item-utils"
import { taskStoreMutators } from "@/lib/ingest/apply-capture"
import { useMeStore } from "@/lib/coach-bimby/me-store"
import { useTaskStore } from "@/lib/task-store"
import { withItemWriteSource } from "@/lib/item-write-source"
import { TaskType, type GoalPeriodKind, type WeeklyTask } from "@/lib/types"
import { parseHabit, parsePerson, sameWords, type GoalHorizon, type HabitFreq } from "./parse"
import type { Created, SetupRow, TodoWhen } from "./store"

export interface ApplyOutcome {
  created: Created[]
  /** One line per kind of thing written ("3 daily habits"). */
  said: string[]
  /** Rows left alone because they were already there. */
  already: string[]
}

const HORIZON_KIND: Record<GoalHorizon, GoalPeriodKind> = { life: "aspirational", year: "year", quarter: "quarter", month: "month", week: "week" }
const GOAL_POINTS: Record<GoalHorizon, number> = { life: 100, year: 50, quarter: 30, month: 20, week: 10 }

const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 3))

/** The objective a goal serves: most shared words, else the first value from setup, else "My goals". */
function objectiveFor(goal: string, setupObjectiveIds: string[], created: Created[]): string {
  const store = useGoalsStore.getState()
  const live = store.objectives.filter((o) => !o.archived)
  const g = words(goal)
  let best: { id: string; hits: number } | null = null
  for (const o of live) {
    const hits = [...words(`${o.title} ${o.description ?? ""}`)].filter((w) => g.has(w)).length
    if (hits && (!best || hits > best.hits)) best = { id: o.id, hits }
  }
  if (best) return best.id
  const first = setupObjectiveIds.find((id) => live.some((o) => o.id === id))
  if (first) return first
  const mine = live.find((o) => sameWords(o.title, "My goals"))
  if (mine) return mine.id
  const id = store.addObjective({ title: "My goals", description: "Made in BIM setup for goals that serve no other objective yet." })
  created.push({ store: "objective", id })
  return id
}

function todoTarget(when: TodoWhen, now: Date): { period: "day" | "week" | "month"; date: Date } {
  if (when === "tomorrow") {
    const d = new Date(now)
    d.setDate(d.getDate() + 1)
    return { period: "day", date: d }
  }
  return { period: when === "today" ? "day" : when, date: now }
}

const FREQ_WORD: Record<HabitFreq, string> = { daily: "daily", weekly: "weekly", monthly: "monthly", quarterly: "season" }
const WHEN_WORD: Record<TodoWhen, string> = { today: "today", tomorrow: "tomorrow", week: "this week", month: "this month" }

/** Habits you already have at that frequency, by name. */
export function hasHabit(name: string, freq: HabitFreq): boolean {
  return useHabitsStore.getState().tasks.some((t) => (t.frequency ?? "daily") === freq && sameWords(t.name, name))
}

/** An open To Do with these words. */
export function hasOpenTodo(text: string): boolean {
  return useTaskStore.getState().tasks.some((t) => !t.completed && (t.scheduledDate || t.scheduledWeek || t.scheduledMonth) && sameWords(t.description ?? t.title ?? "", text))
}

export function hasObjective(title: string): string | null {
  return useGoalsStore.getState().objectives.find((o) => !o.archived && sameWords(o.title, title))?.id ?? null
}

export function hasGoal(title: string): boolean {
  return useGoalsStore.getState().goals.some((g) => !g.completed && sameWords(g.title, title))
}

/** Write the checked rows of one card, each item's History naming BIM's Setup BIMBY as the source. */
export function applyRows(rows: SetupRow[], now: Date, ctx: { setupObjectiveIds: string[] }): ApplyOutcome {
  return withItemWriteSource({ surface: "bim", name: "Setup BIMBY" }, () => writeRows(rows, now, ctx))
}

/** Rows are written in the order shown. */
function writeRows(rows: SetupRow[], now: Date, ctx: { setupObjectiveIds: string[] }): ApplyOutcome {
  const created: Created[] = []
  const already: string[] = []
  const counts = new Map<string, number>()
  const bump = (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1)
  let habitSeq = 0

  for (const row of rows) {
    if (!row.checked || row.kind === "focus") continue
    const text = row.text.trim()
    if (!text) continue
    switch (row.kind) {
      case "objective": {
        if (hasObjective(text)) {
          already.push(text)
          break
        }
        const id = useGoalsStore.getState().addObjective({ title: text, description: "A value you named in BIM setup." })
        created.push({ store: "objective", id })
        ctx.setupObjectiveIds.push(id)
        bump("value")
        break
      }
      case "belief":
      case "person": {
        const note =
          row.kind === "belief"
            ? useMeStore.getState().addNote({ kind: "note", text: /^i\b/i.test(text) ? text : `I believe ${text[0]!.toLowerCase()}${text.slice(1)}`, source: "said" })
            : (() => {
                const p = parsePerson(text)
                return useMeStore.getState().addNote({ kind: "person", text: p.who ? `${p.name} is my ${p.who}` : `${p.name} is important to me`, source: "said" })
              })()
        if (note) {
          created.push({ store: "note", id: note.id })
          bump(row.kind)
        } else already.push(text)
        break
      }
      case "goal": {
        const horizon = (row.when as GoalHorizon | undefined) ?? "year"
        if (hasGoal(text)) {
          already.push(text)
          break
        }
        const objectiveId = objectiveFor(text, ctx.setupObjectiveIds, created)
        const id = useGoalsStore.getState().addGoal({ title: text, type: "boolean", target: 1, periodKind: HORIZON_KIND[horizon], objectiveIds: [objectiveId], points: GOAL_POINTS[horizon] })
        created.push({ store: "goal", id })
        bump("goal")
        break
      }
      case "habit": {
        const freq = (row.when as HabitFreq | undefined) ?? "daily"
        const read = parseHabit(text)
        if (hasHabit(read.name, freq)) {
          already.push(read.name)
          break
        }
        // `task-{unix ms}` ids: the exemption wand reads a habit's start from them when `createdAt` is missing.
        const id = `task-${now.getTime() + habitSeq++}`
        const habit: WeeklyTask = {
          id,
          name: read.name,
          type: read.goal ? TaskType.GOAL : TaskType.BOOLEAN,
          frequency: freq,
          ...(read.goal ? { goal: read.goal, unit: read.unit } : {}),
          createdAt: now.toISOString(),
        }
        useHabitsStore.getState().addTask(habit)
        created.push({ store: "habit", id })
        bump(`habit:${freq}`)
        break
      }
      case "todo": {
        const when = (row.when as TodoWhen | undefined) ?? "today"
        if (hasOpenTodo(text)) {
          already.push(text)
          break
        }
        const { period, date } = todoTarget(when, now)
        const task = createScheduledTodoTask({ description: text, period, date })
        useTaskStore.getState().addTask(task)
        created.push({ store: "task", id: task.id })
        bump(`todo:${when}`)
        break
      }
      case "list-item": {
        const listName = (row.list ?? "Someday").trim() || "Someday"
        const target = ensureCaptureTarget({ category: listName }, taskStoreMutators)
        const listId = target.list?.id
        const dupe = !!listId && useTaskStore.getState().tasks.some((t) => !t.completed && t.lists?.includes(listId) && sameWords(t.description ?? t.title ?? "", text))
        if (dupe) {
          already.push(`${text} (${listName})`)
          break
        }
        let item = createListItem(text, target.listIds)
        item = withCategoryDefaults(item, target.list)
        useTaskStore.getState().addTask(item)
        created.push({ store: "task", id: item.id })
        bump(`list:${listName}`)
        break
      }
    }
  }

  const said: string[] = []
  const n = (k: string) => counts.get(k) ?? 0
  const plural = (c: number, one: string, many = `${one}s`) => `${c} ${c === 1 ? one : many}`
  if (n("value")) said.push(`${plural(n("value"), "value")} as Objectives`)
  if (n("belief")) said.push(`${plural(n("belief"), "belief")} to what I know about you`)
  if (n("person")) said.push(`${plural(n("person"), "person", "people")} to what I know about you`)
  if (n("goal")) said.push(plural(n("goal"), "goal"))
  for (const f of ["daily", "weekly", "monthly", "quarterly"] as const) if (n(`habit:${f}`)) said.push(`${plural(n(`habit:${f}`), `${FREQ_WORD[f]} habit`)}`)
  for (const w of ["today", "tomorrow", "week", "month"] as const) if (n(`todo:${w}`)) said.push(`${plural(n(`todo:${w}`), "To Do")} for ${WHEN_WORD[w]}`)
  for (const [k, c] of counts) if (k.startsWith("list:")) said.push(`${plural(c, "item")} on ${k.slice(5)}`)
  return { created, said, already }
}

/** Take back what a card wrote. Returns how many writes were removed. */
export function undoCreated(created: Created[]): number {
  let n = 0
  for (const c of [...created].reverse()) {
    try {
      if (c.store === "habit" && useHabitsStore.getState().tasks.some((t) => t.id === c.id)) {
        useHabitsStore.getState().deleteTask(c.id)
        n++
      } else if (c.store === "task" && useTaskStore.getState().tasks.some((t) => t.id === c.id)) {
        useTaskStore.getState().deleteTask(c.id)
        n++
      } else if (c.store === "goal" && useGoalsStore.getState().goals.some((g) => g.id === c.id)) {
        useGoalsStore.getState().deleteGoal(c.id)
        n++
      } else if (c.store === "objective" && useGoalsStore.getState().objectives.some((o) => o.id === c.id)) {
        useGoalsStore.getState().deleteObjective(c.id)
        n++
      } else if (c.store === "note" && useMeStore.getState().notes.some((x) => x.id === c.id)) {
        useMeStore.getState().removeNote(c.id)
        n++
      }
    } catch {
      /* one failed removal does not stop the rest */
    }
  }
  return n
}
