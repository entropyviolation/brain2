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
import { chatStore } from "@/lib/ingest/bim-chat-convos"
import { answerFact, matchFact, pruneFacts } from "@/lib/ingest/bim-facts"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import { useTaskStore } from "@/lib/task-store"
import { taskIsPrioritized, taskIsRequired, todoPeriodKey } from "@/lib/todo-commitment"
import type { Task } from "@/lib/types"
import { calibration, confidenceLabel, forgetting, loopsAbout, puttingOff, type OpenLoop } from "@/lib/open-loops/loops"
import { LOOP_WINDOW_DAYS, liveLoops } from "@/lib/open-loops/run"
import { liveBlindMap } from "@/lib/blind-map/live"
import { liveSheets } from "@/lib/running-self/run"
import { sheetMatches, sheetTitle } from "@/lib/running-self/sheet"
import { leanLines, matchWhen, rankImportant, rankPuttingOff, type AskTask, type Dated } from "./answer"
import { readSelfAsk } from "./read"
import { answerChangedSince, answerWasLike } from "@/lib/selves/ask"
import { keepSnapshots } from "@/lib/selves/store"
import { monthFromPhrase } from "@/lib/selves/when"
import { answerCompiled, answerCompiledCode, answerKey, isAnswerKey, rerunLensesIfDue } from "@/lib/questions/live"
import { worthModelCompile } from "@/lib/questions/compile"
import type { ModelCall } from "@/lib/bim-flow/ollama"

export interface SelfAskReply {
  text: string
  route: string
  /** Compiled answers (S5): the rows and items they stand on, and Right / Wrong / Pin keys. */
  evidence?: string[]
  choices?: { label: string; text: string }[]
  reportId?: string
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

/** Words that make one of your lines a plan: "gonna", "about to", "need to", "next", "maybe I'll". */
const PLAN_WORDS = /\b(?:gonna|going\s+to|about\s+to|need\s+to|have\s+to|got\s+to|gotta|want\s+to|wanna|next|then\s+i|now\s+i|maybe\s+i'?ll|i'?ll|i\s+will|plan(?:ning)?\s+to|after\s+(?:this|that))\b/i
const ABOUT_TO_WINDOW_MS = 3 * 60 * 60 * 1000

/** Your own BIM chat lines from the last three hours that say a plan, newest first. */
export function recentPlanLines(lines: readonly { who: string; text: string; at: string }[], asked: string, now: Date, cap = 3): { text: string; at: string }[] {
  const since = now.getTime() - ABOUT_TO_WINDOW_MS
  return lines
    .filter((l) => l.who === "you" && l.text.trim() !== asked.trim() && Date.parse(l.at) >= since && Date.parse(l.at) <= now.getTime() && PLAN_WORDS.test(l.text))
    .slice(-cap)
    .reverse()
}

/** "What was I just about to do?": the plans in your last few lines, then today's To Do in order of weight. */
function answerAboutTo(text: string, now: Date): SelfAskReply {
  const said = recentPlanLines(chatStore().getState().lines, text, now)
  const clock = (at: string) => new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
  const parts: string[] = []
  if (said.length) parts.push(`What you said last:\n${said.map((l) => `• ${clock(l.at)}: ${l.text.length > 140 ? `${l.text.slice(0, 137)}…` : l.text}`).join("\n")}`)
  const today = answerImportant(now, "today")
  const hasToday = !/^Nothing open/.test(today.text)
  if (hasToday) parts.push(today.text.replace(/^Most important first[^\n]*/, "Open on today's To Do, most important first:"))
  if (!parts.length) return { text: "Nothing you said in the last three hours reads as a plan, and nothing is open on today's To Do.", route: "SELF-ASK · about to · none · code" }
  return { text: parts.join("\n\n"), route: `SELF-ASK · about to · ${said.length} said${hasToday ? " + to do" : ""} · code` }
}

const shortDay = (at: string) => new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" })
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`

/** One loop as a line with its reasons: when it was said, how often, and what would close it. */
export function loopLine(l: OpenLoop): string {
  const first = shortDay(l.mentions[0]!.at)
  const what = l.kind === "promise" && l.with ? `${l.what}, to ${l.with}` : l.kind === "asked" && l.with ? `${l.what}, asked by ${l.with}` : l.kind === "wait" && l.with ? `${l.with}: ${l.what}` : l.what
  const said = l.days > 1 ? `said on ${plural(l.days, "day")} since ${first}` : `said ${first}`
  const state = l.status === "faded" ? `, quiet ${plural(l.quiet, "day")}` : l.quiet >= 7 ? `, last said ${plural(l.quiet, "day")} ago` : ""
  return `• ${what} (${said}${state})`
}

function answerPuttingOff(now: Date): SelfAskReply {
  const list = rankPuttingOff(askTasks(now), now)
  const loops = puttingOff(liveLoops(now)).filter((l) => !list.some((p) => sameTitle(p.title, l.what))).slice(0, 5)
  if (!list.length && !loops.length) return { text: "Nothing on To Do has been pushed, carried a week, or gone past its deadline, and nothing you said you would do keeps coming back undone.", route: "SELF-ASK · putting off · code" }
  const parts: string[] = []
  if (list.length) parts.push(`What keeps getting pushed, most first:\n${list.map((p) => `• ${p.title}: ${p.why.join(", ")}`).join("\n")}`)
  if (loops.length) parts.push(`Said more than once, not done yet:\n${loops.map(loopLine).join("\n")}`)
  return { text: parts.join("\n\n"), route: `SELF-ASK · putting off · ${list.length} + ${loops.length} loops · code` }
}

const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

function answerForgetting(now: Date, about: string | undefined): SelfAskReply {
  const all = liveLoops(now)
  if (about) {
    const named = loopsAbout(all, about).filter((l) => l.status !== "closed" && !l.soon)
    if (!named.length) return { text: `Nothing you said you would do about ${about} is still open in the last ${LOOP_WINDOW_DAYS} days.`, route: "SELF-ASK · loops · about · none · code" }
    return { text: `What you said you would do about ${about}, still open:\n${named.slice(0, 7).map(loopLine).join("\n")}`, route: `SELF-ASK · loops · about · ${named.length} · code` }
  }
  const list = forgetting(all).slice(0, 7)
  if (!list.length) return { text: `Everything you said you would do in the last ${LOOP_WINDOW_DAYS} days is done, still fresh, or was a passing moment.`, route: "SELF-ASK · forgetting · none · code" }
  return { text: `Said, never done, and gone quiet:\n${list.map(loopLine).join("\n")}`, route: `SELF-ASK · forgetting · ${list.length} · code` }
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

function answerWaiting(now: Date): SelfAskReply {
  const open = liveLoops(now).filter((l) => l.status === "open")
  const waits = open.filter((l) => l.kind === "wait")
  const owed = open.filter((l) => l.kind === "asked" || l.kind === "promise")
  if (!waits.length && !owed.length) return { text: "Nothing open: no one you said you are waiting on, no ask in a text still unanswered, no promise still open.", route: "SELF-ASK · waiting · none · code" }
  const parts: string[] = []
  if (waits.length) parts.push(`You are waiting on:\n${waits.slice(0, 7).map(loopLine).join("\n")}`)
  if (owed.length) parts.push(`Others are waiting on you:\n${owed.slice(0, 7).map(loopLine).join("\n")}`)
  return { text: parts.join("\n\n"), route: `SELF-ASK · waiting · ${waits.length} + ${owed.length} · code` }
}

function answerPredictions(now: Date): SelfAskReply {
  const loops = liveLoops(now)
  const cal = calibration(loops)
  if (!cal.scored) {
    const open = loops.filter((l) => l.kind === "expect" && l.status === "open").length
    return {
      text: open
        ? `${open} ${open === 1 ? "expectation is" : "expectations are"} still open and none scored yet. Say "called it" or "I was wrong" about one, or mark it in the Self-image lab, and I will start counting.`
        : `I have no expectations of yours yet. Lines like "I bet …", "probably … tomorrow", "pretty sure … by Friday" become them.`,
      route: "SELF-ASK · predictions · none · code",
    }
  }
  const bands = cal.bands.map((b) => `• "${b.label}" (${Math.round(b.confidence * 100)}%): right ${b.right} of ${b.scored}`)
  const brier = cal.brier == null ? "" : `\nScore ${cal.brier.toFixed(2)} (0 is perfect, 0.25 is a coin flip).`
  const recent = loops.filter((l) => l.kind === "expect" && l.verdict).slice(0, 3).map((l) => `• ${l.what}: ${l.verdict} (${confidenceLabel(l.confidence ?? 0.65)})`)
  return {
    text: `Your expectations, ${cal.right} of ${cal.scored} right, by how sure you said you were:\n${bands.join("\n")}${brier}${recent.length ? `\nLatest:\n${recent.join("\n")}` : ""}${cal.open ? `\n${cal.open} still open.` : ""}`,
    route: `SELF-ASK · predictions · ${cal.scored} scored · code`,
  }
}

/** An answer that leans on a blind or thin area says so on its last lines (S11, `lib/blind-map/`). */
function withLean(reply: SelfAskReply, kind: string, about: string | undefined, now: Date): SelfAskReply {
  const lines = leanLines(kind, about, liveBlindMap(now))
  return lines.length ? { text: `${reply.text}\n\n${lines.join("\n")}`, route: `${reply.route} · lean` } : reply
}

/** The lane body. Null leaves the line to the next lane. */
export function trySelfAsk(text: string, now: Date): SelfAskReply | null {
  const key = answerKey(text, now)
  if (key) return key
  const ask = readSelfAsk(text)
  if (!ask) return null
  if (ask.kind === "compiled") return compiledReply(answerCompiledCode(text, now))
  if (ask.kind === "sheet") return answerSheet(now, ask.me)
  if (ask.kind === "important") return answerImportant(now, ask.period)
  if (ask.kind === "about-to") return answerAboutTo(text, now)
  if (ask.kind === "putting-off") return withLean(answerPuttingOff(now), ask.kind, undefined, now)
  if (ask.kind === "forgetting") return withLean(answerForgetting(now, ask.about), ask.kind, ask.about, now)
  if (ask.kind === "waiting") return withLean(answerWaiting(now), ask.kind, undefined, now)
  if (ask.kind === "predictions") return withLean(answerPredictions(now), ask.kind, undefined, now)
  if (ask.kind === "was-like" || ask.kind === "changed-since") {
    // Selves over time (S13): keep this month's snapshot and backfill the rest, then read them.
    const month = monthFromPhrase(ask.period, now)
    if (!month) return null
    const snaps = keepSnapshots(useTaskStore.getState().tasks, now)
    return ask.kind === "was-like" ? answerWasLike(snaps, month) : answerChangedSince(snaps, month, iso(now).slice(0, 7))
  }
  // A question the Flight items answer stays with the `flight-ask` lane, which has the times and gates.
  if (answerFlightQuestion(text, now, useTaskStore.getState().tasks)) return null
  return answerWhen(text, ask.verb, ask.rest, now)
}

const compiledReply = (r: Awaited<ReturnType<typeof answerCompiled>>): SelfAskReply | null =>
  r ? { text: r.text, route: r.route, evidence: r.evidence, choices: r.choices } : null

/**
 * The lane body with a model (S5): a compiled question gets one phrasing call, and a self-shaped question no
 * template placed may get one plan call. Everything else is `trySelfAsk`, unchanged. Pinned lenses rerun here once
 * a night, on the first ask after the night hour.
 */
export async function askSelf(text: string, now: Date, model: (() => Promise<ModelCall | null>) | null): Promise<SelfAskReply | null> {
  try {
    rerunLensesIfDue(now)
  } catch (e) {
    console.warn("[self-ask] lens rerun", e)
  }
  if (model && !isAnswerKey(text)) {
    const ask = readSelfAsk(text)
    if (ask?.kind === "compiled" || (!ask && worthModelCompile(text))) {
      const call = await model().catch(() => null)
      const r = call ? await answerCompiled(text, now, call) : null
      if (r) return compiledReply(r)
    }
  }
  return trySelfAsk(text, now)
}

/**
 * The self-sheet, read first (S6). Each sentence says how many claims stand behind it; the sheet is machine-written,
 * so the answer says it is a summary of your claims, not evidence. No sheet: says what it looked at.
 */
function answerSheet(now: Date, me?: string): SelfAskReply {
  const sheets = liveSheets(now).filter((s) => !me || sheetMatches(s.me, me))
  const route = `SELF-ASK · self-sheet${me ? ` · ${me}` : ""} · code`
  if (!sheets.length) {
    return {
      text: me
        ? `No self-sheet speaks to "${me}" yet. Sheets are compiled each night from the self-claims that hold, so they grow as you tell BIM about yourself.`
        : "No self-sheet yet: no self-claims hold. Sheets are compiled each night from what you tell BIM about yourself and what the record counts.",
      route,
    }
  }
  const blocks = sheets.map((s) => {
    const lines = s.sentences.map((x) => `- ${x.text} (${x.claimIds.length} ${x.claimIds.length === 1 ? "claim" : "claims"}, ${x.order})`)
    return `${sheetTitle(s.me)}\n${lines.join("\n")}`
  })
  const day = sheets[0]!.day
  return { text: `${blocks.join("\n\n")}\n\nCompiled ${day} from your self-claims. A summary, not evidence: correct a claim and the sheet follows.`, route }
}
