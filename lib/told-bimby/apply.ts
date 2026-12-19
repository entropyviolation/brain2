/**
 * lib/told-bimby/apply.ts — Write one read "told" line through the app's own doors
 *
 * The three readers live in `read.ts` (pure). Here each read becomes one write, each as one undo
 * step (`runAsAction`), so BIM's `undo` reverses the whole thing at once:
 *
 * - A past-day story becomes one Report card (`useReportStore`): a `day-note` on the day its records
 *   name, a `person-note` per person named, and a `reminder` per lesson. Nothing is written until the
 *   card is accepted, and each effect goes through the Report BIMBY's own appliers.
 * - "launch A, B and C before New York" sets each matching operation's `deadline` and
 *   `attributes[OPERATION_ATTR.targetDate]` to the trip's departure day, as one undo step.
 * - "mostly working on X" paints a work block on that operation from the last known start until now
 *   (`logOperationWork`, one undo step).
 */
"use client"

import { runAsAction } from "@/lib/action-history"
import { withItemWriteSource } from "@/lib/item-write-source"
import { allBimLines } from "@/lib/ingest/bim-chat-convos"
import { OPERATION_ATTR, getOperationCategories } from "@/lib/operation-types"
import { isArchivedOperation, isOperation } from "@/lib/operations"
import { itemTitle } from "@/lib/item-utils"
import { FLIGHT_TYPE_ID } from "@/lib/flight-types"
import { draftFromItem, flightTitle } from "@/lib/flight-bimby/file"
import { useWorkSessionStore } from "@/lib/work-session-store"
import { logOperationWork } from "@/lib/operation-work-session"
import { startFromChat } from "@/lib/operation-bimby/work-now"
import { coreName, opForThing } from "@/lib/head-list-bimby/read"
import { matchWhen, type Dated } from "@/lib/self-ask/answer"
import { fmtClock } from "@/lib/report-bimby/time"
import type { Effect, EffectField, ReportPlan } from "@/lib/report-bimby/types"
import { useTaskStore } from "@/lib/task-store"
import type { Task, TimeLogEntry } from "@/lib/types"
import { findStoryDay, type LaunchRead, type StoryDay, type StoryRead, type StoryRecord, type WorkRead } from "./read"

/** A reply this BIMBY gives: the chat text, a route, and any card or undo it attached. */
export interface ToldReply {
  text: string
  route: string
  undoLabel?: string
  reportId?: string
  choices?: { label: string; text: string }[]
  evidence?: string[]
}

const SOURCE = { surface: "bim", name: "Told BIMBY" } as const
const say = (text: string, route: string, extra: Partial<ToldReply> = {}): ToldReply => ({ text, route: `TOLD · ${route} · code`, ...extra })
const pad = (n: number) => String(n).padStart(2, "0")
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const nice = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })

const tasks = (): Task[] => useTaskStore.getState().tasks
const byId = (id: string): Task | null => tasks().find((t) => t.id === id) ?? null
const liveOps = (): Task[] => tasks().filter((t) => isOperation(t) && !t.completed && !isArchivedOperation(t))
const write = <T>(label: string, fn: () => T): T => withItemWriteSource(SOURCE, () => runAsAction(label, fn))

/** A trip operation's day (`OPERATION_ATTR.targetDate`), as `YYYY-MM-DD`, or none. */
function targetDateOf(t: Task): string | undefined {
  const a = t.attributes?.[OPERATION_ATTR.targetDate]
  return typeof a === "string" && /^\d{4}-\d{2}-\d{2}/.test(a) ? a.slice(0, 10) : undefined
}

// ── records: flights and trip operations, as a story or a launch can land on ─

/**
 * The records a past-day story or a launch deadline can land on: Flight items (their destination city,
 * from the airport table) and trip operations (their name and target day). Pure over the tasks given,
 * so tests pass rows straight in.
 */
export function storyRecords(all: readonly Task[]): StoryRecord[] {
  const out: StoryRecord[] = []
  for (const t of all) {
    if (t.completed) continue
    if (t.type === FLIGHT_TYPE_ID) {
      const d = draftFromItem(t)
      if (!d.departDate) continue
      out.push({ title: flightTitle(d), date: d.departDate, where: d.toCity ?? "" })
    } else if (isOperation(t) && !isArchivedOperation(t) && getOperationCategories(t).includes("trip")) {
      const date = targetDateOf(t)
      if (!date) continue
      out.push({ title: itemTitle(t), date, where: itemTitle(t) })
    }
  }
  return out
}

/** The upcoming flight or trip departure a launch's place names, or null when none matches. */
export function tripDeparture(place: string, now: Date): Dated | null {
  const rows: Dated[] = []
  for (const t of tasks()) {
    if (t.completed) continue
    if (t.type === FLIGHT_TYPE_ID) {
      const d = draftFromItem(t)
      if (!d.departDate) continue
      rows.push({ title: `Flight ${flightTitle(d)}`, date: d.departDate, where: d.toCity ?? "", from: "calendar" })
    } else if (isOperation(t) && !isArchivedOperation(t) && getOperationCategories(t).includes("trip")) {
      const date = targetDateOf(t)
      if (!date) continue
      rows.push({ title: itemTitle(t), date, where: itemTitle(t), from: "to do" })
    }
  }
  return matchWhen(`going ${place}`, rows, now)[0] ?? null
}

// ── launch-before-trip ─────────────────────────────────────────────────────

/** "launch A, B and C before New York": the trip's departure day becomes each operation's launch deadline. */
export function applyLaunch(launch: LaunchRead, day: Dated, now: Date): ToldReply {
  const label = `BIM: launch before ${launch.place}`
  const [y, m, d] = day.date.split("-").map(Number)
  const due = new Date(y!, m! - 1, d!, 0, 0, 0)
  const ops = liveOps()
  const set: string[] = []
  const missing: string[] = []
  write(label, () => {
    for (const item of launch.items) {
      const op = opForThing(item, ops, itemTitle)
      if (!op) {
        missing.push(coreName(item))
        continue
      }
      const cur = byId(op.id)
      if (!cur) continue
      useTaskStore.getState().updateTask({ ...cur, deadline: due, attributes: { ...(cur.attributes ?? {}), [OPERATION_ATTR.targetDate]: day.date } })
      set.push(itemTitle(op))
    }
  })
  const lines = [
    `${day.title}: ${nice(day.date)}${day.start ? ` at ${day.start}` : ""} (your ${day.from}).`,
    `Launch deadline set to ${nice(day.date)}:`,
    ...set.map((s) => `• ${s}`),
  ]
  if (missing.length) lines.push("", `No operation named ${missing.join(", ")}.`)
  lines.push("Undo takes it back.")
  return say(lines.join("\n"), `launch · ${set.length} dated${missing.length ? ` · ${missing.length} unmatched` : ""}`, {
    undoLabel: label,
    evidence: [`Trip: ${day.title} on ${day.date} (${day.from})`, ...set.map((s) => `Operation: ${s} → ${day.date}`), ...missing.map((s) => `No operation: ${s}`)],
  })
}

// ── mostly-working-on ──────────────────────────────────────────────────────

/** The end of the last logged sitting on an operation, or null. */
function timeLogEnd(log: TimeLogEntry | undefined): Date | null {
  if (!log) return null
  const t = log.endTime ?? log.startTime
  if (!t) return null
  const [h, m] = t.split(":").map(Number)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null
  return new Date(`${log.date}T${pad(h)}:${pad(m)}:00`)
}

/** Earlier BIM chat lines, or none when the chat store is not made (a test, or a non-chat caller). */
function chatLines(): { who: "you" | "bim"; text: string; at: string }[] {
  try {
    return allBimLines()
  } catch {
    return []
  }
}

/** Where this stretch of work began: earlier BIM chat, then the end of the last sitting. */
function workStartFor(op: Task, now: Date): Date | null {
  const chat = startFromChat(chatLines(), { names: [itemTitle(op)], todos: [] }, now)
  if (chat) return chat.at
  const end = timeLogEnd((op.timeLogs ?? [])[(op.timeLogs?.length ?? 1) - 1])
  if (end && end.getTime() < now.getTime()) return end
  return null
}

/** "mostly working on X this whole time": a work block from the last known start until now, unless covered. */
export function applyWork(work: WorkRead, now: Date): ToldReply | null {
  const op = opForThing(work.op, liveOps(), itemTitle)
  if (!op) return null
  // A live sitting on this operation already covers now.
  if (useWorkSessionStore.getState().session?.operationId === op.id) {
    return say(`You are already clocked on ${itemTitle(op)}; the live sitting covers now.`, "work · already clocked")
  }
  const start = workStartFor(op, now)
  if (!start || start.getTime() >= now.getTime()) return null
  const minutes = logOperationWork(op.id, start, now)
  if (minutes <= 0) return null
  const asides = work.asides.length ? ` The short asides (${work.asides.join(", ")}) stay with the words, not the clock.` : ""
  return say(`Logged ${minutes}m on ${itemTitle(op)} from ${fmtClock(start.getTime())}.${asides} Undo takes it back.`, `work · ${minutes}m · ${itemTitle(op)}`, {
    undoLabel: "log work",
    evidence: [`Work block: ${itemTitle(op)} ${iso(start)} ${fmtClock(start.getTime())} → now (${minutes}m)`],
  })
}

// ── the past-day story card ────────────────────────────────────────────────

let seq = 0
const eid = (kind: string, now: Date) => `${kind}-${now.getTime().toString(36)}-${++seq}`
const field = (key: string, label: string, type: EffectField["type"], value: string, options?: string[]): EffectField => ({ key, label, type, value, ...(options ? { options } : {}) })

/** The note kept on each person named: the story's own words, cut to a card-sized line. */
function noteText(story: StoryRead): string {
  const t = story.text.replace(/\s+/g, " ").trim()
  return t.length > 240 ? `${t.slice(0, 239)}…` : t
}

/** The card a story proposes: its day note, a note per person, and a reminder per lesson. */
export function storyPlan(story: StoryRead, day: StoryDay, now: Date): ReportPlan {
  const effects: Effect[] = []
  const trace = [`Read a story about a past day.`, `Matched it to ${day.date} (${day.why}).`]
  effects.push({
    id: eid("day-note", now),
    kind: "day-note",
    title: `Day Log · ${day.date}`,
    reasoning: [`The story is about ${day.date} (${day.why}).`, `Keeping your words on that day's Day Log.`],
    evidence: [story.text],
    fields: [field("date", "Day", "text", day.date), field("text", "Words", "text", story.text)],
    status: "pending",
  })
  for (const name of story.people) {
    trace.push(`Names ${name}; a note goes on their page.`)
    effects.push({
      id: eid("person-note", now),
      kind: "person-note",
      title: `Note on ${name}`,
      reasoning: [`The story names ${name}.`, `Keeping it on their page, dated to the story day.`],
      evidence: [story.text],
      fields: [field("person", "Person", "text", name), field("text", "Note", "text", noteText(story)), field("at", "When", "datetime", `${day.date}T12:00`)],
      status: "pending",
    })
  }
  for (const lesson of story.lessons) {
    trace.push(`States a lesson: "${lesson}"; kept as a reminder.`)
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0)
    effects.push({
      id: eid("reminder", now),
      kind: "reminder",
      title: `Remind · ${lesson}`,
      reasoning: [`The story states a lesson: "${lesson}".`, `Kept as a reminder you can time yourself.`],
      evidence: [],
      fields: [field("text", "Reminder", "text", lesson), field("when", "When", "datetime", `${iso(tomorrow)}T09:00`)],
      status: "pending",
    })
  }
  return { id: `told-${now.getTime().toString(36)}`, text: story.text, at: now.toISOString(), trace, effects }
}

/** The day a story is about, from its records (the pure match is `findStoryDay` in `read.ts`). */
export function storyDay(story: StoryRead, now: Date): StoryDay | null {
  return findStoryDay(story, storyRecords(tasks()), now)
}
