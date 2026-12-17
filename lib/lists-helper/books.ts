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

/** A pasted recommendation text read into books. Never throws; lines that are not books are counted, not guessed at. */
export function parseBooks(text: string): BookText {
  const books: BookRow[] = []
  let skipped = 0
  let section = ""
  const seen = new Set<string>()
  const lines = text.split("\n")
  // The ask is the first line ("add any new … from the following text into my list:"); the text starts after it.
  const ask = lines.findIndex((l) => /\b(?:add|import|put|save|file)\b/i.test(l) && /\b(?:details?|following|below|this text)\b/i.test(l))
  for (const raw of lines.slice(ask < 0 ? 0 : ask + 1)) {
    const line = clean(raw.replace(LEAD, ""))
    if (!line || /\bwhich of (?:these|those|them)\b/i.test(line)) continue
    const m = /[.?!"”)]$/.test(line) ? BOOK_LINE.exec(line) : null
    if (m) {
      const author = m[1]!.trim()
      const { title: head, note } = splitTitle(m[2]!)
      const two = OR_BOOK.exec(head)
      const picks = two ? [{ title: unquote(two[1]!), author }, { title: unquote(two[3]!), author: two[2]!.trim() }] : [{ title: head, author }]
      if (!picks.every((p) => plausibleTitle(p.title))) {
        skipped++
        continue
      }
      for (const [i, p] of picks.entries()) {
        const key = normalizeTitle(p.title)
        if (!key || seen.has(key)) continue
        seen.add(key)
        const other = picks.length > 1 ? picks[1 - i]! : undefined
        books.push({ author: p.author, title: p.title, note, section, ...(other ? { orWith: `${other.title} by ${other.author}` } : {}) })
      }
      continue
    }
    // A short line without a full stop is a header over the books under it.
    if (line.length <= 80 && !/[.]$/.test(line)) section = line.replace(/[:.]+$/, "").trim()
    else skipped++
  }
  return { books, skipped }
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
  const head = text.split("\n").slice(0, 3).join(" ").slice(0, 500)
  if (isWhichAsk(text)) return false
  if (!/\b(?:add|import|put|save|file)\b/i.test(head)) return false
  if (!/\b(?:details?|notes?|info|information|following|below|this text)\b/i.test(head)) return false
  if (text.split("\n").filter((l) => l.trim()).length < 2) return false
  return parseBooks(text).books.length > 0
}

/** The list the ask names ("into my reading list", "to the list "Books""), as words to resolve; undefined when it names none. */
export function bookListWords(text: string): string | undefined {
  const head = text.split("\n")[0]!.split(/:\s*$/)[0]!.slice(0, 300)
  const quoted = /\b(?:to|into|on|in)\s+(?:the\s+|my\s+)?(?:list\s+)?["“”'‘’]([^"“”'‘’]+)["“”'‘’]/i.exec(head)
  if (quoted) return quoted[1]!.trim()
  const named = /\b(?:to|into|on|in)\s+(?:the\s+|my\s+)?([\w'’ -]+?)\s+list\b/i.exec(head)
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

/** The list's own field for who made a thing, when it has one. Never invented for a paste. */
function makerField(defs: readonly AttributeDefinition[]): AttributeDefinition | undefined {
  const hits = defs.filter((d) => MAKER_FIELD.test(d.name) && !NOT_MAKER.test(d.name) && d.type === "string")
  const rank = (name: string) => {
    const n = name.toLowerCase()
    const i = ["author", "artist", "director", "creator", "writer", "composer", "maker", "brand"].findIndex((w) => n.includes(w))
    return i < 0 ? 99 : i
  }
  return hits.sort((a, b) => rank(a.name) - rank(b.name))[0]
}

/** The item this already is: the same title, or the title inside a longer one. */
function matchExisting(rows: Task[], book: BookRow, makerId?: string): Task | undefined {
  const key = normalizeTitle(shortTitle(book.title))
  const who = surname(book.author)
  const keyed = rows.map((t) => ({ t, k: normalizeTitle(shortTitle(itemTitle(t) ?? "")), a: normalizeTitle(String(makerId ? (t.attributes?.[makerId] ?? "") : "")) }))
  const sameMaker = (r: { k: string; a: string }) => !!who && (r.a.includes(who) || r.k.includes(who))
  return (
    keyed.find((r) => r.k === key)?.t ??
    keyed.find((r) => key.length >= 12 && (r.k.includes(key) || (r.k.length >= 12 && key.includes(r.k))))?.t ??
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
  const maker = makerField(schema)
  const pool = w.tasks.filter((t) => !t.stepOf)
  const onThis = pool.filter((t) => isOn(w, t, list.id))

  const creates: Task[] = []
  const changes: ItemChange[] = []
  const trace: string[] = []
  const lines: string[] = []
  const claimed = new Set<string>()
  let noted = 0
  let alreadyKnown = 0

  for (const book of c.books) {
    const key = normalizeTitle(book.title)
    const open = (rows: Task[]) => rows.filter((t) => !claimed.has(t.id))
    const hit = matchExisting(open(onThis), book, maker?.id) ?? matchExisting(open(pool), book, maker?.id)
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
  if (!total) return { kind: "answer", text: `Nothing to add: all ${plural(c.books.length, "thing")} in that text ${c.books.length === 1 ? "is" : "are"} already in "${label}" with what it said.`, trace }

  const warnings = [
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
    ],
    samples: lines.slice(0, 8),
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
  const maker = makerField(composeListAttributes(list, w.types))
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
