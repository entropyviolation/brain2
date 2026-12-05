/**
 * lib/filing-bimby/thread.ts — Today's lines, kept so a later line can link back to an earlier one
 *
 * "Got this new thcv thing" at 4:02 can close "need a new cart" from 1:45; "Winter trip" at 3:47 links to "book
 * flights" from 3:22. The Filing BIMBY keeps each line it read here, by day, on this device (`localStorage`
 * `filing-thread-v1`, the last 3 days). Pure helpers find what an earlier line filed.
 */

import type { Filing, FileSpec, ThreadEntry } from "./types"
import { dayKey } from "./words"

const KEY = "filing-thread-v1"
const KEEP_DAYS = 3

type Book = Record<string, ThreadEntry[]>

function load(): Book {
  try {
    const raw = globalThis.localStorage?.getItem(KEY)
    return raw ? (JSON.parse(raw) as Book) : {}
  } catch {
    return {}
  }
}

function save(book: Book): void {
  try {
    const days = Object.keys(book).sort().slice(-KEEP_DAYS)
    const kept: Book = {}
    for (const d of days) kept[d] = book[d]!
    globalThis.localStorage?.setItem(KEY, JSON.stringify(kept))
  } catch {
    /* storage full or missing: the thread is a help, never a need */
  }
}

/** Today's earlier lines, oldest first. */
export function threadFor(now: Date): ThreadEntry[] {
  return load()[dayKey(now)] ?? []
}

export function keepInThread(now: Date, entry: ThreadEntry): void {
  const book = load()
  const day = dayKey(now)
  book[day] = [...(book[day] ?? []), entry]
  save(book)
}

/** Mark lines re-read (the model was back), so they are not offered twice. */
export function markReread(now: Date, ats: string[]): void {
  const book = load()
  const day = dayKey(now)
  book[day] = (book[day] ?? []).map((e) => (ats.includes(e.at) ? { ...e, offline: false } : e))
  save(book)
}

export function clearThread(): void {
  try {
    globalThis.localStorage?.removeItem(KEY)
  } catch {
    /* nothing to clear */
  }
}

/** Every filing today, newest last, with the line it came from. */
export function filedToday(thread: ThreadEntry[]): { entry: ThreadEntry; filing: ThreadEntry["filings"][number] }[] {
  return thread.flatMap((entry) => entry.filings.map((filing) => ({ entry, filing })))
}

/** The newest to-do or item today whose title matches. */
export function findFiled(thread: ThreadEntry[], test: RegExp, as?: FileSpec["as"][]): (ThreadEntry["filings"][number] & { entry: ThreadEntry }) | null {
  const all = filedToday(thread).filter(({ filing }) => filing.file && (!as || as.includes(filing.file.as)) && test.test(filing.file.title))
  const hit = all[all.length - 1]
  return hit ? { ...hit.filing, entry: hit.entry } : null
}

/** People named today, most named first. */
export function peopleToday(thread: ThreadEntry[]): string[] {
  const n = new Map<string, number>()
  for (const e of thread) for (const p of e.people) n.set(p, (n.get(p) ?? 0) + 1)
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([p]) => p)
}

/** The words of today's filings, for mending a word one letter off ("giftd" → "gifts"). */
export function wordsToday(thread: ThreadEntry[]): string[] {
  // Only what was filed as a to-do or item: a card title ("Blank 1:44 PM…") is BIM's words, not yours.
  return thread.flatMap((e) => e.filings.flatMap((f) => (f.file?.title ?? "").split(/[^A-Za-z'-]+/))).filter(Boolean)
}

export type ThreadFiling = Pick<Filing, "lane" | "title" | "file" | "line">
