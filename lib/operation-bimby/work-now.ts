/**
 * lib/operation-bimby/work-now.ts — "I'm working on this now and have been for a bit (see BIM chat)"
 *
 * Pure. Why (2026-12-18): a line told to an operation's BIMBY said the work was going on now and had been
 * for a while, and pointed at BIM chat for when it began. The BIMBY had no way to start the clock in the past.
 *
 * - `readWorkingNow`: the line says the work is going on now. A told length ("for 2 hours") or clock
 *   ("since 11:50") is the start. "For a bit", "a while", or no length looks in BIM chat.
 * - `startFromChat`: the earliest of your BIM chat lines, in the latest run on this operation, that names it
 *   (or one of its open to-dos) and says it is being done now ("doing rn", "working on", "currently").
 * - `splitClauses`: a line with more than one ask ("rename it to X :) also I'm working on this now").
 */

import { readDuration, stem, tokens } from "./read"

export interface WorkingNow {
  /** A start said in the line, as a Date. */
  start?: Date
  /** The words that gave it ("for 2 hours", "since 11:50"). */
  phrase?: string
  /** True when the line says it has been going a while, with no length ("for a bit", "see bim chat"). */
  lookBack: boolean
}

const NOW =
  /\b(?:(?:i'?m|i am|im|been|we'?re|we are|currently|still)\s+(?:working|doing|on)\s+(?:on\s+)?(?:this|it|that)\b|working on (?:this|it) (?:now|rn|right now)|(?:doing|working on) (?:this|it) (?:rn|now|right now)|have been (?:working on|doing) (?:this|it))/i
const BEEN = /\b(?:have been|been at it|been on it|been working|been doing|for a (?:bit|while|little|minute)|a while now|see (?:the )?bim(?: chat)?|(?:in|from) (?:the )?bim chat)\b/i
const SINCE = /\b(?:since|from|started(?: at)?)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/i
const FOR = /\bfor\s+((?:about\s+|around\s+|like\s+)?(?:an?|one|two|three|four|five|six|\d+(?:\.\d+)?|half an?)\s+(?:hours?|hrs?|h|minutes?|mins?|m)(?:\s+and\s+a\s+half)?)\b/i

/** Clock "11:50" (am/pm or the nearest past) as a Date today, never after now. */
function clockToday(h: number, m: number, meridian: string | undefined, now: Date): Date {
  let hour = h % 12
  if (meridian && /p/i.test(meridian)) hour += 12
  else if (!meridian && h === 12) hour = 12
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, m)
  // No am/pm: the latest such clock that is not ahead of now.
  if (!meridian && at.getTime() > now.getTime()) at.setHours(at.getHours() - 12)
  if (!meridian && h < 12 && at.getTime() + 12 * 3600_000 <= now.getTime()) at.setHours(at.getHours() + 12)
  return at
}

/** The line says the work is happening now. Null for anything else. */
export function readWorkingNow(said: string, now: Date): WorkingNow | null {
  const line = said.trim()
  if (!line || !NOW.test(line)) return null
  const since = SINCE.exec(line)
  if (since) {
    const at = clockToday(Number(since[1]), Number(since[2] ?? 0), since[3], now)
    if (at.getTime() < now.getTime()) return { start: at, phrase: since[0].trim(), lookBack: false }
  }
  const length = FOR.exec(line)
  if (length) {
    const minutes = readDuration(length[1]!)?.minutes ?? 0
    if (minutes > 0) return { start: new Date(now.getTime() - minutes * 60_000), phrase: length[0].trim(), lookBack: false }
  }
  return { lookBack: BEEN.test(line) }
}

/** Says it is being done now, in a chat line. */
const DOING_NOW = /\b(?:rn|right now|doing|working on|currently|now|started|starting|on it)\b/i
const NAME_FILLER = new Set(["operation", "project", "op", "ops"])

export interface ChatLine {
  who: "you" | "bim"
  text: string
  at: string
}

export interface ChatStart {
  at: Date
  text: string
}

function nameStems(name: string): string[] {
  return tokens(name).filter((w) => !NAME_FILLER.has(w)).map(stem)
}

/**
 * Where this stretch of work began, from BIM chat: the earliest line of yours, in the latest run on this
 * operation, that names it or an open to-do of it and says it is being done now. A run ends at a gap of
 * more than `gapHours` between such lines. Lines older than `maxHours` are not read.
 */
export function startFromChat(
  lines: readonly ChatLine[],
  op: { names: string[]; todos: string[] },
  now: Date,
  opts: { gapHours?: number; maxHours?: number } = {},
): ChatStart | null {
  const gap = (opts.gapHours ?? 3) * 3600_000
  const oldest = now.getTime() - (opts.maxHours ?? 12) * 3600_000
  const names = op.names.map(nameStems).filter((s) => s.length)
  const todos = op.todos.map(nameStems).filter((s) => s.length)
  const hits = lines
    .filter((l) => l.who === "you" && DOING_NOW.test(l.text))
    .map((l) => ({ l, t: Date.parse(l.at) }))
    .filter(({ t }) => Number.isFinite(t) && t >= oldest && t <= now.getTime())
    .filter(({ l }) => {
      const have = new Set(tokens(l.text).map(stem))
      if (names.some((n) => n.every((w) => have.has(w)))) return true
      // An open to-do named whole: "resend" for "Resend", "buy the domain" for "Buy domain".
      return todos.some((t) => t.length <= 3 && t.every((w) => have.has(w)))
    })
    .sort((a, b) => a.t - b.t)
  if (!hits.length) return null
  let i = hits.length - 1
  while (i > 0 && hits[i]!.t - hits[i - 1]!.t <= gap) i--
  return { at: new Date(hits[i]!.t), text: hits[i]!.l.text }
}

/** A line with more than one ask: "rename it to X :) also I'm working on this now". One clause each. */
export function splitClauses(said: string): string[] {
  return said
    .split(/\s*(?::\)|:-\)|;|\n|(?<=["”'’])\s*[.!]?\s+(?=also\b|and\b|plus\b)|[.!?]\s+|\s+(?:and\s+)?also\s+|\s+plus\s+)\s*/i)
    .map((c) => c.replace(/^(?:and|also|plus)\s+/i, "").trim())
    .filter(Boolean)
}
