/**
 * lib/item-expert-bimby/places.ts — "mark this as…", "add this to…": every place the words could mean (pure)
 *
 * A command names a place in the person's own words, and the same words can name several: a list ("books i want to
 * own"), a yes/no field or a choice ("to own"), a tag, an operation. `readCommands` reads the command;
 * `findPlaces` looks in all of them and offers every one that fits, on one card. Nothing here writes.
 *
 * - Names are compared as sets of words with the little words gone, so "want to own" is "books i want to own" on a
 *   book. Wanting counts: "own" never matches "want to own". A noun for another kind of thing ("perfumes i want to
 *   own") does not match.
 * - A name that only partly fits is offered unticked, and the reply asks which.
 * - "mark as owned" also offers to take the item off the matching want list.
 * - When nothing fits, the model gets the nearest lists as `G` facts (`placeFacts`) and may offer one.
 */

import { contentWords } from "@/lib/bim-flow/vault-search"
import type { AttributeDefinition, AttributeValue } from "@/lib/types"
import type { ItemFact } from "./facts"
import { proposalId, type ExpertProposal } from "./propose"

export type PlaceVerb = "mark" | "tag" | "add" | "remove" | "move"

export interface PlaceCommand {
  verb: PlaceVerb
  /** The place, in the person's words. */
  target: string
  /** "move this from X to Y": X. */
  from?: string
}

export interface PlaceList {
  id: string
  name: string
  /** Items on it, and how many are this item's type. */
  count: number
  sameType: number
  /** The app never files here (Completed, logs). Still offered for a removal. */
  skip?: boolean
}

export interface PlaceWorld {
  title: string
  /** Words for this item's own type ("book", "books"): they add nothing to a list's name here. */
  nouns: readonly string[]
  lists: readonly PlaceList[]
  onLists: readonly string[]
  defs: readonly AttributeDefinition[]
  attributes: Readonly<Record<string, AttributeValue | undefined>>
  /** Text columns used as a checkbox: the mark this person puts in them ("X"), by attribute id. */
  marks: Readonly<Record<string, string>>
  /** Tags used anywhere, and the ones on this item. */
  tags: readonly string[]
  itemTags: readonly string[]
  operations: readonly { id: string; title: string }[]
  /** Ids this item is already linked to. */
  linked: readonly string[]
  /** Other items that are this same thing, with the lists they are on. */
  copies: readonly { title: string; lists: readonly string[] }[]
}

export interface PlacesFound {
  offers: ExpertProposal[]
  /** Places that already hold it, in words. */
  already: string[]
  /** Targets nothing fit. */
  missed: PlaceCommand[]
  /** Only partial fits: the reply asks which. */
  unsure: boolean
}

// ---------------------------------------------------------------- the command

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const POLITE = /^(?:(?:please|pls|hey|ok(?:ay)?|also|actually|and|bim|can you|could you|would you|will you|i want you to)[,\s]+)+/i
const TAIL = /(?:[\s,]+(?:please|pls|for me|too|as well|thanks|thank you|now))+$/i

function clean(s: string): string {
  let t = s.replace(/\s+/g, " ").trim()
  for (let was = ""; was !== t; ) {
    was = t
    t = t.replace(/[.!?,\s]+$/, "").replace(TAIL, "").trim()
  }
  return t.replace(POLITE, "")
}

function readOne(raw: string, world: Pick<PlaceWorld, "title" | "nouns">, inherit?: PlaceVerb): PlaceCommand | null {
  const s = clean(raw)
  if (!s) return null
  const nouns = ["item", "one", "thing", "entry", ...world.nouns].map(escape).join("|")
  const title = world.title.trim() ? `|["“]?${escape(world.title.trim())}["”]?` : ""
  const thing = `(?:(?:this|that|the)\\s+(?:${nouns})|this|that|it${title})`
  const run = (re: string) => new RegExp(`^${re}$`, "i").exec(s)
  const out = (verb: PlaceVerb, target: string | undefined, from?: string): PlaceCommand | null => {
    const t = (target ?? "").trim().replace(/^["“'‘]|["”'’]$/g, "")
    return t ? { verb, target: t, ...(from ? { from: from.trim() } : {}) } : null
  }
  let m = run(`(?:move|switch|transfer)\\s+(?:${thing}\\s+)?(?:(?:from|off(?: of)?)\\s+(.+?)\\s+)?(?:over\\s+)?(?:to|into|onto)\\s+(.+)`)
  if (m) return out("move", m[2], m[1])
  m = run(`(?:unmark|untag|unflag)\\s+(?:${thing}\\s+)?(?:(?:as|from|with)\\s+)?(.+)`)
  if (m) return out("remove", m[1])
  m = run(`(?:remove|take|drop|pull|delete)\\s+(?:${thing}\\s+)?(?:off\\s+of|off|out\\s+of|from)\\s+(.+)`)
  if (m) return out("remove", m[1])
  m = run(`tag\\s+(?:${thing}\\s+)?(?:(?:as|with)\\s+)?#?(.+)`)
  if (m) return out("tag", m[1])
  m = run(`(?:mark|flag|label|set|count|classify)\\s+(?:${thing}\\s+)?(?:(?:as|to be)\\s+)?(.+)`)
  if (m) return out("mark", m[1])
  m = run(`(?:add|put|save|file|stick|throw|include|copy)\\s+(?:${thing}\\s+)?(?:to|on|onto|in|into|under)\\s+(.+)`)
  if (m) return out("add", m[1])
  // "i own this now", "i want to cook this"
  m = run(`(?:i\\s+)?(?:(?:already|now|really|finally|also|do|just)\\s+)*(own|have|bought|got|read|watched|finished|tried|visited|(?:want|wanna|need)\\s+(?:to\\s+)?\\w+)\\s+${thing}`)
  if (m) return out("mark", m[1]!.replace(/^(?:have|bought|got)$/i, "own").replace(/^wanna\s+/i, "want to "))
  return inherit ? out(inherit, s) : null
}

/**
 * The readings of a message as commands, best first: whole, then cut at its joins ("add to christmas list and books i
 * want to own"). Empty when the message is not a command about where this item belongs.
 */
export function readCommands(said: string, world: Pick<PlaceWorld, "title" | "nouns">): PlaceCommand[][] {
  const t = said.trim()
  if (!t || t.length > 200) return []
  const whole = readOne(t, world)
  if (!whole) return []
  const parts = t.split(/\s*(?:[,;]|[.!]\s|\band\b|&|\+|\bthen\b)\s*/i).filter(Boolean)
  if (parts.length < 2) return [[whole]]
  const cut: PlaceCommand[] = []
  for (const p of parts) {
    const one = readOne(p, world, cut.at(-1)?.verb)
    if (one) cut.push(one)
  }
  return cut.length > 1 ? [[whole], cut] : [[whole]]
}

// ---------------------------------------------------------------- comparing names

const LITTLE = new Set("i im ive am me my we our a an the of for in on at it its this that these those is are be been list lists item items thing things stuff ones as and".split(" "))
const STEM: Record<string, string> = { wants: "want", wanted: "want", wanting: "want", wish: "want", owned: "own", owning: "own", owns: "own" }

const singular = (w: string) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)
const tokens = (s: string) => s.toLowerCase().replace(/['’]/g, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean)
const saysList = (s: string) => /\blists?\b/i.test(s)
const plainName = (s: string) => tokens(s).join(" ")

/** The words that tell one name from another. "to own" reads as wanting to. Type nouns go unless nothing else is left. */
export function coreWords(name: string, nouns: readonly string[] = []): Set<string> {
  const all: string[] = []
  const said = tokens(name)
  said.forEach((w, i) => {
    if (w === "to") {
      if (i < said.length - 1) all.push("want")
    } else if (!LITTLE.has(w)) all.push(STEM[w] ?? singular(w))
  })
  const skip = new Set(nouns.flatMap((n) => tokens(n).map(singular)))
  const kept = all.filter((w) => !skip.has(w))
  return new Set(kept.some((w) => w !== "want") ? kept : all)
}

const holds = (big: Set<string>, small: Set<string>) => small.size > 0 && [...small].every((w) => big.has(w))
const equal = (a: Set<string>, b: Set<string>) => a.size === b.size && holds(a, b)
/** One name holds the other, sharing more than "want". */
const near = (a: Set<string>, b: Set<string>) => (holds(a, b) || holds(b, a)) && [...a].some((w) => w !== "want" && b.has(w))

/** Lists that share a name are one list to the person. */
function byName(lists: readonly PlaceList[]): PlaceList[][] {
  const groups = new Map<string, PlaceList[]>()
  for (const l of lists) {
    const key = plainName(l.name)
    if (key) groups.set(key, [...(groups.get(key) ?? []), l])
  }
  return [...groups.values()].map((g) => [...g].sort((a, b) => b.count - a.count))
}

// ---------------------------------------------------------------- the places

const isYes = (v: unknown) => v === true || (typeof v === "string" && /^(?:x|yes|y|true|✓|✔)$/i.test(v.trim()))

class Finder {
  offers: ExpertProposal[] = []
  already: string[] = []
  constructor(private world: PlaceWorld) {}

  private push(p: Omit<ExpertProposal, "id" | "state">, unsure: boolean): void {
    if (this.offers.some((o) => o.kind === p.kind && o.ref === p.ref && o.text === p.text && o.otherId === p.otherId)) return
    this.offers.push({ id: proposalId(), ...p, ...(unsure ? { unsure: true } : {}), state: "open" })
  }

  addList(group: readonly PlaceList[], unsure = false): void {
    const on = group.find((l) => this.world.onLists.includes(l.id))
    if (on) return void this.already.push(`on ${on.name.trim()}`)
    const l = group.find((x) => !x.skip)
    if (!l) return
    const copy = this.world.copies.find((c) => c.lists.includes(l.id))
    const why = [
      copy ? `Another copy of this is already on that list: "${copy.title.replace(/\s+/g, " ").trim()}".` : "",
      group.length > 1 ? `You have ${group.length} lists with this name. This is the one with the most on it.` : "",
    ].filter(Boolean)
    this.push({ kind: "list_add", ref: l.id, text: l.name.trim(), ...(why.length ? { why } : {}) }, unsure)
  }

  leaveList(l: PlaceList, unsure = false): void {
    this.push({ kind: "list_remove", ref: l.id, text: l.name.trim() }, unsure)
  }

  /** Yes/no fields, choices, and text columns this person ticks with a mark. */
  fields(core: Set<string>, on: boolean): void {
    const { defs, attributes, marks, nouns } = this.world
    for (const d of defs) {
      const name = d.name || d.id
      const now = attributes[d.id]
      if (d.type === "selection") {
        const opt = (d.options ?? []).find((o) => equal(coreWords(o, nouns), core))
        if (!opt || !on) continue
        if (now === opt) this.already.push(`${name} ${opt}`)
        else this.push({ kind: "attribute", ref: d.id, label: name, text: opt }, false)
        continue
      }
      const mark = d.type === "boolean" ? "yes" : marks[d.id]
      if (!mark || !equal(coreWords(name, nouns), core)) continue
      if (on && isYes(now)) this.already.push(`marked ${name}`)
      else if (on) this.push({ kind: "attribute", ref: d.id, label: name, text: mark }, false)
      else if (isYes(now)) this.push({ kind: "attribute", ref: d.id, label: name, text: d.type === "boolean" ? "no" : "" }, false)
    }
  }

  tag(target: string, core: Set<string>, on: boolean, make: boolean): void {
    const { tags, itemTags, nouns } = this.world
    const mine = itemTags.find((t) => equal(coreWords(t, nouns), core))
    if (!on) {
      if (mine) this.push({ kind: "tag_remove", text: mine }, false)
      return
    }
    if (mine) return void this.already.push(`tagged ${mine}`)
    const known = tags.find((t) => equal(coreWords(t, nouns), core)) ?? (make ? target.replace(/^#/, "").trim() : undefined)
    if (known) this.push({ kind: "tag_add", text: known }, false)
  }

  operation(op: { id: string; title: string }, unsure = false): void {
    if (this.world.linked.includes(op.id)) return void this.already.push(`part of ${op.title}`)
    this.push({ kind: "link", ref: "part-of", label: "part of", text: op.title, otherId: op.id }, unsure)
  }
}

const OPERATION_WORDS = ["operation", "operations", "project", "projects"]
const MAX_UNSURE = 4

function findOne(c: PlaceCommand, world: PlaceWorld): Omit<PlacesFound, "missed"> {
  const f = new Finder(world)
  const core = coreWords(c.target, world.nouns)
  const groups = byName(world.lists)
  const mine = world.lists.filter((l) => world.onLists.includes(l.id))
  const onlyLists = saysList(c.target) && core.size < 2
  const on = c.verb !== "remove"

  if (c.verb === "remove") {
    if (/^(?:the|this|that|my)?\s*list$/i.test(c.target)) mine.forEach((l) => f.leaveList(l, mine.length > 1))
    else {
      mine.filter((l) => equal(coreWords(l.name, world.nouns), core)).forEach((l) => f.leaveList(l))
      if (!onlyLists) {
        f.fields(core, false)
        f.tag(c.target, core, false, false)
      }
      if (!f.offers.length) mine.filter((l) => near(coreWords(l.name, world.nouns), core)).slice(0, MAX_UNSURE).forEach((l) => f.leaveList(l, true))
    }
    return { offers: f.offers, already: f.already, unsure: f.offers.length > 0 && f.offers.every((o) => o.unsure) }
  }

  if (!core.size) return { offers: [], already: [], unsure: false }
  if (c.verb !== "tag") {
    // "mark as reading" is a state, not the list called "Reading List"; "add to reading list" is the list.
    const fits = groups.filter((g) => equal(coreWords(g[0]!.name, world.nouns), core) && (c.verb !== "mark" || saysList(c.target) || !saysList(g[0]!.name)))
    // A name said word for word is that list: "reading list" is not also "Books I Am Reading".
    const said = plainName(c.target.replace(/^(?:my|the|our)\s+/i, ""))
    const exact = fits.filter((g) => plainName(g[0]!.name) === said)
    ;(exact.length ? exact : fits).forEach((g) => f.addList(g))
  }
  if (!onlyLists) {
    if (c.verb !== "tag") f.fields(core, on)
    f.tag(c.target, core, true, c.verb === "tag")
  }
  const opCore = coreWords(c.target, OPERATION_WORDS)
  if (c.verb === "add" || c.verb === "move") world.operations.filter((o) => equal(coreWords(o.title, OPERATION_WORDS), opCore)).forEach((o) => f.operation(o))

  const sure = f.offers.length > 0 || f.already.length > 0
  // Having it ends wanting it: off the want list, and the want flag to no.
  if (sure && (c.verb === "mark" || c.verb === "move") && !core.has("want")) {
    const wanting = new Set([...core, "want"])
    mine.filter((l) => equal(coreWords(l.name, world.nouns), wanting)).forEach((l) => f.leaveList(l))
    f.fields(wanting, false)
  }
  if (sure && c.verb === "move") {
    const from = c.from ? coreWords(c.from, world.nouns) : null
    const target = new Set(f.offers.filter((o) => o.kind === "list_add").map((o) => plainName(o.text)))
    const leave = mine.filter((l) => !target.has(plainName(l.name)) && !equal(coreWords(l.name, world.nouns), core) && (!from || equal(coreWords(l.name, world.nouns), from)))
    leave.forEach((l) => f.leaveList(l, !from && leave.length > 1))
  }
  if (sure || c.verb === "mark" || c.verb === "tag") return { offers: f.offers, already: f.already, unsure: false }

  groups
    .filter((g) => !g[0]!.skip && near(coreWords(g[0]!.name, world.nouns), core))
    .sort((a, b) => b[0]!.sameType - a[0]!.sameType || b[0]!.count - a[0]!.count)
    .slice(0, MAX_UNSURE)
    .forEach((g) => f.addList(g, true))
  world.operations.filter((o) => near(coreWords(o.title, OPERATION_WORDS), opCore)).slice(0, 2).forEach((o) => f.operation(o, true))
  return { offers: f.offers, already: f.already, unsure: f.offers.length > 0 }
}

/** Every place the message names, over its best reading. Null when it is not a command. */
export function findPlaces(said: string, world: PlaceWorld): PlacesFound | null {
  let best: (PlacesFound & { score: number }) | null = null
  for (const commands of readCommands(said, world)) {
    const found: PlacesFound = { offers: [], already: [], missed: [], unsure: false }
    let score = 0
    for (const c of commands) {
      const one = findOne(c, world)
      if (!one.offers.length && !one.already.length) found.missed.push(c)
      else score += one.unsure ? 1 : 10
      found.unsure ||= one.unsure
      found.already.push(...one.already)
      for (const o of one.offers) if (!found.offers.some((x) => x.kind === o.kind && x.ref === o.ref && x.text === o.text && x.otherId === o.otherId)) found.offers.push(o)
    }
    if (!best || score > best.score) best = { ...found, score }
  }
  if (!best) return null
  const { score: _score, ...found } = best
  return found
}

// ---------------------------------------------------------------- the reply

const join = (xs: readonly string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`)

function offerWords(p: ExpertProposal): string {
  switch (p.kind) {
    case "list_add":
      return `add it to ${p.text}`
    case "list_remove":
      return `take it off ${p.text}`
    case "tag_add":
      return `tag it ${p.text}`
    case "tag_remove":
      return `take off the tag ${p.text}`
    case "attribute":
      return p.text ? `set ${p.label} to ${p.text}` : `clear ${p.label}`
    default:
      return `link it as part of ${p.text}`
  }
}

/** The question when nothing fits. Complete and Missed are keys on the item, not places. */
export function missedAsk(missed: readonly PlaceCommand[]): string {
  const c = missed[0]!
  if (c.verb === "mark" && /^(?:done|complete|completed|finished|missed)$/i.test(c.target)) return `I can't do that from here. Use the ${/^missed$/i.test(c.target) ? "Missed" : "Complete"} key on the item.`
  if (c.verb === "remove") return `This item is not on a list, tagged or marked as "${c.target}". What should I take it off?`
  return `I could not find a list, field, tag or operation that matches "${c.target}". Which one do you mean?`
}

/** What the card offers, said plainly. Never says that anything was written. */
export function placesAnswer(found: PlacesFound): string {
  const out: string[] = []
  const sure = found.offers.filter((o) => !o.unsure)
  const maybe = found.offers.filter((o) => o.unsure)
  if (sure.length) out.push(`I can ${join(sure.map(offerWords))}.`)
  if (found.already.length) out.push(`It is already ${join([...new Set(found.already)])}.`)
  if (maybe.length) out.push(`${sure.length ? "These might fit too" : "I am not sure which one you mean"}: ${join(maybe.map((o) => o.text))}. Tick the right one.`)
  for (const w of new Set(sure.flatMap((o) => o.why ?? []))) out.push(w)
  if (found.missed.length) out.push(missedAsk(found.missed))
  if (found.offers.length) out.push("Nothing is saved until you press Apply.")
  return out.join(" ")
}

// ---------------------------------------------------------------- candidates for the model

const LIST_ASK = /\b(?:which|what|any|another|other|right|best)\b[^.?!]*\blists?\b|\bwhere\s+(?:does|should|would|could|can)\b[^.?!]*\b(?:go|belong|live|file|put)\b/i

/** A question about where this item belongs. */
export const asksForPlace = (said: string) => LIST_ASK.test(said)

/** The nearest lists as `G` facts: those that share a word with the message, then those that hold this type of item. */
export function placeFacts(said: string, world: PlaceWorld, max = 10): ItemFact[] {
  const q = coreWords(contentWords(said).join(" "), world.nouns)
  const on = new Set(world.lists.filter((l) => world.onLists.includes(l.id)).map((l) => plainName(l.name)))
  return byName(world.lists.filter((l) => !l.skip))
    .filter((g) => !on.has(plainName(g[0]!.name)))
    .map((g) => {
      const l = g[0]!
      const shared = [...coreWords(l.name, world.nouns)].filter((w) => w !== "want" && q.has(w)).length
      const share = l.count ? l.sameType / l.count : 0
      return { l, s: shared * 10 + (l.sameType >= 2 && share > 0.5 ? 5 + share : 0) }
    })
    .filter((r) => r.s > 0)
    .sort((a, b) => b.s - a.s || b.l.sameType - a.l.sameType)
    .slice(0, max)
    .map(({ l }, i) => ({ id: `G${i + 1}`, section: "Places" as const, label: l.name.trim(), text: `${l.count} items${l.sameType ? `, ${l.sameType} of this type` : ""}`, ref: l.id }))
}
