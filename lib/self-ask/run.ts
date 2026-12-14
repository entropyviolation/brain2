/**
 * lib/self-ask/run.ts — The Self-ask BIMBY's lane body: read the stores, answer in code
 *
 * BIM chat's `self-ask` lane calls `trySelfAsk`. Read only, except one thing: a "when" question with nothing found
 * leaves BIM's ask-back open (`plan` kind), so the next line is filed as a Plan event through the tell lane.
 */
"use client"

import { isClearedFromWork } from "@/lib/completion-status"
import { toLocalCalendarDate } from "@/lib/date-utils"
import { useEventStore } from "@/lib/event-store"
import { answerFlightQuestion } from "@/lib/flight-bimby/ask"
import { withHolidays } from "@/lib/holidays"
import { openTodoToday } from "@/lib/ingest/apply-todos"
import { useBimFactsStore } from "@/lib/ingest/bim-chat-asks"
import { mem } from "@/lib/ingest/bim-chat-memory"
import { answerFact, matchFact, pruneFacts } from "@/lib/ingest/bim-facts"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import { useTaskStore } from "@/lib/task-store"
import { taskIsPrioritized, taskIsRequired, todoPeriodKey } from "@/lib/todo-commitment"
import type { Task } from "@/lib/types"
import { matchWhen, rankImportant, rankPuttingOff, type AskTask, type Dated } from "./answer"
import { readSelfAsk } from "./read"

export interface SelfAskReply {
  text: string
  route: string
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
const DAY_MS = 86_400_000

/** Open To Dos worth weighing: today's list, anything with a deadline in two weeks or past, and anything marked. */
export function askTasks(now: Date, tasks: Task[] = useTaskStore.getState().tasks): AskTask[] {
  const key = todoPeriodKey("day", now)
  const onToday = new Set(openTodoToday(now).map((t) => t.id))
  const soon = now.getTime() + 14 * DAY_MS
  const out: AskTask[] = []
  for (const task of tasks) {
    if (task.completed || task.hiddenFromTodo || isClearedFromWork(task) || task.parentTaskId) continue
    const required = taskIsRequired(task, "day", key)
    const prioritized = taskIsPrioritized(task, "day", key, undefined, now)
    const due = task.deadline ? new Date(task.deadline).getTime() : NaN
    const pushed = !!(task.daysPushed || task.weeksPushed || task.monthsPushed)
    if (!onToday.has(task.id) && !required && !prioritized && !(due <= soon) && !pushed) continue
    out.push({ task, title: itemTitleOrUntitled(task), onToday: onToday.has(task.id), required, prioritized })
  }
  return out
}

function answerImportant(now: Date, period: "today" | "any"): SelfAskReply {
  const pool = askTasks(now).filter((t) => period === "any" || t.onToday || t.required)
  const ranked = rankImportant(pool, now)
  if (!ranked.length) return { text: "Nothing open on To Do, and no deadline in the next two weeks.", route: "SELF-ASK · important · code" }
  const lines = ranked.map((r, i) => `${i + 1}. ${r.title}${r.why.length ? ` (${r.why.join(", ")})` : ""}`)
  return {
    text: `Most important first, by your marks, deadlines, urgency and importance:\n${lines.join("\n")}`,
    route: `SELF-ASK · important · ${ranked.length} of ${pool.length} · code`,
  }
}

function answerPuttingOff(now: Date): SelfAskReply {
  const list = rankPuttingOff(askTasks(now), now)
  if (!list.length) return { text: "Nothing on To Do has been pushed, carried a week, or gone past its deadline.", route: "SELF-ASK · putting off · code" }
  const lines = list.map((p) => `• ${p.title}: ${p.why.join(", ")}`)
  return { text: `What keeps getting pushed, most first:\n${lines.join("\n")}`, route: `SELF-ASK · putting off · ${list.length} · code` }
}

/** Calendar events and dated To Dos from today on, as `Dated` rows. */
export function datedThings(now: Date): Dated[] {
  const today = iso(now)
  const out: Dated[] = []
  for (const e of withHolidays(useEventStore.getState().events, now)) {
    const date = iso(toLocalCalendarDate(e.date))
    if (date >= today) out.push({ title: e.title, date, ...(e.isAllDay || !e.startTime || e.startTime === "00:00" ? {} : { start: e.startTime }), from: "calendar", ...(e.location ? { where: e.location } : {}) })
  }
  for (const t of useTaskStore.getState().tasks) {
    if (t.completed || isClearedFromWork(t)) continue
    const when = t.scheduledDate ?? t.deadline
    if (!when) continue
    const date = iso(toLocalCalendarDate(when))
    if (date >= today) out.push({ title: itemTitleOrUntitled(t), date, from: "to do" })
  }
  return out
}

function dayLabel(date: string, now: Date): string {
  const d = new Date(`${date}T12:00:00`)
  const left = Math.round((d.getTime() - new Date(iso(now) + "T12:00:00").getTime()) / DAY_MS)
  const name = d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })
  return left === 0 ? `today, ${name}` : left === 1 ? `tomorrow, ${name}` : `${name} (in ${left} days)`
}

function answerWhen(text: string, verb: string, rest: string, now: Date): SelfAskReply {
  const found = matchWhen(`${verb} ${rest}`, datedThings(now), now).slice(0, 3)
  if (found.length) {
    const [first, ...more] = found
    const lines = [`${first!.title}: ${dayLabel(first!.date, now)}${first!.start ? ` at ${first!.start}` : ""} (from ${first!.from}).`]
    for (const m of more) lines.push(`Also: ${m.title}, ${dayLabel(m.date, now)} (from ${m.from}).`)
    return { text: lines.join("\n"), route: `SELF-ASK · when · ${found.length} found · code` }
  }
  // A kept fact ("going home for christmas: the 20th") answers next.
  const fact = matchFact(pruneFacts(useBimFactsStore.getState().facts, now), text)
  if (fact && !fact.about) {
    const a = answerFact(fact, now)
    if (a.state !== "unknown") return { text: a.text, route: "SELF-ASK · when · fact · code" }
  }
  const phrase = `${verb} ${rest}`.trim()
  mem.ask = { kind: "plan", question: `When are you ${phrase}?`, phrase }
  return {
    text: `I found nothing about ${phrase} on your calendar, To Do, or in what you told me. When are you ${phrase}? Say a day ("the 20th", "Dec 21") and I will put it on the calendar.`,
    route: "SELF-ASK · when · none · asked · code",
  }
}

/** The lane body. Null leaves the line to the next lane. */
export function trySelfAsk(text: string, now: Date): SelfAskReply | null {
  const ask = readSelfAsk(text)
  if (!ask) return null
  if (ask.kind === "important") return answerImportant(now, ask.period)
  if (ask.kind === "putting-off") return answerPuttingOff(now)
  // A question the Flight items answer stays with the `flight-ask` lane, which has the times and gates.
  if (answerFlightQuestion(text, now, useTaskStore.getState().tasks)) return null
  return answerWhen(text, ask.verb, ask.rest, now)
}
