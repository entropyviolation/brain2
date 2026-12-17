/**
 * lib/item-expert-bimby/person-file.ts — What a biography says, besides the links
 *
 * The note keeps the words. This reads the same words for the lines a person
 * page can hold on its own: each time you saw them, and a standing fact (a job,
 * known since school). Links, including a new person and where that person
 * lives, stay in `relate.ts`. Nothing here writes.
 *
 * A story that names more than one time does not date the whole note to one of
 * those days. Each sighting carries its own day. A month with no day is the 1st,
 * marked loose, so the card can say the day was not in the words.
 */

import { findDay } from "@/lib/ingest/bim-tell"
import { proposalId, type ExpertProposal } from "./propose"
import { monthMention } from "./when"

const SAW =
  /\b(?:hang(?:ing)? out with|hung out with|met up with|ran into|caught up with)\b|\b(?:i|we)\s+saw\s+(?:her|him|them)\b|\bsaw\s+(?:her|him|them)\b|\b(?:she|he|they)\s+(?:was|were)\s+there\b/i

const ABBR = new Set(["ai", "nyc", "ny", "la", "sf", "dc", "uk", "us", "usa"])
const SMALL = new Set(["a", "an", "the", "of", "and", "in", "at", "for", "on", "to", "then"])
const ORDINARY = new Set(["nightclub", "club", "bar", "show", "party", "dinner", "drinks", "concert", "gig", "nights", "night"])

function maskParens(said: string): string {
  return said.replace(/\([^)]*\)/g, (m) => " ".repeat(m.length))
}

/** Clauses of a biography. A question mark inside parentheses does not split, and "and then" inside them does not either. */
export function biographyClauses(said: string): string[] {
  const masked = maskParens(said)
  const cuts = [0]
  const re = /(?<=[.!])\s+|\s+\bbut\b\s+|\)\s*then\s+|\s+\bthen\s+(?=she\b|he\b|they\b|i\b)|\s+\band\s+(?=i\s+saw\b|she\b|he\b|they\b)/gi
  for (const m of masked.matchAll(re)) cuts.push((m.index ?? 0) + m[0].length)
  cuts.push(said.length)
  const out: string[] = []
  for (let i = 0; i < cuts.length - 1; i++) {
    const clause = said.slice(cuts[i], cuts[i + 1]).replace(/\s+/g, " ").trim()
    if (clause.replace(/[^\p{L}\p{N}]/gu, "").length >= 3) out.push(clause)
  }
  return out
}

function titlePhrase(raw: string): string {
  return raw
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w, i) => {
      const bare = w.toLowerCase()
      if (ABBR.has(bare)) return w.length <= 3 ? bare.toUpperCase() : bare.charAt(0).toUpperCase() + bare.slice(1)
      if (i > 0 && SMALL.has(bare)) return bare
      return bare.charAt(0).toUpperCase() + bare.slice(1)
    })
    .join(" ")
}

function niceBits(raw: string): string {
  return raw
    .replace(/\bi think\b[\s\S]*$/i, "")
    .replace(/[?]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b[\p{L}’']+\b/gu, (w) => {
      const bare = w.toLowerCase()
      if (ABBR.has(bare)) return bare.toUpperCase()
      if (SMALL.has(bare) || ORDINARY.has(bare)) return bare
      return bare.charAt(0).toUpperCase() + bare.slice(1)
    })
}

/** One sighting, in a short line. The full words stay on the note. */
function sightLine(clause: string): string {
  const paren = /\(([^)]*)\)/.exec(clause)?.[1]
  const aside = paren
    ? niceBits(paren)
        .replace(/\s+and then\s+/i, ", then ")
        .replace(/\s+and\s*$/i, "")
        .replace(/[.,\s]+$/g, "")
    : ""
  if (/\bhang/i.test(clause)) {
    const city = /\b((?:new york|nyc|brooklyn|manhattan|queens|london|paris|boston|chicago))\b/i.exec(clause)?.[1]
    const where = city ? titlePhrase(city) : ""
    return `Hung out${where ? ` in ${where}` : ""}${aside ? ` (${aside})` : ""}`.replace(/\s+/g, " ").trim()
  }
  if (/\b(?:was|were)\s+there\b/i.test(clause)) {
    const when = /\b(?:at|on)\s+((?:the\s+)?\d{1,2}(?:st|nd|rd|th)?\s+of\s+\w+|\w+\s+\d{1,2}(?:st|nd|rd|th)?)/i.exec(clause)?.[1]
    return when ? `There on ${niceBits(when)}` : "There with them"
  }
  const show = /\bat\s+(?:the\s+)?(.+?)\s+show\b/i.exec(clause)?.[1]
  const place = /\bin\s+(nyc|ny|new york|brooklyn|manhattan)\b/i.exec(clause)?.[1]
  if (show) return `Saw them again at the ${titlePhrase(show)} show${place ? ` in ${titlePhrase(place)}` : ""}`
  return niceBits(clause.replace(/^(?:i|we)\s+saw\s+(?:her|him|them)\s+/i, "Saw them ").replace(/^(?:she|he|they)\s+/i, ""))
}

function dayOf(clause: string, now: Date): { on: string; loose: boolean; phrase: string } | null {
  const day = findDay(clause, now, "past")
  if (day) return { on: day.iso, loose: false, phrase: clause.slice(day.start, day.end).trim() }
  const month = monthMention(clause, now)
  if (month) return { on: month.on, loose: true, phrase: month.phrase }
  return null
}

/** True when the words tell more than one time you saw them, so the note is not pinned to one of those days. */
export function severalSightings(said: string): boolean {
  return biographyClauses(said).filter((c) => SAW.test(c)).length >= 2
}

function factsOf(said: string): string[] {
  const out: string[] = []
  const job = /\b(?:works|worked|working)\s+as\s+(?:(an?|the)\s+)?([^.,;\n]+?)(?=\s+and\s+(?:lives|is|has|her|his|their)\b|[.]|$)/i.exec(said)
  if (job?.[2]) out.push(`Works as ${job[1] ? `${job[1].toLowerCase()} ` : ""}${titlePhrase(job[2])}`)
  const known = /\bknown\b(?:\s+\w+){0,6}\s+since\s+([^.,;\n]+?)(?=\s+but\b|[.]|$)/i.exec(said)
  if (known?.[1]) {
    const loose = /\bloosely\b/i.test(known[0]) ? "loosely " : ""
    out.push(`Known ${loose}since ${known[1].trim().toLowerCase()}`)
  }
  return out
}

/** Sightings and standing notes read from a biography. Empty when the words say neither. */
export function personFileProposals(said: string, now = new Date()): ExpertProposal[] {
  const out: ExpertProposal[] = []
  const seenText = new Set<string>()
  for (const clause of biographyClauses(said)) {
    if (!SAW.test(clause) || /^(?:what|who|why|how|when|where)\b/i.test(clause)) continue
    const text = sightLine(clause)
    const key = text.toLowerCase()
    if (!text || seenText.has(key)) continue
    seenText.add(key)
    const day = dayOf(clause, now)
    out.push({
      id: proposalId(),
      kind: "seen",
      text,
      ...(day ? { on: day.on, onBy: "said" as const, loose: day.loose || undefined, onWhy: [`your words: "${day.phrase}"${day.loose ? " — the day was not said, so this is the 1st" : ""}`] } : { onWhy: ["No day in your words. Set one to keep this sighting, or leave it and the note still has it."] }),
      state: "open",
    })
  }
  for (const text of factsOf(said)) {
    out.push({ id: proposalId(), kind: "fact", text, state: "open" })
  }
  return out
}
