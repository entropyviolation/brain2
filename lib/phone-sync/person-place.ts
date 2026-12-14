/**
 * lib/phone-sync/person-place.ts — "Marie's house": a place that belongs to a person you know (pure)
 *
 * Why (2026-12-14, live): "when did I last go to Marie's house?" was looked up on the public map by name, and
 * Photon answered with three houses called "Marie's House" in Croatia, England and Malibu. A person's house is
 * not on the map by name. It is on their page (`personProfile.address`, or a Location linked `lives-in`), and when
 * it is not, the only one who knows is you: BIM asks once, and the next line ("Marie's house is 12 Elm St (Marie
 * is Irene's mom)") is read here, kept on a Graph card, and used to answer the question that was waiting.
 *
 * A rule names a class of line ("<name>'s <house word>"), never one person.
 */

/** Words for a place that belongs to someone. */
export const PERSON_PLACE_WORDS = "house|home|place|apartment|apt|flat|condo|work|office|studio|shop|farm|cabin"
const OWNED = new RegExp(`^(.{2,40}?)['’\`]s\\s+(${PERSON_PLACE_WORDS})$`, "i")
/** "my mom's house" is a person by relation, not by name: left to the map and the pens. */
const NOT_A_NAME = /^(?:my|your|our|the|a|an|his|her|their)\b/i

export interface PersonPlace {
  /** The name as said ("Marie"). */
  who: string
  /** The house word ("house"). */
  what: string
}

/** The person and house word in a place query ("Marie's house"). Null for any other place. */
export function readPersonPlace(query: string): PersonPlace | null {
  const m = OWNED.exec(query.trim().replace(/\s+/g, " "))
  if (!m) return null
  const who = m[1]!.trim()
  if (NOT_A_NAME.test(who) || !/\p{L}{2,}/u.test(who)) return null
  return { who, what: m[2]!.toLowerCase() }
}

/** A street address: a house number and a word, or a street word. */
const STREET = /\b(?:st|street|ave|avenue|rd|road|dr|drive|blvd|boulevard|ln|lane|way|ct|court|pl|place|pkwy|parkway|ter|terrace|cir|circle|hwy|highway|trl|trail|loop|row|sq|square)\b/i
export function looksLikeAddress(text: string): boolean {
  const t = text.trim()
  if (t.length < 6 || t.length > 160) return false
  return /^\d{1,6}[a-z]?\s+\p{L}/iu.test(t) || (/\d/.test(t) && STREET.test(t))
}

export interface PlaceTell extends PersonPlace {
  address: string
  /** What else the line said, as sentences for the person's card ("Marie is Irene's mom."). */
  more: string[]
}

const tidy = (s: string) => s.replace(/\s+/g, " ").replace(/^[\s,;:-]+|[\s,;:.!-]+$/g, "").trim()

/** "irene's mom" → "Irene's mom": the Graph BIMBY reads an unknown owner by its capital letter. */
export function capitalizeOwners(sentence: string, names: readonly string[] = []): string {
  let out = sentence.replace(/\b(\p{Ll})(\p{L}+)(['’]s)\b/gu, (_, a: string, b: string, s: string) => `${a.toUpperCase()}${b}${s}`)
  for (const n of names) {
    if (!n) continue
    const esc = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    out = out.replace(new RegExp(`\\b${esc}\\b`, "gi"), n[0]!.toUpperCase() + n.slice(1))
  }
  return out
}

/**
 * "Marie's house is 12 Elm Drive Springfield (marie is irene's mom)", or, while BIM waits on where a
 * person's place is, a bare address ("3278 Elm Drive"). Brackets and sentences after the address are `more`.
 * Null for any other line.
 */
export function readPlaceTell(text: string, waiting?: PersonPlace | null): PlaceTell | null {
  const t = text.trim().replace(/\s+/g, " ")
  if (!t || t.length > 400 || /\?\s*$/.test(t)) return null
  const more: string[] = []
  const flat = t.replace(/\(([^)]*)\)/g, (_, inner: string) => {
    if (tidy(inner)) more.push(tidy(inner))
    return " "
  })
  // The address runs to the first sentence end that is not an abbreviation ("Dr.", "St.").
  const cut = (s: string): string => {
    const parts = s.split(/(?<!\b(?:st|dr|rd|ave|ln|ct|blvd|pl|apt|ste|mt|ft))[.;!]\s+/i)
    for (const p of parts.slice(1)) if (tidy(p)) more.push(tidy(p))
    return tidy(parts[0] ?? "")
  }
  const said = new RegExp(`^(.{2,40}?)['’\`]s\\s+(${PERSON_PLACE_WORDS})\\s+(?:address\\s+)?(?:is|=|:)\\s+(?:at\\s+|on\\s+|in\\s+)?(.+)$`, "i").exec(flat.trim())
  if (said) {
    const who = said[1]!.trim()
    if (NOT_A_NAME.test(who)) return null
    const address = cut(said[3]!)
    if (!looksLikeAddress(address)) return null
    return { who, what: said[2]!.toLowerCase(), address, more: more.map((m) => sentenceOf(m, [who])) }
  }
  if (!waiting) return null
  const bare = cut(flat.replace(/^\s*(?:it'?s|its|that'?s|at|she|he|they)\s+(?:lives?\s+)?(?:at\s+|on\s+)?/i, ""))
  if (!looksLikeAddress(bare)) return null
  return { ...waiting, address: bare, more: more.map((m) => sentenceOf(m, [waiting.who])) }
}

const sentenceOf = (s: string, names: readonly string[]) => {
  const c = capitalizeOwners(tidy(s), names)
  return c ? `${c[0]!.toUpperCase()}${c.slice(1)}.` : ""
}

/** A person record as the place lookup needs it. */
export interface PlacePerson {
  id: string
  title: string
  names: string[]
  address?: string
  lat?: number
  lng?: number
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim()

/** The person a name means: a whole name first, then a first name that only one person has. */
export function personByName(who: string, people: readonly PlacePerson[]): PlacePerson | null {
  const key = norm(who)
  if (!key) return null
  const whole = people.filter((p) => p.names.some((n) => norm(n) === key))
  if (whole.length === 1) return whole[0]!
  if (whole.length > 1) return whole.find((p) => p.address) ?? whole[0]!
  const first = people.filter((p) => p.names.some((n) => norm(n).split(" ")[0] === key))
  if (first.length === 1) return first[0]!
  return null
}
