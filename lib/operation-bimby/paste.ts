/**
 * lib/operation-bimby/paste.ts — What a long paste into the Operation BIMBY is
 *
 * Pure. A plan, a work log, an update, a resource list and a note are different
 * pastes. A work log is clocked lines (`18:10–18:11 · …`, `19:45 · …`,
 * `20:16–now · …`, `ongoing since yesterday 18:51 · …`). Those become sittings
 * through the same dump reader as a day snapshot (`lib/ops-bimby/snapshot.ts`).
 * They are not to-dos. A line that is not a document stays a line, for the
 * ordinary tell.
 */

import { formatLocalDateKey } from "@/lib/date-utils"
import { parseClock, readDump, type SnapshotSitting } from "@/lib/ops-bimby/snapshot"
import { looksLikeStatusUpdate } from "./status-update"

export type PasteKind = "log" | "status" | "plan" | "update" | "resource" | "note" | "line"

const CLOCK_LINE =
  /^(?:ongoing\s+)?since\s+\S[\s\S]{0,40}?\d{1,2}:\d{2}|^~?\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?(?:\s*[–—-]\s*~?(?:now|\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?))?(?:\s*[·•|:—–-]|\s*$)/i

const ONGOING =
  /^(?:ongoing\s+)?since\s+(yesterday|today|(?:last\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday))\s+(\d{1,2}:\d{2})(?:\s*(?:a\.?m\.?|p\.?m\.?))?\s*[·•|:–—-]\s+(.+)$/i

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]

function linesOf(text: string): string[] {
  return text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
}

export function clockLed(line: string): boolean {
  return CLOCK_LINE.test(line.trim())
}

/** Headings, bullets, a table, deadlines, or a run of orders: a plan, not prose. */
export function planScore(text: string, lines: string[]): number {
  let n = 0
  const heads = lines.filter((l, i) => l.length < 42 && !/[.!?]$/.test(l) && (lines[i + 1]?.length ?? 0) > l.length + 15).length
  if (heads >= 2) n += 2
  const bullets = lines.filter((l) => /^(?:[-•*]|\d+[.)])\s+\S/.test(l)).length
  if (bullets >= 4) n += 2
  if ((text.match(/\|/g) ?? []).length >= 4) n += 2
  if (/\b(?<!\bno\s)(?:roadmap|rollout|milestone|guardrails?|deadlines?|phases?)\b/i.test(text)) n += 2
  if (/\bby\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tonight|noon|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b/i.test(text)) n += 1
  const orders = lines.filter((l) => /^(?:send|pick|build|ship|write|make|create|add|schedule|book|call|email|post|launch|decide)\b/i.test(l)).length
  if (orders >= 3) n += 2
  return n
}

/**
 * Log when the paste is a spine of clocks. A heading that says plan, agenda
 * or schedule, with almost no accomplished work, stays a plan.
 */
export function looksLikeWorkLog(text: string, lines = linesOf(text)): boolean {
  const clocks = lines.filter(clockLed).length
  if (clocks < 3) return false
  const head = lines.slice(0, 3).join(" ")
  const planHead = /\b(plan|agenda|schedule|itinerary|roadmap)\b/i.test(head)
  const past = (text.match(/\b(did|done|fixed|built|made|committed|finished|shipped|passed|pass|was|were|landed|works|confirmed)\b/gi) ?? []).length
  const future = (text.match(/\b(will|going to|gonna|tomorrow|next week|to-?do|agenda)\b/gi) ?? []).length
  if (planHead && past < 2 && future >= past) return false
  return clocks >= 4 || clocks / lines.length >= 0.18
}

export function classifyPaste(text: string): PasteKind {
  const trimmed = text.trim()
  const lines = linesOf(trimmed)
  if (looksLikeWorkLog(trimmed, lines)) return "log"
  // Headed sections (done, next, still needed, costs …): each line goes to its own place.
  if (trimmed.length >= 200 && looksLikeStatusUpdate(trimmed)) return "status"
  const urls = (trimmed.match(/https?:\/\/\S+/g) ?? []).length
  const long = trimmed.length >= 500 && lines.length >= 6
  if (urls >= 3 && (urls >= Math.ceil(lines.length * 0.25) || /^(?:resources|links|references|reading|sources)\b/im.test(trimmed))) return "resource"
  const update = /^(?:update|status)\b|\b(status update|progress update|quick update|where things stand)\b/i.test(trimmed.slice(0, 280))
  const score = planScore(trimmed, lines)
  if (update && score < 3) return long || trimmed.length >= 80 ? "update" : "line"
  if (score >= 3) return "plan"
  if (long) return "note"
  return "line"
}

function dayBack(now: Date, n: number): string {
  return formatLocalDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n))
}

function weekdayBack(name: string, last: boolean, now: Date): string {
  const want = WEEKDAYS.indexOf(name.toLowerCase())
  let back = (now.getDay() - want + 7) % 7
  if (back === 0 && last) back = 7
  if (back === 0) back = 0
  return dayBack(now, back)
}

function clipLabel(text: string): string {
  const line = text.split("\n").map((l) => l.trim()).find(Boolean) ?? "Work"
  const sentence = line.split(/[.!?]/)[0]?.trim() || line
  return sentence.length > 72 ? `${sentence.slice(0, 70).replace(/\s+\S*$/, "")}…` : sentence
}

/** Clock lines that name another day, lifted out so they do not glue onto the row above. */
function ongoingSittings(text: string, now: Date): { sittings: SnapshotSitting[]; rest: string } {
  const kept: string[] = []
  const sittings: SnapshotSitting[] = []
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const m = ONGOING.exec(raw.trim())
    if (!m) {
      kept.push(raw)
      continue
    }
    const start = parseClock(m[3]!)
    if (typeof start !== "number") {
      kept.push(raw)
      continue
    }
    const when = m[1]!.toLowerCase()
    const date = when === "yesterday" ? dayBack(now, 1) : when === "today" ? formatLocalDateKey(now) : weekdayBack(m[2] ?? when, /last/i.test(m[1]!), now)
    let endMin = start + 45
    let endDate = date
    if (endMin >= 24 * 60) {
      endMin -= 24 * 60
      const [y, mo, d] = date.split("-").map(Number)
      endDate = formatLocalDateKey(new Date(y!, mo! - 1, d! + 1))
    }
    const body = m[4]!.trim()
    sittings.push({
      date,
      startMin: start,
      endDate,
      endMin,
      text: `Ongoing. ${body}`,
      label: clipLabel(body),
      lane: "other",
      endWhy: "estimated",
    })
  }
  return { sittings, rest: kept.join("\n") }
}

export interface WorkLogRead {
  sittings: SnapshotSitting[]
}

/** Clocked sittings in the paste. Ongoing lines keep the day they name. */
export function readWorkLog(text: string, now = new Date()): WorkLogRead {
  const { sittings, rest } = ongoingSittings(text, now)
  const dump = readDump(rest, now)
  const titled = dump.sittings.map((sitting) => ({ ...sitting, label: clipLabel(sitting.text) }))
  const all = [...titled, ...sittings].filter((s) => s.text.trim())
  all.sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin)
  return { sittings: all }
}

const HELD = /\b(except|still|not yet|left open|waiting|uncommitted|next is|haven't|hasn't|isn't|is not|to-?dos?)\b/i
const FINISHED = /\b(done|fixed|built|shipped|passed|passes|pass|landed|works|confirmed|committed|wrapped|finished)\b/i

export interface LogObjective {
  text: string
  /** False when the line is still open, or the sitting runs until now and does not say it finished. */
  mayFinish: boolean
}

/** Objectives inside one sitting. A list line and a sentence are each their own. */
export function objectivesIn(sitting: SnapshotSitting): LogObjective[] {
  const openEnded = sitting.endWhy === "now"
  const out: LogObjective[] = []
  const seen = new Set<string>()
  const push = (raw: string) => {
    const text = raw.replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim()
    const key = text.toLowerCase()
    if (text.length < 8 || seen.has(key)) return
    seen.add(key)
    const held = HELD.test(text)
    const claims = FINISHED.test(text)
    out.push({ text, mayFinish: !held && (!openEnded || claims) })
  }
  for (const bit of sitting.text.split(/\n+/)) {
    const line = bit.trim()
    if (!line) continue
    if (line.length <= 90 && !/[.!?]$/.test(line)) {
      push(line.replace(/^[-•*]\s+/, ""))
      continue
    }
    for (const sentence of line.split(/(?<=[.!?])\s+/)) push(sentence)
  }
  return out
}
