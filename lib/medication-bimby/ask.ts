/**
 * lib/medication-bimby/ask.ts — Questions about a medication, answered in code (pure)
 *
 * "How many times have I taken <med> this week?", "when was the last time I took <med>?", "what time did I take
 * <med> today?" and "what do you know about <med>?" are read and answered from the person's own dose logs and the
 * items linked to that Medication item. The medicine is found by the names on the person's Medication items, never
 * by a list in code. No model: it works with LLM off. Every answer carries its rows as evidence.
 *
 * Lane `medication` in `lib/ingest/bim-lanes.ts`.
 */
import { parseWhen, type Window } from "@/lib/bim-flow/compute"
import { medIn, type MedRef } from "./match"

export type MedAskKind = "count" | "last" | "times" | "know"

export interface MedQuestion {
  kind: MedAskKind
  med: MedRef
}

/** One logged dose. `min` is minutes after local midnight. */
export interface DoseRow {
  id: string
  medId: string
  date: string
  min: number
  title: string
  /** Units the log says (tablets, pills). */
  count: number
  /** The clock was a guess. */
  estimated?: boolean
}

/** One thing known about a medication besides its doses. */
export interface AboutRow {
  id: string
  medId: string
  kind: "claim" | "review" | "hunch" | "note"
  text: string
  date?: string
  /** A claim's status ("proposed", "accepted"…) or a hunch's ("open", "confirmed"). */
  status?: string
}

export interface MedContext {
  meds: MedRef[]
  doses: DoseRow[]
  about: AboutRow[]
}

export interface MedAnswer {
  text: string
  route: string
  evidence: string[]
  doses: number
}

const looksLikeQuestion = (t: string) => /\?/.test(t) || /^(when|what|how|did|do|have|has|was|is|tell me|show me)\b/i.test(t.trim())
const TAKE = String.raw`(?:take|taken|took|taking|have|had|having|use|used|pop|popped|dose|dosed)`

/** The question, or null when the line is not one of the four about a medication the person has. */
export function readMedQuestion(text: string, meds: readonly MedRef[]): MedQuestion | null {
  const t = text.trim().toLowerCase()
  if (!t || t.length > 200 || !meds.length || !looksLikeQuestion(t)) return null
  const med = medIn(t, meds)
  if (!med) return null
  if (/\b(what do (?:you|we) know about|what(?:'s| is| has been) (?:known|said|noted) about|everything (?:you know )?about|tell me (?:all )?about|what have i (?:said|told you) about|what do i know about|summari[sz]e)\b/.test(t)) return { kind: "know", med }
  if (new RegExp(String.raw`\bhow (?:many|much|often)\b.*\b${TAKE}\b|\bhow many (?:times|doses|pills|tablets)\b|\bhow many\b.*\b(?:${med.names.map((n) => n.toLowerCase()).join("|")})`).test(t)) return { kind: "count", med }
  if (new RegExp(String.raw`\b(?:last time|last dose|when did i last|when was (?:my|the) last|last ${TAKE}|most recent)\b`).test(t)) return { kind: "last", med }
  if (new RegExp(String.raw`\b(?:what time|what times|when|at what time)\b.*\b${TAKE}\b|\bdid i ${TAKE}\b`).test(t)) return { kind: "times", med }
  return null
}

const pad = (n: number) => String(n).padStart(2, "0")
const dateKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const addDays = (key: string, n: number) => dateKey(new Date(new Date(`${key}T12:00:00`).getTime() + n * 86400_000))
const clock = (min: number) => {
  const h = Math.floor(min / 60) % 24
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(min % 60)} ${h < 12 ? "AM" : "PM"}`
}
const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`
const trim = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1))
const doseRow = (d: DoseRow) => `${d.date} ${pad(Math.floor(d.min / 60))}:${pad(d.min % 60)}${d.estimated ? " est" : ""} · Intake · ${d.title}`
/** "this week", "today", "last week" as said; "the last 7 days" after "in". */
const span = (label: string) => (/^(?:today|yesterday|this |last |the weekend)/.test(label) ? label : `in ${label}`)
const dayWord = (date: string, today: string) => (date === today ? "today" : date === addDays(today, -1) ? "yesterday" : date)

function mine(ctx: MedContext, med: MedRef): DoseRow[] {
  return ctx.doses.filter((d) => d.medId === med.id).sort((a, b) => a.date.localeCompare(b.date) || a.min - b.min)
}

function inWin(rows: DoseRow[], w: Window) {
  return rows.filter((d) => d.date >= w.from && d.date <= w.to)
}

function countAnswer(ctx: MedContext, q: MedQuestion, text: string, now: Date): MedAnswer {
  const today = dateKey(now)
  const w: Window = parseWhen(text, now) ?? { from: addDays(today, -6), to: today, label: "the last 7 days" }
  const all = mine(ctx, q.med)
  const rows = inWin(all, w)
  const name = q.med.title
  if (!rows.length) {
    const last = all.at(-1)
    return {
      text: `No ${name} logged ${span(w.label)}.${last ? ` The last dose logged was ${dayWord(last.date, today)} at ${clock(last.min)}.` : ""}`,
      route: "MEDICATION · count · code · 0 doses",
      evidence: [`WINDOW: ${w.from} to ${w.to}`, ...(last ? [doseRow(last)] : [])],
      doses: 0,
    }
  }
  const units = rows.reduce((s, d) => s + d.count, 0)
  const days = new Map<string, number>()
  for (const d of rows) days.set(d.date, (days.get(d.date) ?? 0) + 1)
  const byDay = [...days].map(([d, k]) => `${dayWord(d, today)} ${k}`).join(", ")
  const est = rows.filter((d) => d.estimated).length
  return {
    text:
      `You logged ${name} ${n(rows.length, "time")} ${span(w.label)}${units !== rows.length ? ` (${trim(units)} tablets in all)` : ""}, on ${n(days.size, "day")}: ${byDay}.` +
      (est ? ` ${est} of those clocks ${est === 1 ? "is" : "are"} estimated.` : ""),
    route: `MEDICATION · count · code · ${n(rows.length, "dose")}`,
    evidence: [`WINDOW: ${w.from} to ${w.to}`, `DOSES: ${rows.length}`, ...[...rows].reverse().slice(0, 20).map(doseRow)],
    doses: rows.length,
  }
}

function lastAnswer(ctx: MedContext, q: MedQuestion, now: Date): MedAnswer {
  const today = dateKey(now)
  const rows = mine(ctx, q.med)
  const last = rows.at(-1)
  if (!last) return { text: `No ${q.med.title} dose is logged yet.`, route: "MEDICATION · last · code · 0 doses", evidence: [], doses: 0 }
  const ago = Math.round((now.getTime() - new Date(`${last.date}T${pad(Math.floor(last.min / 60))}:${pad(last.min % 60)}:00`).getTime()) / 60_000)
  const agoSay = ago < 0 ? "" : ago < 90 ? `, ${n(ago, "minute")} ago` : ago < 48 * 60 ? `, about ${n(Math.round(ago / 60), "hour")} ago` : `, ${n(Math.round(ago / 1440), "day")} ago`
  const before = rows.at(-2)
  return {
    text: `Your last ${q.med.title} was ${dayWord(last.date, today)} at ${clock(last.min)}${last.estimated ? " (estimated)" : ""}${agoSay}.${before ? ` The one before was ${dayWord(before.date, today)} at ${clock(before.min)}.` : ""}`,
    route: "MEDICATION · last · code",
    evidence: [...rows].reverse().slice(0, 5).map(doseRow),
    doses: 1,
  }
}

function timesAnswer(ctx: MedContext, q: MedQuestion, text: string, now: Date): MedAnswer {
  const today = dateKey(now)
  const w: Window = parseWhen(text, now) ?? { from: today, to: today, label: "today" }
  const all = mine(ctx, q.med)
  const rows = inWin(all, w)
  if (!rows.length) {
    const last = all.at(-1)
    return {
      text: `No ${q.med.title} logged ${span(w.label)}.${last ? ` The last dose logged was ${dayWord(last.date, today)} at ${clock(last.min)}.` : ""}`,
      route: "MEDICATION · times · code · 0 doses",
      evidence: last ? [doseRow(last)] : [],
      doses: 0,
    }
  }
  const one = w.from === w.to
  const list = rows.map((d) => `${one ? "" : `${dayWord(d.date, today)} `}${clock(d.min)}${d.estimated ? " (est)" : ""}${d.count !== 1 ? ` (${trim(d.count)})` : ""}`)
  const said = list.length === 1 ? list[0] : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`
  return {
    text: `${one ? `${w.label[0]!.toUpperCase()}${w.label.slice(1)} you` : `In ${w.label} you`} took ${q.med.title} at ${said}: ${n(rows.length, "dose")}.`,
    route: `MEDICATION · times · code · ${n(rows.length, "dose")}`,
    evidence: rows.map(doseRow),
    doses: rows.length,
  }
}

const KIND_SAY: Record<AboutRow["kind"], string> = { claim: "You told me", review: "Review answers", hunch: "Patterns the reviewer saw", note: "Notes" }

function knowAnswer(ctx: MedContext, q: MedQuestion, now: Date): MedAnswer {
  const today = dateKey(now)
  const rows = mine(ctx, q.med)
  const about = ctx.about.filter((a) => a.medId === q.med.id && a.status !== "rejected" && a.status !== "retired")
  const parts: string[] = []
  const facts: string[] = []
  if (rows.length) {
    const days = new Set(rows.map((d) => d.date))
    const last30 = inWin(rows, { from: addDays(today, -29), to: today, label: "" })
    const firsts = [...days].map((d) => rows.find((r) => r.date === d)!.min).sort((a, b) => a - b)
    const mid = firsts[Math.floor(firsts.length / 2)]!
    parts.push(
      `${n(rows.length, "dose")} logged on ${n(days.size, "day")} since ${rows[0]!.date}, ${trim(rows.length / days.size)} a day on days you take it; ${n(last30.length, "dose")} in the last 30 days. The first dose of a day is usually around ${clock(mid)}. Last: ${dayWord(rows.at(-1)!.date, today)} at ${clock(rows.at(-1)!.min)}.`,
    )
    facts.push(`DOSES: ${rows.length} on ${days.size} days`, `FIRST OF DAY, MEDIAN: ${clock(mid)}`)
  } else parts.push("No doses logged yet.")
  if (q.med.names.length > 1) parts.push(`Also called: ${q.med.names.slice(1).join(", ")}.`)
  for (const kind of ["claim", "review", "hunch", "note"] as const) {
    const these = about.filter((a) => a.kind === kind)
    if (!these.length) continue
    parts.push(`${KIND_SAY[kind]}: ${these.slice(0, 6).map((a) => `"${a.text.trim().replace(/[.\s]+$/, "")}"`).join("; ")}${these.length > 6 ? `; and ${these.length - 6} more` : ""}.`)
  }
  if (!about.length) parts.push("Nothing you have said or answered names it yet.")
  return {
    text: `${q.med.title}: ${parts.join(" ")}`,
    route: `MEDICATION · know · code · ${n(rows.length, "dose")} · ${n(about.length, "linked row")}`,
    evidence: [...facts, ...about.slice(0, 20).map((a) => `${a.date ? `${a.date} · ` : ""}${a.kind}${a.status ? ` (${a.status})` : ""} · ${a.text.slice(0, 160)}`), ...[...rows].reverse().slice(0, 10).map(doseRow)],
    doses: rows.length,
  }
}

export function answerMed(ctx: MedContext, q: MedQuestion, text: string, now: Date): MedAnswer {
  if (q.kind === "count") return countAnswer(ctx, q, text, now)
  if (q.kind === "last") return lastAnswer(ctx, q, now)
  if (q.kind === "times") return timesAnswer(ctx, q, text, now)
  return knowAnswer(ctx, q, now)
}

/** The lane's whole job: read the question, answer it, or pass. */
export function tryMedication(text: string, ctx: MedContext, now: Date): MedAnswer | null {
  const q = readMedQuestion(text, ctx.meds)
  return q ? answerMed(ctx, q, text, now) : null
}
