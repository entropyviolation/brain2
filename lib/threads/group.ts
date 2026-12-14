/**
 * lib/threads/group.ts — Groups and who is in them, read from what is already in the vault (pure)
 *
 * A group is a Thread (`docs/BRAIN_MODEL_PLAN.md` §4): a band, a crew, a team, a club. Nobody types a group in.
 * It is said in passing on a person's page ("he is the lead singer in a band called <name>", "in <name> also"),
 * or kept as a Group item with `member-of` links. This reads both and compiles who is in which group, with the
 * part they play, on every read. Each membership keeps the sentence it came from (law 2) and the day it was said.
 *
 * Code names classes of words (roles, instruments, kinds of group), never a group or a person. A later dated
 * sentence wins over an earlier one, so "left <name>" after "plays bass in <name>" ends the membership.
 */

import type { Task } from "@/lib/types"

export const GROUP_TYPE_ID = "group"
/** The Group item's kind: "band", "crew", "team" … */
export const GROUP_KIND_ATTR = "groupKind"

/** Kinds of group a line can name. */
const KINDS = "band|group|crew|collective|team|club|choir|orchestra|ensemble|duo|trio|quartet|troupe|label|studio|company|organization|org"
const KIND_RE = new RegExp(`\\b(${KINDS})\\b`, "i")

/**
 * Roles and instruments, longest first so "lead singer" beats "singer". `say` is how the role is written back.
 */
const ROLES: { re: RegExp; say: string }[] = [
  [/\blead (?:singer|vocals?|vocalist)\b|\bfront ?(?:man|woman|person)\b|\bsings? lead\b/, "lead singer"],
  [/\bbacking vocals?\b|\bharmon(?:y|ies)\b/, "backing vocals"],
  [/\blead guitar(?:ist)?\b/, "lead guitar"],
  [/\brhythm guitar(?:ist)?\b/, "rhythm guitar"],
  [/\bbass(?:ist| guitar| player)?\b/, "bass"],
  [/\bguitar(?:ist| player)?s?\b/, "guitar"],
  [/\bdrum(?:mer|s|ming)?\b/, "drums"],
  [/\bpercussion(?:ist)?\b/, "percussion"],
  [/\bkey(?:s|board|boards|boardist)\b|\bpian(?:o|ist)\b/, "keys"],
  [/\bsynths?\b/, "synth"],
  [/\bviolin(?:ist)?\b|\bfiddle\b/, "violin"],
  [/\bcell(?:o|ist)\b/, "cello"],
  [/\bsax(?:ophone|ophonist)?\b|\btrumpet\b|\bhorns?\b/, "horns"],
  [/\bsing(?:er|s|ing)?\b|\bvocal(?:s|ist)\b/, "vocals"],
  [/\bdj\b/, "DJ"],
  [/\bproducer\b|\bproduces\b/, "producer"],
  [/\btour manager\b/, "tour manager"],
  [/\bmanag(?:er|es)\b/, "manager"],
  [/\bsongwriter\b|\bwrites (?:the )?songs\b/, "songwriter"],
].map(([re, say]) => ({ re: new RegExp((re as RegExp).source, "i"), say: say as string }))

/** A line that says the person is out of the group now. */
const ENDED = /\b(?:left|quit|no longer|not in\b.*\banymore|used to (?:be|play|sing)|was in|former(?:ly)?|kicked out|out of)\b/i
/** Words that put the person in the group: "in", "of", "joined", "plays", a role. */
const IN_GROUP = /\b(?:in|of|for|with|joined|member|members|plays?|sings?|drums|is on|part of)\b/i

/** Sentences about someone else, or about you, are not about this person's place in a group. */
const NOT_THEM = /^\s*(?:you|i|we|my|our|me)\b/i

export interface GroupDeclared {
  name: string
  kind: string
  itemId?: string
  /** Where it was said: an item id and the words. */
  from: { itemId: string; quote: string; date?: string }[]
}

export interface Membership {
  personId: string
  group: string
  role?: string
  /** False when the latest sentence says they left. */
  current: boolean
  /** The latest sentence, the day it was said ("" when undated), and where. */
  quote: string
  date: string
  where: "notes" | "note-log" | "link"
}

export interface Sentence {
  itemId: string
  text: string
  /** YYYY-MM-DD, or "" for standing notes with no day. */
  date: string
  where: "notes" | "note-log"
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim()
export const groupKey = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()

/** Every sentence on a person's page: the standing Notes attribute, then the dated notes, oldest first. */
export function pageSentences(p: Pick<Task, "id" | "attributes" | "noteLog" | "personProfile">): Sentence[] {
  const out: Sentence[] = []
  const split = (text: string) =>
    text
      .split(/\n+|(?<=[.!?])\s+/)
      .map(clean)
      .filter((s) => s.length > 2)
  const notes = p.attributes?.notes
  if (typeof notes === "string") for (const s of split(notes)) out.push({ itemId: p.id, text: s, date: "", where: "notes" })
  const logs = [...(p.noteLog ?? []), ...(p.personProfile?.noteLog ?? [])].filter((n) => n?.text)
  logs.sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""))
  for (const n of logs) for (const s of split(n.text)) out.push({ itemId: p.id, text: s, date: n.date ?? "", where: "note-log" })
  return out
}

/** The name after "a band called …": up to four words, stopped by punctuation or a small joining word. */
const NAME_AFTER = /^["“']?([\p{L}\p{N}][\p{L}\p{N}&'.-]*(?:\s+(?!(?:and|who|with|that|which|since|but|in|at|for|from|we|he|she|they|is|was|are|were|also|too|now|then|so)\b)[\p{L}\p{N}][\p{L}\p{N}&'.-]*){0,3})/iu
const CALLED = new RegExp(`\\b(${KINDS})\\s+(?:called|named)\\s+`, "ig")
const IS_A = new RegExp(`^["“']?([\\p{Lu}\\p{N}][\\p{L}\\p{N}&'.-]*(?:\\s+[\\p{Lu}\\p{N}][\\p{L}\\p{N}&'.-]*){0,3})["”']?\\s+(?:is|are)\\s+(?:a|an|my|our|his|her|their)\\b[^.]{0,40}?\\b(${KINDS})\\b`, "u")

/** Groups said by name in a sentence: "a band called X", "X is a band". */
export function declaredIn(text: string): { name: string; kind: string }[] {
  const out: { name: string; kind: string }[] = []
  for (const m of text.matchAll(CALLED)) {
    const rest = text.slice(m.index! + m[0].length)
    const name = NAME_AFTER.exec(rest)?.[1]?.replace(/[.'-]+$/, "")
    if (name) out.push({ name, kind: m[1]!.toLowerCase() })
  }
  const isA = IS_A.exec(text)
  if (isA) out.push({ name: isA[1]!, kind: isA[2]!.toLowerCase() })
  return out
}

/** "Foxtide" beats "foxtide": a name with a capital is how it is written. */
function betterSpelling(a: string, b: string): string {
  const caps = (s: string) => (s.match(/\p{Lu}/gu) ?? []).length
  return caps(b) > caps(a) ? b : a
}

/** The groups the vault knows: Group items, and groups declared on anyone's page. */
export function declaredGroups(items: readonly Task[]): GroupDeclared[] {
  const byKey = new Map<string, GroupDeclared>()
  const add = (name: string, kind: string, from: GroupDeclared["from"][number] | null, itemId?: string) => {
    const key = groupKey(name)
    if (!key || key.length < 2) return
    const had = byKey.get(key)
    if (had) {
      had.name = itemId ? name : betterSpelling(had.name, name)
      if (itemId) had.itemId = itemId
      if (from) had.from.push(from)
      if (had.kind === "group" && kind !== "group") had.kind = kind
      return
    }
    byKey.set(key, { name, kind, ...(itemId ? { itemId } : {}), from: from ? [from] : [] })
  }
  for (const t of items) {
    if (t.type === GROUP_TYPE_ID && t.title) {
      const kind = typeof t.attributes?.[GROUP_KIND_ATTR] === "string" ? String(t.attributes[GROUP_KIND_ATTR]) : "group"
      add(t.title, kind || "group", null, t.id)
    }
  }
  for (const t of items) {
    if (t.type !== "person") continue
    for (const s of pageSentences(t)) for (const d of declaredIn(s.text)) add(d.name, d.kind, { itemId: t.id, quote: s.text, ...(s.date ? { date: s.date } : {}) })
  }
  return [...byKey.values()]
}

/** True when `name` is said in `text` as whole words. */
export function says(text: string, name: string): boolean {
  const key = groupKey(name)
  return !!key && ` ${groupKey(text)} `.includes(` ${key} `)
}

export function roleIn(text: string): string | undefined {
  return ROLES.find((r) => r.re.test(text))?.say
}

/**
 * Who is in which group. People's sentences that name a known group with "in", "of", "plays", a role…;
 * `member-of` links to a Group item. One membership per person and group: the latest sentence says whether
 * it still holds, and the role is the latest one said.
 */
export function readMemberships(items: readonly Task[], groups: readonly GroupDeclared[]): Membership[] {
  const byId = new Map(items.map((t) => [t.id, t]))
  const out = new Map<string, Membership>()
  const put = (m: Membership) => {
    const key = `${m.personId}|${groupKey(m.group)}`
    const had = out.get(key)
    if (!had) return void out.set(key, m)
    // Later wins; a role said once is kept until another is said.
    if (m.date >= had.date) out.set(key, { ...m, ...(m.role ? {} : had.role ? { role: had.role } : {}) })
    else if (!had.role && m.role) had.role = m.role
  }
  for (const p of items) {
    if (p.type !== "person") continue
    for (const link of p.links ?? []) {
      if (link.relation !== "member-of") continue
      const g = byId.get(link.targetId)
      if (g?.title) put({ personId: p.id, group: g.title, current: true, quote: `member of ${g.title}`, date: "", where: "link" })
    }
    for (const s of pageSentences(p)) {
      if (NOT_THEM.test(s.text)) continue
      for (const g of groups) {
        if (!says(s.text, g.name)) continue
        const at = s.text.toLowerCase().indexOf(g.name.toLowerCase())
        const before = at > 0 ? s.text.slice(0, at) : s.text
        const role = roleIn(s.text)
        if (!role && !IN_GROUP.test(before) && !ENDED.test(before)) continue
        put({ personId: p.id, group: g.name, ...(role ? { role } : {}), current: !ENDED.test(s.text), quote: s.text, date: s.date, where: s.where })
      }
    }
  }
  return [...out.values()]
}

export const kindOf = (text: string): string | undefined => KIND_RE.exec(text)?.[1]?.toLowerCase()
