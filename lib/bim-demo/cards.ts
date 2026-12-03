/**
 * lib/bim-demo/cards.ts — "demo cards": one chat that shows every display BIM can put outside a bubble
 *
 * Typed in BIM chat on the Mac or the iPhone, it opens a chat named "Card demo" with a line for each display:
 * plan card, wire card, day card, habit card, timer card, list card, setup card, answer keys, page keys, thought
 * chip, evidence fold, and the small tags. Demo fiction only (famous names). The cards live in per-device stores,
 * so each device fills its own: type `demo cards` on each one. Ids are fixed, so a second run starts the demo fresh
 * and both devices make the same lines. Accept keys on the cards are real: they write, as they would in any chat.
 */
import { saveTrace } from "@/lib/agents/trace-store"
import type { Trace } from "@/lib/agents/trace"
import { useHabitsBimby, type BimbyLine } from "@/lib/habit-helper/store"
import { useHabitsStore } from "@/lib/habits-store"
import type { BimLine } from "@/lib/ingest/bim-chat"
import { itemTitle } from "@/lib/item-utils"
import type { ListShow } from "@/lib/list-show-bimby/run"
import { useSetupStore } from "@/lib/onboard-bimby/store"
import { useDayPlanStore } from "@/lib/plan-bimby/day/store"
import type { DayItem, DayPlan } from "@/lib/plan-bimby/day/types"
import { useReportStore } from "@/lib/report-bimby/store"
import type { ReportPlan } from "@/lib/report-bimby/types"
import { useTaskStore } from "@/lib/task-store"
import { useTimerStore } from "@/lib/timer-bimby/store"
import { useWireStore } from "@/lib/wire-bimby/store"
import type { WirePlan } from "@/lib/wire-bimby/types"

/** One demo chat per day, the same id on both devices. A new day starts a new one, so a deleted demo never blocks it. */
export const cardsDemoId = (now = new Date()) => `convo-demo-cards-${dayTag(now)}`
const dayTag = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`
export const CARDS_DEMO_TITLE = "Card demo"

export function isCardsDemo(text: string): boolean {
  return /^\s*demo\s+cards?\s*$/i.test(text)
}

const pad = (n: number) => String(n).padStart(2, "0")
const localStamp = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`

/** Real names from this device, so ◎ links and the list card have something to show. Falls back to demo words. */
function localNames() {
  const { tasks, lists } = useTaskStore.getState()
  const titled = tasks.filter((t) => !t.completed && itemTitle(t)).slice(0, 2)
  const itemA = titled[0] ? itemTitle(titled[0]) : "Read Jung's Red Book"
  const itemB = titled[1] ? itemTitle(titled[1]) : "Call Ada about the engine notes"
  const list = lists.find((l) => tasks.some((t) => (t.lists ?? []).includes(l.id))) ?? lists[0]
  const habit = useHabitsStore.getState().tasks[0]
  return { itemA, itemAId: titled[0]?.id, itemB, list, habit }
}

function reportPlan(id: string, at: Date, n: ReturnType<typeof localNames>): ReportPlan {
  // Next Friday, 17:00, as "need it by Friday" says.
  const soon = new Date(at)
  soon.setDate(soon.getDate() + (((5 - soon.getDay() + 7) % 7) || 7))
  soon.setHours(17, 0, 0, 0)
  return {
    id,
    text: `Saw Ada Lovelace at the library, she's back from London. Bumped ${n.itemA} up, need it by Friday. Also remind me to send Marilyn the photos.`,
    at: at.toISOString(),
    trace: ["Split into 3 clauses.", "Found a person: Ada Lovelace (known, 4 notes).", `Matched an open task: ${n.itemA}.`, "Found a reminder: send Marilyn the photos."],
    effects: [
      {
        id: `${id}-amend`,
        kind: "amend",
        title: `${n.itemA}: due Friday, today's list`,
        reasoning: ["You named an open task again.", "\"need it by Friday\" reads as a deadline."],
        evidence: [`${n.itemA} · open · no deadline`],
        fields: [
          { key: "urgency", label: "Urgency", type: "select", value: "2", options: ["1", "2", "3"] },
          { key: "today", label: "Today", type: "select", value: "yes", options: ["yes", "no"] },
          { key: "by", label: "By", type: "datetime", value: localStamp(soon) },
          { key: "note", label: "Note", type: "text", value: "bumped up after the library" },
        ],
        status: "pending",
        ...(n.itemAId ? { ref: n.itemAId } : {}),
      },
      {
        id: `${id}-file`,
        kind: "line",
        title: "File: at the library",
        reasoning: ["A place and a time, said in passing."],
        evidence: ["Location pen \"library\" used 3 times this month"],
        fields: [{ key: "line", label: "Line", type: "text", value: "at the library" }],
        status: "pending",
      },
      {
        id: `${id}-person`,
        kind: "person",
        title: "Ada Lovelace",
        reasoning: ["A full name you have filed before."],
        evidence: ["Person · Ada Lovelace · last seen 3 weeks ago"],
        fields: [
          { key: "name", label: "Name", type: "text", value: "Ada" },
          { key: "fullName", label: "Full name", type: "text", value: "Ada Lovelace" },
          { key: "relation", label: "Relation", type: "text", value: "friend" },
        ],
        status: "pending",
      },
      {
        id: `${id}-note`,
        kind: "person-note",
        title: "Ada: back from London",
        reasoning: ["News about a person, worth keeping on her card."],
        evidence: [],
        fields: [
          { key: "person", label: "Person", type: "text", value: "Ada Lovelace" },
          { key: "text", label: "Note", type: "text", value: "back from London" },
          { key: "at", label: "When", type: "datetime", value: localStamp(at) },
        ],
        status: "pending",
      },
    ],
  }
}

function wirePlan(id: string, at: Date, n: ReturnType<typeof localNames>): WirePlan {
  const habit = n.habit
  const habitOpts: [string, string][] = habit ? [[habit.id, habit.name]] : [["", "(no habit on this device)"]]
  return {
    id,
    text: "connect the speed reader to my reading habit",
    at: at.toISOString(),
    trace: ["Found the module: speed reader.", habit ? `Found the habit: ${habit.name}.` : "No habit found on this device.", "Two steps: a feed, then a breakdown panel."],
    steps: [
      {
        id: `${id}-feed`,
        kind: "feed",
        title: `Speed reader words feed ${habit?.name ?? "the habit"}`,
        reasoning: ["The module writes words read; the habit counts pages.", "300 words is a page."],
        fields: [
          { key: "habit", label: "Habit", value: habitOpts[0]![0], options: habitOpts },
          { key: "module", label: "Module", value: "speed-reader", options: [["speed-reader", "Speed reader"]] },
          { key: "measure", label: "Measure", value: "words", options: [["words", "words"], ["minutes", "minutes"]] },
        ],
        status: "pending",
      },
      {
        id: `${id}-breakdown`,
        kind: "breakdown",
        title: "Show a per-book breakdown on the habit",
        reasoning: ["You read more than one book a week."],
        fields: [{ key: "subjectType", label: "By", value: "book", options: [["book", "Book"]] }],
        status: "pending",
      },
    ],
    revisions: 0,
  }
}

function dayItem(id: string, title: string, tier: DayItem["tier"], minutes: number, source: DayItem["estimate"]["source"], basis: string, extra: Partial<DayItem> = {}): DayItem {
  return { id, title, said: title.toLowerCase(), tier, urgent: false, subtasks: [], estimate: { minutes, source, basis }, why: "", ifNot: "", blocker: "", reasons: [], ...extra }
}

function dayPlan(id: string, at: Date, n: ReturnType<typeof localNames>): DayPlan {
  return {
    id,
    text: `rest of the day: ${n.itemA} asap, groceries, and if there's time call Ada`,
    at: at.toISOString(),
    until: "22:00",
    items: [
      dayItem(`${id}-a`, n.itemA, "must", 60, "history", "Your last 3 like it took 50 to 70 min.", { urgent: true, why: "due Friday", reasons: ["Said asap.", "Has a deadline this week."], resistance: 2 }),
      dayItem(`${id}-b`, "Groceries", "important", 40, "rule", "Shopping runs about 40 min.", { subtasks: ["milk", "bread", "coffee"], reasons: ["Said with no weight, but the fridge note says empty."] }),
      dayItem(`${id}-c`, "Call Ada", "rest", 20, "model", "A model's guess for a catch-up call.", { reasons: ["Said \"if there's time\"."], guess: { why: "she just got back", ifNot: "it waits a week" } }),
    ],
    remarks: ["\"tired today\""],
    trace: ["Read 3 items.", "One urgent, one important, one if time.", `Window ${hhmm(at)}–22:00.`],
    asked: [],
    revisions: 0,
  }
}

function habitLine(id: string, at: Date, n: ReturnType<typeof localNames>): BimbyLine {
  const habit = n.habit
  return {
    id,
    who: "bimby",
    at: at.toISOString(),
    text: habit ? `One change for ${habit.name}.` : "No habits on this device, so nothing to propose. Add a habit and run demo cards again.",
    fromBim: true,
    proposals: habit
      ? [{ id: `${id}-p1`, kind: "set", habitId: habit.id, habit: habit.shorthandName || habit.name, day: localStamp(at).slice(0, 10), from: "undone", to: "done", write: { completed: true }, words: `did ${habit.name.toLowerCase()} this morning`, why: "\"did\" + the habit's name" }]
      : [],
  }
}

function demoTrace(id: string, at: Date, input: string): Trace {
  const ev = (n: number, actor: string, status: "ok" | "pass" | "skip", t0: number, t1: number, extra: Record<string, unknown> = {}) => ({ id: `${id}-e${n}`, kind: "decision" as const, actor, t0, t1, status, ...extra })
  return {
    run: { id, blueprint: { id: "bim-chat", rev: "demo" }, input, origin: "app", start: at.toISOString(), end: new Date(at.getTime() + 2400).toISOString() },
    events: [
      ev(1, "commands", "pass", 0, 2, { note: "not a command" }),
      ev(2, "timer", "skip", 2, 3, { note: "no time said" }),
      { ...ev(3, "ask", "ok", 3, 2400), kind: "model-reply" as const, model: "qwen3 30b-a3b", data: { prompt: `Answer from the rows: ${input}`, output: "You read on 4 of the last 7 days." } },
    ],
    cost: { calls: 1, ms: 2400, models: { "qwen3 30b-a3b": { calls: 1, ms: 2400 } } },
    stop: "done",
    result: { text: "You read on 4 of the last 7 days.", proposals: 0, wrote: [] },
  }
}

/** Fills every card store on this device and returns the demo chat's lines. */
export function buildCardsDemo(now = new Date()): BimLine[] {
  const n = localNames()
  const t = (min: number) => new Date(now.getTime() - min * 60_000)
  const id = (s: string) => `demo-${dayTag(now)}-${s}`
  const lines: BimLine[] = []
  const you = (key: string, min: number, text: string, extra: Partial<BimLine> = {}) => lines.push({ id: id(key), at: t(min).toISOString(), who: "you", text, ...extra })
  const bim = (key: string, min: number, text: string, extra: Partial<BimLine> = {}) => lines.push({ id: id(key), at: t(min).toISOString(), who: "bim", text, replyTo: lines[lines.length - 1]?.id, ...extra })

  // 1 · Plan card
  const report = reportPlan(id("report"), t(40), n)
  useReportStore.getState().put(report)
  you("u1", 40, report.text)
  bim("b1", 40, "1 · Plan card. Four changes from that. Nothing is written until you accept.", { route: "REPORT · social · code", reportId: report.id })

  // 2 · Wire card
  const wire = wirePlan(id("wire"), t(36), n)
  useWireStore.getState().put(wire)
  you("u2", 36, wire.text)
  bim("b2", 36, "2 · Wire card. Two steps to wire it.", { route: "WIRE · code", wireId: wire.id })

  // 3 · Day card
  const day = dayPlan(id("day"), t(32), n)
  useDayPlanStore.getState().put(day)
  you("u3", 32, day.text)
  bim("b3", 32, "3 · Day card. Three things, about 2 hours. Put them on To Do when it looks right.", { route: "DAY · plan · code", dayId: day.id })

  // 4 · Habit card
  const hl = habitLine(id("habit"), t(28), n)
  useHabitsBimby.setState((s) => ({ lines: [...s.lines.filter((l) => l.id !== hl.id), hl] }))
  you("u4", 28, n.habit ? `tell habits bimby did ${n.habit.name.toLowerCase()} this morning` : "tell habits bimby did my reading this morning")
  bim("b4", 28, "4 · Habit card. The Habits BIMBY has a proposal.", { route: "HABITS · handoff", habitLineId: hl.id })

  // 5 · Timer card (a live 25-minute countdown)
  const timerId = id("timer")
  useTimerStore.setState((s) => ({ timers: [{ id: timerId, label: "demo focus", startedAt: now.toISOString(), minutes: 25 }, ...s.timers.filter((x) => x.id !== timerId)] }))
  you("u5", 24, "timer 25 min demo focus")
  bim("b5", 24, "5 · Timer card. 25 minutes, counting down.", { route: "TIMER · code", kind: "tell", timerId })

  // 6 · List card
  const show: ListShow = n.list ? { title: n.list.name, listIds: [n.list.id] } : { title: "To Do · today", period: { kind: "day", date: localStamp(now).slice(0, 10), label: "today" } }
  you("u6", 20, `show my ${show.title} list`)
  bim("b6", 20, `6 · List card. ${show.title}, with checkboxes, your list buttons, Undo and Open in.`, { route: "LIST · show · code", kind: "tell", listShow: show })

  // 7 · Setup card
  const ob = id("setup")
  useSetupStore.getState().putProposal({
    id: ob,
    step: "habits",
    status: "open",
    created: [],
    rows: [
      { id: `${ob}-1`, kind: "habit", text: "read 10 pages", checked: true, when: "daily" },
      { id: `${ob}-2`, kind: "habit", text: "walk after lunch", checked: true, when: "daily" },
      { id: `${ob}-3`, kind: "habit", text: "call a friend", checked: false, when: "weekly", note: "you already have a habit like this" },
    ],
  } as Parameters<ReturnType<typeof useSetupStore.getState>["putProposal"]>[0])
  you("u7", 16, "read, walk after lunch, call a friend")
  bim("b7", 16, "7 · Setup card. Three habits to add. Untick any you do not want. (Add and Skip only answer while a setup walk is open.)", { route: "SETUP · habits · demo", onboardId: ob })

  // 9 · Page keys
  you("u9", 12, "where do my habits live?")
  bim("b9", 12, "9 · Page keys. Each key takes the app there and folds BIM into its dock.", { route: "SELF · code", go: [{ page: "habits", label: "See your daily habits" }, { page: "todo" }, { page: "lists" }] })

  // 10 + 11 · Thought chip and evidence fold
  const trace = demoTrace(id("trace"), t(8), "how often did I read this week?")
  saveTrace(trace)
  you("u10", 8, "how often did I read this week?")
  bim("b10", 8, "10 · Thought chip and 11 · evidence fold. You read on 4 of the last 7 days. Open ▸ for the stages, and the evidence rows for ◎ links to GRAPH.", {
    route: "ASK · code · q3 30b-a3b · 2.4s",
    traceId: trace.run.id,
    evidence: [`${n.itemA} · open · touched 2 days ago`, `${n.itemB} · open`, "Habit · read · done Mon, Tue, Thu, Sat"],
  })

  // 12 · Small tags: read as, general, re: card, quoted line, retry
  you("u12a", 6, "and last week?")
  bim("b12a", 6, "12 · read as. Last week you read on 3 days.", { route: "ASK · thread · code", readAs: "how often did I read last week?" })
  you("u12b", 5, "what's a good way to read more?")
  bim("b12b", 5, "12 · general. Keep a book where your phone usually is, and read one page before you open anything else.", { route: "CHAT · general", general: true })
  you("u12c", 4, "make that Thursday instead", { aboutCard: "AMEND · " + n.itemA })
  bim("b12c", 4, "12 · re: card. Your line above carries the card it replies to.", { route: "REPORT · reply · code" })
  you("u12d", 3, "yes, that one", { aboutLine: { id: id("b12b"), who: "bim", text: "Keep a book where your phone usually is…" } })
  bim("b12d", 3, "12 · quoted line. Your line above quotes the BIM line it answers. Tap the quote to jump to it.", { route: "CHAT · line reply" })
  you("u12e", 2, "summarize Carl Jung's notes")
  bim("b12e", 2, "12 · retry. The model did not finish in time.", { route: "ASK · ask failed · timeout", status: "error", retry: "summarize Carl Jung's notes" })

  // 8 · Answer keys (only drawn on the last line). Two of them test the automatic jumps of 9.
  you("u8", 1, "what can I test next?")
  bim("b8", 1, "8 · Answer keys. Press a number. The first two test the automatic jumps: a page, then an item card. 12 · the CHATS list is under \"chats\" on top.", {
    route: "DEMO · code",
    status: "needs_clarify",
    choices: [
      { label: "jump to habits", text: "take me to habits" },
      { label: "open an item card", text: `pull up the item card for ${n.itemA}` },
      { label: "run the demo again", text: "demo cards" },
    ],
  })
  return lines
}
