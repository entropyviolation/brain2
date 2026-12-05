/**
 * lib/habit-helper/compute.ts — COMPUTE + PROPOSE: turn the model's pointers into exact cell writes
 *
 * Code does every number. An amount converts to the habit's unit (an hour is 60 min); an amount in a unit
 * the habit does not count ("2 miles" for a minutes habit) sets the goal and says so; no amount sets the
 * goal; "another 10 pages" adds. A miss keeps the reason word for word: the "because" part when there is
 * one, else the whole sentence. A clause the words score two habits the same on becomes an `Ask`. A day
 * still ahead, a miss on a cell already done, or a value already there is skipped with a note.
 */

import { dateKey } from "@/lib/tracking-helper/clock"
import { headOf } from "./match"
import { scoreClause, tiedAtTop } from "./lexicon"
import type { Tagged } from "./tags"
import type { Ask, HabitBrief, BimbyContext, MatchItem, Matching, Proposal, Tag } from "./types"
import { clock, displayName } from "./words"

export interface Computed {
  proposals: Proposal[]
  asks: Ask[]
  /** Plain lines about what was skipped and why. */
  notes: string[]
}

const PLURAL: Record<string, string> = { min: "min", hour: "hours", page: "pages", glass: "glasses", step: "steps", rep: "reps", mile: "miles", km: "km", time: "times", chapter: "chapters", word: "words", liter: "liters", oz: "oz" }
const shown = (h: HabitBrief) => ((h.per ?? 1) === 60 ? "hour" : h.unit)
/**
 * The target on a day: a climbing habit's own target that day ("+1/week"), else its goal, else the number in its
 * name ("Read at least 5 pages"), else 1. Before 2026-11-30 a climbing habit had no `goal`, so it got 1.
 */
export function goalOn(h: HabitBrief, day: string): number {
  const g = h.goals?.[day] ?? h.goal ?? Number(/(\d+(?:\.\d+)?)/.exec(h.name)?.[1] ?? 0)
  return g > 0 ? g : 1
}

export const unitText = (n: number, unit?: string) => (unit ? `${n} ${n === 1 && unit !== "min" ? unit : PLURAL[unit] ?? `${unit}s`}` : String(n))

export function computeAll(m: Matching, t: Tagged, ctx: BimbyContext): Computed {
  const out: Computed = { proposals: [], asks: [], notes: [] }
  const seen = new Set<string>()
  for (let item of m.items) {
    const c = t.clauses.find((x) => x.id === item.clause)
    if (!c) continue
    const head = headOf(c, t.tags)
    item = trustWords(item, head, ctx.habits)
    const options = askOptions(item, head, ctx.habits)
    if (options.length > 1) {
      if (seen.has(`ask:${c.id}`)) continue
      seen.add(`ask:${c.id}`)
      out.asks.push({ id: `a-${c.id}`, words: c.text, options: options.map((id) => ({ id, name: displayName(ctx.habits.find((h) => h.id === id)!) })), item: { ...item, habit: "", maybe: "" } })
      continue
    }
    // "… today and yesterday": one proposal per day in the list, each as if the clause named that day alone.
    const days = c.days && c.days.length > 1 ? c.days : [undefined]
    for (const d of days) {
      const r = d ? computeItem({ ...item, day: "" }, { ...t, clauses: t.clauses.map((x) => (x.id === c.id ? { ...x, day: d } : x)) }, ctx) : computeItem(item, t, ctx)
      if (typeof r === "string") {
        out.notes.push(r)
        continue
      }
      // Two clauses on one habit and day: the later one wins.
      out.proposals = out.proposals.filter((p) => !(p.habitId === r.habitId && p.day === r.day))
      out.proposals.push(r)
    }
  }
  return out
}

/**
 * The words beat the model. When one habit's words clearly win the clause ("skincare") and the model
 * pointed somewhere that scores lower (or at nothing), use the habit the words name and drop the `maybe`.
 */
function trustWords(item: MatchItem, head: string, habits: HabitBrief[]): MatchItem {
  const scored = scoreClause(head, habits)
  const top = scored[0]
  if (!top || tiedAtTop(scored).length) return item
  const own = scored.find((s) => s.id === item.habit)?.score ?? 0
  const other = scored.find((s) => s.id === item.maybe)?.score ?? 0
  if (top.id === item.habit || top.score <= own || top.score <= other) return item
  return { ...item, habit: top.id, maybe: "" }
}

/** The habits to ask between, or one or none when there is nothing to ask. Word hits come first. */
function askOptions(item: MatchItem, head: string, habits: HabitBrief[]): string[] {
  const exists = (id: string) => habits.some((h) => h.id === id)
  if (item.maybe && exists(item.maybe)) {
    const hits = scoreClause(head, habits).filter((s) => s.id !== item.habit && s.id !== item.maybe).slice(0, 2).map((s) => s.id)
    return [...new Set([...hits, item.habit, item.maybe].filter((id) => id && exists(id)))].slice(0, 4)
  }
  const tie = tiedAtTop(scoreClause(head, habits))
  return item.habit && tie.includes(item.habit) ? tie : []
}

/** One item as a proposal, or a note saying why it was skipped. */
export function computeItem(item: MatchItem, t: Tagged, ctx: BimbyContext): Proposal | string {
  const c = t.clauses.find((x) => x.id === item.clause)
  const h = ctx.habits.find((x) => x.id === item.habit)
  if (!c || !h) return ""
  const tag = (id: string) => t.tags.find((x) => x.id === id && c.tags.includes(id)) ?? t.tags.find((x) => x.id === id)
  const inClause = (kind: Tag["kind"]) => t.tags.find((x) => x.kind === kind && c.tags.includes(x.id))
  const today = dateKey(ctx.now)
  const day = tag(item.day)?.day ?? c.day ?? today
  const name = displayName(h)
  if (day > today) return `${name}: ${day} has not happened yet.`
  const cell = h.days[day]
  const words = c.text
  const id = `p-${h.id}-${day}-${item.kind}`
  const byModel = scoreClause(headOf(c, t.tags), [h]).length ? undefined : "matched by the model; no word of this habit is in the clause"

  if (item.kind === "missed") {
    if (cell?.met) return `${name} is already done on ${day}, so it was not marked missed.`
    const because = tag(item.reason) ?? inClause("because")
    const reason = because?.reason ?? c.sentence
    return { id, kind: "missed", habitId: h.id, habit: name, day, from: cell?.missed ? "missed" : stateText(h, cell), to: "missed", write: { missedOpportunity: true, missReason: reason }, words, why: byModel }
  }

  if (h.kind === "yesno") {
    if (cell?.completed) return `${name} is already done for ${day}.`
    return { id, kind: "set", habitId: h.id, habit: name, day, from: cell?.completed === false || !cell ? "undone" : stateText(h, cell), to: "done", write: { completed: true }, words, why: byModel }
  }
  if (h.kind === "text") {
    const text = headOf(c, t.tags).trim()
    return { id, kind: "set", habitId: h.id, habit: name, day, from: cell?.text ? `“${cell.text}”` : "empty", to: `“${text}”`, write: { text }, words, why: byModel }
  }

  const amt = tag(item.amount) ?? inClause("amount")
  const goal = goalOn(h, day)
  let value = goal
  let why = byModel
  if (amt?.goal) why = `“${amt.raw}” = the goal that day (${unitText(goal, shown(h))})`
  else if (amt?.amount !== undefined) {
    const n = convert(amt, h.unit, h.per)
    if (n === null) why = `said ${amt.raw}; ${name} counts ${shown(h) ?? "a number"}, so it is set to the goal`
    else {
      value = amt.adds ? (cell?.value ?? 0) + n : n
      if (amt.unit === "min" && (h.per ?? 1) !== 1) why = `${amt.raw} = ${n} hours`
      else if (amt.unit === "min" && /hour/i.test(amt.raw)) why = `${amt.raw} = ${n} min`
      if (amt.adds) why = `${cell?.value ?? 0} + ${n}`
    }
  } else why = why ?? "no amount said, so it is set to the goal"
  const needs = !amt?.goal && (amt?.amount === undefined || convert(amt, h.unit, h.per) === null) ? `How much ${shown(h) ? `(${shown(h)})` : ""}? Set to the goal until you say.`.replace(" ?", "?") : undefined
  value = Math.round(value * 100) / 100
  if (cell?.value === value) return `${name} already reads ${unitText(value, shown(h))} on ${day}.`
  return { id, kind: "set", habitId: h.id, habit: name, day, from: unitText(cell?.value ?? 0, shown(h)), to: unitText(value, shown(h)), write: { value }, words, why, ...(needs ? { needs } : {}) }
}

/** An amount in the habit's unit, or null when the units do not compare. A bare number is taken as the habit's unit. */
export function convert(amt: Tag, unit: string | undefined, per = 1): number | null {
  const n = amt.amount ?? 0
  if (!amt.unit) return n
  if (!unit) return n
  return amt.unit === unit ? n / per : null
}

export function stateText(h: HabitBrief, cell: HabitBrief["days"][string] | undefined): string {
  if (!cell) return "blank"
  if (h.kind === "goal") return unitText(cell.value ?? 0, shown(h))
  if (h.kind === "text") return cell.text ? `“${cell.text}”` : "blank"
  return cell.completed ? "done" : "undone"
}

/** A card edited by hand: the new value, reason or name typed into it. Code re-derives the write. */
export function editProposal(p: Proposal, raw: string): Proposal {
  const text = raw
  if (p.kind === "keyword" && p.keyword) {
    const keyword = text.trim()
    return { ...p, keyword: { ...p.keyword, keyword }, to: `“${keyword}”` }
  }
  if (p.kind === "shorthand") return { ...p, to: text.trim(), shorthand: text.trim() }
  if (p.kind === "missed" || p.kind === "reason") return { ...p, ...(p.kind === "reason" ? { to: `“${text}”` } : {}), write: { ...p.write, missedOpportunity: true, missReason: text } }
  if (p.write?.text !== undefined) return { ...p, to: `“${text}”`, write: { text } }
  const n = Number(text.replace(/[^\d.]/g, ""))
  if (!Number.isFinite(n) || text.trim() === "") return p
  const unit = p.to.replace(/^[\d.]+\s*/, "")
  return { ...p, to: unit ? `${n} ${unit}` : String(n), write: { value: n }, why: "typed by you" }
}

/** A session found in the BIM log, with the other end now said: the minutes credited and the span to paint. */
export function spanProposal(h: HabitBrief, day: string, a: { startMin: number; endMin: number; estimated: boolean }, line: string, words: string): Proposal {
  const minutes = a.endMin - a.startMin
  const value = Math.round((minutes / (h.per ?? 1)) * 100) / 100
  const cell = h.days[day]
  const when = `${clock(a.startMin)}–${clock(a.endMin)}`
  return {
    id: `p-${h.id}-${day}-span`,
    kind: "set",
    habitId: h.id,
    habit: displayName(h),
    day,
    from: unitText(cell?.value ?? 0, shown(h)),
    to: unitText(value, shown(h)),
    write: { value },
    span: { startMin: a.startMin, endMin: a.endMin, estimated: a.estimated, notes: line },
    words,
    why: `${a.estimated ? "about " : ""}${when} = ${minutes} min, from “${line}” in your BIM log`,
  }
}

/** What a person may change on a row before Accept. Code re-derives `from`, `to` and the write. */
export interface ProposalPatch {
  habitId?: string
  day?: string
  /** yes/no habits: done or undone. */
  done?: boolean
  /** A goal habit's number, in the habit's own unit. */
  value?: number
  text?: string
  reason?: string
  /** `HH:MM`-free: minutes from midnight. Needs a span on the proposal. */
  startMin?: number
  endMin?: number
  /** `null`: these words are not a book; the row logs no pages on a Book. */
  book?: null
}

/**
 * A row edited by hand in any part: habit, day, state, amount, text, reason, start or end time. The cell it
 * would change is read again so "old" stays true, and a goal habit with a span keeps minutes = end − start.
 */
export function reviseProposal(p: Proposal, patch: ProposalPatch, ctx: BimbyContext): Proposal {
  if (p.kind === "keyword") {
    const to = patch.habitId ? ctx.habits.find((x) => x.id === patch.habitId) : undefined
    if (!to) return p
    const existing = to.keywords ?? []
    return { ...p, habitId: to.id, habit: displayName(to), from: existing.length ? existing.slice(0, 2).map((keyword) => `“${keyword}”`).join(", ") : "no BIM keywords" }
  }
  let h = ctx.habits.find((x) => x.id === p.habitId)
  let next: Proposal = { ...p }
  if (patch.habitId && patch.habitId !== p.habitId) {
    const to = ctx.habits.find((x) => x.id === patch.habitId)
    if (!to) return p
    h = to
    next = { ...next, habitId: to.id, habit: displayName(to), span: undefined, shorthand: undefined, needs: undefined, why: "habit chosen by you" }
    if (p.kind === "missed") next.write = { ...p.write, missedOpportunity: true }
    else if (to.kind === "yesno") next = { ...next, write: { completed: true } }
    else if (to.kind === "text") next = { ...next, write: { text: p.words } }
    else {
      const goal = goalOn(to, next.day ?? "")
      next = { ...next, write: { value: goal }, needs: `How much ${shown(to) ? `(${shown(to)})` : ""}? Set to the goal until you say.`.replace(" ?", "?") }
    }
  }
  if (patch.day) next.day = patch.day
  if (!h) return next
  const cell = h.days[next.day ?? ""]
  if (patch.done !== undefined && h.kind === "yesno" && p.kind !== "missed") next.write = { completed: patch.done }
  if (patch.value !== undefined && Number.isFinite(patch.value)) {
    next.write = { value: patch.value }
    next.needs = undefined
    next.why = "typed by you"
    if (next.span) next.span = undefined
  }
  if (patch.text !== undefined && next.write?.text !== undefined) next.write = { text: patch.text }
  if (patch.reason !== undefined && (p.kind === "missed" || p.kind === "reason")) next.write = { ...next.write, missedOpportunity: true, missReason: patch.reason }
  if (next.span && (patch.startMin !== undefined || patch.endMin !== undefined)) {
    const startMin = patch.startMin ?? next.span.startMin
    const endMin = patch.endMin ?? next.span.endMin
    if (endMin > startMin) {
      const value = Math.round(((endMin - startMin) / (h.per ?? 1)) * 100) / 100
      next.span = { ...next.span, startMin, endMin, estimated: false }
      next.write = { value }
      next.why = `${clock(startMin)}–${clock(endMin)} = ${endMin - startMin} min, typed by you`
    }
  }
  if (patch.book === null) next.book = undefined
  // Old and new, read again from the cell this row now points at.
  if (p.kind === "missed") {
    next.from = cell?.missed ? "missed" : stateText(h, cell)
    next.to = "missed"
  } else if (next.write?.completed !== undefined) {
    next.from = stateText(h, cell)
    next.to = next.write.completed ? "done" : "undone"
  } else if (next.write?.text !== undefined) {
    next.from = cell?.text ? `“${cell.text}”` : "empty"
    next.to = `“${next.write.text}”`
  } else if (next.write?.value !== undefined) {
    next.from = unitText(cell?.value ?? 0, shown(h))
    next.to = unitText(next.write.value, shown(h))
    // The pages on the Book follow the amount: what this row adds to the day.
    if (next.book) {
      const pages = Math.round((next.write.value - (cell?.value ?? 0)) * 100) / 100
      next.book = pages > 0 ? { ...next.book, pages } : undefined
    }
  }
  return next
}
