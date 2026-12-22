/**
 * lib/ingest/apply-tell.ts — File a fact BIM was told, answer a question, or ask one back
 *
 * `parseTell` (`bim-tell.ts`) names the shape. This turns it into writes on the
 * stores the app already uses, or into one question when the vault lacks what the
 * line needs. A question that cannot be answered leaves a `TellPending`; the next
 * line answers it, and that answer is filed AND the original command runs.
 * A line whose subject the vault does not know returns null, so it falls through
 * to the normal ladder (`log:`) instead of being swallowed.
 *   last-seen   → `personProfile.interactions` row with `saw: true` (Last seen)
 *   overdue     → urgency/importance up, scheduled today, a dated note on the task
 *   event       → a Plan event (all-day unless a clock was given)
 *   countdown   → a Countdown mark (`home-days-until-store`), linked to the event
 * BIM Chat only (`bim-chat.ts`); Telegram is untouched.
 */
import { createScheduledTodoTask } from "@/components/Home/ToDo/todo-utils"
import { runAsAction } from "@/lib/action-history"
import { calendarDayDiff } from "@/lib/countdown"
import { parseLocalDate, taskScheduledOnDay, toLocalCalendarDate } from "@/lib/date-utils"
import { useEventStore } from "@/lib/event-store"
import { useHomeDaysUntilStore } from "@/lib/home-days-until-store"
import { itemTitle } from "@/lib/item-utils"
import { withDefaultItemWriteSource } from "@/lib/item-write-source"
import { isSecret } from "@/lib/secrets"
import { secretsShown } from "@/lib/secrets-store"
import { COMPANY_SCOPE_ID, personTimePenIds } from "@/lib/people-i-know"
import { lastSawSentence, lastTogetherDate } from "@/lib/person-profile"
import { personMinuteMasks } from "@/lib/person-time"
import { useTaskStore } from "@/lib/task-store"
import { useBudgetStore } from "@/lib/budget-store"
import { isOpen } from "@/lib/completion-status"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import type { ItemNoteEntry, Task } from "@/lib/types"
import {
  findDay,
  isDecline,
  isoOf,
  parseDayAnswer,
  titleFromPhrase,
  type Tell,
} from "./bim-tell"
import { hasUnmatchedContent, normalizeName, resolveName, scoreName } from "./name-resolve"

/** G1c: writes from this door name it; a caller's own source still wins. */
const ITEM_WRITE_SOURCE = { surface: "bim", name: "tell filing" } as const

export type TellOption = { id: string; label: string }

/** What BIM is waiting to hear. Lives in memory in `bim-chat.ts`. */
export type TellPending =
  | { kind: "date"; tell: Tell; personId?: string }
  | { kind: "which"; tell: Tell; what: "person" | "task"; options: TellOption[] }

export type TellReply = {
  text: string
  status: "ok" | "needs_clarify"
  pending?: TellPending
  summary: string
}

const EVENT_COLOR = "#6366f1"

function say(text: string, summary: string): TellReply {
  return { text, status: "ok", summary }
}

function ask(text: string, pending: TellPending, summary = "Asked a question"): TellReply {
  return { text, status: "needs_clarify", pending, summary }
}

function rowId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

function sentenceCase(text: string): string {
  return text ? text[0]!.toUpperCase() + text.slice(1) : text
}

/** "July 5", or "July 5, 2025" when the year is not this one. */
function dayLabel(iso: string, now: Date): string {
  const d = parseLocalDate(iso)
  if (!d) return iso
  return d.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  })
}

function relative(iso: string, now: Date): string {
  const d = parseLocalDate(iso)
  if (!d) return ""
  const days = calendarDayDiff(now, d)
  if (days === 0) return "today"
  if (days === 1) return "tomorrow"
  if (days === -1) return "yesterday"
  if (days > 0) return `${days} days away`
  return lastSawSentence(iso, isoOf(now)).replace(/\.$/, "")
}

// ---------------------------------------------------------------- people

type Found<T> = { status: "one"; item: T } | { status: "many"; items: T[] } | { status: "none" }

function peopleTasks(): Task[] {
  return useTaskStore.getState().tasks.filter((t) => t.type === "person" && itemTitle(t))
}

function findPerson(query: string, pickId?: string): Found<Task> {
  const people = peopleTasks()
  if (pickId) {
    const hit = people.find((p) => p.id === pickId)
    if (hit) return { status: "one", item: hit }
  }
  // Rank per person on their best name. Two people who tie on a shared nickname ask "which".
  const ranked = people
    .map((p) => {
      const prof = p.personProfile
      const score = Math.max(
        ...[itemTitle(p), prof?.fullName ?? "", ...(prof?.nicknames ?? [])]
          .filter(Boolean)
          .map((name) => (hasUnmatchedContent(query, name) && scoreName(query, name) < 1 ? 0 : scoreName(query, name))),
      )
      return { p, score }
    })
    .filter((r) => r.score >= 0.55)
    .sort((a, b) => b.score - a.score)
  if (ranked.length === 0) return { status: "none" }
  const close = ranked.filter((r) => ranked[0]!.score - r.score < 0.12).map((r) => r.p)
  return close.length === 1 ? { status: "one", item: close[0]! } : { status: "many", items: close }
}

function lastSeenOf(person: Task): string | null {
  const { entries, scopes } = useTimeTrackingStore.getState()
  const company = entries.filter((e) => e.scopeId === COMPANY_SCOPE_ID)
  const stored = lastTogetherDate(person.personProfile, person.personPipelines, company)
  const tracked = [...personMinuteMasks(entries, scopes, personTimePenIds(person)).keys()].sort().at(-1) ?? null
  return [stored, tracked].filter(Boolean).sort().at(-1) ?? null
}

/** Names a person goes by, lowercased: title, full name, nicknames, and the first word of each (3+ letters). */
function namesOf(person: Task): string[] {
  const prof = person.personProfile
  const full = [itemTitle(person), prof?.fullName ?? "", ...(prof?.nicknames ?? [])].map((n) => n.trim()).filter(Boolean)
  const first = full.map((n) => n.split(/\s+/)[0]!).filter((n) => n.length >= 3)
  return [...new Set([...full, ...first].map((n) => normalizeName(n)).filter(Boolean))]
}

const saysName = (text: string, names: readonly string[]) => {
  const t = ` ${normalizeName(text)} `
  return names.some((n) => t.includes(` ${n} `))
}

/**
 * "…and is there anything I owe them?" (2026-12-14 loop). Read in code: money you owe them (Budget's debts) and
 * open to-dos that name them, by full or first name. Says so plainly when there is none. Reads only.
 */
export function owedLine(person: Task, name: string): string {
  const names = namesOf(person)
  const debts = useBudgetStore.getState().debts.filter((d) => d.direction === "owe" && saysName(d.who, names))
  const todos = useTaskStore
    .getState()
    .tasks.filter((t) => t.type !== "person" && isOpen(t) && saysName(itemTitle(t), names))
    .slice(0, 10)
  if (!debts.length && !todos.length) return `Nothing says you owe ${name} anything: no debt in Budget and no open to-do names them.`
  const parts = [...debts.map((d) => `$${(d.cents / 100).toFixed(2)}${d.note ? ` (${d.note})` : ""}`), ...todos.map((t) => itemTitle(t))]
  return `Open for ${name}: ${parts.join("; ")}.`
}

function whichPrompt(what: string, items: Task[], tell: Tell, kind: "person" | "task"): TellReply {
  const options = items.slice(0, 5).map((t) => ({ id: t.id, label: itemTitle(t) }))
  const lines = options.map((o, i) => `${i + 1}. ${o.label}`).join("\n")
  return ask(`Which ${what}?\n${lines}`, { kind: "which", tell, what: kind, options }, "Asked which")
}

// ---------------------------------------------------------------- events

type PlanEvent = ReturnType<typeof useEventStore.getState>["events"][number]

function futureEvents(now: Date): PlanEvent[] {
  const today = isoOf(now)
  return useEventStore.getState().events.filter((e) => e.title && isoOf(toLocalCalendarDate(e.date)) >= today)
}

function findEvent(phrase: string, now: Date): PlanEvent | null {
  const events = futureEvents(now)
  const res = resolveName(titleFromPhrase(phrase), events.map((e) => ({ id: e.id, name: e.title })))
  if (res.status === "none") return null
  const ids = new Set(res.status === "match" ? [res.candidate.id] : res.candidates.map((c) => c.id))
  return events
    .filter((e) => ids.has(e.id))
    .sort((a, b) => a.date.getTime() - b.date.getTime())[0] ?? null
}

// ---------------------------------------------------------------- log lines

/** Words a question carries that say nothing about its subject. */
const ASK_GLUE = new Set([
  "a", "an", "and", "at", "be", "come", "comes", "do", "does", "for", "get", "gets", "going", "i", "in", "is", "it",
  "its", "me", "my", "next", "of", "on", "the", "to", "will", "your",
])

function askWords(text: string): string[] {
  return normalizeName(text)
    .split(" ")
    .filter((w) => w.length >= 2 && !ASK_GLUE.has(w))
    .map((w) => w.replace(/(?:es|s)$/, "").replace(/(?:ing|ed)$/, ""))
    .filter((w) => w.length >= 2)
}

const LOG_LOOKBACK_DAYS = 120

/**
 * A Tracking log line that answers "when is …": it shares most of the question's
 * words and names a day. "Hit weekly cursor limit, blocked until Dec 6th" answers
 * "When does my cursor limit reset?". The day is read relative to the day it was logged.
 */
function findLoggedDate(phrase: string, now: Date): { iso: string; title: string; loggedOn: string } | null {
  const want = askWords(titleFromPhrase(phrase))
  if (want.length === 0) return null
  const need = want.length === 1 ? 1 : Math.max(2, Math.ceil(want.length / 2))
  const since = isoOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - LOG_LOOKBACK_DAYS))
  const today = isoOf(now)
  let best: { iso: string; title: string; loggedOn: string; hits: number } | null = null
  for (const e of useTimeTrackingStore.getState().entries) {
    if (e.generatedBy?.kind !== "text" || !e.title || e.date < since || e.date > today) continue
    const have = askWords(e.title)
    const hits = want.filter((w) => have.some((h) => h === w || (w.length >= 4 && (h.startsWith(w) || w.startsWith(h))))).length
    if (hits < need) continue
    const logged = parseLocalDate(e.date)
    const day = logged ? findDay(e.title, logged, "future") : null
    if (!day) continue
    if (!best || hits > best.hits || (hits === best.hits && e.date > best.loggedOn)) {
      best = { iso: day.iso, title: e.title, loggedOn: e.date, hits }
    }
  }
  return best ? { iso: best.iso, title: best.title, loggedOn: best.loggedOn } : null
}

// ---------------------------------------------------------------- items with a date

/** "my flight to LAX and what's the confirmation number" → "my flight to LAX": a second question is not the subject. */
function subjectOf(phrase: string): string {
  return phrase.split(/\s+(?:and|&)\s+(?:what|whats|what's|when|where|who|which|how)\b/i)[0]!.trim()
}

/** Words that ask for the item's own details, not only its day. */
const DETAIL_ASK = /\b(?:confirmation|conf|code|number|record\s+locator|locator|booking|reference|ref|seat|gate|terminal|address|where)\b/i

/**
 * A stored item that answers "when is …": its words fit the question and it has a day (`scheduledDate`, the
 * `attachedDate` a capture found, or a deadline). "Flight DEN to LAX Dec 14 7:05am conf QX7R2B" in a Travel list
 * answers "when is my flight to LAX?". Upcoming first, then the latest past one. Done items and people are left out.
 * Why: on 2026-12-03 the touring test got "I don't have a date for your flight" with that item in the vault.
 */
function findItemDate(phrase: string, now: Date): { task: Task; iso: string; time?: string } | null {
  const want = askWords(titleFromPhrase(subjectOf(phrase)))
  if (want.length === 0) return null
  const need = want.length === 1 ? 1 : Math.max(2, Math.ceil(want.length / 2))
  const today = isoOf(now)
  const shown = secretsShown("chat")
  let best: { task: Task; iso: string; time?: string; hits: number; ahead: boolean } | null = null
  for (const t of useTaskStore.getState().tasks) {
    if (t.completed || t.type === "person" || (!shown && isSecret(t))) continue
    const day = parseLocalDate(t.scheduledDate ?? t.attachedDate ?? t.deadline ?? null)
    if (!day) continue
    const have = askWords(`${itemTitle(t)} ${t.notes ?? ""}`)
    const hits = want.filter((w) => have.some((h) => h === w || (w.length >= 4 && (h.startsWith(w) || w.startsWith(h))))).length
    if (hits < need) continue
    const iso = isoOf(day)
    const ahead = iso >= today
    const better =
      !best ||
      hits > best.hits ||
      (hits === best.hits && ahead && !best.ahead) ||
      (hits === best.hits && ahead === best.ahead && (ahead ? iso < best.iso : iso > best.iso))
    if (better) best = { task: t, iso, ...(t.scheduledTime ? { time: t.scheduledTime } : {}), hits, ahead }
  }
  return best ? { task: best.task, iso: best.iso, ...(best.time ? { time: best.time } : {}) } : null
}

/** Names of the lists an item is on, for a reply. */
function listNamesOf(task: Task): string[] {
  const lists = useTaskStore.getState().lists
  return (task.lists ?? []).map((id) => lists.find((l) => l.id === id)?.name).filter((n): n is string => !!n)
}

/**
 * Your own lines in the open chat, oldest first. `bim-chat.ts` binds it (the store lives there). A fact said a
 * minute ago ("blocked until Dec 6th") answers "when does …?" even when no Tracking row holds it on this device:
 * on 2026-12-02 the iPhone asked twice and got "I don't have a date" both times.
 */
let saidInChat: () => { text: string; at: string }[] = () => []
export function setSaidInChat(read: () => { text: string; at: string }[]): void {
  saidInChat = read
}

/** The newest line you said in this chat that shares the question's words and names a day. */
function findSaidDate(phrase: string, now: Date): { iso: string; title: string; loggedOn: string } | null {
  const want = askWords(titleFromPhrase(phrase))
  if (want.length === 0) return null
  const need = want.length === 1 ? 1 : Math.max(2, Math.ceil(want.length / 2))
  const lines = saidInChat()
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const { text, at } = lines[i]!
    if (/\?\s*$/.test(text)) continue
    const said = new Date(at)
    if (Number.isNaN(said.getTime()) || said > now) continue
    const have = askWords(text)
    const hits = want.filter((w) => have.some((h) => h === w || (w.length >= 4 && (h.startsWith(w) || w.startsWith(h))))).length
    if (hits < need) continue
    const day = findDay(text, said, "future")
    if (day) return { iso: day.iso, title: text, loggedOn: isoOf(said) }
  }
  return null
}

/** "my cursor limit reset" → "your cursor limit reset", for a reply. */
function toYou(text: string): string {
  return text.replace(/\bmy\b/gi, "your").replace(/\bi\b/g, "you")
}

function endClock(time: string): string {
  const [h, m] = time.split(":").map(Number)
  return `${String(Math.min(23, (h ?? 0) + 1)).padStart(2, "0")}:${String(m ?? 0).padStart(2, "0")}`
}

/** Add the Plan event, or return the same one when a title and day already exist. */
function planEvent(title: string, iso: string, time: string | undefined): { event: PlanEvent; added: boolean } {
  const day = parseLocalDate(iso)!
  const same = useEventStore
    .getState()
    .events.find((e) => isoOf(toLocalCalendarDate(e.date)) === iso && normalizeName(e.title) === normalizeName(title))
  if (same) return { event: same, added: false }
  const event: PlanEvent = {
    id: rowId("bim-event"),
    title,
    date: toLocalCalendarDate(day),
    startTime: time ?? "00:00",
    endTime: time ? endClock(time) : "23:59",
    type: "event",
    color: EVENT_COLOR,
    isScheduled: true,
    isAllDay: !time,
    location: "",
    description: "Told to BIM.",
  }
  useEventStore.getState().addEvent(event)
  return { event, added: true }
}

function countdownFor(title: string, iso: string, time: string | undefined, eventId: string): { id: string; added: boolean } {
  const store = useHomeDaysUntilStore.getState()
  const same = store.items.find((i) => i.date === iso && normalizeName(i.label) === normalizeName(title))
  if (same) return { id: same.id, added: false }
  const id = store.addCountdown({
    label: title,
    date: iso,
    time: time ?? "",
    format: "days",
    mode: "countdown",
    eventId,
    whenPassed: "stay",
  })
  return { id, added: true }
}

function countdownReply(title: string, iso: string, now: Date, added: boolean, eventAdded: boolean): string {
  const days = parseLocalDate(iso) ? calendarDayDiff(now, parseLocalDate(iso)!) : 0
  const face = days === 0 ? "today" : days === 1 ? "1 day" : `${days} days`
  const lead = added ? "Countdown widget made" : "That countdown is already there"
  return `${lead}: ${title}, ${face} (${dayLabel(iso, now)}).${eventAdded ? ` Added it to Plan on ${dayLabel(iso, now)}.` : ""}`
}

// ---------------------------------------------------------------- what is on a day

/** "Monday, December 7", with the year when it is not this one. */
export function weekdayLabel(iso: string, now: Date): string {
  const d = parseLocalDate(iso)
  if (!d) return iso
  return d.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  })
}

function soon(iso: string, now: Date): string {
  const d = parseLocalDate(iso)
  const days = d ? calendarDayDiff(now, d) : 0
  if (days === 0) return "today"
  if (days === 1) return "tomorrow"
  return days > 0 ? `in ${days} days` : relative(iso, now)
}

const isoDay = (d: Date | string | undefined | null): string | null => {
  const day = d ? parseLocalDate(d) : null
  return day ? isoOf(day) : null
}

/**
 * "What's happening Monday?" read from the stores: Plan events on that day (a span counts), To Dos set on it,
 * and To Dos due before it. Never a model's guess: on 2026-12-05 the model read "Monday" off an older note
 * and named a dinner that was not planned, while the Plan event said an hour earlier was right there.
 */
function dayRundown(iso: string, now: Date): TellReply {
  const events = useEventStore
    .getState()
    .events.filter((e) => {
      const from = isoDay(e.date)
      const to = isoDay(e.endDate) ?? from
      return !!from && !!e.title && from <= iso && iso <= to!
    })
    .sort((a, b) => (a.isAllDay ? "" : a.startTime).localeCompare(b.isAllDay ? "" : b.startTime))
  const day = parseLocalDate(iso)!
  const tasks = openTasks()
  const onDay = tasks.filter((t) => !t.hiddenFromTodo && taskScheduledOnDay(t, day))
  const dueBy = tasks.filter((t) => !onDay.includes(t) && isoDay(t.schedulingConstraints?.mustBeDoneBefore) === iso)
  const head = `${weekdayLabel(iso, now)} (${soon(iso, now)})`
  if (!events.length && !onDay.length && !dueBy.length) return say(`Nothing planned for ${head}.`, `Nothing on ${iso}`)
  const lines: string[] = []
  const said = events.map((e) => `${e.title}${!e.isAllDay && e.startTime ? ` at ${e.startTime}` : ""}`)
  lines.push(said.length ? `${head}: ${said.join("; ")}.` : `${head}: nothing on the Plan.`)
  if (onDay.length) lines.push(`To do that day: ${onDay.map((t) => itemTitle(t)).join("; ")}.`)
  if (dueBy.length) {
    const open = dueBy.map((t) => `${itemTitle(t)}${taskScheduledOnDay(t, now) && !t.hiddenFromTodo ? " (on today's To Do)" : ""}`)
    lines.push(`Before then: ${open.join("; ")}.`)
  }
  return say(lines.join("\n"), `Rundown ${iso}`)
}

// ---------------------------------------------------------------- overdue

function openTasks(): Task[] {
  return useTaskStore
    .getState()
    .tasks.filter((t) => !t.completed && t.type !== "person" && t.type !== "log" && !!itemTitle(t))
}

function overdueNote(severity: "overdue" | "extreme", now: Date): ItemNoteEntry {
  const clock = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`
  return {
    id: rowId("bn"),
    date: isoOf(now),
    time: clock,
    text: severity === "extreme" ? "Extremely overdue. Needs to be done immediately. (Told to BIM.)" : "Overdue. (Told to BIM.)",
  }
}

function applyOverdue(tell: Extract<Tell, { kind: "overdue" }>, now: Date, pickId?: string): TellReply | null {
  const tasks = openTasks()
  let task: Task | undefined = pickId ? tasks.find((t) => t.id === pickId) : undefined
  // A person is not an overdue task ("Ada is late"): let the normal ladder have the line.
  if (!task && findPerson(tell.what).status !== "none") return null
  if (!task) {
    const res = resolveName(tell.what, tasks.map((t) => ({ id: t.id, name: itemTitle(t) })))
    if (res.status === "ambiguous") {
      const ids = new Set(res.candidates.map((c) => c.id))
      return whichPrompt(`“${tell.what}” is overdue`, tasks.filter((t) => ids.has(t.id)), tell, "task")
    }
    if (res.status === "match") task = tasks.find((t) => t.id === res.candidate.id)
  }
  const extreme = tell.severity === "extreme"
  const rank = extreme ? 5 : 4
  const note = overdueNote(tell.severity, now)

  return runAsAction("BIM: overdue", () => {
    if (!task) {
      const made = createScheduledTodoTask({
        description: sentenceCase(tell.what),
        period: "day",
        date: now,
        tier: extreme ? "A+" : "A",
      })
      withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => useTaskStore.getState().addTask({ ...made, noteLog: [note] }))
      return say(
        `I had no task called "${sentenceCase(tell.what)}", so I made one on today's to do at ${extreme ? "the highest" : "high"} priority, noted as ${extreme ? "extremely " : ""}overdue.`,
        `To do today: ${tell.what}`,
      )
    }
    const wasToday = taskScheduledOnDay(task, now) && !task.hiddenFromTodo
    const next: Task = {
      ...task,
      urgency: Math.max(task.urgency ?? 0, rank),
      importance: Math.max(task.importance ?? 0, rank),
      hiddenFromTodo: false,
      ...(wasToday ? {} : { scheduledDate: toLocalCalendarDate(now) }),
      noteLog: [...(task.noteLog ?? []), note],
    }
    withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => useTaskStore.getState().updateTask(next))
    const title = itemTitle(task)
    return say(
      `${title}: ${extreme ? "top" : "high"} priority, noted as ${extreme ? "extremely " : ""}overdue, ${wasToday ? "already on" : "added to"} today's to do.`,
      `Overdue: ${title}`,
    )
  })
}

// ---------------------------------------------------------------- the entry points

type Picked = { personId?: string; taskId?: string }

/**
 * File or answer one parsed line. Null means the vault does not know what the
 * line is about, so the caller lets it fall through to the normal ladder.
 */
export function applyTell(tell: Tell, now: Date, pick: Picked = {}): TellReply | null {
  switch (tell.kind) {
    case "last-seen": {
      const found = findPerson(tell.who, pick.personId)
      if (found.status === "none") return null
      if (found.status === "many") return whichPrompt(`${tell.who}`, found.items, tell, "person")
      const person = found.item
      const name = itemTitle(person)
      const profile = person.personProfile ?? {}
      const had = (profile.interactions ?? []).some((r) => r.saw && r.date === tell.date)
      return runAsAction("BIM: last seen", () => {
        if (!had) {
          withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => useTaskStore.getState().updateTask({
            ...person,
            personProfile: {
              ...profile,
              interactions: [{ id: rowId("pi"), date: tell.date, text: "Told to BIM.", saw: true }, ...(profile.interactions ?? [])],
            },
          }))
        }
        const latest = lastSeenOf(useTaskStore.getState().tasks.find((t) => t.id === person.id) ?? person)
        const later = latest && latest > tell.date ? ` Their Last seen still reads ${dayLabel(latest, now)}, which is later.` : ""
        return say(
          `${name}: last seen ${dayLabel(tell.date, now)} (${relative(tell.date, now)}).${later}`,
          `Last seen ${name}`,
        )
      })
    }
    case "ask-last-seen": {
      const found = findPerson(tell.who, pick.personId)
      if (found.status === "none") return say(`I don't know anyone called ${sentenceCase(tell.who)}.`, "Unknown person")
      if (found.status === "many") return whichPrompt(`${tell.who}`, found.items, tell, "person")
      const person = found.item
      const name = itemTitle(person)
      const last = lastSeenOf(person)
      const owed = tell.also === "owed" ? `\n${owedLine(person, name)}` : ""
      if (last) {
        return say(`You last saw ${name} on ${dayLabel(last, now)} (${relative(last, now)}).${owed}`, `Last seen ${name}`)
      }
      if (owed) return say(`I have no day you last saw ${name}.${owed}`, `No last seen for ${name}`)
      return ask(
        `I don't have any info on that. When do you remember last seeing ${name}?`,
        { kind: "date", tell: { kind: "last-seen", who: name, date: "" }, personId: person.id },
        `No last seen for ${name}`,
      )
    }
    case "event": {
      const { event, added } = planEvent(tell.title, tell.date, tell.time)
      const at = tell.time ? ` at ${tell.time}` : ""
      return say(
        added
          ? `Planned: ${event.title}, ${dayLabel(tell.date, now)}${at} (${relative(tell.date, now)}).`
          : `${event.title} is already planned for ${dayLabel(tell.date, now)}.`,
        `Planned ${event.title}`,
      )
    }
    case "ask-event": {
      const event = findEvent(tell.phrase, now)
      if (event) {
        const iso = isoOf(toLocalCalendarDate(event.date))
        return say(`${event.title}: ${dayLabel(iso, now)} (${relative(iso, now)}).`, `Event ${event.title}`)
      }
      const stored = findItemDate(tell.phrase, now)
      if (stored) {
        const title = itemTitle(stored.task)
        const lists = listNamesOf(stored.task)
        const parts = [`${title}: ${dayLabel(stored.iso, now)}${stored.time ? ` at ${stored.time}` : ""} (${relative(stored.iso, now)}).`]
        if (lists.length) parts.push(`On ${lists.join(", ")}.`)
        // Asked for a code or a seat: the item's own words are the answer, so show them whole.
        const notes = stored.task.notes?.trim()
        if (DETAIL_ASK.test(tell.phrase) && notes) parts.push(`Notes: ${notes.length > 300 ? `${notes.slice(0, 299)}…` : notes}`)
        return say(parts.join(" "), `Date from item: ${title}`)
      }
      const logged = findLoggedDate(tell.phrase, now) ?? findSaidDate(tell.phrase, now)
      if (logged) {
        return say(
          `${dayLabel(logged.iso, now)} (${relative(logged.iso, now)}). You said on ${dayLabel(logged.loggedOn, now)}: "${logged.title}"`,
          `Date from log: ${logged.title}`,
        )
      }
      return ask(
        // The event alone: "…flight to LAX and what's the confirmation number" was said back whole (2026-12-04).
        `I don't have a date for ${toYou(subjectOf(tell.phrase).replace(/^(?:when|the day|the date)\s+/i, ""))}. Do you know when?`,
        { kind: "date", tell },
        "No event date",
      )
    }
    case "countdown": {
      const event = findEvent(tell.phrase, now)
      if (!event) {
        return ask(
          `I don't seem to have any future dates associated with ${tell.phrase}, do you have any more information for me?`,
          { kind: "date", tell },
          "No date for countdown",
        )
      }
      const iso = isoOf(toLocalCalendarDate(event.date))
      const time = event.isAllDay ? undefined : event.startTime
      return runAsAction("BIM: countdown", () => {
        const made = countdownFor(event.title, iso, time, event.id)
        return say(countdownReply(event.title, iso, now, made.added, false), `Countdown ${event.title}`)
      })
    }
    case "ask-day":
      return dayRundown(tell.date, now)
    case "overdue":
      return applyOverdue(tell, now, pick.taskId)
  }
}

/** A line that asks something of its own. "When" is left out: "when I get paid" can be the answer. */
const NEW_QUESTION = /^(?:what|what's|whats|who|whom|why|how|where|which|can|could|would|should|do|does|did|is|are|was|were|will|tell me|show me)\b/i

/** The line after a question. Null means it did not answer, so the caller drops the question and runs the line normally. */
export function answerTell(pending: TellPending, text: string, now: Date): TellReply | null {
  const raw = text.trim()
  // A new question is not the answer. On 2026-12-02 "What have we talked about today?" under "Do you know when?"
  // was read as the day and planned "My cursor limit reset" for today.
  if (NEW_QUESTION.test(raw)) return null
  if (pending.kind === "which") {
    const n = Number(raw)
    const byNumber = Number.isInteger(n) ? pending.options[n - 1] : undefined
    const key = normalizeName(raw)
    const byName = key ? pending.options.find((o) => normalizeName(o.label).includes(key)) : undefined
    const chosen = byNumber ?? byName
    if (!chosen) return isDecline(raw) ? say("Okay, dropped it.", "Dropped") : null
    return applyTell(pending.tell, now, pending.what === "person" ? { personId: chosen.id } : { taskId: chosen.id })
  }

  if (isDecline(raw)) {
    const what = pending.tell.kind === "last-seen" ? "I'll leave it blank." : "Okay, nothing added."
    return say(what, "Declined")
  }
  const tell = pending.tell
  if (tell.kind === "last-seen") {
    const day = parseDayAnswer(raw, now, "past")
    if (!day) return null
    if (day.iso > isoOf(now)) {
      return ask("That day hasn't happened yet. When did you last see them?", pending, "Date in the future")
    }
    return applyTell({ ...tell, date: day.iso }, now, { personId: pending.personId })
  }
  const day = parseDayAnswer(raw, now, "future")
  if (!day) return null
  if (day.iso < isoOf(now)) {
    return ask("That day has already passed. When is it?", pending, "Date in the past")
  }
  if (tell.kind === "ask-event") {
    return applyTell({ kind: "event", title: titleFromPhrase(tell.phrase), date: day.iso, time: day.time }, now)
  }
  if (tell.kind === "countdown") {
    const title = titleFromPhrase(tell.phrase)
    return runAsAction("BIM: countdown", () => {
      const planned = planEvent(title, day.iso, day.time)
      const made = countdownFor(title, day.iso, day.time, planned.event.id)
      return say(countdownReply(title, day.iso, now, made.added, planned.added), `Countdown ${title}`)
    })
  }
  return null
}
