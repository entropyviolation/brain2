/**
 * lib/ingest/bim-gather.ts — Everything a mixed line says, besides what a lane files (the Gather readers)
 *
 * Fan-out (`bim-fanout.ts`) hands each part of a line to the lane that files it. A line also says things no lane
 * files: who was there ("Ada's been over for a while"), where ("mostly in the bedroom"), what was going on ("I
 * was scrolling", "hanging with them"), a wish ("would really really like to go get ice cream with Ada and Carl"),
 * and how hard it was said ("realllly", "omgggg"). These readers pull that out of the clauses, so the reply can
 * answer it and the Day Log gets the whole picture (`daySummary`). Pure: no stores, no models.
 */

/** Words after "with" that are not a person. */
const NOT_PERSON = new Set(
  ("them him her me you us everyone everybody people friends family the my a an some it this that all both " +
    // Words that count or point, never a name: "come up with more designs", "with any luck".
    "more most less any another other others each every few many much several no none our your their his its these those what which new old lots lot " +
    "feeling feelings").split(" "),
)

const cap = (w: string) => (w ? w[0]!.toUpperCase() + w.slice(1) : w)
/** "reallllly" → "really", for reading only. */
export const unstretch = (s: string) => s.replace(/(\p{L})\1{2,}/gu, "$1$1")

/** "Ada and Carl", "Ada, Carl and Jo" → names, capitalised. Stops at the first word that is not a name. */
function namesIn(run: string): string[] {
  const out: string[] = []
  for (const w of run.split(/\s*(?:,|\band\b|&)\s*/i)) {
    const name = w.trim().split(/\s+/)[0] ?? ""
    if (!/^\p{L}{2,}$/u.test(name) || NOT_PERSON.has(name.toLowerCase())) break
    out.push(cap(name.toLowerCase()))
  }
  return out
}

const WITH = /\bwith\s+(\p{L}+(?:\s*(?:,|and|&)\s*\p{L}+)*)/giu
const OVER = /\b(\p{L}{2,})(?:'s|\s+(?:has|is|was))\s+(?:been\s+)?(?:over|here|around|staying)\b|\b(\p{L}{2,})\s+came\s+over\b/giu

/** People named in a clause: "with Ada and Carl", "Ada's been over". */
/** "no prob with entropy", "happy with the cover", "done with brain2": "with" after these is about a thing, not company. */
const NOT_COMPANY = /\b(?:no\s+)?(?:probs?|problems?|issues?|done|happy|fine|ok(?:ay)?|wrong|deal(?:ing)?|dealt|wrap(?:ped)?|bored|obsessed|annoyed|mad|upset|satisfied|stuck|struggling|messing|playing|working|come\s+up|came\s+up|coming\s+up|put\s+up|along)\s*$/i

export function peopleIn(clause: string): string[] {
  const out: string[] = []
  for (const m of clause.matchAll(WITH)) if (!NOT_COMPANY.test(clause.slice(0, m.index!))) out.push(...namesIn(m[1]!))
  for (const m of clause.matchAll(OVER)) {
    const n = (m[1] ?? m[2])!.toLowerCase()
    if (!NOT_PERSON.has(n) && !/^(?:it|that|this|he|she|they|i|we|there|time|day)$/.test(n)) out.push(cap(n))
  }
  return [...new Set(out)]
}

const PLACE = /\b(?:in|at|on)\s+(?:the|my|our)\s+(bedroom|living\s*room|kitchen|office|studio|bathroom|car|back\s*yard|yard|couch|bed|garage|porch|balcony|patio|desk)\b/i

/** Where the person was, when the clause says a room: "mostly in the bedroom" → "bedroom". */
export function placeIn(clause: string): string | null {
  const m = PLACE.exec(clause)
  return m ? m[1]!.toLowerCase().replace(/\s+/g, " ") : null
}

export interface Doing {
  what: string
  when: "before" | "now"
}

/** What was going on, said in passing: "I was scrolling", "hanging with them", "now working on brain2". */
export function doingIn(clause: string, people: readonly string[] = []): Doing[] {
  const c = unstretch(clause)
  const out: Doing[] = []
  const was = /\b(?:i|we)\s+(?:was|were)\s+(\p{L}+ing)\b(?:\s+(?:on|at)\s+(\S+))?/iu.exec(c)
  if (was) out.push({ what: was[1]!.toLowerCase() + (was[2] ? ` ${was[2].replace(/[.,!]+$/, "")}` : ""), when: "before" })
  const hang = /\bhang(?:ing|in'?)?\s+(?:out\s+)?with\s+(\p{L}+(?:\s+(?:and|&)\s+\p{L}+)*)/iu.exec(c)
  if (hang) {
    const named = namesIn(hang[1]!)
    const who = named.length ? named : people
    out.push({ what: who.length ? `hanging out with ${listOf(who)}` : "hanging out", when: "before" })
  }
  const now = /\bnow\s+((?:working\s+on|\p{L}+ing)\b.*)$/iu.exec(c)
  if (now) out.push({ what: now[1]!.replace(/[\s.,!]+$/, "").toLowerCase(), when: "now" })
  return out
}

export interface Wish {
  /** The thing wished for, with who it is with: "go get ice cream from ans with Ada and Carl". */
  what: string
  people: string[]
}

const WISH =
  /\b(?:i\s+)?(?:would|'d|wo?uld)\s+(?:(?:really|so|just|love|totally)\s+)*(?:like|love)\s+to\s+(.+)|\bdying\s+to\s+(.+)|\bi\s+wish\s+(?:i|we)\s+could\s+(.+)|\b(?:i\s+)?(?:(?:really|so)\s+)*(?:wanna|want\s+to)\s+(?!(?:get|find|buy|order)\b)(go\b.+|hang\b.+|see\b.+|visit\b.+|have\b.+|try\b.+|(?:fix|add|make|redo|change|tweak|finish|build|write|draw|design|paint|record|test)\b.+)/i

/** A wish to do something, not a thing to buy: "would really really like to go get ice cream with Ada". */
export function readWish(clause: string): Wish | null {
  const c = unstretch(clause).replace(/\s+/g, " ")
  const m = WISH.exec(c)
  if (!m) return null
  let what = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? "").trim()
  what = what.replace(/[\s,]*\b(?:omg+|lol|haha+|pls|please|tho|rn)\b[\s!.]*$/i, "").replace(/[\s!.,]+$/, "")
  const people = peopleIn(what)
  if (people.length) what = what.replace(WITH, " ").replace(/\s+/g, " ")
  what = what
    .replace(/^go\s+(?:to\s+)?(?:go\s+)?and\s+/i, "go ")
    .replace(/^go\s+to\s+go\s+/i, "go ")
    .replace(/\s+to\s+go\s+and\s+/i, " ")
    .trim()
  if (what.split(/\s+/).length < 2) return null
  return { what: people.length ? `${what} with ${listOf(people)}` : what, people }
}

/** How hard the line is said: stretched words, "omg", "really really". 0 to 3. */
export function forceOf(text: string): number {
  const stretched = (text.match(/(\p{L})\1{2,}/gu) ?? []).length
  const omg = /\bomg+\b|!{2,}/i.test(text) ? 1 : 0
  const really = (unstretch(text).match(/\breally\b/gi) ?? []).length >= 3 ? 1 : 0
  return Math.min(3, stretched + omg + really)
}

export const listOf = (xs: readonly string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`)

export interface GatherContext {
  people: string[]
  places: string[]
  doing: Doing[]
  wishes: Wish[]
  force: number
}

/** The context of the whole line, read clause by clause. */
export function gatherContext(clauses: readonly string[], whole: string): GatherContext {
  const people: string[] = []
  const places: string[] = []
  const doing: Doing[] = []
  const wishes: Wish[] = []
  for (const c of clauses) {
    for (const p of peopleIn(c)) if (!people.includes(p)) people.push(p)
    const place = placeIn(c)
    if (place && !places.includes(place)) places.push(place)
    doing.push(...doingIn(c, people))
    const w = readWish(c)
    if (w) wishes.push(w)
  }
  return { people, places, doing, wishes, force: forceOf(whole) }
}

/** True when the context holds anything worth saying back or keeping. */
export const hasContext = (g: GatherContext) => !!(g.people.length || g.places.length || g.doing.length || g.wishes.length)

/**
 * The line as one day-summary row for the Day Log: who, where, what was going on, what was filed, what is wished.
 * `filed` is each part's plain label ("smoked a cig", "mac salad, Stella").
 */
export function daySummary(g: GatherContext, filed: readonly string[], at: string): string {
  const bits: string[] = []
  if (g.people.length) bits.push(`with ${listOf(g.people)}`)
  if (g.places.length) bits.push(`in the ${listOf(g.places)}`)
  const before = g.doing.filter((d) => d.when === "before").map((d) => d.what)
  const now = g.doing.filter((d) => d.when === "now").map((d) => d.what)
  if (before.length) bits.push(`had been ${listOf(before)}`)
  if (now.length) bits.push(`now ${listOf(now)}`)
  bits.push(...filed)
  if (g.wishes.length) bits.push(`wants to ${listOf(g.wishes.map((w) => w.what))}`)
  return `BIM fan-out read at ${at}: ${bits.join(" · ")}`
}
