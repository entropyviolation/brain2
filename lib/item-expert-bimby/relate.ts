/**
 * lib/item-expert-bimby/relate.ts — A stated relationship, read as a link to offer (pure)
 *
 * "Ada Lovelace is dating Carl Jung", said to the Item Expert on Ada's page, is a
 * relation the vault already names (`dating`). The other item is used when one
 * with that name exists, and offered as a new one when it does not: a person for
 * a person-to-person relation, a place for "lives in", and the relation's own
 * target type otherwise. The same reading works on any item type the relation
 * allows ("Finish CDs is part of the Studio notes", "this shows Ada Lovelace").
 *
 * Nothing here writes. The card in the expert chat is the write, and only after
 * Apply (`apply.ts`).
 */

import type { RelationDef } from "@/lib/links"
import { buildPhraseTable, normalizePhrase, type PhraseTable } from "@/lib/graph/extract/relation-phrases"
import { itemTitle } from "@/lib/item-utils"
import { relationWord, type RelationWord } from "@/lib/person-relations"
import type { Task } from "@/lib/types"
import { proposalId, type ExpertProposal } from "./propose"

export interface RelateItem {
  id: string
  title: string
  type?: string
  /** Title, full name and nicknames. */
  names: string[]
  /** True for a person item, so "she" and "her" mean this item. */
  person: boolean
  links?: { relation: string; targetId: string }[]
}

const QUESTION = /\?\s*$|^(?:what|whats|what's|why|how|when|where|who|whom|whose|which|tell me|show me|explain|describe|list)\b/i
const NEGATED = /\b(?:not|never|no longer)\b|n't\b/i
const PLACE_IDS = new Set(["lives-in", "born-in", "grew-up-in", "located-in", "taken-at"])
const SMALL = new Set(["of", "de", "van", "da", "la", "le", "di", "del", "von", "st"])
const BAD = new Set([
  "and", "or", "but", "with", "for", "from", "about", "into", "to", "in", "on", "at", "by", "as", "if",
  "not", "never", "just", "also", "really", "then", "than", "my", "our", "their", "his", "her", "its",
  "your", "this", "that", "these", "those", "me", "you", "us", "him", "them", "it", "idea", "thing",
  "stuff", "way", "time", "someone", "somebody", "anyone", "people", "person", "friend", "guy", "girl",
  "design", "city", "town", "home", "house", "place", "area", "work", "job", "project", "one", "show",
])
const QUAL = "(?:(?:biological|birth|adoptive|adopted|step|half|real|ex|future|late)[\\s-]+)?"
const COPULA_TAIL = /(?:\s+(?:has|have|had)\s+been|\s+(?:is|are|was|were)|'s)\s*$/i
const GAP = "(?:\\s+(?:has|have|had)\\s+been|\\s+(?:is|are|was|were)|'s)?"

export function normRelateName(value: string): string {
  return value.toLowerCase().replace(/['’]/g, "").replace(/[-_.]+/g, " ").replace(/\s+/g, " ").trim()
}

const ABBR = new Set(["nyc", "ny", "la", "sf", "dc", "uk", "us", "usa"])

/** "carl jung" → "Carl Jung". A name already capitalized stays. A place code stays upper ("nyc" → "NYC"). */
export function presentRelateName(raw: string): string {
  const s = raw.replace(/\s+/g, " ").trim()
  if (ABBR.has(s.toLowerCase())) return s.toUpperCase()
  if (/[\p{Lu}]/u.test(s)) return s
  return s
    .split(" ")
    .map((w, i) => {
      const bare = w.toLowerCase()
      if (ABBR.has(bare)) return bare.toUpperCase()
      return i > 0 && SMALL.has(bare) ? bare : w.charAt(0).toUpperCase() + w.slice(1)
    })
    .join(" ")
}

export function typeWord(typeId: string): string {
  if (typeId === "location") return "place"
  return typeId.replace(/-/g, " ")
}

export function relateFrom(task: Pick<Task, "id" | "title" | "description" | "type" | "links" | "personProfile">): RelateItem {
  const title = itemTitle(task)
  const names = [title, task.personProfile?.fullName, ...(task.personProfile?.nicknames ?? [])].filter((n): n is string => !!n && n.trim().length >= 2)
  return {
    id: task.id,
    title,
    type: task.type,
    names: [...new Set(names.map((n) => n.trim()))],
    person: task.type === "person" || !!task.personProfile,
    links: task.links?.map((l) => ({ relation: l.relation, targetId: l.targetId })),
  }
}

/** One existing item with this name that the relation can point at, or none when two claim it. */
export function matchRelateItem(
  name: string,
  items: readonly RelateItem[],
  selfId: string,
  toTypes?: readonly string[],
): { item?: RelateItem; ambiguous: boolean } {
  const key = normRelateName(name)
  if (!key) return { ambiguous: false }
  const hits = items.filter((item) => item.id !== selfId && item.names.some((n) => normRelateName(n) === key))
  const allowed = hits.filter((item) => allows(toTypes, item.type))
  if (allowed.length === 1) return { item: allowed[0], ambiguous: false }
  if (allowed.length > 1) {
    const exact = allowed.filter((item) => normRelateName(item.title) === key)
    if (exact.length === 1) return { item: exact[0], ambiguous: false }
    return { ambiguous: true }
  }
  return { ambiguous: false }
}

function allows(types: readonly string[] | undefined, type: string | undefined): boolean {
  if (!types?.length) return true
  if (!type) return false
  return types.includes(type)
}

function statements(said: string): string[] {
  return said
    .split(/(?<=[.!?])\s+|\n+|;\s*/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.replace(/[^\p{L}\p{N}]/gu, "").length >= 3 && !QUESTION.test(s))
}

function wordOk(word: string): boolean {
  const bare = word.toLowerCase().replace(/[^a-z'-]/g, "")
  if (!bare || BAD.has(bare)) return false
  if (SMALL.has(bare)) return true
  return /^[\p{L}][\p{L}'’.-]*$/u.test(word)
}

/** The name after a relation phrase. Stops at "and", a comma, a clause, or a word that is not a name. */
function takeName(raw: string): string | null {
  let rest = raw.replace(/\s+/g, " ").trim()
  const quoted = /^["“']([^"”']{2,80})["”']/.exec(rest)
  if (quoted) rest = quoted[1]!
  rest = rest.replace(/^[("]+/, "")
  rest = rest.replace(/^(?:the|a|an)\s+/i, "")
  rest = rest.split(/\s+(?:who|which|that|because|when|while|and then|but)\s+/i)[0] ?? ""
  rest = rest.split(/\s+and\s+/i)[0] ?? ""
  rest = rest.split(",")[0] ?? ""
  rest = rest.replace(/[.,;:!?)"”']+$/g, "").trim()
  if (!rest) return null
  const words = rest.split(/\s+/)
  if (words.length > 6 || words.some((w) => !wordOk(w))) return null
  if (words.every((w) => SMALL.has(w.toLowerCase()))) return null
  if (words.length === 1 && words[0]!.replace(/[^\p{L}]/gu, "").length < 2) return null
  return words.join(" ")
}

/**
 * A new item's name has to read as a name: two words, a capital, or a place of
 * one word. `allowPlain` is a one-word name introduced with "named" or "called"
 * ("her boyfriend is named will").
 */
function nameOk(raw: string, makeType: string, allowPlain = false): boolean {
  const words = raw.split(/\s+/)
  const hasCap = /[\p{Lu}]/u.test(raw)
  if (words.some((w) => BAD.has(w.toLowerCase().replace(/[^a-z'-]/g, "")))) return false
  if (words.length >= 2) return true
  if (hasCap && words[0]!.length >= 2) return true
  const letters = words[0]!.replace(/[^\p{L}]/gu, "").length
  if (allowPlain && (makeType === "person" || makeType === "location") && letters >= 3) return true
  return makeType === "location" && letters >= 3
}

function typeFor(def: RelationDef): string {
  const tos = (def.toTypes ?? []).filter(Boolean)
  if (tos.length === 1) return tos[0]!
  if (PLACE_IDS.has(def.id)) return "location"
  if (tos.includes("location") && !tos.includes("person")) return "location"
  if (tos.includes("person")) return "person"
  if (tos.length > 1) return tos[0]!
  return "item"
}

function escape(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

interface Hit {
  relation: string
  other: string
  rest: string
  forward: boolean
  /** A one-word lowercase name that was introduced with "named" or "called". */
  plain?: boolean
  /** This link is about that person ("will lives in Greenwich"), not about this item. */
  holder?: string
}

interface World {
  self: RelateItem
  items: readonly RelateItem[]
  byId: Map<string, RelationDef>
  table: PhraseTable
  aliases: string[]
}

function subjectIsSelf(before: string, world: World): boolean {
  const b = before.replace(/\s+/g, " ").trim()
  if (NEGATED.test(b)) return false
  if (!b) return true
  if (/^(?:this|it)$/i.test(b) || new RegExp(`^(?:this|it)${GAP}$`, "i").test(b)) return true
  if (world.self.person && new RegExp(`^(?:she|he|they)${GAP}$`, "i").test(b)) return true
  if (/^(?:is|are|was|were)$/i.test(b)) return true
  return world.aliases.some((alias) => new RegExp(`(?:^|\\s)${escape(alias)}${GAP}$`, "i").test(b))
}

function nameAtEnd(head: string): string | null {
  const words = head.trim().split(/\s+/).filter(Boolean)
  const caps: string[] = []
  for (let i = words.length - 1; i >= 0 && caps.length < 4; i--) {
    const w = words[i]!
    if (/^[\p{Lu}][\p{L}'’.-]*$/u.test(w) || (caps.length > 0 && SMALL.has(w.toLowerCase()))) caps.unshift(w)
    else break
  }
  if (caps.length) return takeName(caps.join(" "))
  return takeName(words.slice(-2).join(" "))
}

function otherSubject(before: string): string | null {
  const b = before.replace(/\s+/g, " ").trim()
  if (!b || NEGATED.test(b)) return null
  const m = COPULA_TAIL.exec(b)
  const head = (m ? b.slice(0, m.index) : b).trim()
  if (!head) return null
  const name = nameAtEnd(head)
  if (!name) return null
  if (!m && normRelateName(name) !== normRelateName(head)) return null
  return name
}

function objectIsSelf(after: string, world: World): boolean {
  const head = after.replace(/\s+/g, " ").trim().replace(/[.,;:!?]+$/g, "")
  if (/^(?:this|it)$/i.test(head)) return true
  if (world.self.person && /^(?:her|him|them)$/i.test(head)) return true
  const name = takeName(after)
  return !!name && world.aliases.some((alias) => normRelateName(alias) === normRelateName(name))
}

function andRest(after: string, name: string): string {
  const rest = after.replace(/\s+/g, " ").trim().replace(/^(?:the|a|an)\s+/i, "")
  const re = new RegExp(`^${escape(name)}\\s+and\\s+([\\s\\S]+)$`, "i")
  return re.exec(rest)?.[1]?.trim() ?? ""
}

function tryPhrase(sentence: string, match: RegExpMatchArray, world: World): Hit | null {
  const phrase = match[0]
  const relation = world.table.byPhrase.get(normalizePhrase(phrase))
  if (!relation) return null
  const start = match.index ?? 0
  const before = sentence.slice(0, start)
  const after = sentence.slice(start + phrase.length)
  if (objectIsSelf(after, world)) {
    const who = otherSubject(before)
    if (!who || world.aliases.some((alias) => normRelateName(alias) === normRelateName(who))) return null
    return { relation, other: who, rest: "", forward: false }
  }
  const other = takeName(after)
  if (!other || world.aliases.some((alias) => normRelateName(alias) === normRelateName(other))) return null
  if (!subjectIsSelf(before, world)) return null
  return { relation, other, rest: andRest(after, other), forward: true }
}

function scanPhrases(sentence: string, world: World): Hit[] {
  if (!world.table.re) return []
  const re = new RegExp(world.table.re.source, world.table.re.flags)
  for (const match of sentence.matchAll(re)) {
    const hit = tryPhrase(sentence, match, world)
    if (!hit) continue
    const more = hit.forward && hit.rest ? scanPhrases(hit.rest, world) : []
    return [hit, ...more]
  }
  return []
}

function roleOf(raw: string): RelationWord | null {
  const parts = raw.toLowerCase().replace(/[^a-z' ]+/g, " ").trim().split(/\s+/).filter(Boolean)
  for (let n = Math.min(3, parts.length); n >= 1; n--) {
    const seed = relationWord(parts.slice(0, n).join(" "))
    if (seed) return seed
  }
  return null
}

/**
 * "Her boyfriend is named will and lives in Greenwich." Her, his and their mean
 * this person. "named" / "called" lets a one-word lowercase name through.
 * "and lives in …" / "and works at …" is that person's link, not this item's.
 */
function scanPronounRoles(sentence: string, world: World): Hit[] {
  if (!world.self.person || NEGATED.test(sentence)) return []
  const m = /(?:^|\s)(?:her|his|their)\s+(.+?)\s+is\s+(.+)$/i.exec(sentence)
  if (!m) return []
  const seed = roleOf(m[1] ?? "")
  if (!seed) return []
  const rest = m[2] ?? ""
  const named = /^(?:named|called)\b/i.test(rest)
  const body = rest.replace(/^(?:named|called)\s+/i, "")
  const other = takeName(body)
  if (!other || world.aliases.some((alias) => normRelateName(alias) === normRelateName(other))) return []
  const plain = named && !/[\p{Lu}]/u.test(other) && other.split(/\s+/).length === 1
  const hits: Hit[] = [{ relation: seed.relation, other, rest: "", forward: true, plain }]
  const at = body.toLowerCase().indexOf(other.toLowerCase())
  if (at < 0) return hits
  const after = body.slice(at + other.length).replace(/^[\s,]+/, "").replace(/^(?:and|who)\s+/i, "")
  const lives = /^(?:who\s+)?lives\s+in\s+(.+)$/i.exec(after)
  const works = /^(?:who\s+)?works\s+at\s+(.+)$/i.exec(after)
  const place = takeName((lives?.[1] ?? works?.[1] ?? "").trim())
  if (place && normRelateName(place) !== normRelateName(other)) {
    hits.push({ relation: lives ? "lives-in" : "works-at", other: place, rest: "", forward: true, holder: other })
  }
  return hits
}

function scanRoles(sentence: string, world: World): Hit[] {
  if (!world.self.person) return []
  const hits: Hit[] = []
  const aliases = [...world.aliases].sort((a, b) => b.length - a.length)
  for (const alias of aliases) {
    const a = escape(alias)
    const owned = new RegExp(`(?:^|\\s)${a}['’]s\\s+${QUAL}(.+?)\\s+is\\s+(.+)$`, "i").exec(sentence)
    if (owned) {
      const seed = roleOf(owned[1] ?? "")
      const other = nameAtEnd(owned[2] ?? "")
      if (seed && other) hits.push({ relation: seed.relation, other, rest: "", forward: true })
    }
    const toward = new RegExp(`(.+?)\\s+is\\s+${a}['’]s\\s+${QUAL}(.+)$`, "i").exec(sentence)
    if (toward) {
      const seed = roleOf(toward[2] ?? "")
      const other = nameAtEnd(toward[1] ?? "")
      if (seed && other) hits.push({ relation: seed.relation, other, rest: "", forward: true })
    }
    const selfRole = new RegExp(`(?:^|\\s)${a}\\s+is\\s+(.+?)['’]s\\s+${QUAL}(.+)$`, "i").exec(sentence)
    const middle = selfRole?.[1] ?? ""
    const phraseInMiddle = world.table.re ? new RegExp(world.table.re.source, "iu").test(middle) : false
    if (selfRole && !phraseInMiddle) {
      const seed = roleOf(selfRole[2] ?? "")
      const other = nameAtEnd(middle)
      if (seed && other) hits.push({ relation: seed.personRelation, other, rest: "", forward: true })
    }
  }
  return hits
}

function already(self: RelateItem, relation: string, otherId: string, items: readonly RelateItem[], inverse: string): boolean {
  if (self.links?.some((l) => l.relation === relation && l.targetId === otherId)) return true
  const other = items.find((item) => item.id === otherId)
  return !!other?.links?.some((l) => l.relation === inverse && l.targetId === self.id)
}

/**
 * Link cards for the relationships this message states about `self`. A known
 * other item is named by id. A new one carries `makeType`.
 */
export function linkProposals(
  said: string,
  self: RelateItem,
  items: readonly RelateItem[],
  defs: readonly RelationDef[],
): ExpertProposal[] {
  const table = buildPhraseTable(defs)
  const byId = new Map(defs.filter((d) => d.id && !d.archived).map((d) => [d.id, d]))
  const world: World = { self, items, byId, table, aliases: self.names.length ? self.names : self.title ? [self.title] : [] }
  if (!world.aliases.length) return []
  const hits = statements(said).flatMap((sentence) => [...scanPhrases(sentence, world), ...scanRoles(sentence, world), ...scanPronounRoles(sentence, world)])
  const out: ExpertProposal[] = []
  const seen = new Set<string>()
  const madePerson = new Map<string, string>()
  for (const hit of hits) {
    const storedId = hit.forward ? hit.relation : byId.get(hit.relation)?.inverse
    const def = storedId ? byId.get(storedId) : undefined
    const fromOk = hit.holder ? allows(def?.fromTypes, "person") : allows(def?.fromTypes, self.type)
    if (!def || !fromOk) continue
    const otherRaw = hit.other.trim()
    if (!otherRaw || world.aliases.some((alias) => normRelateName(alias) === normRelateName(otherRaw))) continue
    const found = matchRelateItem(otherRaw, items, self.id, def.toTypes)
    if (found.ambiguous) continue
    const makeType = typeFor(def)
    const holderItem = hit.holder ? matchRelateItem(hit.holder, items, self.id, ["person"]).item : undefined
    if (found.item) {
      const who = holderItem ?? (hit.holder ? undefined : self)
      if (who && already(who, def.id, found.item.id, items, def.inverse)) continue
    } else if (!allows(def.toTypes, makeType) || !nameOk(otherRaw, makeType, hit.plain)) continue
    const text = found.item ? found.item.title : presentRelateName(otherRaw)
    const holder = hit.holder ? presentRelateName(hit.holder) : undefined
    const key = `${holder ?? ""}|${def.id}|${found.item?.id ?? normRelateName(text)}`
    if (seen.has(key)) continue
    seen.add(key)
    const id = proposalId()
    const holderKey = holder ? madePerson.get(normRelateName(holder)) : undefined
    if (!holder && (makeType === "person" || found.item?.person)) madePerson.set(normRelateName(text), id)
    out.push({
      id,
      kind: "link",
      text,
      ref: def.id,
      label: def.label,
      ...(found.item ? { otherId: found.item.id } : { makeType }),
      ...(holder ? { holder, ...(holderKey ? { holderKey } : {}) } : {}),
      state: "open",
    })
    if (out.length >= 8) break
  }
  return out
}
