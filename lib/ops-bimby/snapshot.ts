/**
 * lib/ops-bimby/snapshot.ts — A day snapshot into status, info, notes, and sittings (pure)
 *
 * "Use the following to update notes, info, status, the activity log, and add
 * timeblocks and notes for Lighthouse Film:" plus a dump. The dump's takeaway
 * is the living status, its "state" section is the pinned info, and each
 * stamped row is a sitting. A single clock runs until the next stamp when that
 * stamp is within 90 minutes, otherwise 45 minutes, and the note says so.
 * Clocks are local, the same clock Tracking stores. Nothing is written here.
 */
import { formatLocalDateKey } from "@/lib/date-utils"

/** A lone stamp joins the next one when the gap is no longer than this. */
export const SNAPSHOT_JOIN_MIN = 90
/** A lone stamp with a longer gap is this long, and the note says it was estimated. */
export const SNAPSHOT_POINT_MIN = 45

const CLOCK = String.raw`(?:midnight|noon|now|\d{1,2}:\d{2}\s*(?:a\.?m\.?|p\.?m\.?)?|\d{1,2}\s*(?:a\.?m\.?|p\.?m\.?))`
const RANGE = String.raw`~?\s*(${CLOCK})(?:\s*[–—-]\s*~?\s*(${CLOCK}))?`
const TIME_WHOLE = new RegExp(String.raw`^${RANGE}\s*$`, "i")
const TIME_SPLIT = new RegExp(String.raw`^${RANGE}\s*(?:[|·•:—–-]\s+|\t|\s{2,})(.+)$`, "i")

const MONTHS: Record<string, number> = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
  may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8, september: 8,
  oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11,
}

const WINDOW = new RegExp(
  String.raw`(?:from|between)\s+(?:roughly\s+|about\s+)?` +
    String.raw`([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\s*~?\s*` +
    String.raw`(${CLOCK})\s+(?:through|to|until|till)\s+(?:now,?\s*)?` +
    String.raw`([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\s*~?\s*` +
    String.raw`(${CLOCK})`,
  "i",
)

const LEAD = new RegExp(
  String.raw`^(?:please\s+|can you\s+|could you\s+)?(?:use|take|apply)\s+` +
    String.raw`(?:the following|this|all (?:of )?this|the (?:dump|snapshot|paste|text|log)(?:\s+below)?)\s+to\s+` +
    String.raw`([\s\S]+?)\s+(?:for|on|onto)\s+(?:the\s+)?["“'‘]?(.+?)["”'’]?\s+(?:operation|op|project)\s*[:\-–—\n]\s*([\s\S]+)$`,
  "i",
)

const ALT = new RegExp(
  String.raw`^(?:please\s+|can you\s+|could you\s+)?(?:update|fill(?:\s+in)?|refresh)\s+` +
    String.raw`([\s\S]+?)\s+(?:for|on|onto)\s+(?:the\s+)?["“'‘]?(.+?)["”'’]?\s+(?:operation|op|project)\s*[:\-–—\n]\s*([\s\S]+)$`,
  "i",
)

export type SnapshotLane = "committed" | "branch" | "wip" | "other"
export type SnapshotEnd = "next" | "estimated" | "range" | "now"

export interface SnapshotSitting {
  date: string
  startMin: number
  /** The day `endMin` falls on. The next day when the sitting crosses midnight. */
  endDate: string
  endMin: number
  text: string
  label: string
  lane: SnapshotLane
  endWhy: SnapshotEnd
}

/** Overlapping sittings folded into one span, then split on midnight. */
export interface SnapshotSpan {
  date: string
  startMin: number
  endMin: number
  notes: string
  label: string
}

export interface SnapshotPlan {
  name: string
  body: string
  /** Living status. Empty when the dump has no takeaway and no state. */
  status: string
  /** Pinned info. Empty when the dump has no state and no preamble. */
  info: string
  sittings: SnapshotSitting[]
  spans: SnapshotSpan[]
}

type SectionId = "preamble" | "state" | "takeaway" | "committed" | "branch" | "wip" | "other"

interface RawRow {
  start: string
  end?: string
  text: string
  lane: SnapshotLane
}

function cleanName(raw: string): string {
  return raw.replace(/^["“'‘]+|["”'’]+$/g, "").replace(/\s+/g, " ").trim()
}

function wantsSnapshot(clause: string): boolean {
  const c = clause.toLowerCase()
  const notes = /\bnotes?\b/.test(c)
  const info = /\binfo(?:rmation)?\b/.test(c)
  const status = /\bstatus\b/.test(c)
  const log = /\bactivity\s+log\b|\blog\b/.test(c)
  const blocks = /\btime\s*-?\s*blocks?\b/.test(c)
  const hits = [notes, info, status, log, blocks].filter(Boolean).length
  return hits >= 2 && (blocks || log || status) && (notes || info)
}

function plain(line: string): string {
  return line.replace(/^#{1,6}\s*/, "").replace(/\*\*/g, "").trim()
}

function unwrap(line: string): string {
  const t = line.trim()
  if (!t.includes("|")) return t
  const cells = t.split("|").map((c) => c.trim()).filter(Boolean)
  if (cells.length >= 2) return `${cells[0]} — ${cells.slice(1).join(" ")}`
  return cells[0] ?? ""
}

function noise(line: string): boolean {
  const t = line.replace(/\|/g, " ").replace(/\s+/g, " ").trim()
  if (!t) return true
  if (/^[-:]+$/.test(t)) return true
  return /^~?\s*time\b/i.test(t) && /\bwhat\b/i.test(t)
}

function sectionOf(line: string): SectionId | null {
  const t = plain(line).replace(/\s*[:\-–—]\s+\S[\s\S]*$/, "").trim()
  if (t.length > 140) return null
  if (/^(?:the\s+)?state of (?:the\s+)?(?:repo|project|operation|work)\b/i.test(t)) return "state"
  if (/^(?:one-line\s+)?takeaway\b/i.test(t)) return "takeaway"
  if (/^uncommitted\b/i.test(t)) return "wip"
  if (/^committed but not\b|^not on main\b|^(?:local|side)\s+branches\b/i.test(t)) return "branch"
  if (/^committed(?:\s+on\b|\s*\(|\s*$)/i.test(t)) return "committed"
  return null
}

function headingRest(line: string): string {
  const m = plain(line).match(/^(?:one-line\s+)?takeaway\s*[:\-–—]\s+(.+)$/i)
  return m?.[1]?.trim() ?? ""
}

function readTimeRow(line: string): { start: string; end?: string; rest: string } | null {
  const whole = TIME_WHOLE.exec(line)
  if (whole) return { start: whole[1]!, end: whole[2], rest: "" }
  const split = TIME_SPLIT.exec(line)
  if (!split) return null
  return { start: split[1]!, end: split[2], rest: split[3]!.trim() }
}

function rangeIn(line: string): { start: string; end?: string } | null {
  const m = new RegExp(RANGE, "i").exec(plain(line))
  if (!m) return null
  return { start: m[1]!, end: m[2] }
}

function meridiemOf(raw: string): "am" | "pm" | undefined {
  const m = raw.toLowerCase().replace(/\./g, "").match(/(am|pm)\s*$/)
  return m ? (m[1] as "am" | "pm") : undefined
}

/** A clock in the dump. `"now"` is the snapshot's own end, resolved later. */
export function parseClock(raw: string, inherit?: "am" | "pm"): number | "now" | null {
  const s = raw.trim().toLowerCase().replace(/\./g, "").replace(/\s+/g, " ")
  if (s === "now") return "now"
  if (s === "midnight") return 0
  if (s === "noon") return 12 * 60
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(s)
  if (!m) return null
  let h = Number(m[1])
  const min = m[2] ? Number(m[2]) : 0
  if (min > 59 || h > 23) return null
  const mer = (m[3] as "am" | "pm" | undefined) ?? inherit
  if (!mer) return h * 60 + min
  if (h === 12) h = mer === "am" ? 0 : 12
  else if (mer === "pm" && h < 12) h += 12
  return h * 60 + min
}

function clockLabel(min: number): string {
  const capped = min >= 24 * 60 ? 0 : min
  const h = Math.floor(capped / 60)
  const m = capped % 60
  const mer = h >= 12 ? "PM" : "AM"
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${String(m).padStart(2, "0")} ${mer}`
}

function dayKey(year: number, month: number, day: number): string {
  return formatLocalDateKey(new Date(year, month, day))
}

function parseDay(monthName: string, dayRaw: string, yearRaw: string | undefined, now: Date): string | null {
  const month = MONTHS[monthName.toLowerCase().replace(/\.$/, "")]
  const day = Number(dayRaw)
  if (month === undefined || day < 1 || day > 31) return null
  const year = yearRaw ? Number(yearRaw) : now.getFullYear()
  let date = dayKey(year, month, day)
  if (!yearRaw) {
    const built = new Date(year, month, day)
    const limit = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2)
    if (built > limit) date = dayKey(year - 1, month, day)
  }
  return date
}

function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number)
  return formatLocalDateKey(new Date(y!, m! - 1, d! + n))
}

function absOf(date: string, min: number): number {
  const [y, m, d] = date.split("-").map(Number)
  return Math.round(new Date(y!, m! - 1, d!).getTime() / 60_000) + min
}

function fromAbs(n: number): { date: string; min: number } {
  const dt = new Date(n * 60_000)
  return { date: formatLocalDateKey(dt), min: dt.getHours() * 60 + dt.getMinutes() }
}

export function snapshotMark(date: string, startMin: number, endMin: number): string {
  return `Snapshot block ${date} ${startMin}-${endMin}`
}

function labelOf(text: string): string {
  const line = text.split("\n").map((l) => l.trim()).find(Boolean) ?? "Work"
  const colon = line.split(":")[0]!.trim()
  const use = colon.length >= 3 && colon.length < line.length && colon.length <= 60 ? colon : line
  return use.length > 72 ? `${use.slice(0, 70).replace(/\s+\S*$/, "")}…` : use
}

const LANE_LINE: Record<SnapshotLane, string> = {
  committed: "Committed on main.",
  branch: "On a side branch, not merged.",
  wip: "Uncommitted.",
  other: "",
}

function whyLine(sitting: SnapshotSitting): string {
  const end = sitting.endMin === 0 && sitting.endDate !== sitting.date ? "12:00 AM" : clockLabel(sitting.endMin)
  const span = `~${clockLabel(sitting.startMin)}–${end}`
  if (sitting.endWhy === "next") return `${span}. Runs until the next stamp. Estimated from the snapshot.`
  if (sitting.endWhy === "estimated") return `${span}. The next stamp is later, so this sitting is estimated at ${SNAPSHOT_POINT_MIN} minutes.`
  if (sitting.endWhy === "now") return `${span}. Runs until the time the snapshot calls now. Estimated.`
  return `${span}. The snapshot gave this range. Estimated.`
}

export function sittingNote(sitting: SnapshotSitting): string {
  return [sitting.text.trim(), LANE_LINE[sitting.lane], whyLine(sitting)].filter(Boolean).join("\n\n")
}

function laneOf(section: SectionId): SnapshotLane {
  if (section === "committed" || section === "branch" || section === "wip") return section
  return "other"
}

interface Window {
  startDate: string
  startMin: number
  endAbs: number
}

function readWindow(body: string, now: Date): Window | null {
  const m = WINDOW.exec(body)
  if (!m) return null
  const startDate = parseDay(m[1]!, m[2]!, m[3], now)
  const endDate = parseDay(m[5]!, m[6]!, m[7], now)
  const startMin = parseClock(m[4]!)
  const endMin = parseClock(m[8]!)
  if (!startDate || !endDate || typeof startMin !== "number" || typeof endMin !== "number") return null
  let endAbs = absOf(endDate, endMin)
  const startAbs = absOf(startDate, startMin)
  if (endAbs <= startAbs) endAbs += 24 * 60
  return { startDate, startMin, endAbs }
}

function resolveRows(rows: RawRow[], window: Window | null, now: Date): SnapshotSitting[] {
  let date = window?.startDate ?? formatLocalDateKey(now)
  let prev = window?.startMin ?? 12 * 60
  const placed: { row: RawRow; date: string; startMin: number; endClock: number | "now" | null }[] = []
  for (const row of rows) {
    const inherit = row.end ? meridiemOf(row.end) : meridiemOf(row.start)
    const startMin = parseClock(row.start, inherit)
    if (typeof startMin !== "number") continue
    if (startMin < prev - 180) date = addDays(date, 1)
    prev = startMin
    const endClock = row.end ? parseClock(row.end, meridiemOf(row.end) ?? meridiemOf(row.start)) : null
    placed.push({ row, date, startMin, endClock })
  }
  if (!placed.length) return []

  const nowAbs = window?.endAbs ?? absOf(formatLocalDateKey(now), now.getHours() * 60 + now.getMinutes())
  const withAbs = placed.map((p) => ({ ...p, startAbs: absOf(p.date, p.startMin) }))
  withAbs.sort((a, b) => a.startAbs - b.startAbs)

  const open: { startAbs: number; endAbs: number; text: string; lane: SnapshotLane; endWhy: SnapshotEnd }[] = []
  for (let i = 0; i < withAbs.length; i++) {
    const row = withAbs[i]!
    let endAbs: number
    let endWhy: SnapshotEnd
    if (row.endClock === "now") {
      endAbs = nowAbs
      endWhy = "now"
    } else if (typeof row.endClock === "number") {
      endAbs = absOf(row.date, row.endClock)
      if (endAbs <= row.startAbs) endAbs += 24 * 60
      endWhy = "range"
    } else {
      const next = withAbs[i + 1]
      const gap = next ? next.startAbs - row.startAbs : SNAPSHOT_JOIN_MIN + 1
      if (next && gap > 0 && gap <= SNAPSHOT_JOIN_MIN) {
        endAbs = next.startAbs
        endWhy = "next"
      } else {
        endAbs = row.startAbs + SNAPSHOT_POINT_MIN
        endWhy = "estimated"
      }
    }
    if (endAbs <= row.startAbs) continue
    open.push({ startAbs: row.startAbs, endAbs, text: row.row.text.trim(), lane: row.row.lane, endWhy })
  }

  return open.flatMap((s) => {
    const slices = daySlices(s.startAbs, s.endAbs)
    const first = slices[0]
    const last = slices[slices.length - 1]
    if (!first || !last) return []
    const endDate = last.endMin >= 24 * 60 ? addDays(last.date, 1) : last.date
    const endMin = last.endMin >= 24 * 60 ? 0 : last.endMin
    return [{
      date: first.date,
      startMin: first.startMin,
      endDate,
      endMin,
      text: s.text,
      label: labelOf(s.text),
      lane: s.lane,
      endWhy: s.endWhy,
    }]
  })
}

function daySlices(startAbs: number, endAbs: number): { date: string; startMin: number; endMin: number }[] {
  const out: { date: string; startMin: number; endMin: number }[] = []
  let cursor = startAbs
  while (cursor < endAbs) {
    const at = fromAbs(cursor)
    const dayEnd = absOf(at.date, 24 * 60)
    const sliceEnd = Math.min(endAbs, dayEnd)
    out.push({ date: at.date, startMin: at.min, endMin: sliceEnd === dayEnd ? 24 * 60 : fromAbs(sliceEnd).min })
    cursor = sliceEnd
  }
  return out.filter((s) => s.endMin > s.startMin)
}

function mergeSpans(sittings: SnapshotSitting[]): SnapshotSpan[] {
  const pieces = sittings.flatMap((s) => {
    const startAbs = absOf(s.date, s.startMin)
    const endAbs = absOf(s.endDate, s.endMin)
    return daySlices(startAbs, endAbs).map((slice) => ({
      ...slice,
      startAbs: absOf(slice.date, slice.startMin),
      endAbs: slice.endMin >= 24 * 60 ? absOf(addDays(slice.date, 1), 0) : absOf(slice.date, slice.endMin),
      notes: sittingNote(s),
      label: s.label,
    }))
  })
  pieces.sort((a, b) => a.startAbs - b.startAbs || a.endAbs - b.endAbs)
  const merged: { startAbs: number; endAbs: number; notes: string[]; labels: string[] }[] = []
  for (const piece of pieces) {
    const last = merged[merged.length - 1]
    if (last && piece.startAbs < last.endAbs) {
      last.endAbs = Math.max(last.endAbs, piece.endAbs)
      if (!last.notes.includes(piece.notes)) last.notes.push(piece.notes)
      if (!last.labels.includes(piece.label)) last.labels.push(piece.label)
    } else {
      merged.push({ startAbs: piece.startAbs, endAbs: piece.endAbs, notes: [piece.notes], labels: [piece.label] })
    }
  }
  return merged.flatMap((span) => {
    const label = span.labels.length === 1 ? span.labels[0]! : span.labels.join(" · ").slice(0, 72)
    const notes = span.notes.join("\n\n")
    return daySlices(span.startAbs, span.endAbs).map((slice) => ({ ...slice, notes, label }))
  })
}

function firstParagraph(text: string, max: number): string {
  const para = text.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " ").trim()).find(Boolean) ?? ""
  if (para.length <= max) return para
  return `${para.slice(0, max - 1).replace(/\s+\S*$/, "")}…`
}

export interface DumpRead {
  body: string
  /** Living status. Empty when the dump has no takeaway and no state. */
  status: string
  /** Pinned info. Empty when the dump has no state and no preamble. */
  info: string
  sittings: SnapshotSitting[]
  spans: SnapshotSpan[]
}

/**
 * The dump itself: stamped rows become sittings, the takeaway is the status,
 * the state section is the info. No command and no operation name. The
 * Operation BIMBY uses this for a pasted work log; `readSnapshot` wraps it
 * when BIM chat asks for the snapshot by name.
 */
export function readDump(body: string, now: Date = new Date()): DumpRead {
  let section: SectionId = "preamble"
  const prose: Record<SectionId, string[]> = { preamble: [], state: [], takeaway: [], committed: [], branch: [], wip: [], other: [] }
  const rows: RawRow[] = []
  let open: RawRow | null = null
  let pending: { lane: SnapshotLane; span: { start: string; end?: string }; section: SectionId } | null = null

  const closeRow = () => {
    if (!open) return
    open.text = open.text.trim()
    if (open.text) rows.push(open)
    open = null
  }
  const closePending = () => {
    if (!pending) return
    const blob = prose[pending.section].join("\n").trim()
    const have = rows.some((r) => r.lane === pending!.lane)
    if (!have && blob) {
      rows.push({ start: pending.span.start, end: pending.span.end, text: blob, lane: pending.lane })
      prose[pending.section] = []
    }
    pending = null
  }

  for (const raw of body.replace(/\r\n?/g, "\n").split("\n")) {
    const line = unwrap(raw)
    if (!line.trim()) continue
    if (noise(line)) continue
    const heading = sectionOf(line)
    if (heading) {
      closeRow()
      closePending()
      section = heading
      const span = rangeIn(line)
      pending = span && (heading === "committed" || heading === "branch" || heading === "wip")
        ? { lane: laneOf(heading), span, section: heading }
        : null
      const rest = headingRest(line)
      if (rest) prose[section].push(rest)
      continue
    }
    const time = readTimeRow(plain(line))
    if (time) {
      closeRow()
      open = { start: time.start, end: time.end, text: time.rest, lane: laneOf(section) }
      continue
    }
    if (open) open.text = `${open.text}\n${plain(line)}`.trim()
    else prose[section].push(plain(line))
  }
  closeRow()
  closePending()

  const window = readWindow(body, now)
  const sittings = resolveRows(rows, window, now).filter((s) => s.text && absOf(s.endDate, s.endMin) > absOf(s.date, s.startMin))
  const status = (prose.takeaway.join("\n").trim() || firstParagraph(prose.state.join("\n"), 600) || firstParagraph(body, 400)).trim()
  const info = [prose.preamble.join("\n").trim(), prose.state.join("\n").trim()].filter(Boolean).join("\n\n")
  return { body, status, info, sittings, spans: mergeSpans(sittings) }
}

/**
 * The command and the dump, or null. A line that does not ask for an
 * operation's notes, status, and log is null.
 */
export function readSnapshot(text: string, now: Date = new Date()): SnapshotPlan | null {
  const t = text.trim()
  const hit = LEAD.exec(t) ?? ALT.exec(t)
  if (!hit) return null
  if (!wantsSnapshot(hit[1]!)) return null
  const name = cleanName(hit[2]!)
  const body = hit[3]!.trim()
  if (!name || name.length > 80 || /^(?:operation|op|project|it|this|that)$/i.test(name) || body.length < 80) return null
  return { name, ...readDump(body, now) }
}

/** Minutes the spans cover, overlaps already folded. */
export function snapshotMinutes(plan: SnapshotPlan): number {
  return plan.spans.reduce((n, s) => n + (s.endMin - s.startMin), 0)
}
