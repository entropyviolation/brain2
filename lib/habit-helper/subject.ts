/**
 * lib/habit-helper/subject.ts — The reading lens: what a habit line says about a Book
 *
 * "did at least required reading today and yesterday (hard days write)": "(hard days write)" is a book, not the
 * Write habit. Before TAG, this lens finds the things a reading line says about the book (a title in brackets or
 * quotes, or after "of" / "from"; pages started and left off on; a note; liked or not), and blanks those words out
 * with spaces, so offsets stay true and no habit is matched on a title. After COMPUTE, `attachBooks` puts the
 * pages each reading proposal adds onto that Book (`Proposal.book`). `applyProposals` logs them on Accept.
 *
 * Code only, no model. The cues are a `SubjectLens` in the flow (`flow.subjects`), editable in the lab, so a new
 * kind of subject is a new row, not a new pipeline. It grows by use: an accepted Book row teaches its title words
 * as an alias for that Book, and "not a book" on a row teaches the words are no title (`SubjectMemory`).
 */

import { findBookMatch } from "@/lib/book-match"
import type { BimbyContext, BookBrief, BookWrite, HabitBrief, Proposal } from "./types"

export interface SubjectLens {
  id: string
  /** Item type the lens files to. Only `book` is written today. */
  itemType: "book"
  /** The lens is on when the message says this (regex). A title that names a known Book needs no topic word. */
  topic: string
  /** A habit this lens logs for: its name says this (regex). */
  habit: string
  /** A title may sit in brackets: "(hard days write)". */
  paren: boolean
  /** A title may sit in quotes: “Hard Days Write”. */
  quote: boolean
  /** Words before a title ("10 pages of Dune"). Taken only for a known Book or a Capitalized Title. */
  before: string
  /** "pages 30-52": group 1 and 2. */
  range: string
  /** "started on page 30": group 1. */
  startPage: string
  /** "left off at page 52": group 1. */
  endPage: string
  /** "notes: …" to the end of the message: group 1. */
  note: string
  liked: string
  disliked: string
}

export const READING_LENS: SubjectLens = {
  id: "reading",
  itemType: "book",
  topic: "\\b(?:read|reads|reading|book|books|novel)\\b",
  habit: "\\b(?:read|reading|book|pages?)\\b",
  paren: true,
  quote: true,
  before: "\\b(?:of|from)\\s+",
  range: "\\bpages?\\s+(\\d+)\\s*(?:-|–|to|through|thru)\\s*(\\d+)\\b",
  startPage: "\\b(?:start(?:ed|ing)?|began|begun|picked (?:it )?up)\\s+(?:at|on|from)?\\s*(?:page|pg\\.?|p\\.)\\s*(\\d+)\\b",
  endPage: "\\b(?:left off|stopped|ended|finished|got|up|now|i'?m)\\s+(?:at|on|to)?\\s*(?:page|pg\\.?|p\\.)\\s*(\\d+)\\b",
  note: "\\b(?:notes?|thoughts?)\\s*[:\\-–]\\s*(.+)$",
  liked: "\\b(?:loved|loving|liked|enjoyed|enjoying|great|fun|gripping)\\b",
  disliked: "\\b(?:hated|boring|bored|disliked|slog|dull|tedious)\\b",
}

export const STARTER_SUBJECTS: SubjectLens[] = [READING_LENS]

/** Learned from use. `aliases`: title words → Book id. `notTitles`: words said not to be a title. */
export interface SubjectMemory {
  aliases: Record<string, string>
  notTitles: string[]
}

export const EMPTY_MEMORY: SubjectMemory = { aliases: {}, notTitles: [] }

export interface SubjectHit {
  lensId: string
  /** The title as written, without brackets or quotes. */
  raw: string
  title: string
  itemId?: string
  how: BookWrite["how"]
  at: number
  startPage?: number
  endPage?: number
  /** Pages from a range ("pages 30-52" = 23). */
  count?: number
  note?: string
  enjoyment?: BookWrite["enjoyment"]
}

export interface SubjectRead {
  /** The text with titles and page cues blanked by spaces (same length, so tag offsets hold). */
  text: string
  hits: SubjectHit[]
}

/** Lowercase, apostrophes gone, everything else a space: "Hard Day's Write" = "hard days write". */
export const normTitle = (s: string) => s.toLowerCase().replace(/['‘’]/g, "").replace(/[^a-z0-9]+/g, " ").trim()

const re = (p: string, flags = "i"): RegExp | null => {
  try {
    return p ? new RegExp(p, flags) : null
  } catch {
    return null
  }
}

const DAYISH = /^(?:today|tonight|yesterday|last night|this (?:morning|afternoon|evening)|(?:mon|tues|wednes|thurs|fri|satur|sun)day)$/i

/** Find a Book for the words: a learned alias, the same title, then a close one. */
export function findBook(raw: string, books: BookBrief[], memory: SubjectMemory): { book?: BookBrief; how: BookWrite["how"] } {
  const key = normTitle(raw)
  const aliased = memory.aliases[key] ? books.find((b) => b.id === memory.aliases[key]) : undefined
  if (aliased) return { book: aliased, how: "alias" }
  const same = books.find((b) => normTitle(b.title) === key)
  if (same) return { book: same, how: "title" }
  const hit = findBookMatch(raw, books.map((b) => ({ id: b.id, title: b.title, ...(b.author ? { author: b.author } : {}) })), 0.8)
  const close = hit ? books.find((b) => b.id === hit.candidateId) : undefined
  return close ? { book: close, how: "title" } : { how: "new" }
}

/** Could these words be a title at all? Not a day, not an amount, not too long, not taught as "not a book". */
function titleLike(raw: string, memory: SubjectMemory): boolean {
  const t = raw.trim()
  if (!t || t.split(/\s+/).length > 10 || DAYISH.test(t) || /^\d/.test(t) || /\b\d+\s*(?:pages?|min|minutes?|hours?)\b/i.test(t)) return false
  return !memory.notTitles.includes(normTitle(t))
}

const capitalized = (raw: string) => raw.split(/\s+/).filter((w) => !/^(?:a|an|the|of|and|in|on|to|for)$/i.test(w)).every((w) => /^[A-Z0-9]/.test(w))

/** Read the subjects a message names and blank their words. Nothing is found when no lens is on. */
export function readSubjects(text: string, ctx: Pick<BimbyContext, "books">, lenses: SubjectLens[] = STARTER_SUBJECTS, memory: SubjectMemory = EMPTY_MEMORY): SubjectRead {
  let out = text
  const hits: SubjectHit[] = []
  const blank = (at: number, len: number) => {
    out = out.slice(0, at) + " ".repeat(len) + out.slice(at + len)
  }
  const books = ctx.books ?? []
  for (const lens of lenses) {
    const on = !!re(lens.topic)?.test(text)
    const found: { raw: string; at: number; len: number }[] = []
    const consider = (raw: string, at: number, len: number, loose: boolean) => {
      if (!titleLike(raw, memory) || found.some((f) => at < f.at + f.len && at + len > f.at)) return
      const known = findBook(raw, books, memory)
      if (known.how === "new" && !(on && loose)) return
      found.push({ raw: raw.trim(), at, len })
    }
    if (lens.paren) for (const m of text.matchAll(/\(([^()]+)\)/g)) consider(m[1]!, m.index!, m[0].length, true)
    if (lens.quote) for (const m of text.matchAll(/[“"]([^“”"]+)[”"]/g)) consider(m[1]!, m.index!, m[0].length, true)
    const before = re(lens.before, "gi")
    if (before && on) {
      for (const m of text.matchAll(before)) {
        const start = m.index! + m[0].length
        const rest = /^[^,.;!?()\n“”"]+/.exec(text.slice(start))?.[0] ?? ""
        // The title ends before a day word or a joined clause: "of Dune yesterday and …".
        const cut = /\s+(?:today|tonight|yesterday|last night|this \w+|and|then|but|because|at|on|until)\b/i.exec(rest)
        const raw = (cut ? rest.slice(0, cut.index) : rest).trim()
        if (!raw) continue
        // "of it", "from bed": only a known Book or a Capitalized Title.
        if (findBook(raw, books, memory).how === "new" && !capitalized(raw)) continue
        consider(raw, start, raw.length, true)
      }
    }
    if (!found.length && !on) continue
    const pageOf = (p: string) => {
      const m = re(p)?.exec(out)
      if (!m) return undefined
      blank(m.index, m[0].length)
      return m
    }
    const range = pageOf(lens.range)
    const start = range ? undefined : pageOf(lens.startPage)
    const end = range ? undefined : pageOf(lens.endPage)
    const note = pageOf(lens.note)
    const startPage = range ? Number(range[1]) : start ? Number(start[1]) : undefined
    const endPage = range ? Number(range[2]) : end ? Number(end[1]) : undefined
    const enjoyment = re(lens.disliked)?.test(text) ? "disliked" : re(lens.liked)?.test(text) ? "liked" : undefined
    for (const f of found) blank(f.at, f.len)
    // One title per lens: the first. A second title in one line is rare; it is left in the text.
    const f = found[0]
    if (!f) continue
    const known = findBook(f.raw, books, memory)
    hits.push({
      lensId: lens.id,
      raw: f.raw,
      title: known.book?.title ?? titleCase(f.raw),
      ...(known.book ? { itemId: known.book.id } : {}),
      how: known.how,
      at: f.at,
      ...(startPage !== undefined ? { startPage } : {}),
      ...(endPage !== undefined ? { endPage } : {}),
      ...(range ? { count: Number(range[2]) - Number(range[1]) + 1 } : startPage !== undefined && endPage !== undefined && endPage > startPage ? { count: endPage - startPage } : {}),
      ...(note ? { note: note[1]!.trim() } : {}),
      ...(enjoyment ? { enjoyment } : {}),
    })
  }
  return { text: out, hits }
}

const titleCase = (s: string) => s.trim().replace(/\b([a-z])/g, (c) => c.toUpperCase())

/**
 * Put a Book on each reading proposal: the pages it adds to its day. "today and yesterday" makes two rows, so the
 * Book gets both days. A row with no amount said takes a page range as its amount ("pages 30-52" = 23 pages).
 * The page left off on goes on the latest day; the page started on, on the earliest.
 */
export function attachBooks(proposals: Proposal[], hits: SubjectHit[], ctx: BimbyContext, lenses: SubjectLens[] = STARTER_SUBJECTS): Proposal[] {
  if (!hits.length) return proposals
  const habitOf = (id: string) => ctx.habits.find((h) => h.id === id)
  const reading = (h: HabitBrief | undefined, lens: SubjectLens) => !!h && h.kind === "goal" && (!h.unit || h.unit === "page") && !!re(lens.habit)?.test(`${h.name} ${h.shorthand ?? ""}`)
  const rows = proposals.filter((p) => p.kind === "set" && p.day && p.write?.value !== undefined)
  const days = rows.map((p) => p.day!).sort()
  return proposals.map((p) => {
    if (!rows.includes(p)) return p
    const h = habitOf(p.habitId)
    const hit = hits.find((x) => reading(h, lenses.find((l) => l.id === x.lensId) ?? READING_LENS))
    if (!h || !hit) return p
    let next = p
    const old = h.days[p.day!]?.value ?? 0
    if (p.needs && hit.count) {
      const value = old + hit.count
      next = { ...p, write: { value }, to: `${value} ${value === 1 ? "page" : "pages"}`, needs: undefined, why: `pages ${hit.startPage}–${hit.endPage} = ${hit.count} pages` }
    }
    const pages = Math.round(((next.write?.value ?? 0) - old) * 100) / 100
    if (pages <= 0) return next
    const first = p.day === days[0]
    const last = p.day === days[days.length - 1]
    const book: BookWrite = {
      raw: hit.raw,
      title: hit.title,
      ...(hit.itemId ? { itemId: hit.itemId } : {}),
      how: hit.how,
      pages,
      timeUnknown: true,
      ...(first && hit.startPage !== undefined ? { startPage: hit.startPage } : {}),
      ...(last && hit.endPage !== undefined ? { endPage: hit.endPage } : {}),
      ...(last && hit.note ? { note: hit.note } : {}),
      ...(last && hit.enjoyment ? { enjoyment: hit.enjoyment } : {}),
    }
    return { ...next, book }
  })
}

/** One line for the row: "Hard Days Write · +5 pages, time not known". */
export function bookLine(b: BookWrite): string {
  const bits = [`+${b.pages} ${b.pages === 1 ? "page" : "pages"}`, b.timeUnknown ? "time not known" : ""]
  if (b.startPage !== undefined) bits.push(`started p. ${b.startPage}`)
  if (b.endPage !== undefined) bits.push(`left off p. ${b.endPage}`)
  if (b.enjoyment) bits.push(b.enjoyment)
  if (b.note) bits.push(`note “${b.note}”`)
  return `${b.how === "new" ? "New book" : "Book"}: ${b.title} · ${bits.filter(Boolean).join(", ")}${b.how === "alias" ? ` (from “${b.raw}”)` : ""}`
}

const KEY = "habithelper-subjects-v1"

export function loadSubjectMemory(): SubjectMemory {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const m = JSON.parse(raw) as Partial<SubjectMemory>
      return { aliases: m.aliases ?? {}, notTitles: m.notTitles ?? [] }
    }
  } catch {}
  return { aliases: {}, notTitles: [] }
}

function saveSubjectMemory(m: SubjectMemory): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(m))
  } catch {}
}

/** An accepted row: these title words mean this Book from now on. */
export function learnAlias(raw: string, itemId: string): void {
  const m = loadSubjectMemory()
  const key = normTitle(raw)
  if (!key || m.aliases[key] === itemId) return
  saveSubjectMemory({ aliases: { ...m.aliases, [key]: itemId }, notTitles: m.notTitles.filter((x) => x !== key) })
}

/** "Not a book" on a row: these words are no title from now on. */
export function learnNotTitle(raw: string): void {
  const m = loadSubjectMemory()
  const key = normTitle(raw)
  if (!key || m.notTitles.includes(key)) return
  const { [key]: _gone, ...aliases } = m.aliases
  saveSubjectMemory({ aliases, notTitles: [...m.notTitles, key] })
}
