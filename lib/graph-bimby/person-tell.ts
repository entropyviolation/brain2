/**
 * lib/graph-bimby/person-tell.ts — A plain statement about someone you know, read as "Tell BIM about them" (pure)
 *
 * "There is only one Carl, Carl Jung, my boyfriend who I met on June 6th 2021 … He is the lead
 * singer in a band called Foxtide." has no lead, so it used to be logged whole, and the Passing BIMBY read
 * "dating ever, 1 h" out of it. Here code finds the one person the line is about and checks that it says
 * something that belongs on their page: how they are to you, when you met, where they live, contact details,
 * a birthday, "there is only one X", a life you share, or a stable fact ("is a …", "works at …"). Then the
 * line goes to the Graph BIMBY's card, exactly as if the GRAPH tab's Tell key had named them.
 *
 * Left alone: questions, lines that name nobody or two different people, and lines whose only read is a day
 * you saw them, a to-do, or a fact with a day or a clock in it ("Carl is coming home at 5"), which the
 * tell, before and social lanes own.
 */

import { findDay } from "@/lib/ingest/bim-tell"
import { readAbout, type GraphRead, type Subject } from "./parse"

export interface PersonName {
  id: string
  title: string
  /** Title, full name and nicknames. */
  names: string[]
}

const norm = (s: string) => s.toLowerCase().replace(/[’']s\b/g, "").replace(/[-_.]+/g, " ").replace(/\s+/g, " ").trim()
const words = (s: string) => ` ${norm(s).replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim()} `
const isSelf = (p: PersonName) => p.names.some((n) => ["self", "me", "myself"].includes(norm(n)))

/**
 * A person whose every name is also a name of a richer person ("Carl" beside "Carl Jung", whose
 * nickname is Carl) is the same person under a shorter name: a twin. Two people with a name each that the
 * other lacks ("Margaret Mead", "Margaret Anne Smith") are not twins. Same rule as `collapseSameName`
 * (`lib/bim-flow/entity-link.ts`).
 */
export function isTwinOf(stub: PersonName, owner: PersonName): boolean {
  if (stub.id === owner.id) return false
  const own = new Set(owner.names.map(norm))
  const mine = [...new Set(stub.names.map(norm))].filter(Boolean)
  // Two items with exactly the same names are twins both ways; the caller's subject is the owner.
  return mine.length > 0 && mine.every((n) => own.has(n))
}

/** The twins of `owner` among `people`. */
export const twinsOf = (owner: PersonName, people: readonly PersonName[]): PersonName[] => people.filter((p) => !isSelf(p) && isTwinOf(p, owner))

/** People named in the line, twins folded into their owner. A full name beats one word of it. */
export function peopleNamed(text: string, people: readonly PersonName[]): PersonName[] {
  const line = words(text)
  const hits: { p: PersonName; score: number }[] = []
  for (const p of people) {
    if (isSelf(p)) continue
    let best = 0
    for (const n of p.names) {
      const full = words(n).trim()
      if (full.length >= 3 && line.includes(` ${full} `)) best = Math.max(best, 100 + full.length)
      else for (const w of full.split(" ")) if (w.length >= 3 && line.includes(` ${w} `)) best = Math.max(best, w.length)
    }
    if (best >= 100) hits.push({ p, score: best })
  }
  if (!hits.length) return []
  hits.sort((a, b) => b.score - a.score || b.p.names.length - a.p.names.length)
  const out: PersonName[] = []
  for (const h of hits) {
    if (out.some((o) => isTwinOf(h.p, o))) continue
    // A name inside a longer name already taken ("Carl" inside "Hugh Carl Friend") is not a second person.
    if (out.some((o) => o.names.some((n) => h.p.names.every((m) => words(n).includes(words(m)))))) continue
    out.push(h.p)
  }
  return out
}

const QUESTION = /\?\s*$|^\s*(?:what|whats|what's|when|where|who|whom|whose|why|how|did|does|do|is|are|was|were|has|have|can|could|should|would|will|tell me|show me|describe|remind me)\b/i
const CLOCK = /\b\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)\b|\b\d{1,2}:\d{2}\b|\b(?:tonight|today|tomorrow|this (?:morning|afternoon|evening|week))\b/i
const STABLE = /\b(?:is|was|are)\s+(?:a|an|the|my|from|originally|in a band|allergic|vegan|vegetarian|older|younger)\b|\b(?:works|worked|studies|studied|grew up|plays|lives with|has (?:a|two|three) )\b/i

/** True when a read belongs on a person page; seen days and to-dos alone do not make a line a tell. */
function pageRead(r: GraphRead): boolean {
  switch (r.kind) {
    case "relation":
    case "kin":
    case "met":
    case "same":
    case "place":
    case "contact":
    case "birthday":
      return true
    case "fact":
      return /^You and /.test(r.text) || (STABLE.test(r.quote) && !CLOCK.test(r.quote) && !findDay(r.quote, new Date(), "past"))
    default:
      return false
  }
}

export interface PersonTold {
  person: PersonName
  reads: GraphRead[]
}

/**
 * The person a plain statement is about, when it says something for their page. Null for anything else.
 * `subjectOf` gives the Subject the Graph BIMBY reads with (person, project flags).
 */
export function findPersonTold(text: string, people: readonly PersonName[], now: Date): PersonTold | null {
  const t = text.trim()
  if (!t || t.length < 12 || QUESTION.test(t)) return null
  const named = peopleNamed(t, people)
  if (named.length !== 1) return null
  const person = named[0]!
  const subject: Subject = { id: person.id, name: person.title, person: true, names: person.names }
  const { reads } = readAbout(t, subject, people.filter((p) => p.id !== person.id).map((p) => ({ id: p.id, name: p.title })), now)
  if (!reads.some(pageRead)) return null
  return { person, reads }
}
