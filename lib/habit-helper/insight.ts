/**
 * lib/habit-helper/insight.ts — Questions about the person's own habit record, answered in code
 *
 * Two questions the chat must answer without proposing a cell: "which habits do I complete the most/least?"
 * (a ranked rate over a window of ended days) and "check my BIM chat logs for completed habits I looked over
 * or never logged" (the person's own lines, read with the same tags and lexicon as a log line, matched against
 * the cells, and offered back as ordinary proposals). All code, no model. Pure.
 *
 * A why-question is never answered by a data question: `run.ts` routes these before its `answer` branch, and
 * `looksLikeQuestion` keeps a question from being saved as a miss reason.
 */

import { dateKey } from "@/lib/tracking-helper/clock"
import { computeAll } from "./compute"
import type { BimLog } from "./evidence"
import { dayWords, pausedOn } from "./history"
import { scoreClause, tiedAtTop } from "./lexicon"
import { headOf, matchByRules } from "./match"
import { attachBooks, EMPTY_MEMORY, readSubjects, STARTER_SUBJECTS, type SubjectLens, type SubjectMemory } from "./subject"
import { tagText } from "./tags"
import type { BimbyContext, HabitBrief, Proposal } from "./types"
import { contentStems } from "./words"

const addDays = (key: string, n: number): string => {
  const [y, m, d] = key.split("-").map(Number)
  return dateKey(new Date(y!, m! - 1, d! + n, 12))
}

const daysBetween = (from: string, to: string): string[] => {
  const out: string[] = []
  for (let k = from; k <= to; k = addDays(k, 1)) {
    out.push(k)
    if (out.length > 62) break
  }
  return out
}

/** The Monday of the week `now` is in, as `YYYY-MM-DD`. */
export function weekStart(now: Date): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12)
  return addDays(dateKey(d), -((d.getDay() + 6) % 7))
}

const pretty = (key: string): string => {
  const [y, m, d] = key.split("-").map(Number)
  return new Date(y!, m! - 1, d!, 12).toLocaleDateString("en-US", { day: "numeric", month: "short" })
}

export interface InsightWindow {
  /** Every day in the window, oldest first. */
  days: string[]
  label: string
}

/** The window the words ask about: this week, last week, this month, N days, all I can see, else 30 days. */
export function windowOf(text: string, now: Date): InsightWindow {
  const today = dateKey(now)
  const whole = (from: string, to: string, label: string): InsightWindow => ({ days: daysBetween(from, to), label })
  if (/\b(?:all[\s-]?time|ever|since i (?:started|began)|overall|long[\s-]?term)\b/i.test(text)) return whole(addDays(today, -59), today, "the last 60 days")
  if (/\blast\s+week\b/i.test(text)) {
    const from = addDays(weekStart(now), -7)
    return whole(from, addDays(from, 6), `last week (${pretty(from)} – ${pretty(addDays(from, 6))})`)
  }
  if (/\bthis\s+week\b|\bthe\s+week\b|\bweek\s+so\s+far\b|\bthis\s+week'?s?\b/i.test(text)) {
    const from = weekStart(now)
    return whole(from, today, `this week (${pretty(from)} – today)`)
  }
  if (/\blast\s+month\b/i.test(text)) {
    const first = new Date(now.getFullYear(), now.getMonth() - 1, 1, 12)
    const last = new Date(now.getFullYear(), now.getMonth(), 0, 12)
    const from = dateKey(first)
    return whole(from, dateKey(last), `last month (${pretty(from)} – ${pretty(dateKey(last))})`)
  }
  if (/\bthis\s+month\b|\bmonth\s+so\s+far\b/i.test(text)) {
    const from = dateKey(new Date(now.getFullYear(), now.getMonth(), 1, 12))
    return whole(from, today, `this month (${pretty(from)} – today)`)
  }
  const n = /\b(?:last|past|previous)\s+(\d{1,2})\s+days?\b/i.exec(text)
  if (n) {
    const count = Math.min(60, Math.max(1, Number(n[1])))
    return whole(addDays(today, -(count - 1)), today, `the last ${count} days`)
  }
  if (/\btoday\b/i.test(text)) return whole(today, today, "today")
  return whole(addDays(today, -29), today, "the last 30 days")
}

/**
 * A question, not an answer. Used while a why-question is open so "which habits do I miss most?" is never
 * saved as a miss reason. A "why … because …" reply is an answer, so "because" wins over the opening word.
 */
export function looksLikeQuestion(text: string): boolean {
  const t = text.trim()
  if (/\?\s*$/.test(t)) return true
  if (/\bbecause\b|\bcause\b|\bcuz\b|\bcoz\b/i.test(t)) return false
  if (/^(?:what|which|who|when|where|why|how)\b/i.test(t)) return true
  return /^(?:do|does|did|have|has|had|is|are|was|were|can|could|should|would|will|am)\s+(?:i|my|we|the|there|any|that|this|it)\b/i.test(t)
}

const AUDIT = /\b(?:bim\s*(?:chat\s*)?(?:logs?|transcripts?)|chat\s*logs?|transcripts?|looked\s+over|overlooked|not\s+logged|unlogged|never\s+logged|never\s+recorded|forgot\s+to\s+log|missed\s+logging|missing\s+(?:logs?|entries|completions?)|audit|catch\s+up|double[\s-]?check)\b/i
const STATS = /\b(?:most|completion\s+(?:rate|rates|stats?|percentage)|how\s+(?:often|many\s+times|am\s+i\s+doing)|which\s+habits?\b[\s\S]*\b(?:complete|completed|do|done|miss|missed|skip|skipped|keep|kept)|statistics|\bstats\b|rank(?:ing|ed)?|best|worst|streaks?\b|success\s+rate|hit\s+rate|consistency|consistent)\b|\b(?<!at\s)least\b/i

/** A question or a request, so "I did my best today" is not read as a stats question. */
const ASK = /\?\s*$|^\s*(?:use|audit|which|what|who|when|where|why|how|do|does|did|am|is|are|was|were|can|could|should|would|have|has|show|list|give|tell|rank|compare|check|any)\b/i

/** The data question the words ask, or null. Audit is checked first: "completed this week, not logged" is an audit. */
export function readInsight(text: string): "stats" | "audit" | null {
  if (AUDIT.test(text) && ASK.test(text)) return "audit"
  if (STATS.test(text) && ASK.test(text)) return "stats"
  return null
}

export interface HabitRate {
  id: string
  name: string
  /** Days in the window the habit existed, was not paused, and could be done. */
  eligible: number
  /** Days it was met. */
  met: number
  /** Ended days it was not met. */
  missed: number
  rate: number
  /** Days in a row it was met, ending yesterday. */
  streak: number
  lastDone?: string
}

/** Each habit's record over these days. Today is counted only as "so far", never as a miss. */
export function completionStats(ctx: BimbyContext, days: string[]): HabitRate[] {
  const today = dateKey(ctx.now)
  const out: HabitRate[] = []
  for (const h of ctx.habits) {
    let eligible = 0
    let met = 0
    let missed = 0
    for (const day of days) {
      if (h.since && day < h.since) continue
      if (pausedOn(h, day)) continue
      eligible++
      if (h.days[day]?.met) met++
      else if (day < today) missed++
    }
    const streak = streakOf(h, today)
    const last = lastDoneOf(h, today)
    out.push({ id: h.id, name: h.shorthand?.trim() || h.name, eligible, met, missed, rate: eligible ? met / eligible : 0, streak, ...(last ? { lastDone: last } : {}) })
  }
  return out
}

function streakOf(h: HabitBrief, today: string): number {
  let n = 0
  for (let i = 1; i <= 60; i++) {
    const day = addDays(today, -i)
    if (h.since && day < h.since) break
    if (pausedOn(h, day)) continue
    if (!h.days[day]?.met) break
    n++
  }
  return n
}

function lastDoneOf(h: HabitBrief, today: string): string | undefined {
  for (let i = 1; i <= 60; i++) {
    const day = addDays(today, -i)
    if (h.since && day < h.since) break
    if (h.days[day]?.met) return day
  }
  return undefined
}

const pct = (rate: number) => `${Math.round(rate * 100)}%`
const rateLine = (r: HabitRate) => `${r.name} ${r.met}/${r.eligible} (${pct(r.rate)})`

/** The habit the question names, when one clearly wins. Question words are dropped first, so "which habits do I
 * complete the most?" does not name a habit called "Complete 1 to-do list item". */
function subjectHabit(text: string, ctx: BimbyContext): HabitBrief | undefined {
  const asked = text.replace(/\b(?:which|what|who|when|where|why|how|habits?|most|least|complete|completed|completing|do|does|did|done|miss|missed|skip|skipped|keep|kept|often|many|times|rate|rates|stats?|statistics|consistency|consistent|best|worst|streaks?|this|that|week|month|days?|last|past|overall|all|record|progress|show|list|tell|me|my|i)\b/gi, " ").trim()
  const scored = scoreClause(asked, ctx.habits)
  if (!scored.length || tiedAtTop(scored).length) return undefined
  return ctx.habits.find((h) => h.id === scored[0]!.id)
}

/**
 * "Most: … · … · …" and "Least: …", with a line for the habit named in the question. Ended days are counted;
 * today is a separate "so far" line so it is never read as a miss.
 */
export function statsReply(ctx: BimbyContext, text: string): string {
  const w = windowOf(text, ctx.now)
  const today = dateKey(ctx.now)
  const ended = w.days.filter((d) => d < today)
  const counted = ended.length ? ended : w.days
  const rows = completionStats(ctx, counted).filter((r) => r.eligible > 0)
  if (!rows.length) return `No daily habit has a record in ${w.label} yet.`
  const sorted = [...rows].sort((a, b) => b.rate - a.rate || b.met - a.met || a.name.localeCompare(b.name))
  const lines: string[] = [`Record for ${ended.length ? `${w.label}, ended days` : `${w.label} so far`} — ${rows.length} daily ${rows.length === 1 ? "habit" : "habits"}.`]

  const asked = subjectHabit(text, ctx)
  const named = asked ? rows.find((r) => r.id === asked.id) : undefined
  if (named) lines.push(`${named.name}: ${named.met} of ${named.eligible} (${pct(named.rate)})${named.streak >= 2 ? `, ${named.streak}-day streak` : ""}${named.lastDone ? `, last done ${dayWords(named.lastDone, today)}` : ""}.`)

  if (sorted.length <= 3) {
    lines.push(sorted.map(rateLine).join(" · "))
  } else {
    const most = sorted.slice(0, 3)
    const mostIds = new Set(most.map((r) => r.id))
    // Among habits at the same low rate, the one with more missed days is the one that is really behind.
    const least = sorted.filter((r) => !mostIds.has(r.id)).sort((a, b) => a.rate - b.rate || b.missed - a.missed || a.name.localeCompare(b.name)).slice(0, 3)
    lines.push(`Most: ${most.map(rateLine).join(" · ")}`)
    if (least.length) lines.push(`Least: ${least.map(rateLine).join(" · ")}`)
  }

  if (w.days.includes(today)) {
    const live = ctx.habits.filter((h) => !(h.since && today < h.since) && !pausedOn(h, today))
    const done = live.filter((h) => h.days[today]?.met).length
    if (live.length) lines.push(`Today so far: ${done} of ${live.length} done.`)
  }
  const skipped = ctx.habits.length - rows.length
  if (skipped > 0) lines.push(`${skipped} ${skipped === 1 ? "habit had" : "habits had"} no day to count in this window (made later, or paused).`)
  return lines.join("\n")
}

/** A line that is a command, a question, or the BIMBY's own business, not a habit log. */
const SKIP_LINE = /^(?:use my|check|look|show|list|tell|send|route|pass|delete|remove|mark|set|give|what|which|when|where|why|how|who|can|could|should|would|add|log|track|record|remind|help|https?:)\b/i
/** Wanting, buying or remembering a thing is not doing it. */
const NOT_A_LOG = /\b(?:bought|buy|purchased|ordered|needs?|should|wants?|plan(?:ning)?|gonna|try(?:ing)?|remember|remind|watch(?:ed)?|saw|seen|heard|read about|think(?:ing)? about)\b/i
/** A done verb. A line that only mentions a habit ("kindness", "list", "work") is not a completion. */
const DONE_CUE = /\b(?:did|done|finished|completed?|went|gone|drank|ate|eaten|read|wrote|written|cleaned|stretched|meditated|journaled|slept|woke|woken|practiced|practised|played|studied|worked|walked|ran|exercised|jogged|hiked|swam|biked|cycled|started|starting|brushed|flossed|washed|moisturized|planned|logged|tracked|unfollowed|posted|danced|sang|sketched|painted|drew)\b/i
/** A session said with a doing verb: "went for a run", "finished my workout". The lexicon leaves "run" out on
 * purpose ("ran errands"), so the audit reads the phrase here when the habit itself has no activity word. */
const DID_ACTIVITY = /\b(?:went|go|going|gone|did|do|done|finished|home from|came back from|back from|heading (?:out )?for)\b[^.!?]{0,24}\b(?:run|ran|walk|walked|jog|jogged|hike|hiked|workout|gym|swim|swam|bike|cycled|yoga|pilates|pushups?|situps?|squats?|plank|weights)\b/i
const START_ACTIVITY = /^\s*(?:i\s+)?(?:ran|walked|jogged|hiked|swam|cycled)\b/i

/** The habit a "went for a run" line is for, when it says an activity and a habit is about moving. */
function activityHabit(text: string, habits: HabitBrief[]): HabitBrief | undefined {
  if (!DID_ACTIVITY.test(text) && !START_ACTIVITY.test(text)) return undefined
  return habits.find((h) => /\b(?:exercise|exercising|workout|fitness|gym|walk|walking|run|running|jog|jogging|hike|hiking|swim|swimming|bike|cycling|yoga|pilates|move|movement|sport)\b/i.test(`${h.name} ${h.shorthand ?? ""} ${h.words.join(" ")}`))
}

export interface AuditResult {
  /** Ordinary rows: Accept writes the cell on the day the line was sent. */
  proposals: Proposal[]
  /** BIM lines inside the window. */
  linesRead: number
  /** Habit lines whose cell is already met. */
  alreadyLogged: number
}

/** The reading lens and what it has learned (Book aliases, "not a title" words). */
export interface AuditLens {
  lenses?: SubjectLens[]
  memory?: SubjectMemory
  /** `habitId:day` rows already waiting for Accept elsewhere, so the audit does not offer them twice. */
  known?: Iterable<string>
}

/**
 * Read the person's own BIM lines in the window. A line names a habit when one habit's words cover at least
 * half of the clause's content words and win outright (no tie). A cell already met is not proposed again.
 * The row is a normal `set` whose day is the line's own day, so "read 10 pages" sent on Friday logs Friday.
 */
export function auditLogs(ctx: BimbyContext, logs: BimLog[], days: string[], opts: AuditLens = {}): AuditResult {
  const today = dateKey(ctx.now)
  const want = new Set(days)
  const seen = new Set<string>()
  const known = new Set(opts.known ?? [])
  const already = new Set<string>()
  const proposals: Proposal[] = []
  let linesRead = 0
  for (const log of logs) {
    const at = new Date(log.at)
    if (!Number.isFinite(at.getTime())) continue
    const sentOn = dateKey(at)
    if (!want.has(sentOn)) continue
    linesRead++
    const text = log.text.trim()
    if (!text || text.length > 400 || text.includes("\n") || text.endsWith("?") || /:\s/.test(text) || SKIP_LINE.test(text) || looksLikeQuestion(text)) continue
    // A *bullet list* or a link is a note, a plan, or something to look at, never a session.
    if ((text.match(/\*/g)?.length ?? 0) >= 2) continue
    // The line's own clock places a day-less line on the day it was sent, and resolves "yesterday" from there.
    const lineCtx: BimbyContext = { ...ctx, now: at }
    const subjects = readSubjects(text, lineCtx, opts.lenses ?? STARTER_SUBJECTS, opts.memory ?? EMPTY_MEMORY)
    const tagged = tagText(subjects.text, lineCtx.now)
    const rules = matchByRules(tagged, lineCtx)
    const items = rules.items.filter((item) => {
      if (item.kind !== "done") return false
      const clause = tagged.clauses.find((c) => c.id === item.clause)
      if (!clause) return false
      const head = headOf(clause, tagged.tags)
      if (NOT_A_LOG.test(head)) return false
      const scored = scoreClause(head, ctx.habits)
      const top = scored[0]
      if (!top || top.id !== item.habit || tiedAtTop(scored).length) return false
      const habit = ctx.habits.find((x) => x.id === item.habit)
      // A completion cue: a done verb, or an amount in a real unit. A bare mention ("kindness", "list", "work")
      // is what a values list, a shopping note or a task dump is made of.
      const amount = tagged.tags.find((x) => x.kind === "amount" && clause.tags.includes(x.id) && (!!x.unit || !!x.goal))
      // A short yes/no message that is only the habit's own words ("skincare", "water") is a log too.
      const stems = contentStems(head).length
      const bareYesNo = habit?.kind === "yesno" && stems <= 3 && top.hits.length >= stems && tagged.clauses.length <= 2
      const cue = DONE_CUE.test(head) || !!amount || bareYesNo
      if (!cue) return false
      // The habit's words carry the clause, or the whole clause is short ("started unfollowing": one clear word).
      return top.hits.length * 2 >= stems || (stems <= 3 && top.hits.length >= 1)
    })
    // "went for a run after work" when Exercise lists no activity word: the phrase is still a session.
    const activity = NOT_A_LOG.test(text) ? undefined : activityHabit(text, ctx.habits)
    if (activity && !items.some((x) => x.habit === activity.id)) {
      const clause = tagged.clauses[0]
      if (clause) items.push({ clause: clause.id, habit: activity.id, maybe: "", kind: "done", amount: tagged.tags.find((x) => x.kind === "amount")?.id ?? "", day: "", reason: "" })
    }
    if (!items.length) continue
    const out = computeAll({ items }, tagged, lineCtx)
    // A reading row also logs its pages on the Book named in the line, the same as a typed reading row.
    for (const p of attachBooks(out.proposals, subjects.hits, lineCtx, opts.lenses ?? STARTER_SUBJECTS)) {
      if (p.kind !== "set" || !p.day || !want.has(p.day)) continue
      const h = ctx.habits.find((x) => x.id === p.habitId)
      if (!h) continue
      const key = `${p.habitId}:${p.day}`
      if (known.has(key)) continue
      if (h.days[p.day]?.met) {
        already.add(key)
        continue
      }
      if (seen.has(key)) continue
      seen.add(key)
      proposals.push({ ...p, words: text, why: `read from your BIM log ${dayWords(p.day, today)}; that cell was not logged` })
    }
  }
  return { proposals, linesRead, alreadyLogged: already.size }
}

const clip = (s: string, n = 64) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** What the audit found, said plainly, with the rows left for Accept. */
export function auditReply(ctx: BimbyContext, text: string, logs: BimLog[], opts: AuditLens = {}): { reply: string; proposals: Proposal[] } {
  const w = windowOf(text, ctx.now)
  const a = auditLogs(ctx, logs, w.days, opts)
  const today = dateKey(ctx.now)
  const head = a.linesRead ? `I read ${a.linesRead} of your BIM chat ${a.linesRead === 1 ? "line" : "lines"} from ${w.label}.` : `I can't see any of your BIM chat lines from ${w.label}.`
  if (!a.proposals.length) {
    const rest = a.alreadyLogged ? "Every habit those lines clearly name is already logged." : "No line in that window reads as a completed habit that isn't already logged."
    return { reply: `${head}\n${rest}`, proposals: [] }
  }
  const shown = a.proposals.slice(0, 8)
  const lines = [
    head,
    `${a.proposals.length} ${a.proposals.length === 1 ? "looks" : "look"} done but never logged:`,
    ...shown.map((p) => `• ${p.habit} — ${p.to} ${dayWords(p.day!, today)} — “${clip(p.words)}”`),
    a.proposals.length > shown.length ? `…and ${a.proposals.length - shown.length} more.` : "",
    "Accept a row to log it on its day. Nothing is saved until you do.",
  ]
  return { reply: lines.filter(Boolean).join("\n"), proposals: a.proposals }
}
