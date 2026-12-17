/**
 * lib/reviewer-bimby/review.ts — Run a day review or a week review (no stores; the model call is passed in)
 *
 * Day: skip without a call when Brain2 was not used (`used.ts`). Else pass 1 reads each conversation (small ones
 * batched) through the lenses, then pass 2 writes the day's readings, hunches and 3 to 5 questions. The day's
 * tracking ledger, open loops and open hunches are one shared block the server caches across the night's calls.
 *
 * Week: every day review of the week, the answers given, and the raw passive material (ledger, texts, heard talks)
 * of the days that were skipped, in one call that writes hunches and 5 to 10 questions. A skipped day costs
 * nothing at night and still counts in the week.
 *
 * The material is distilled first (`distill.ts`): models cite short aliases (`T12`), and `finish` restores the full
 * refs before anything is kept. The prompt builders here are shared with the Claude Code engine (`packet.ts`).
 */
import { batchConvos, dayContext, refsOf, renderConvo } from "./gather"
import { placeHunches, readConvoNotes, readProposedHunches, readQuestions, readReadings } from "./parse"
import { CONVO_SCHEMA, CONVO_SYSTEM, DAY_SYSTEM, SYNTH_SCHEMA, WEEK_SYSTEM } from "./prompts"
import { skipReason } from "./used"
import type { DayMaterial, Hunch, Reading, ReviewConvo, ReviewerCall, ReviewQuestion, ReviewRun, ReviewUsage } from "./types"

export interface ReviewState {
  hunches: readonly Hunch[]
  questions: readonly ReviewQuestion[]
}

export interface ReviewOut {
  run: ReviewRun
  hunches: Hunch[]
  questions: ReviewQuestion[]
}

export interface ReviewOpts {
  now?: Date
  newId?: (prefix: string) => string
  onProgress?: (note: string) => void
  /** Most open hunches shown to the model, strongest first. */
  maxOpenHunches?: number
}

let seq = 0
export const defaultId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(seq++).toString(36)}`
const zero = (): ReviewUsage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })
const addUsage = (a: ReviewUsage, b: ReviewUsage) => {
  a.input += b.input
  a.output += b.output
  a.cacheRead += b.cacheRead
  a.cacheWrite += b.cacheWrite
}

export const renderReadings = (rs: readonly Reading[]) => rs.map((r) => `- [${r.lens}] ${r.text} (${r.refs.join(", ")})`).join("\n")

export function askedBlock(qs: readonly ReviewQuestion[], limit = 40): string {
  const recent = [...qs].sort((a, b) => b.askedAt.localeCompare(a.askedAt)).slice(0, limit)
  if (!recent.length) return "(none yet)"
  return recent.map((q) => `- ${q.askedAt.slice(0, 10)} "${q.text}" → ${q.answer ? `${q.answer.effect}: "${q.answer.text}"` : q.dismissed ? "dismissed" : "not answered"}`).join("\n")
}

export function openHunches(state: ReviewState, max: number): Hunch[] {
  return state.hunches.filter((h) => h.status === "open").sort((a, b) => b.strength - a.strength).slice(0, max)
}

export function blankRun(scope: "day" | "week", period: string, at: string, id: string): ReviewRun {
  return { id, scope, period, at, calls: 0, usage: zero(), convos: 0, summary: "", readings: [], notes: [], hunchIds: [], questionIds: [] }
}

const SHORT = /^[EBTH]\d+$/
/** In a week a short ref is only unique within its day, so it is cited as `YYYY-MM-DD/T12`. */
export const weekRef = (date: string, ref: string): string => (SHORT.test(ref) ? `${date}/${ref}` : ref)

/** A day's short ref as it is kept: the full ref when the alias has one, else `YYYY-MM-DD/E12`. */
export const dayKeepRef = (m: Pick<DayMaterial, "date" | "aliases">) => (r: string) => m.aliases[r] ?? weekRef(m.date, r)

// ---------------------------------------------------------------- day

/** Why a day needs no model, or null when it does. */
export function daySkip(m: DayMaterial): string | null {
  if (!m.use.used) return skipReason(m.use)
  if (!m.convos.length && !m.ledger.length) return "Nothing to read for the day"
  return null
}

export function dayPrompt(m: DayMaterial, state: ReviewState, maxOpenHunches = 40) {
  return { context: dayContext(m, openHunches(state, maxOpenHunches)), allowed: refsOf(m) }
}

export async function reviewDay(m: DayMaterial, state: ReviewState, call: ReviewerCall, o: ReviewOpts = {}): Promise<ReviewOut> {
  const now = o.now ?? new Date()
  const newId = o.newId ?? defaultId
  const run = blankRun("day", m.date, now.toISOString(), `review-day-${m.date}`)
  const skip = daySkip(m)
  if (skip) return { run: { ...run, skipped: skip }, hunches: [...state.hunches], questions: [] }

  const { context, allowed } = dayPrompt(m, state, o.maxOpenHunches)
  run.convos = m.convos.length

  // Pass 1: each conversation through the lenses.
  const groups = batchConvos(m.convos)
  for (const [i, group] of groups.entries()) {
    o.onProgress?.(`Reading conversations ${i + 1} of ${groups.length}`)
    const ids = new Set(group.map((c) => c.id))
    try {
      const got = await call({
        system: CONVO_SYSTEM,
        context,
        user: `Read these conversations. Answer with one entry per convoId (${[...ids].join(", ")}).\n\n${group.map(renderConvo).join("\n\n")}`,
        schema: CONVO_SCHEMA,
        effort: "medium",
        maxTokens: 16_000,
      })
      run.calls += 1
      run.model = got.model
      addUsage(run.usage, got.usage)
      const titles = new Map(group.map((c: ReviewConvo) => [c.id, c.title]))
      for (const n of readConvoNotes(got.json, allowed, ids)) run.notes.push({ convoId: n.convoId, title: titles.get(n.convoId) ?? n.convoId, readings: n.readings })
    } catch (e) {
      run.error = `${run.error ? `${run.error}; ` : ""}conversations ${i + 1}: ${e instanceof Error ? e.message : String(e)}`
    }
  }

  // Pass 2: the day.
  o.onProgress?.("Writing the day's review")
  const notes = run.notes.map((n) => `### ${n.convoId} · ${n.title}\n${renderReadings(n.readings)}`).join("\n\n")
  let got
  try {
    got = await call({
      system: DAY_SYSTEM,
      context,
      user: `## Conversation readings from tonight\n${notes || "(no conversations)"}\n\n## Questions asked before, and the answers\n${askedBlock(state.questions)}`,
      schema: SYNTH_SCHEMA,
      effort: "high",
      maxTokens: 32_000,
    })
  } catch (e) {
    return { run: { ...run, error: `${run.error ? `${run.error}; ` : ""}day: ${e instanceof Error ? e.message : String(e)}` }, hunches: [...state.hunches], questions: [] }
  }
  run.calls += 1
  run.model = got.model
  addUsage(run.usage, got.usage)
  return finish(run, got.json, state, { allowed, daysOf: () => [m.date], now, newId, keepRef: dayKeepRef(m) })
}

/** Readings, hunches and questions from a model's answer; refs restored with `keepRef` before they are kept. */
export function finish(
  run: ReviewRun,
  json: unknown,
  state: ReviewState,
  o: { allowed: ReadonlySet<string>; daysOf: (refs: readonly string[]) => string[]; now: Date; newId: (prefix: string) => string; keepRef?: (ref: string) => string },
): ReviewOut {
  const j = (json && typeof json === "object" ? json : {}) as Record<string, unknown>
  const keep = o.keepRef ?? ((r: string) => r)
  run.summary = typeof j.summary === "string" ? j.summary.trim() : ""
  run.readings = readReadings(j.readings, o.allowed)
  // The aliases this run's readings cite, so the week can restore them later.
  const cited = new Set([...run.readings, ...run.notes.flatMap((n) => n.readings)].flatMap((r) => r.refs))
  const refMap: Record<string, string> = {}
  for (const r of cited) if (keep(r) !== r) refMap[r] = keep(r)
  if (Object.keys(refMap).length) run.refMap = refMap
  const proposed = readProposedHunches(j.hunches, o.allowed).map((p) => ({ ...p, refs: p.refs.map(keep) }))
  const placed = placeHunches(state.hunches, proposed, (p) => o.daysOf(p.refs), () => o.newId("hunch"))
  const questions = readQuestions(j.questions, {
    scope: run.scope,
    period: run.period,
    allowed: o.allowed,
    hunchIds: placed.ids,
    keptIds: new Set(placed.hunches.map((h) => h.id)),
    askedAt: o.now.toISOString(),
    newId: () => o.newId("q"),
    asked: state.questions.map((q) => q.text),
  })
  for (const q of questions) q.refs = q.refs.map(keep)
  run.hunchIds = placed.touched
  run.questionIds = questions.map((q) => q.id)
  return { run, hunches: placed.hunches, questions }
}

// ---------------------------------------------------------------- week

export interface PassiveDay {
  date: string
  ledger: string[]
  convos: ReviewConvo[]
  aliases: Record<string, string>
}

export interface WeekMaterial {
  /** The week's Monday, `YYYY-MM-DD`. */
  monday: string
  days: string[]
  dayRuns: ReviewRun[]
  /** Days with no day review (not used, or failed): what the phone and the hub still gathered. */
  passive: PassiveDay[]
}

/** Passive days are cut to this many characters each, so one loud day does not crowd out the week. */
export const PASSIVE_DAY_CHARS = 30_000

function passiveBlock(p: PassiveDay): string {
  const ledger = p.ledger.map((l) => l.replace(/^E(\d+)/, `${p.date}/E$1`))
  const convos = p.convos.map((c) => renderConvo({ ...c, lines: c.lines.map((l) => ({ ...l, ref: weekRef(p.date, l.ref) })) }))
  const text = [`## ${p.date} (Brain2 not opened; gathered anyway)`, "### Ledger", ledger.join("\n") || "(none)", ...convos].join("\n\n")
  return text.length > PASSIVE_DAY_CHARS ? `${text.slice(0, PASSIVE_DAY_CHARS)}\n…(cut)` : text
}

export interface WeekPrompt {
  context: string
  user: string
  allowed: Set<string>
  /** Each allowed ref's day. */
  refDay: Map<string, string>
  /** Each allowed ref as it is kept (full refs restored). */
  refFull: Map<string, string>
  convos: number
}

/** What the week's one call reads, or null when the week gathered nothing. Shared by both engines. */
export function weekPrompt(w: WeekMaterial, state: ReviewState, maxOpenHunches = 60): WeekPrompt | null {
  const reviewed = w.dayRuns.filter((r) => !r.skipped && !r.error && !r.waiting && r.summary)
  if (!reviewed.length && !w.passive.some((p) => p.ledger.length || p.convos.length)) return null

  const allowed = new Set<string>()
  const refDay = new Map<string, string>()
  const refFull = new Map<string, string>()
  const allow = (date: string, ref: string, full?: string) => {
    const r = weekRef(date, ref)
    allowed.add(r)
    refDay.set(r, /^\d{4}-\d{2}-\d{2}\//.test(r) ? r.slice(0, 10) : date)
    refFull.set(r, full ?? r)
  }
  for (const r of reviewed) for (const rd of r.readings) for (const ref of rd.refs) allow(r.period, ref, r.refMap?.[ref])
  for (const h of state.hunches) if (h.status === "open") for (const ref of h.refs) allow(h.lastSeen, ref)
  for (const p of w.passive) for (const ref of refsOf({ ledger: p.ledger, convos: p.convos })) allow(p.date, ref, p.aliases[ref])

  const dayText = reviewed
    .map((r) => `## ${r.period} (day review)\n${r.summary}\n${renderReadings(r.readings.map((x) => ({ ...x, refs: x.refs.map((ref) => weekRef(r.period, ref)) })))}`)
    .join("\n\n")
  const weekQs = state.questions.filter((q) => w.days.includes(q.period) || q.period === w.monday)
  const open = openHunches(state, maxOpenHunches)
  return {
    context: `# The week of ${w.monday}\n\n## Hunches open (cite by id to continue one)\n${open.map((h) => `${h.id} [${h.lens}] ${h.text} (seen ${h.days.length} days)`).join("\n") || "(none)"}`,
    user: [
      `# Day reviews\n${dayText || "(no day reviews this week)"}`,
      `# Questions this week and the answers\n${askedBlock(weekQs, 80)}`,
      `# Earlier questions (do not repeat)\n${askedBlock(state.questions.filter((q) => !weekQs.includes(q)), 40)}`,
      `# Days not reviewed: raw material\n${w.passive.map(passiveBlock).join("\n\n") || "(none)"}`,
    ].join("\n\n"),
    allowed,
    refDay,
    refFull,
    convos: w.passive.reduce((n, p) => n + p.convos.length, 0),
  }
}

/** Week refs as kept: full refs restored where known, and the day each kept ref came from. */
export function weekFinishOpts(wp: WeekPrompt) {
  const dayOfKept = new Map<string, string>()
  for (const [r, full] of wp.refFull) dayOfKept.set(full, wp.refDay.get(r)!)
  return { allowed: wp.allowed, keepRef: (r: string) => wp.refFull.get(r) ?? r, dayOfKept }
}

export async function reviewWeek(w: WeekMaterial, state: ReviewState, call: ReviewerCall, o: ReviewOpts = {}): Promise<ReviewOut> {
  const now = o.now ?? new Date()
  const newId = o.newId ?? defaultId
  const run = blankRun("week", w.monday, now.toISOString(), `review-week-${w.monday}`)
  const wp = weekPrompt(w, state, o.maxOpenHunches)
  if (!wp) return { run: { ...run, skipped: "Nothing gathered this week" }, hunches: [...state.hunches], questions: [] }
  run.convos = wp.convos
  o.onProgress?.("Writing the week's review")
  let got
  try {
    got = await call({ system: WEEK_SYSTEM, context: wp.context, user: wp.user, schema: SYNTH_SCHEMA, effort: "high", maxTokens: 48_000 })
  } catch (e) {
    return { run: { ...run, error: e instanceof Error ? e.message : String(e) }, hunches: [...state.hunches], questions: [] }
  }
  run.calls = 1
  run.model = got.model
  run.usage = got.usage
  const f = weekFinishOpts(wp)
  return finish(run, got.json, state, { allowed: f.allowed, keepRef: f.keepRef, daysOf: (refs) => weekDaysByKept(w, f.dayOfKept, refs), now, newId })
}

/** Days of kept refs: a restored full ref looks its day up; a `YYYY-MM-DD/…` ref carries it; else the week's last day. */
export function weekDaysByKept(w: Pick<WeekMaterial, "days">, dayOfKept: ReadonlyMap<string, string>, refs: readonly string[]): string[] {
  const days = refs.map((r) => dayOfKept.get(r) ?? (/^\d{4}-\d{2}-\d{2}\//.test(r) ? r.slice(0, 10) : undefined)).filter((d): d is string => !!d && w.days.includes(d))
  return days.length ? [...new Set(days)] : [w.days.at(-1)!]
}

/** The convo pass's schema, for the one-pass engine that reads a day whole. */
export { CONVO_SCHEMA, SYNTH_SCHEMA }
