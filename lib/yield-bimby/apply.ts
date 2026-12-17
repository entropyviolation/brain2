/**
 * lib/yield-bimby/apply.ts — Write what `readYield` found, through the stores that already own it
 *
 * A to-do is a to-do (today, or later when it is a future expense and no day). The same item can sit on Expenses too. A claim is a note on the subject, or a new idea when none exists.
 * Past days on a matching daily habit are checked, with the message on the square's change log.
 * A countdown is a kept moment. A pull is a follow-through feeling. Intake is an Intake point
 * whose note says who made it, that BIM chat logged it, the quote, and, when the line said
 * nothing else was consumed, an `exclusive-intake:` line a later gap pass can trust.
 * A Screen Time span is offered, not painted.
 */

import { formatLocalDateKey } from "@/lib/date-utils"
import { withItemWriteSource } from "@/lib/item-write-source"
import { formatMoment, type Fact } from "@/lib/ingest/bim-facts"
import { applyIntake } from "@/lib/ingest/apply-discrete-event"
import { applyTodoLater, applyTodoToday } from "@/lib/ingest/apply-todos"
import { applyTodoAmend } from "@/lib/ingest/todo-amend"
import { resolveName } from "@/lib/ingest/name-resolve"
import { addLocalDays } from "@/lib/ingest/times"
import { useFollowStore } from "@/lib/follow-through/store"
import { hashId, type Scale } from "@/lib/follow-through/types"
import { dayKey } from "@/lib/follow-through/read"
import { useHabitsStore } from "@/lib/habits-store"
import { createListItem, itemTitleOrUntitled } from "@/lib/item-utils"
import { matchTask } from "@/lib/dump-bimby/match"
import { personNamed, personRecords } from "@/lib/people-i-know"
import { appActivities } from "@/lib/close-names"
import { DECLARED_APPS } from "@/lib/bim-flow/screen-presence"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { TaskType, type ItemNoteEntry, type Task, type WeeklyTask } from "@/lib/types"
import type { YieldRead } from "./read"
import { clockLabel, proposeOpenSpan, type AppRule } from "./span"

export interface YieldChoice {
  label: string
  text: string
}

export interface YieldApplied {
  reply: string
  choices?: YieldChoice[]
}

const rules = (): AppRule[] => [
  ...appActivities().map((r) => ({ needle: r.needle, activity: r.activity })),
  ...DECLARED_APPS.map((r) => ({ needle: r.app, activity: r.activity })),
]

function noteEntry(text: string, now: Date): ItemNoteEntry {
  return {
    id: `yield-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    date: formatLocalDateKey(now),
    time: `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`,
    text,
  }
}

function addNote(task: Task, text: string, now: Date): boolean {
  if ((task.noteLog ?? []).some((n) => n.text === text)) return false
  useTaskStore.getState().updateTask({ ...task, noteLog: [...(task.noteLog ?? []), noteEntry(text, now)] })
  return true
}

function personSpoken(name: string): Task | undefined {
  const exact = personNamed(name)
  if (exact) return exact
  const key = name.trim().toLowerCase()
  if (!key) return undefined
  const { tasks, lists } = useTaskStore.getState()
  const hits = personRecords(tasks, lists).filter((t) => {
    const title = (t.title || "").trim().toLowerCase()
    return title === key || title.split(/\s+/)[0] === key
  })
  return hits.length === 1 ? hits[0] : undefined
}

function ideasListId(): string | undefined {
  return useTaskStore.getState().lists.find((l) => /^ideas?$/i.test(l.name.trim()))?.id
}

function subjectTask(name: string): Task | undefined {
  const key = name.trim().toLowerCase()
  return useTaskStore.getState().tasks.find((t) => (t.title || "").trim().toLowerCase() === key)
}

function markHabit(habit: WeeklyTask, date: Date, note: string) {
  const store = useHabitsStore.getState()
  if (habit.type === TaskType.BOOLEAN) store.updateCompletion(habit.id, date, { completed: true }, "llm-suggestion", note)
  else if (habit.type === TaskType.TEXT) store.updateCompletion(habit.id, date, { text: "done", completed: true }, "llm-suggestion", note)
  else store.updateCompletion(habit.id, date, { value: habit.goal || 1, goal: habit.goal || 0, completed: true }, "llm-suggestion", note)
}

function screenPings(now: Date) {
  const date = formatLocalDateKey(now)
  const { entries, scopes } = useTimeTrackingStore.getState()
  const pen = (scopeId: string, penId: string) => scopes.find((s) => s.id === scopeId)?.pens.find((p) => p.id === penId)?.name ?? ""
  return entries
    .filter((e) => (e.scopeId === "screentime" || e.scopeId === "iphone-screentime") && e.date === date && e.endMin > e.startMin)
    .map((e) => ({ pen: pen(e.scopeId, e.penId), startMin: e.startMin, endMin: e.endMin }))
    .filter((p) => p.pen)
}

function intakePayload(y: YieldRead, now: Date): string {
  const meal = y.intake!
  const lines = [meal.detail ? `${meal.title} (${meal.detail})` : meal.title]
  const made = meal.madeBy ? `Made by ${meal.madeBy}. ` : ""
  lines.push(`${made}Autologged from BIM chat.`)
  lines.push(`Quote: "${y.quote}"`)
  if (meal.exclusive) {
    const hm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`
    lines.push(`exclusive-intake: nothing else eaten or drunk on ${formatLocalDateKey(now)} before ${hm}.`)
  }
  if (y.sentiment) lines.push(`Feeling toward ${y.sentiment.person}: warm ("${y.sentiment.words}").`)
  return `${lines[0]} unknown\n${lines.slice(1).join("\n")}`
}

/** File the yield. `keep` stores a countdown on BIM's fact list. */
export function applyYield(y: YieldRead, now: Date, keep: (draft: Omit<Fact, "id" | "toldAt">) => void): YieldApplied {
  return withItemWriteSource({ surface: "bim", name: "Yield BIMBY" }, () => applyYieldBody(y, now, keep))
}

function applyYieldBody(y: YieldRead, now: Date, keep: (draft: Omit<Fact, "id" | "toldAt">) => void): YieldApplied {
  const lines: string[] = []
  const choices: YieldChoice[] = []
  const day = dayKey(now)
  const at = now.toISOString()

  if (y.todo) {
    const later = y.todoWhen === "later"
    const extra = { ...(y.price ? { price: y.price } : {}), ...(y.listName ? { listSaid: y.listName } : {}) }
    const open = useTaskStore
      .getState()
      .tasks.filter((t) => !t.completed && t.type !== "person" && t.type !== "log" && !!itemTitleOrUntitled(t, "").trim())
    const hit = matchTask(y.todo, open.map((t) => ({ id: t.id, name: itemTitleOrUntitled(t) })))
    const old = hit ? open.find((t) => t.id === hit.id) : undefined
    if (old && (later || extra.price || extra.listSaid)) {
      const amended = applyTodoAmend(
        { ...old, title: y.todo, description: y.todo },
        { ...(later ? { later: true } : {}), ...extra },
        y.quote,
        now,
      )
      lines.push(...amended.lines.filter((l) => !/^Noted on/.test(l)))
    } else {
      const filed = later ? applyTodoLater(y.todo, now) : applyTodoToday(y.todo, now)
      if (filed.reply) lines.push(filed.reply)
      const id = filed.status === "ok" ? filed.itemIds?.[0] : undefined
      const made = id ? useTaskStore.getState().tasks.find((t) => t.id === id) : undefined
      if (made && (extra.price || extra.listSaid)) {
        const patched = applyTodoAmend(made, extra, y.quote, now)
        lines.push(...patched.lines.filter((l) => !/^Noted on/.test(l)))
      }
    }
  }
  if (y.imminent) {
    const intentionId = hashId("i", day, y.imminent, y.quote)
    useFollowStore.getState().take({
      intentions: [
        {
          id: intentionId,
          at,
          day,
          said: y.quote,
          source: "chat",
          steps: [
            {
              id: hashId("s", intentionId, y.imminent),
              intentionId,
              order: 0,
              what: y.imminent,
              hedge: "must",
              verdict: "open",
              standing: "proposed",
              repeats: [],
              asked: [],
            },
          ],
        },
      ],
      actions: [],
      feelings: [],
    })
    lines.push(`Imminent: ${y.imminent}.`)
  }
  if (y.subject) {
    const text = `Idea from BIM chat: "${y.subject.quote}"`
    const existing = subjectTask(y.subject.name)
    if (existing) {
      addNote(existing, text, now)
      lines.push(`Idea on ${existing.title || y.subject.name}: "${y.subject.quote}"`)
    } else {
      const listId = ideasListId()
      const item = { ...createListItem(sentenceName(y.subject.name), listId ? [listId] : []), noteLog: [noteEntry(text, now)] }
      useTaskStore.getState().addTask(item)
      lines.push(`Idea on ${item.title}: "${y.subject.quote}"`)
    }
  }
  if (y.habit) {
    const habits = useHabitsStore.getState().tasks.filter((t) => !t.frequency || t.frequency === "daily")
    const found = resolveName(y.habit.query, habits.map((h) => ({ id: h.id, name: h.name })))
    if (found.status === "match") {
      const habit = habits.find((h) => h.id === found.candidate.id)!
      const floor = y.habit.atLeast ? `at least ${y.habit.days}` : String(y.habit.days)
      const note = `Autochecked from BIM chat: the message said this was already done on other recent days (${floor}). Message: "${y.quote}"`
      const days: string[] = []
      for (let i = 1; i <= y.habit.days; i++) {
        const date = addLocalDays(now, -i)
        markHabit(habit, date, note)
        days.push(i === 1 ? "yesterday" : i === 2 ? "the day before" : formatLocalDateKey(date))
      }
      lines.push(`${habit.name}: checked ${days.join(" and ")}. The square's history keeps the message.`)
    } else if (found.status === "ambiguous") {
      lines.push(`More than one daily habit matches “${y.habit.query}”, so none was checked.`)
    } else {
      lines.push(`No daily habit matches “${y.habit.query}”, so nothing was checked.`)
    }
  }
  if (y.instant) {
    keep(y.instant.draft)
    const when = y.instant.draft.at != null ? formatMoment(y.instant.draft.at, now) : ""
    lines.push(`${y.instant.draft.label}${y.instant.approx ? " (about)" : ""}: ${when}.`)
  }
  if (y.waiting) lines.push(`Waiting on ${y.waiting.gate} before ${y.waiting.thenWhat}.`)
  if (y.expectedBy) {
    const who = personSpoken(y.expectedBy.person)
    const text = `Expects work on ${y.expectedBy.what}. From BIM chat: "${y.quote}"`
    if (who) addNote(who, text, now)
    lines.push(
      who
        ? `${who.title || y.expectedBy.person} expects work on ${y.expectedBy.what}. Noted on ${who.title || y.expectedBy.person}.`
        : `${y.expectedBy.person} expects work on ${y.expectedBy.what}. No person by that name, so it stayed in this reply.`,
    )
  }
  if (y.motivation) {
    useFollowStore.getState().take({
      intentions: [],
      actions: [],
      feelings: [
        {
          id: hashId("f", day, y.motivation.about),
          at,
          day,
          phase: "before",
          aboutWords: y.motivation.about,
          excitement: y.motivation.level as Scale,
          words: y.motivation.words,
          by: "said",
          standing: "proposed",
        },
      ],
    })
    const about = y.motivation.about.replace(/^working on\b/i, "work on")
    lines.push(`Motivation to ${about}: ${y.motivation.level === 4 ? "very high" : "high"}.`)
  }
  if (y.nowDoing) {
    useFollowStore.getState().take({
      intentions: [],
      actions: [
        {
          id: hashId("a", day, y.nowDoing),
          day,
          at,
          what: y.nowDoing,
          kind: "activity",
          said: y.quote,
          source: "chat",
          asked: [],
        },
      ],
      feelings: [],
    })
    lines.push(`Now: ${y.nowDoing}.`)
    const span = proposeOpenSpan(y.nowDoing, now.getHours() * 60 + now.getMinutes(), screenPings(now), rules())
    if (span) {
      const start = clockLabel(span.startMin)
      const end = clockLabel(span.endMin)
      const mins = span.endMin - span.startMin
      const len = mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h${mins % 60 ? ` ${mins % 60} min` : ""}`
      lines.push(`Screen Time: ${span.why}, ${start}–${end} (${len}). Add that block?`)
      choices.push({
        label: `add ${span.work} ${start}–${end}`,
        text: `log: ${span.work} ${start} - ${end} est\nScreen Time: ${span.why}. Proposed from BIM chat because the message said this work is happening now. Quote: "${y.quote}"`,
      })
    } else {
      lines.push(`No Screen Time pen names ${y.nowDoing.replace(/^(?:working|work)\s+on\s+/i, "")}, so I did not guess how long.`)
    }
  }
  if (y.intake) {
    const filed = applyIntake(intakePayload(y, now), now, y.intake.cls, "bim")
    if (filed.reply) lines.push(filed.reply.replace(/^Intake: /, "Logged: "))
    if (y.intake.exclusive) lines.push("Nothing else eaten or drunk today before this message. That is on the intake note.")
    if (y.intake.madeBy) lines.push(`Made by ${y.intake.madeBy}.`)
  }
  if (y.sentiment) {
    const who = personSpoken(y.sentiment.person)
    const text = `Warmth, from BIM chat ("${y.sentiment.words}"). Quote: "${y.quote}"`
    if (who && addNote(who, text, now)) lines.push(`Warmth toward ${who.title || y.sentiment.person}, noted on ${who.title || y.sentiment.person}.`)
    else if (!who) lines.push(`Warmth toward ${y.sentiment.person} is on the intake note. No person by that name.`)
  }

  return { reply: lines.join("\n"), ...(choices.length ? { choices } : {}) }
}

function sentenceName(name: string): string {
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : name
}
