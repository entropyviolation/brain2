/**
 * lib/item-expert-bimby/text-tools.ts — Text tools for a person the expert has open
 *
 * Connected only when the item is a person and a phone number or email is
 * saved. The tools read that person's texts (`text-for-person.mjs` through
 * `/api/phone-texts?sample=1`), never someone else's. The loop runs
 * text_counts, text_words and text_lines first, then may run text_search
 * once before it answers.
 */

import { personPhoneNumbers } from "@/lib/people-i-know"
import { normalizeHandle } from "@/lib/phone-sync/handles"
import { PERSON_TYPE_ID } from "@/lib/person-types"
import type { Task } from "@/lib/types"
import type { ItemFact } from "./facts"
import { isUpdate } from "./propose"

const TEXT_ASK = /\b(texts?|texted|texting|messages?|messaged|messaging|imessages?|sms|dms?|dm'?d)\b/i

/** A question about texts. News that mentions texting ("I texted her, now I need to…") is not one. */
export function asksAboutTexts(said: string): boolean {
  return TEXT_ASK.test(said) && !isUpdate(said)
}

/** How far back the question looks. A year is the usual window, and the archive read stops at 400 days. */
export function textWindow(said: string): { days: number; asked: number } {
  const t = said.toLowerCase()
  const nDays = /\blast\s+(\d+)\s+days?\b/.exec(t)
  const nMonths = /\b(?:last|past)\s+(\d+)\s+months?\b/.exec(t)
  const nYears = /\b(?:last|past)\s+(\d+)\s+years?\b/.exec(t)
  let asked = 365
  if (nDays) asked = Number(nDays[1])
  else if (/\b(?:last|past|this)\s+week\b/.test(t)) asked = 7
  else if (nMonths) asked = Number(nMonths[1]) * 30
  else if (/\b(?:last|past)\s+month\b/.test(t)) asked = 30
  else if (nYears) asked = Number(nYears[1]) * 365
  else if (/\b(?:last|past|this)\s+year\b/.test(t) || /\byear ago\b/.test(t)) asked = 365
  return { days: Math.min(400, Math.max(1, asked || 365)), asked: asked || 365 }
}

/** Saved phone numbers and emails on a person. Empty for any other item, and for a person with none. */
export function personTextHandles(item: Pick<Task, "type" | "personProfile" | "attributes">): string[] {
  if (item.type !== PERSON_TYPE_ID && !item.personProfile) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const h of [...personPhoneNumbers(item), ...(item.personProfile?.emails ?? [])]) {
    const n = normalizeHandle(h)
    if (!n || seen.has(n)) continue
    seen.add(n)
    out.push(n)
  }
  return out
}

export interface PersonTextLine {
  at: string
  dir: "in" | "out"
  t: string
  g?: 1
}

export interface PersonTextSummary {
  days: number
  from: string
  to: string
  numbers: number
  directIn: number
  directOut: number
  groupIn: number
  lastIn: string
  months: { m: string; in: number; out: number }[]
  words: { w: string; n: number }[]
  lines: PersonTextLine[]
  matches: PersonTextLine[]
}

const str = (v: unknown) => (typeof v === "string" ? v : "")
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0)

function lineOf(raw: unknown): PersonTextLine | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as Record<string, unknown>
  if ((r.dir !== "in" && r.dir !== "out") || typeof r.t !== "string" || !r.t.trim()) return null
  return { at: str(r.at), dir: r.dir, t: r.t.trim(), ...(r.g === 1 ? { g: 1 } : {}) }
}

/** The hub's summary, or null when the shape is not one. */
export function readSummary(raw: unknown): PersonTextSummary | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as Record<string, unknown>
  if (typeof r.directIn !== "number" || typeof r.directOut !== "number" || typeof r.days !== "number") return null
  const rows = (v: unknown) => (Array.isArray(v) ? v.flatMap((x) => {
    const line = lineOf(x)
    return line ? [line] : []
  }) : [])
  const months = Array.isArray(r.months)
    ? r.months.flatMap((x) => {
        if (!x || typeof x !== "object") return []
        const m = x as Record<string, unknown>
        return typeof m.m === "string" ? [{ m: m.m, in: num(m.in), out: num(m.out) }] : []
      })
    : []
  const words = Array.isArray(r.words)
    ? r.words.flatMap((x) => {
        if (!x || typeof x !== "object") return []
        const w = x as Record<string, unknown>
        return typeof w.w === "string" && typeof w.n === "number" ? [{ w: w.w, n: w.n }] : []
      })
    : []
  return {
    days: r.days,
    from: str(r.from),
    to: str(r.to),
    numbers: num(r.numbers),
    directIn: r.directIn,
    directOut: r.directOut,
    groupIn: num(r.groupIn),
    lastIn: str(r.lastIn),
    months,
    words,
    lines: rows(r.lines),
    matches: rows(r.matches),
  }
}

const times = (n: number) => `${n} time${n === 1 ? "" : "s"}`

/** M facts the model can cite. The count is a sentence, so the code answer can read it straight back. */
export function textFacts(name: string, summary: PersonTextSummary, asked = summary.days): ItemFact[] {
  const who = name.trim() || "They"
  const out: ItemFact[] = []
  const add = (label: string, text: string) => {
    out.push({ id: `M${out.length + 1}`, section: "Texts", label, text })
  }
  const bits = [
    `In the last ${summary.days} days (${summary.from} to ${summary.to}), ${who} texted you ${times(summary.directIn)}.`,
    `You texted ${who} ${times(summary.directOut)}.`,
  ]
  if (summary.groupIn) bits.push(`${who} also texted in group chats ${times(summary.groupIn)}.`)
  if (summary.lastIn) bits.push(`Last text from ${who}: ${summary.lastIn}.`)
  if (asked > summary.days) bits.push(`You asked about ${asked} days; this read goes back ${summary.days}.`)
  if (summary.months.length) bits.push(`By month, from ${who} / from you: ${summary.months.map((m) => `${m.m} ${m.in}/${m.out}`).join(", ")}.`)
  add("Count", bits.join(" "))
  if (summary.words.length) add("Often", `Words that come up most in the direct texts: ${summary.words.map((w) => `${w.w} (${w.n})`).join(", ")}.`)
  for (const line of summary.lines) add(line.dir === "in" ? `${line.at} from ${who}` : `${line.at} from you`, line.t)
  for (const line of summary.matches) add(`Match ${line.at}`, `${line.dir === "in" ? who : "you"}${line.g ? " in a group" : ""}: ${line.t}`)
  return out
}

export function noNumberFact(): ItemFact {
  return { id: "M1", section: "Texts", label: "Texts", text: "No phone number or email is saved on this person, so their texts are not connected." }
}

export function noArchiveFact(days: number): ItemFact {
  return { id: "M1", section: "Texts", label: "Texts", text: `The text archive on the Mac did not answer, so there is no count for the last ${days} days.` }
}

/** What the Trace says the loop ran. */
export function textToolNote(days: number, searched?: string): string {
  const ran = `Text tools on the numbers saved on this person: text_counts, text_words, text_lines (${days} days)`
  return searched ? `${ran}, then text_search "${searched}".` : `${ran}.`
}
