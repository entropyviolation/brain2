/**
 * lib/lists-helper/books.ts — "add any new things and their details from the following text into my list" (pure)
 *
 * The line that named books is the same shape for any list: films, records, places. Each line is `Name, Title.`
 * and then why. The name fills the list's own field for who made it (author, director, artist) when it has one,
 * and the why is a dated note. A short line with no full stop is a section and becomes a tag. `Plato, Republic,
 * or Marcus Aurelius, Meditations.` is two things. A thing already here, same title, is not added twice: it gets
 * the note, and the maker or the tag when it lacked them.
 *
 * "Based on my list, which of these would I most enjoy?" ranks those lines against the list. The score is how
 * many of the list's own titles and makers the sentence names. A follow-up that does not repeat the text uses
 * the paste just read.
 *
 * A chat's answer is the other common shape: `Title by Name`, then "Why it fits: …" on the line under it. "that
 * aren't already on it" in the ask leaves what is on the list alone instead of noting it again.
 */

import { composeListAttributes } from "@/lib/item-types"
import { createListItem, itemTitle, withListMembership } from "@/lib/item-utils"
import { isNaSmartCategoryId } from "@/lib/scheduled-lists-sync"
import type { AttributeDefinition, ItemNoteEntry, Task } from "@/lib/types"
import { dayKey } from "./dates"
import { normalizeTitle } from "./duplicates"
import { isOn, joinIds, listLabel, membersOf } from "./membership"
import { tagOf } from "./paste"
import { profileItems, shortTitle } from "./profile"
import { resolveList, titleOf } from "./resolve"
import type { ItemChange, Plan, ToolCall, ToolResult, World } from "./types"

export interface BookRow {
  author: string
  title: string
  /** Why it was suggested: what the text said after the title. */
  note: string
  /** The section header over it, cleaned. */
  section: string
  /** The other book of an "A, X, or B, Y" line. */
  orWith?: string
}

export interface BookText {
  books: BookRow[]
  /** Lines that were neither a book nor a header. */
  skipped: number
  /** What was decided about a line that named more than one thing. */
  asides?: string[]
}

const NAME_WORD = "[A-ZÀ-ÖØ-Þ][\\p{L}.'’-]*"
const AUTHOR = `${NAME_WORD}(?:\\s+(?:${NAME_WORD}|&|and|de|del|van|von|der|den|la|le|du|di|da|bin|al|el|of)){0,5}`
const BOOK_LINE = new RegExp(`^(${AUTHOR}),\\s+(\\S.*)$`, "u")
const OR_BOOK = new RegExp(`^(.+?),?\\s+or\\s+(${AUTHOR}),\\s+(\\S.*)$`, "u")
const LEAD = /^\s*(?:[-*•–—]|\d+[.)]|#{1,6})\s*/

const clean = (s: string) => s.replace(/[*_`]+/g, "").replace(/\s+/g, " ").trim()
const unquote = (s: string) => s.replace(/^["“”'‘’]+|["“”'‘’]+$/g, "").trim()

/** "Steps to an Ecology of Mind. You own X." → title and the rest; a "?" or "!" ends a title and stays in it. */
function splitTitle(rest: string): { title: string; note: string } {
  const m = /^(.+?)([.?!])(?:\s+|$)([\s\S]*)$/.exec(rest)
  if (!m) return { title: unquote(rest.replace(/[.]+$/, "")), note: "" }
  return { title: unquote(m[1]! + (m[2] === "." ? "" : m[2]!)), note: m[3]!.trim() }
}

const plausibleTitle = (t: string) => t.length >= 2 && t.length <= 140 && /^[\p{Lu}\d]/u.test(t) && !/^(?:you|it|this|that|they|there)\b/i.test(t)

/** "Why it fits: …", "Reason: …": the line under a thing that says why it was named. The label itself is dropped. */
const WHY_LINE = /^(?:why\b[^:.?!]{0,40}|reasons?|notes?|rationale|relevance|because)\s*[:—–]\s*(.*)$/i
const PERSON = `${NAME_WORD}(?:\\s+(?:${NAME_WORD}|de|del|van|von|der|den|la|le|du|di|da|bin|al|el|of)){0,5}`
const PEOPLE = `${PERSON}(?:(?:,\\s*(?:and|&)|,|\\s+and|\\s+&)\\s+${PERSON}){0,4}`
/** `Title by Name (an aside) — why`; all but the title and the name may be missing. */
const BY_LINE = new RegExp(`^(.+?),?\\s+by\\s+(${PEOPLE})(?:\\s*\\(([^()]*)\\))?(?:\\s*[—–:.]\\s*(.*)|\\s+-\\s+(.*))?$`, "u")
/** "A or B (specifically Name's C)": the text settles on C. */
const SPECIFICALLY = /^(.+\sor\s.+?)\s*\((?:specifically|namely|i\.e\.,?)\s+(.+)\)[.]?$/i
const OWNED_BY = new RegExp(`^(${PERSON})['’]s\\s+(.+)$`, "u")
/** "Call the bank by Friday" names a day, not a maker. */
const A_TIME = /^(?:(?:next|this|end|early|late|new year)\b|(?:mon|tues?|wednes|thurs?|fri|satur|sun)day\b|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)(?:[a-z]*)\.?$|(?:january|february|march|april|june|july|august|september|october|november|december)\b|noon\b|midnight\b|tomorrow\b|today\b)/i
const ADD_ASK = /\b(?:add|import|put|save|file)\b/i
const FROM_TEXT = /\b(?:details?|following|above|below|this text)\b/i

/** Where the ask sits: among the first three lines, or the last line when the text was pasted first. -1 when neither. */
function askAt(lines: readonly string[]): number {
  const said = lines.flatMap((l, i) => (l.trim() ? [i] : []))
  const asks = (i: number) => ADD_ASK.test(lines[i]!) && FROM_TEXT.test(lines[i]!)
  const last = said.at(-1)
  return said.slice(0, 3).find(asks) ?? (last !== undefined && asks(last) && /\blist\b/i.test(lines[last]!) ? last : -1)
}

interface Thing {
  picks: { title: string; author: string }[]
  note: string
  /** What was read out of a line that named more than one thing, for the plan to say. */
  aside?: string
}

/**
 * One `Title by Name` line. `sure` means a why-line follows, so it is a thing even with no name, or a one-word one.
 * Two titles under one name are both kept: the name goes to the nearer one, because the text does not say whose the
 * first is.
 */
function readThing(line: string, sure: boolean, bulleted: boolean): Thing | null {
  if (line.length > 400) return null
  const settled = SPECIFICALLY.exec(line)
  if (settled) {
    const inner = settled[2]!.trim()
    const owned = OWNED_BY.exec(inner)
    const by = owned ? null : BY_LINE.exec(inner)
    const title = unquote(owned?.[2] ?? by?.[1] ?? inner)
    if (plausibleTitle(title)) {
      return { picks: [{ title, author: (owned?.[1] ?? by?.[2] ?? "").trim() }], note: "", aside: `One line named "${settled[1]!.trim()}" and then settled on "${title}", so I read only "${title}".` }
    }
  }
  const m = BY_LINE.exec(line)
  const author = m?.[2]?.trim() ?? ""
  const named = m && !A_TIME.test(author) && (sure || /\s/.test(author)) && (sure || bulleted || /(?:^|\s)["“'‘(]?[\p{Lu}\d][^\s]*$/u.test(m[1]!))
  if (!named) return sure && plausibleTitle(unquote(line)) ? { picks: [{ title: unquote(line), author: "" }], note: "" } : null
  const title = unquote(m[1]!.trim())
  if (!plausibleTitle(title)) return null
  const note = [(m[4] ?? m[5] ?? "").trim(), m[3] ? `(${m[3].trim()})` : ""].filter(Boolean).join(" ")
  const two = /^(.+?)\s+or\s+(\p{Lu}.*)$/u.exec(title)
  if (two && [two[1]!, two[2]!].every((x) => x.split(/\s+/).length >= 3)) {
    return {
      picks: [{ title: unquote(two[1]!), author: "" }, { title: unquote(two[2]!), author }],
      note,
      aside: `One line offered "${two[1]}" or "${two[2]}" under one name (${author}). I read both and put the name on the second. Check who made them.`,
    }
  }
  return { picks: [{ title, author }], note }
}

/**
 * A pasted recommendation text read into books. Two shapes: `Name, Title. Why.` on one line, and `Title by Name` with
 * the why on the line under it. Never throws; lines that are not books are counted, not guessed at.
 */
export function parseBooks(text: string): BookText {
  const books: BookRow[] = []
  const asides: string[] = []
  let skipped = 0
  let section = ""
  /** The heading over nothing so far: it counts as a line left out if no thing follows it. */
  let idle = false
  const seen = new Set<string>()
  const lines = text.split("\n")
  const ask = askAt(lines)
  const askIsLast = ask > 0 && !lines.slice(ask + 1).some((l) => l.trim())
  let body = ask < 0 ? lines : askIsLast ? lines.slice(0, ask) : lines.slice(ask + 1)
  // "… the reason why: Dune by Frank Herbert": the first thing may sit on the ask's own line.
  const tail = ask >= 0 && !askIsLast ? /:\s+(\S.*)$/.exec(lines[ask]!)?.[1] : undefined
  if (tail && readThing(clean(tail.replace(LEAD, "")), false, false)) body = [tail, ...body]

  const rows = body.map((raw) => ({ line: clean(raw.replace(LEAD, "")), bulleted: /^\s*[-*•–—]\s+/.test(raw), indent: /^\s*/.exec(raw)![0].length })).filter((r) => r.line)
  /** The books of the last `Title by Name` line, so the lines under it can say why. */
  let open: { rows: BookRow[]; indent: number } | null = null
  const take = (picks: Thing["picks"], note: string): BookRow[] => {
    idle = false
    return picks.flatMap((p, i) => {
      const key = normalizeTitle(p.title)
      if (!key || seen.has(key)) return []
      seen.add(key)
      const other = picks.length > 1 ? picks[1 - i]! : undefined
      const row: BookRow = { author: p.author, title: p.title, note, section, ...(other ? { orWith: `${other.title}${other.author ? ` by ${other.author}` : ""}` } : {}) }
      books.push(row)
      return [row]
    })
  }
  const say = (more: string) => {
    for (const b of open?.rows ?? []) b.note = `${more} ${b.note}`.trim()
  }

  for (const [i, { line, bulleted, indent }] of rows.entries()) {
    if (/\bwhich of (?:these|those|them)\b/i.test(line)) continue
    const why = open ? WHY_LINE.exec(line) : null
    if (why) {
      say(why[1]!.trim())
      continue
    }
    const m = /[.?!"”)]$/.test(line) ? BOOK_LINE.exec(line) : null
    const sure = WHY_LINE.test(rows[i + 1]?.line ?? "")
    // "Name, Title. Why." wins when the line ends a sentence; "Gödel, Escher, Bach by Douglas Hofstadter" does not.
    const thing = m && !sure ? null : readThing(line, sure, bulleted)
    if (thing) {
      if (thing.aside) asides.push(thing.aside)
      open = { rows: take(thing.picks, thing.note), indent }
      continue
    }
    if (m) {
      open = null
      const author = m[1]!.trim()
      const { title: head, note } = splitTitle(m[2]!)
      const two = OR_BOOK.exec(head)
      const picks = two ? [{ title: unquote(two[1]!), author }, { title: unquote(two[3]!), author: two[2]!.trim() }] : [{ title: head, author }]
      if (!picks.every((p) => plausibleTitle(p.title))) skipped++
      else take(picks, note)
      continue
    }
    // Under a thing: a deeper bullet, or the first sentence after one that has no why yet, is about that thing.
    const sentence = /[.?!"”)]$/.test(line)
    if (open && ((bulleted && indent > open.indent) || (sentence && open.rows.some((b) => !b.note)))) {
      for (const b of open.rows) b.note = `${b.note} ${line}`.trim()
      continue
    }
    // A bullet beside `Title by Name` bullets is a thing whose maker was not given, never a heading.
    if (open && bulleted && !sentence && !/:$/.test(line) && plausibleTitle(unquote(line))) {
      open = { rows: take([{ title: unquote(line), author: "" }], ""), indent }
      continue
    }
    // A short line without a full stop is a header over the books under it.
    if (line.length <= 80 && !/[.]$/.test(line)) {
      if (idle) skipped++
      section = line.replace(/[:.]+$/, "").trim()
      idle = true
      open = null
    } else skipped++
  }
  if (idle) skipped++
  return { books, skipped, ...(asides.length ? { asides } : {}) }
}

/** "… that aren't already on it", "skip the ones I already have": what is on the list is left exactly as it is. */
export function wantsOnlyNew(text: string): boolean {
  const lines = text.split("\n")
  const at = askAt(lines)
  const ask = lines[Math.max(at, 0)]!.slice(0, 500).replace(/’/g, "'")
  return /\b(?:(?:are|is)n't|not|don't|doesn't)\s+(?:\w+\s+){0,2}?(?:already|yet)\b|\b(?:don't|do not)\s+(?:already\s+)?have\b|\b(?:skip|ignore|leave)\b[^.]*\balready\b|\b(?:isn't|aren't|not)\s+(?:on|in)\s+(?:it|there|the list|my list)\b/i.test(ask)
}

const WHICH = /\bwhich of (?:these|those|them)\b|\bwhich (?:would|should) i\b/i
const WANT = /\b(?:enjoy|read|watch|listen|try|pick|start|suit|fit)\b/i

/** The first line asks which of a pasted set to enjoy, watch, or try. */
export function isWhichAsk(text: string): boolean {
  const lead = text.trim().split("\n")[0] ?? ""
  return WHICH.test(lead) && WANT.test(lead)
}

/** "based on my reading list, which…" → "reading list". */
export function whichListWords(text: string): string | undefined {
  const lead = text.trim().split("\n")[0] ?? ""
  const m = /\b(?:based on|given|against|looking at|using)\s+(?:my\s+|the\s+)?(.+?)(?=,|\s+which\b|\s+what\b|$)/i.exec(lead)
  const name = m?.[1]?.replace(/^(?:the|my)\s+/i, "").trim()
  return name || undefined
}

/** True when the line asks to add things, with their details, from a pasted text, and the text holds at least one. */
export function looksLikeBookImport(text: string): boolean {
  const lines = text.split("\n")
  const at = askAt(lines)
  const head = at > 2 ? lines[at]!.slice(0, 500) : lines.slice(0, 3).join(" ").slice(0, 500)
  if (isWhichAsk(text)) return false
  if (!/\b(?:add|import|put|save|file)\b/i.test(head)) return false
  if (!/\b(?:details?|notes?|info|information|following|above|below|this text)\b/i.test(head)) return false
  if (text.split("\n").filter((l) => l.trim()).length < 2) return false
  return parseBooks(text).books.length > 0
}

/** The list the ask names ("into my reading list", "to the list "Books""), as words to resolve; undefined when it names none. */
export function bookListWords(text: string): string | undefined {
  const all = text.split("\n")
  const head = all[Math.max(askAt(all), 0)]!.split(/:\s*$/)[0]!.slice(0, 300)
  const quoted = /\b(?:to|into|on|in)\s+(?:the\s+|my\s+)?(?:list\s+)?["“”'‘’]([^"“”'‘’]+)["“”'‘’]/i.exec(head)
  if (quoted) return quoted[1]!.trim()
  const named = /\b(?:to|into|on|in)\s+(?:the\s+|my\s+)?((?:(?!\b(?:to|into|on|in)\s+(?:my|the)\b)[\w'’ -])+?)\s+list\b/i.exec(head)
  return named?.[1]?.trim()
}

function hash(s: string): string {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

const surname = (author: string) => normalizeTitle(author.split(/\s*(?:&|\band\b)\s*/i)[0]!).split(" ").pop() ?? ""

const MAKER_FIELD = /\b(?:authors?|artists?|directors?|creators?|writers?|composers?|brands?|makers?)\b/i
const NOT_MAKER = /\b(?:roles?|ids?|numbers?)\b/i

/**
 * The list's own field for who made a thing, when it has one. Never invented for a paste. A list can hold two (its
 * type's Author and its own Author column); the one its items fill most is the one the person reads.
 */
function makerField(defs: readonly AttributeDefinition[], rows: readonly Task[]): AttributeDefinition | undefined {
  // Imported lists saved "text" where the type is now "string".
  const hits = defs.filter((d) => MAKER_FIELD.test(d.name) && !NOT_MAKER.test(d.name) && ["string", "text"].includes(String(d.type)))
  const used = new Map(hits.map((d) => [d.id, rows.filter((t) => String(t.attributes?.[d.id] ?? "").trim()).length]))
  const rank = (name: string) => {
    const n = name.toLowerCase()
    const i = ["author", "artist", "director", "creator", "writer", "composer", "maker", "brand"].findIndex((w) => n.includes(w))
    return i < 0 ? 99 : i
  }
  return hits.sort((a, b) => rank(a.name) - rank(b.name) || used.get(b.id)! - used.get(a.id)!)[0]
}

/** The item this already is: the same title, or (`loose`, for the list itself) the title inside a longer one. */
function matchExisting(rows: Task[], book: BookRow, makerId: string | undefined, loose: boolean): Task | undefined {
  const key = normalizeTitle(shortTitle(book.title))
  const who = surname(book.author)
  const keyed = rows.map((t) => ({ t, k: normalizeTitle(shortTitle(itemTitle(t) ?? "")), a: normalizeTitle(String(makerId ? (t.attributes?.[makerId] ?? "") : "")) }))
  const sameMaker = (r: { k: string; a: string }) => !!who && (r.a.includes(who) || r.k.includes(who))
  return (
    keyed.find((r) => r.k === key)?.t ??
    keyed.find((r) => loose && key.length >= 12 && (r.k.includes(key) || (r.k.length >= 12 && key.includes(r.k))))?.t ??
    keyed.find((r) => sameMaker(r) && r.k.length >= 4 && (r.k.includes(key) || key.includes(r.k)))?.t
  )
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The sentence that came with a thing, as one dated note. The name leads it when the list has no field for who made it. */
function noteText(book: BookRow, again: boolean, nameInNote = false): string {
  const lead = again ? "From the text, again" : "From the text"
  const where = book.section ? ` (${book.section})` : ""
  const who = nameInNote && book.author ? `${book.author}. ` : ""
  return [`${lead}${where}.`, `${who}${book.note}`.trim(), book.orWith ? `Offered as an either/or with ${book.orWith}.` : ""].filter(Boolean).join(" ")
}

export function addBooks(w: World, c: Extract<ToolCall, { tool: "add-books" }>, now: Date): ToolResult {
  const list = w.lists.find((l) => l.id === c.listId)
  if (!list) return { kind: "error", text: `I can't find list ${c.listId}.` }
  const label = listLabel(w, list.id)
  if (isNaSmartCategoryId(list.id)) return { kind: "error", text: `"${label}" fills itself, so I can't add to it directly.` }
  if (!c.books.length) return { kind: "error", text: "Add which things? I read none in that text. A line looks like: Name, Title. Why." }

  const day = dayKey(now)
  const schema = composeListAttributes(list, w.types)
  const onThis = w.tasks.filter((t) => !t.stepOf && isOn(w, t, list.id))
  const maker = makerField(schema, onThis)
  // Elsewhere, a to-do that mentions the title ("Order Dune") is not the thing itself.
  const pool = w.tasks.filter((t) => !t.stepOf && String(t.type ?? "") !== "action")

  const creates: Task[] = []
  const changes: ItemChange[] = []
  const trace: string[] = []
  const lines: string[] = []
  const claimed = new Set<string>()
  let noted = 0
  let alreadyKnown = 0
  const left: string[] = []

  for (const book of c.books) {
    const key = normalizeTitle(book.title)
    const open = (rows: Task[]) => rows.filter((t) => !claimed.has(t.id))
    const here = matchExisting(open(onThis), book, maker?.id, true)
    if (here && c.onlyNew) {
      claimed.add(here.id)
      const name = titleOf(here)
      left.push(normalizeTitle(name) === key ? `"${name}"` : `"${book.title}" (there as "${name}")`)
      trace.push(`${book.title}: already on "${label}", left alone`)
      continue
    }
    const hit = here ?? matchExisting(open(pool), book, maker?.id, false)
    const tag = tagOf(book.section)
    if (hit) {
      claimed.add(hit.id)
      const entry: ItemNoteEntry = { id: `text-${hash(key + book.note + book.section)}`, date: day, text: noteText(book, true, !maker) }
      const patch: Record<string, unknown> = {}
      const before: Record<string, unknown> = {}
      const notes: string[] = []
      const had = (hit.noteLog ?? []).some((e) => e.id === entry.id || (book.note && e.text.includes(book.note)))
      if (!had) {
        patch.noteLog = [...(hit.noteLog ?? []), entry]
        before.noteLog = hit.noteLog ?? []
        notes.push("gets a dated note")
      }
      if (tag && !(hit.tags ?? []).some((x) => x.toLowerCase() === tag.toLowerCase())) {
        patch.tags = [...(hit.tags ?? []), tag]
        before.tags = hit.tags ?? []
        notes.push(`takes the "${tag}" tag`)
      }
      if (maker && book.author && !String(hit.attributes?.[maker.id] ?? "").trim()) {
        patch.attributes = { [maker.id]: book.author }
        before.attributes = { [maker.id]: hit.attributes?.[maker.id] ?? null }
        notes.push(`${maker.name} ${book.author}`)
      }
      if (!isOn(w, hit, list.id)) {
        const ids = joinIds(list.id).filter((id) => !(hit.lists ?? []).includes(id))
        if (ids.length) {
          patch.lists = [...(hit.lists ?? []), ...ids]
          before.lists = hit.lists ?? []
          notes.push(`joins "${label}"`)
        }
      }
      if (!notes.length) {
        alreadyKnown++
        trace.push(`${book.title}: already there, nothing new to say`)
        continue
      }
      noted++
      changes.push({ id: hit.id, title: itemTitle(hit) ?? book.title, patch, before, note: notes.join(", ") })
      trace.push(`${book.title}: already here as "${titleOf(hit)}", ${notes.join(", ")}`)
      continue
    }

    let item = withListMembership(createListItem(book.title, joinIds(list.id)), list, w.types) as Task
    const attributes = { ...(item.attributes ?? {}) }
    if (maker && book.author) attributes[maker.id] = book.author
    item = {
      ...item,
      createdAt: now,
      ...(Object.keys(attributes).length ? { attributes } : {}),
      ...(tag ? { tags: [tag] } : {}),
      noteLog: [{ id: `text-${hash(key + book.note + book.section)}`, date: day, text: noteText(book, false, !maker) }],
    }
    creates.push(item)
    lines.push(`${book.title}${book.author ? ` — ${book.author}` : ""}`)
    trace.push(`${book.title}: new${book.author ? `, by ${book.author}` : ""}${tag ? `, tag "${tag}"` : ""}`)
  }

  const total = creates.length + changes.length
  if (!total && left.length) return { kind: "answer", text: `Nothing to add: everything in that text is already on "${label}". I left it all alone.`, trace }
  if (!total) return { kind: "answer", text: `Nothing to add: all ${plural(c.books.length, "thing")} in that text ${c.books.length === 1 ? "is" : "are"} already in "${label}" with what it said.`, trace }

  const warnings = [
    ...(left.length ? [`Already on "${label}", so left alone: ${left.join(", ")}.`] : []),
    ...(c.asides ?? []),
    ...(c.skipped ? [`${plural(c.skipped, "line")} in the text ${c.skipped === 1 ? "was" : "were"} not a thing or a header, so I left ${c.skipped === 1 ? "it" : "them"} out.`] : []),
    ...(alreadyKnown ? [`${plural(alreadyKnown, "thing")} already there with this note, so left alone.`] : []),
  ]
  const plan: Plan = {
    tool: "add-books",
    working: "Adding from the text",
    title: creates.length ? `Add ${plural(creates.length, "thing")} to "${label}"${noted ? ` and note ${plural(noted, "match", "matches")} already there` : ""}` : `Note ${plural(noted, "thing")} already on "${label}"`,
    summary: [
      ...(creates.length ? [`${plural(creates.length, "new thing")} go on "${label}"${maker ? ` with ${maker.name} when the line names someone` : ""}, the section as a tag, and why it was suggested as a dated note.`] : []),
      ...(noted ? [`${plural(noted, "thing")} already here ${noted === 1 ? "is" : "are"} not added twice: each gets a dated note, and a tag or ${maker ? maker.name.toLowerCase() : "detail"} it lacked.`] : []),
    ],
    impacts: [
      ...(creates.length ? [{ count: creates.length, label: `new in "${label}"` }] : []),
      ...(noted ? [{ count: noted, label: "already there; a note is added" }] : []),
      ...(left.length ? [{ count: left.length, label: "already on it; left alone" }] : []),
    ],
    samples: lines.slice(0, 25),
    warnings,
    oneTime: true,
    changes,
    creates,
    total,
    trace: trace.slice(0, 40),
    ...(maker ? { setupAttrIds: [maker.id] } : {}),
    signature: JSON.stringify({ l: list.id, c: creates.map((t) => [titleOf(t), t.attributes]), p: changes.map((x) => [x.id, x.patch]) }),
  }
  return { kind: "plan", plan }
}

const PARTICLE = new Set(["le", "de", "van", "von", "da", "di", "la", "del", "der", "den", "du", "of", "and"])

/** A phrase sits in the sentence as whole words, so "art" does not hit "start". */
function mentions(hay: string, phrase: string): boolean {
  const need = normalizeTitle(phrase).split(" ").filter(Boolean)
  if (!need.length || need.join("").length < 4) return false
  const words = normalizeTitle(hay).split(" ").filter(Boolean)
  for (let i = 0; i <= words.length - need.length; i++) {
    if (need.every((w, j) => words[i + j] === w)) return true
  }
  return false
}

const lastName = (name: string) => name.split(/\s+/).filter((p) => p !== "&" && !PARTICLE.has(normalizeTitle(p))).at(-1) ?? name

/**
 * Which of these lines fits the list best. The score is how many of the list's own titles and makers the
 * sentence names. A thing already on the list is not the pick. Nothing verified: the list shows no favorite.
 */
export function whichOf(w: World, c: Extract<ToolCall, { tool: "which-of" }>): ToolResult {
  const list = w.lists.find((l) => l.id === c.listId)
  if (!list) return { kind: "error", text: `I can't find list ${c.listId}.` }
  const label = listLabel(w, list.id)
  const items = membersOf(w, list.id).filter((t) => !t.stepOf)
  const maker = makerField(composeListAttributes(list, w.types), items)
  const profile = profileItems(items, composeListAttributes(list, w.types), (t) => itemTitle(t) ?? "")
  const shelf = items.map((t) => ({ title: shortTitle(itemTitle(t) ?? ""), maker: lastName(String(maker ? (t.attributes?.[maker.id] ?? "") : "")) })).filter((r) => r.title.length >= 2)
  const subjects = profile.about.flatMap((f) => f.terms.filter((t) => t.n >= 2 && t.term.length >= 5).map((t) => t.term)).slice(0, 12)
  const ownedKey = new Set(shelf.map((r) => normalizeTitle(r.title)))

  const scored = c.books.map((book) => {
    const blob = `${book.author} ${book.title}. ${book.note}`
    const owned = ownedKey.has(normalizeTitle(shortTitle(book.title)))
    const cites: string[] = []
    if (!owned) {
      for (const row of shelf) {
        if (row.title.length >= 4 && mentions(blob, row.title)) cites.push(row.title)
        else if (row.maker.length >= 4 && mentions(blob, row.maker)) cites.push(row.title)
      }
    }
    let extra = 0
    for (const term of subjects) {
      if (extra >= 3) break
      if (mentions(blob, term) && !cites.some((c) => normalizeTitle(c) === normalizeTitle(term))) extra++
    }
    const unique = [...new Set(cites)]
    return { book, owned, cites: unique, score: owned ? 0 : unique.length * 3 + extra }
  })

  const open = scored.filter((s) => !s.owned).sort((a, b) => b.score - a.score || a.book.title.localeCompare(b.book.title))
  const have = scored.filter((s) => s.owned).map((s) => s.book.title)
  const rows = [...scored].sort((a, b) => b.score - a.score).slice(0, 8).map((s) => `${s.book.title} — ${s.owned ? "already on the list" : `${s.score} on the list`}`)
  const haveLine = have.length ? ` Already on it: ${have.join(", ")}.` : ""
  const top = open[0]
  if (!top || top.score === 0) {
    return { kind: "answer", text: `"${label}" doesn't show a favorite. None of these notes name a title or a maker already on it.${haveLine}`, rows, trace: ["no verified overlap"] }
  }
  const tied = open.filter((s) => s.score === top.score)
  const named = (s: (typeof scored)[number]) => s.cites.map((c) => `"${c}"`).join(" and ")
  const lead = tied.length > 1
    ? `${tied.map((s) => `"${s.book.title}"`).join(" and ")} are equally close. ${tied.map((s) => (s.cites.length ? `"${s.book.title}" names ${named(s)}, already on "${label}"` : "")).filter(Boolean).join(". ")}.`
    : `The closest is "${top.book.title}".${top.cites.length ? ` The note names ${named(top)}, already on "${label}".` : ""}${open[1] && open[1].score > 0 ? ` Next is "${open[1].book.title}".` : ""}`
  return { kind: "answer", text: `${lead}${haveLine}`, rows, trace: scored.map((s) => `${s.book.title}: ${s.score}`) }
}

/** The lines in this ask, or in an earlier paste when this ask does not repeat them. */
export function booksFromAsk(text: string, earlier: readonly string[] = []): { books: BookRow[]; listWords?: string } | null {
  const own = parseBooks(text).books
  const wordsHere = whichListWords(text) ?? bookListWords(text)
  if (own.length) return { books: own, ...(wordsHere ? { listWords: wordsHere } : {}) }
  for (let i = earlier.length - 1; i >= 0; i--) {
    const books = parseBooks(earlier[i]!).books
    if (!books.length) continue
    const listWords = wordsHere ?? bookListWords(earlier[i]!)
    return { books, ...(listWords ? { listWords } : {}) }
  }
  return null
}

/** The which-question answered from a world, or null when the line is not that question. */
export function answerWhich(w: World, text: string, earlier: readonly string[] = []): string | null {
  if (!isWhichAsk(text)) return null
  const found = booksFromAsk(text, earlier)
  if (!found) return "Paste the text with that question, or ask it right after the list of things."
  let listId: string | undefined
  if (found.listWords) {
    const bare = found.listWords.replace(/\s+list$/i, "").trim()
    for (const x of [found.listWords, bare, `${bare} list`]) {
      const r = resolveList(w, x)
      if (r.ok) {
        listId = r.id
        break
      }
    }
    if (!listId) return `I can't find a list named "${found.listWords}".`
  }
  if (!listId) return 'Which list should I judge these against? Name it, as in: based on my reading list, which of these would I most enjoy?'
  const res = whichOf(w, { tool: "which-of", listId, books: found.books })
  return res.kind === "answer" || res.kind === "error" ? res.text : null
}
