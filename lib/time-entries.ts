/**
 * lib/time-entries.ts — Minute-resolution interval model for Tracking
 *
 * The TimeGrid used to store a fixed array of 96 fifteen-minute slots per scope
 * per day. Minute resolution would make that 1440 entries per scope per day —
 * roughly 8 MB a year of mostly nulls, which localStorage cannot carry. Intervals
 * cost only what was actually tracked, so the grid can be minute-accurate while a
 * typical day stays a couple of dozen records.
 *
 * It also makes each painted block a real **event**: it has an identity, a start
 * and an end, optional variants and notes, and can be listed, edited, split, and
 * deleted from the Activity Log rather than existing only as a color on a grid.
 * `precision` omitted is certain; `"estimated"` is assumed / reconstructed.
 *
 * All times are minutes past local midnight; `endMin` is **exclusive**, so
 * 09:00–10:00 is `{ startMin: 540, endMin: 600 }` = 60 minutes. A From/To where
 * To is an earlier non-zero clock continues onto the next calendar day as two
 * slices sharing `spanId` (`wrappingSlices` / `paintWrappingRange`) — 23:00–02:00
 * is three hours, not a clip at midnight. Pass `endDate` when the user picked a
 * later calendar day explicitly. `00:00` as To still means the end of this day.
 * Everything here is pure — the store is the only stateful layer
 * (`lib/time-tracking-store.ts`).
 */

import { compactMoodReading, sameMoodReading, type MoodReading } from "./mood-reading"
import type { WorkPauseSpan } from "./work-pause"
import { compactSpend } from "./spend"
import { compactNowObjectives, sameNowObjectives, type NowObjective } from "./now-objective"
import { sameFieldValues, type FieldValues } from "./pen-fields"

export type { NowObjective } from "./now-objective"

export const MINUTES_PER_DAY = 24 * 60

/** Cell sizes the grid can render. Data stays minute-accurate regardless. */
export const GRID_STEPS = [1, 5, 10, 15, 30] as const
export type GridStep = (typeof GRID_STEPS)[number]
export const DEFAULT_GRID_STEP: GridStep = 5

/**
 * How much time the grid shows at once.
 *
 * A day is for accuracy — where exactly did the afternoon go. A week is for
 * shape and for catching up: seven columns side by side make a routine, a gap,
 * or three unlogged days obvious at a glance, and let one drag fill Monday
 * through Friday. Both paint the same intervals into the same store; this only
 * decides what is on screen.
 */
export const GRID_SPANS = ["day", "week"] as const
export type GridSpan = (typeof GRID_SPANS)[number]

/**
 * Cell sizes for the week grid. A minute-per-row week would be 1440 rows tall
 * and useless, so the finest offered is the finest that stays legible; anything
 * more precise is a job for the day grid or the block editor, both one click
 * away.
 */
export const WEEK_STEPS = [15, 30, 60] as const
export type WeekStep = (typeof WEEK_STEPS)[number]
export const DEFAULT_WEEK_STEP: WeekStep = 30

/** Observed vs reconstructed time. Same vocabulary as the sleep log. */
export type TrackingPrecision = "estimated" | "definite"

/**
 * Food, drink, or drug on an intake instant. Omitted on older rows and on a
 * bare `intake:` that did not name a class.
 */
export type IntakeClass = "food" | "drink" | "drug"

/**
 * How firmly this block's clock was observed.
 *
 * The words match completion and sleep certainty, but this is a tracking-log
 * field of its own — not mood, sleep, or completion `ClockCertainty`.
 * Omitted means exact. Old rows stay omitted; nothing rewrites them.
 * `"unknown"` still keeps `startMin` so the grid has a place to draw the
 * mark. That minute was not observed.
 */
export type TrackingClockCertainty = "exact" | "estimated" | "unknown"

/** Omitted `clockCertainty` is exact. `"unknown"` is a placement, not an observation. */
export function entryClockCertainty(entry: { clockCertainty?: TrackingClockCertainty }): TrackingClockCertainty {
  return entry.clockCertainty ?? "exact"
}

/**
 * Stable slug for grouping the same free-form phrase.
 * Lowercase, trimmed, spaces collapsed, punctuation removed.
 * An empty result means there is nothing to group.
 */
export function eventKindSlug(phrase: string): string {
  return phrase
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, "")
    .replace(/\s+/g, " ")
    .trim()
}

export function isSpeculative(entry: { precision?: TrackingPrecision }): boolean {
  return entry.precision === "estimated"
}

/**
 * The entry a cell should take its color from, given a minute-indexed lookup.
 *
 * At one minute per cell that is simply the entry on that minute. At coarser
 * steps it is whichever entry holds the most of the cell, which keeps a
 * four-minute block from vanishing inside a 15-minute cell just because the
 * cell's first minute happens to be empty. Shared by both grids so a day and a
 * week never draw the same hour differently.
 */
export function dominantEntry(map: (TimeEntry | null)[], start: number, step: number): TimeEntry | null {
  if (step === 1) return map[start] ?? null
  const counts = new Map<TimeEntry, number>()
  for (let m = start; m < Math.min(start + step, MINUTES_PER_DAY); m++) {
    const entry = map[m]
    if (entry) counts.set(entry, (counts.get(entry) ?? 0) + 1)
  }
  let best: TimeEntry | null = null
  let bestCount = 0
  for (const [entry, count] of counts) {
    if (count > bestCount) {
      best = entry
      bestCount = count
    }
  }
  return best
}

/**
 * Intervals occupy a span of minutes. Instants are discrete events with a
 * single clock time — "woke up", "fell asleep", sunrise — and do not fill
 * occupancy. An interval may name an instant as its start or end.
 */
export type TimeEntryKind = "interval" | "instant"

/** Door that wrote a log row. Omitted on older rows. No persist bump. */
export type LogSource =
  | "tracking-composer"
  | "tracking-shelf-now"
  | "now-popup"
  | "bim"
  | "quick-add"
  | "inbox-transfer"
  | "telegram-feed"
  | "nfc"
  | "phone-sync"
  | "statement-import"
  | "plan-bimby"

/**
 * Who made a block, stamped once at creation. `surface` is an item-write
 * surface id (`lib/item-write-source.ts`): `bim`, `llm-suggestion`, or `user`
 * for a hand stroke. `client` is the shell. Label: `resolveCreatedByLabel`.
 */
export interface TimeEntryCreator {
  surface: string
  client?: "electron" | "ios" | "web"
}

/** Which of the three the block editor holds still. The other two follow each other. */
export type SpanLock = "start" | "end" | "duration"

/**
 * One tracked block. A pen may carry several **variants** at once ("hanging out"
 * with both Carl and Margaret), which is why they are a list rather than a
 * second pen — the parent total must stay one span of time.
 *
 * `penId` is the **primary** pen (grid color). `secondaryPenIds` are extra pens
 * on the same minutes: they do not change the color, but they do count toward
 * every tag / habit / operation / goal any assigned pen fulfils. A block may
 * also carry a display `title` that surfaces instead of the pen name; counting
 * still uses pens and tags.
 */
export interface TimeEntry {
  id: string
  /** Local YYYY-MM-DD. */
  date: string
  scopeId: string
  /** Primary pen — the color the grid usually shows. */
  penId: string
  /**
   * Extra pens on this same block (same view). Omitted on older vaults — those
   * blocks have a primary and no secondaries. Never includes `penId`.
   */
  secondaryPenIds?: string[]
  /**
   * Company blocks: the people (pen ids on this block) you were actively
   * talking with. Everyone else on the block was present. Omitted = all present.
   */
  talkingPenIds?: string[]
  /**
   * Omitted = an ordinary interval (old vaults). `"instant"` is a discrete
   * event at `startMin` with no duration — occupancy and untracked gaps ignore
   * it. The same event can later be named as the start or end of an interval
   * (`startEventId` / `endEventId`).
   */
  kind?: TimeEntryKind
  /** Inclusive, 0–1439. For instants this is the event's clock time. */
  startMin: number
  /**
   * Exclusive, 1–1440. For instants this equals `startMin` (duration 0) so
   * occupancy loops (`m < endMin`) never count the minute as filled.
   */
  endMin: number
  /** Instant this interval started at, when the start was a discrete event. */
  startEventId?: string
  /** Instant this interval ended at, when the end was a discrete event. */
  endEventId?: string
  /**
   * A scissors cut lives on the left half: do not merge this block with the
   * identical neighbour that begins at `endMin`. Same-pen adjacent strokes
   * without a seam still merge. Omitted on older vaults — those merge as before.
   */
  splitAfter?: boolean
  /** `PenVariant` ids; several can be true for the same minutes. */
  variantIds?: string[]
  /**
   * Tags that apply to *this block only*, on top of whatever its pen always
   * carries. Four hours of "San Diego Zoo" in the Location scope can count as
   * Exercise without every zoo visit becoming exercise forever.
   */
  tagIds?: string[]
  /**
   * Set when another record produced this block rather than a brush stroke —
   * the sleep log (`lib/sleep-sync.ts`) or Screen Time sync (`lib/screentime/sync.ts`).
   * `id` is the local calendar day (`YYYY-MM-DD`) for sleep, screen time, and a text log.
   * Phone sync (`lib/phone-sync/`) uses one source record (`messages:<guid>`).
   * An NFC scan uses `nfc:{tagId}:{iso}` (and `nfc:{tagId}:span:{iso}` on the duration block)
   * so a second tap does not replace the first. Each generator replaces only
   * its own kind+id, so re-deriving is idempotent and can never quietly delete
   * time the user painted by hand.
   */
  generatedBy?: { kind: "sleep" | "screentime" | "text" | "phone-sync" | "llm"; id: string }
  /**
   * Which door wrote this row. Omitted on older rows — the detail line infers
   * from `generatedBy` when it can. No persist bump.
   */
  logSource?: LogSource
  /** Who made this block and on which shell. Omitted on older rows. No persist bump. */
  createdBy?: TimeEntryCreator
  /**
   * Links calendar-day slices of one continuous block. Painting 11 PM–2 AM
   * stores Thursday 23:00–24:00 and Friday 00:00–02:00 with the same id, so the
   * Activity Log and block editor can treat them as one event that crossed
   * midnight rather than two unrelated strokes.
   */
  spanId?: string
  /**
   * Phone call link (`lib/phone-sync/call-link.ts`). On an Activity block made
   * from a call, or a block that shares a call's minutes (the Phone call pen
   * added as an extra pen), the call row's stamp id (`calls:<id>`). Deleting or
   * retiming one side follows on the other. No persist bump.
   */
  callId?: string
  /** On an iPhone Calls row: its Activity side was made once, so a sync never makes it again. No persist bump. */
  activityLinked?: boolean
  /**
   * Optional display name for this block ("walk to the beach"). Empty/omitted
   * falls back to the primary pen's name. Surfaces that show a block title use
   * this; Data counting still uses pens and tags.
   */
  title?: string
  notes?: string
  /** Private. Left out of every search and LLM context unless secrets are shown (`lib/secrets.ts`). */
  secret?: boolean
  /**
   * Objectives for right now nested in this exact activity block (live timer or
   * stopped paint). Not Home Goals, not the Tracking Objective pen.
   */
  nowObjectives?: NowObjective[]
  project?: string
  books?: string
  pages?: number
  /**
   * Values for the detail fields the block's pens and tags declare, by field id
   * (`lib/pen-fields.ts`). `project` / `books` / `pages` stay on the props above.
   */
  fieldValues?: FieldValues
  /** Omitted = certain. `"estimated"` is assumed / speculative. */
  precision?: TrackingPrecision
  /**
   * Stable slug for grouping counts. Free-form log phrases use
   * `eventKindSlug` of the phrase (`"left room"`). Intake rows use
   * `intake`, `intake.food`, `intake.drink`, or `intake.drug`.
   * Omitted on older rows and on blocks that are not events.
   */
  eventKind?: string
  /** Set when the instant is food, drink, or a drug. Omitted when the class was not named. */
  intakeClass?: IntakeClass
  /**
   * The Medication item this dose belongs to (`lib/medication-bimby/`). Stamped by the Medication BIMBY when a dose
   * comes in and by its backfill. Omitted on every other entry. No persist bump.
   */
  medicationId?: string
  /**
   * Omitted = exact. `"estimated"` is also stored as `precision: "estimated"`
   * so the existing hatch still draws. `"unknown"` keeps `startMin` for
   * placement and does not mean that minute was observed.
   */
  clockCertainty?: TrackingClockCertainty
  /** How sure each end is. Omitted = exact. `clockCertainty` / `precision` follow the worse of the two. */
  startCertainty?: TrackingClockCertainty
  endCertainty?: TrackingClockCertainty
  /**
   * Which of start, end, or duration stays put in the block editor.
   * Omitted means start (a typed length moves the end), unless only the end
   * is linked — that case keeps the end. No persist bump.
   */
  spanLock?: SpanLock
  /**
   * The length is a guess. Clocks can still be exact. Omitted = the length
   * is as sure as the clocks. Also stores `precision: "estimated"` so the
   * hatch still draws. No persist bump.
   */
  durationEstimated?: boolean
  /** A transit block that refits itself: the blocks it sits between, and its priced length. */
  transitFrom?: string
  transitTo?: string
  /**
   * Seams: the block (same view) that starts where this one ends, and the one
   * that ends where this one starts. Stored on both sides; the more certain
   * edge wins (`lib/entry-edges.ts`). An edge holds a join or an event, not both.
   */
  endJoinId?: string
  startJoinId?: string
  transitMin?: number
  /** The user set this transit block's length by hand; the drive time no longer refits it. */
  transitManual?: boolean
  /**
   * Optional ends of one Switch. Omitted on older rows — no migration.
   * Activity `st:` / `switch:` still uses the Switch pen and a `started …`
   * title; these strings are what the Tracking log prints (`from → to`).
   * A non-Activity view stores the destination as that scope’s pen.
   * `so:` still uses the Objective pen; there is no Goal scope.
   */
  switchFrom?: string
  /** Destination. Required on a new Switch row. Omitted on older rows. */
  switchTo?: string
  /**
   * Money spent, in integer cents. Together with `spendOn` and `spendSource`
   * this instant is a Tracking log spend. Omitted on every other row. No
   * persist bump — a missing amount is not a spend.
   */
  spendAmount?: number
  /** What the money was spent on. Also stored as `title` so existing labels keep a name. */
  spendOn?: string
  /** Where the money came from: cash, card, account, person, or any short name. */
  spendSource?: string
  /**
   * Mood scope only. The three-part reading on this stretch. Omitted when
   * empty. A blank mark is not stored as zero. The derived sentence is not
   * copied into `notes`. Different readings do not merge; a split keeps the
   * reading on both halves.
   */
  moodReading?: MoodReading
  /**
   * Where an assumed block was proposed from. Confirming clears `precision`
   * and leaves this stamp so the same Done item or import is not proposed again.
   * Omitted on hand-painted and older blocks.
   */
  estimateOf?: { kind: "done" | "import"; id: string }
  /**
   * The task on the clock while this block was painted (Just Start, a To Do ▶,
   * the focus bar). Omitted on hand-painted and older blocks. No persist bump.
   */
  taskId?: string
  /** The task step on the clock when the block last grew. Step changes are stamped as objectives. */
  stepId?: string
  /**
   * Reasons for pausing the Working-on-now sitting that painted this block.
   * Same spans as the task or operation time log. Omitted when that sitting
   * was not paused. No persist bump.
   */
  pauseSpans?: WorkPauseSpan[]
}

/** The detail fields that make two otherwise identical blocks worth keeping apart. */
const DETAIL_KEYS = [
  "title",
  "notes",
  "talkingPenIds",
  "nowObjectives",
  "project",
  "books",
  "pages",
  "fieldValues",
  "startEventId",
  "endEventId",
  "startJoinId",
  "endJoinId",
  "transitManual",
  "moodReading",
  "taskId",
  "pauseSpans",
  "stepId",
] as const

export function isInstant(entry: Pick<TimeEntry, "kind">): boolean {
  return entry.kind === "instant"
}

/** Sleep-derived or sleep-tagged blocks use woke/fell-asleep wording in the editor. */
export function isSleepBlock(entry: Pick<TimeEntry, "generatedBy" | "tagIds" | "penId">, sleepPenIds?: Set<string>): boolean {
  if (entry.generatedBy?.kind === "sleep") return true
  if (entry.tagIds?.includes("tag-sleep")) return true
  return sleepPenIds?.has(entry.penId) ?? false
}

export function entryMinutes(entry: TimeEntry): number {
  return Math.max(0, entry.endMin - entry.startMin)
}

export function totalMinutes(entries: TimeEntry[]): number {
  return entries.reduce((sum, e) => sum + entryMinutes(e), 0)
}

export function clampMinute(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(MINUTES_PER_DAY, Math.max(0, Math.round(value)))
}

function shiftDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number)
  const shifted = new Date(y, (m ?? 1) - 1, (d ?? 1) + days)
  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, "0")}-${String(
    shifted.getDate(),
  ).padStart(2, "0")}`
}

/** Local calendar day after `dateKey`. */
function nextDateKey(dateKey: string): string {
  return shiftDateKey(dateKey, 1)
}

/**
 * Split a typed From/To into calendar-day slices.
 *
 * `To` after `From` is the same day. `To` of 00:00, or `To === From`, means
 * midnight at the **end** of this day (15 hours from 09:00, not a wrap). Any
 * other `To` earlier than `From` continues onto the next morning — 23:00–02:00
 * is three hours, not a same-day 02:00–23:00 fill and not a clip at midnight.
 * Pass `endDate` when the user picked a later calendar day explicitly
 * (11 PM Tuesday → 11 PM Wednesday) — clock wrap alone cannot say that.
 */
export function wrappingSlices(
  date: string,
  startMin: number,
  endMin: number,
  endDate?: string,
): { date: string; startMin: number; endMin: number }[] {
  const from = clampMinute(startMin)
  const to = clampMinute(endMin)
  if (!endDate || endDate <= date) {
    if (to > from) return [{ date, startMin: from, endMin: to }]
    if (to === 0 || to === from) {
      if (MINUTES_PER_DAY <= from) return []
      return [{ date, startMin: from, endMin: MINUTES_PER_DAY }]
    }
    const slices: { date: string; startMin: number; endMin: number }[] = [
      { date, startMin: from, endMin: MINUTES_PER_DAY },
    ]
    if (to > 0) slices.push({ date: nextDateKey(date), startMin: 0, endMin: to })
    return slices
  }

  const slices: { date: string; startMin: number; endMin: number }[] = [
    { date, startMin: from, endMin: MINUTES_PER_DAY },
  ]
  let cursor = nextDateKey(date)
  let guard = 0
  while (cursor < endDate && guard++ < 31) {
    slices.push({ date: cursor, startMin: 0, endMin: MINUTES_PER_DAY })
    cursor = nextDateKey(cursor)
  }
  if (to > 0) slices.push({ date: endDate, startMin: 0, endMin: to })
  return slices.filter((slice) => slice.endMin > slice.startMin)
}

export function entriesForSpan(entries: TimeEntry[], spanId: string): TimeEntry[] {
  return entries
    .filter((e) => e.spanId === spanId)
    .sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin)
}

export function spanMinutes(entries: TimeEntry[], spanId: string): number {
  return totalMinutes(entriesForSpan(entries, spanId))
}

/** Sorted, de-duplicated, or `undefined` when empty — so equality is a plain compare. */
export function normalizeIds(ids: string[] | undefined): string[] | undefined {
  if (!ids?.length) return undefined
  const unique = [...new Set(ids.filter(Boolean))].sort()
  return unique.length ? unique : undefined
}

export function sameIds(a: string[] | undefined, b: string[] | undefined): boolean {
  const na = normalizeIds(a) ?? []
  const nb = normalizeIds(b) ?? []
  return na.length === nb.length && na.every((id, i) => id === nb[i])
}

export const normalizeVariants = normalizeIds
export const sameVariants = sameIds

/**
 * Primary first, then unique secondaries. Older blocks omit `secondaryPenIds`,
 * which means "this pen only".
 */
export function assignedPenIds(entry: Pick<TimeEntry, "penId" | "secondaryPenIds">): string[] {
  const extra = (entry.secondaryPenIds ?? []).filter((id) => id && id !== entry.penId)
  return [entry.penId, ...[...new Set(extra)]]
}

/** Drop the primary and empties so equality is a plain `sameIds` compare. */
export function normalizeSecondaryPenIds(
  penId: string,
  ids: string[] | undefined,
): string[] | undefined {
  return normalizeIds((ids ?? []).filter((id) => id && id !== penId))
}

/**
 * What a surface should print for this block. A blank title is the pen name,
 * not an empty label.
 */
export function entryDisplayName(entry: Pick<TimeEntry, "title">, penName?: string | null): string {
  const custom = entry.title?.trim()
  if (custom) return custom
  const fallback = penName?.trim()
  return fallback || "Block"
}

function sameDetails(a: TimeEntry, b: TimeEntry): boolean {
  return (
    DETAIL_KEYS.every((key) => {
      if (key === "moodReading") return sameMoodReading(a.moodReading, b.moodReading)
      if (key === "nowObjectives") return sameNowObjectives(a.nowObjectives, b.nowObjectives)
      if (key === "pauseSpans") return JSON.stringify(a.pauseSpans ?? []) === JSON.stringify(b.pauseSpans ?? [])
      if (key === "fieldValues") return sameFieldValues(a.fieldValues, b.fieldValues)
      return (a[key] ?? undefined) === (b[key] ?? undefined)
    }) &&
    (a.eventKind ?? undefined) === (b.eventKind ?? undefined) &&
    (a.intakeClass ?? undefined) === (b.intakeClass ?? undefined) &&
    (a.clockCertainty ?? undefined) === (b.clockCertainty ?? undefined) &&
    (a.switchFrom ?? undefined) === (b.switchFrom ?? undefined) &&
    (a.switchTo ?? undefined) === (b.switchTo ?? undefined) &&
    (a.spendAmount ?? undefined) === (b.spendAmount ?? undefined) &&
    (a.spendOn ?? undefined) === (b.spendOn ?? undefined) &&
    (a.spendSource ?? undefined) === (b.spendSource ?? undefined) &&
    (a.logSource ?? undefined) === (b.logSource ?? undefined) &&
    (a.spanLock ?? "start") === (b.spanLock ?? "start") &&
    (a.durationEstimated ?? false) === (b.durationEstimated ?? false)
  )
}

export function hasDetails(entry: Partial<TimeEntry>): boolean {
  return DETAIL_KEYS.some((key) => {
    if (key === "moodReading") return compactMoodReading(entry.moodReading) !== undefined
    if (key === "nowObjectives") return (entry.nowObjectives?.length ?? 0) > 0
    if (key === "pauseSpans") return (entry.pauseSpans?.length ?? 0) > 0
    if (key === "fieldValues") return Object.keys(entry.fieldValues ?? {}).length > 0
    const value = entry[key]
    return value !== undefined && value !== "" && value !== null
  })
}

const emptyDayEntries: TimeEntry[] = []
let indexedEntryList: TimeEntry[] | null = null
let entriesByDate = new Map<string, TimeEntry[]>()

function dayBuckets(entries: TimeEntry[]): Map<string, TimeEntry[]> {
  if (indexedEntryList === entries) return entriesByDate
  indexedEntryList = entries
  entriesByDate = new Map()
  for (const entry of entries) {
    const bucket = entriesByDate.get(entry.date)
    if (bucket) bucket.push(entry)
    else entriesByDate.set(entry.date, [entry])
  }
  return entriesByDate
}

/** Entries for one scope-day, chronological. */
export function entriesForDay(entries: TimeEntry[], date: string, scopeId: string): TimeEntry[] {
  const bucket = dayBuckets(entries).get(date)
  if (!bucket) return emptyDayEntries
  return bucket.filter((e) => e.scopeId === scopeId).sort((a, b) => a.startMin - b.startMin)
}

/** Every scope's entries for a day, chronological — the Activity Log's source. */
export function entriesOnDate(entries: TimeEntry[], date: string): TimeEntry[] {
  const bucket = dayBuckets(entries).get(date)
  if (!bucket) return emptyDayEntries
  return bucket.slice().sort((a, b) => a.startMin - b.startMin || a.scopeId.localeCompare(b.scopeId))
}

export function entryAt(
  entries: TimeEntry[],
  date: string,
  scopeId: string,
  minute: number,
): TimeEntry | undefined {
  return entries.find(
    (e) => e.date === date && e.scopeId === scopeId && e.startMin <= minute && e.endMin > minute,
  )
}

/**
 * A 1440-long lookup from minute → entry for one scope-day. Derived on demand
 * for rendering and rollups; never stored.
 */
export function minuteMap(entries: TimeEntry[], date: string, scopeId: string): (TimeEntry | null)[] {
  const map: (TimeEntry | null)[] = new Array(MINUTES_PER_DAY).fill(null)
  for (const entry of entriesForDay(entries, date, scopeId)) {
    if (isInstant(entry)) continue
    const from = clampMinute(entry.startMin)
    const to = clampMinute(entry.endMin)
    for (let m = from; m < to; m++) map[m] = entry
  }
  return map
}

/** Discrete events on a scope-day, clock order. Occupancy ignores these. */
export function instantsForDay(entries: TimeEntry[], date: string, scopeId: string): TimeEntry[] {
  return entriesForDay(entries, date, scopeId).filter(isInstant)
}

/** Merge touching blocks that are the same in every respect that matters. */
export function mergeAdjacent(entries: TimeEntry[], date: string, scopeId: string): TimeEntry[] {
  const day = entriesForDay(entries, date, scopeId)
  const others = entries.filter((e) => e.date !== date || e.scopeId !== scopeId)
  const merged: TimeEntry[] = []
  for (const entry of day) {
    const previous = merged[merged.length - 1]
    if (
      previous &&
      !previous.splitAfter &&
      !isInstant(previous) &&
      !isInstant(entry) &&
      previous.endMin === entry.startMin &&
      previous.penId === entry.penId &&
      sameIds(previous.secondaryPenIds, entry.secondaryPenIds) &&
      sameIds(previous.variantIds, entry.variantIds) &&
      sameIds(previous.tagIds, entry.tagIds) &&
      // Derived blocks keep their own identity: swallowing a hand-painted
      // neighbour would put minutes the user owns under the generator's control.
      previous.generatedBy?.kind === entry.generatedBy?.kind &&
      previous.generatedBy?.id === entry.generatedBy?.id &&
      previous.spanId === entry.spanId &&
      (previous.precision ?? "definite") === (entry.precision ?? "definite") &&
      previous.estimateOf?.kind === entry.estimateOf?.kind &&
      previous.estimateOf?.id === entry.estimateOf?.id &&
      sameDetails(previous, entry)
    ) {
      merged[merged.length - 1] = { ...previous, endMin: entry.endMin }
      continue
    }
    merged.push(entry)
  }
  return [...others, ...merged]
}

/**
 * Punch `[from, to)` out of a scope-day. Blocks that straddle the hole are
 * trimmed; one that fully contains it splits in two, keeping its details on both
 * halves — the notes describe the activity, not the minutes.
 *
 * Discrete events (`kind: "instant"`) do not occupy minutes, so a paint or an
 * erase leaves them where they are. Delete one from the block editor.
 */
export function clearRange(
  entries: TimeEntry[],
  date: string,
  scopeId: string,
  from: number,
  to: number,
  makeId: () => string = defaultId,
): TimeEntry[] {
  const lo = clampMinute(Math.min(from, to))
  const hi = clampMinute(Math.max(from, to))
  if (hi <= lo) return entries

  const next: TimeEntry[] = []
  for (const entry of entries) {
    if (
      isInstant(entry) ||
      entry.date !== date ||
      entry.scopeId !== scopeId ||
      entry.endMin <= lo ||
      entry.startMin >= hi
    ) {
      next.push(entry)
      continue
    }
    const keepsHead = entry.startMin < lo
    const keepsTail = entry.endMin > hi
    if (keepsHead) next.push({ ...entry, endMin: lo })
    if (keepsTail) next.push({ ...entry, id: keepsHead ? makeId() : entry.id, startMin: hi })
    // Neither side survives → the block was inside the hole and is dropped.
  }
  return next
}

export interface PaintRangeInput {
  date: string
  scopeId: string
  penId: string
  startMin: number
  endMin: number
  variantIds?: string[]
  tagIds?: string[]
  secondaryPenIds?: string[]
  title?: string
  notes?: string
  project?: string
  books?: string
  pages?: number
  fieldValues?: FieldValues
  spanId?: string
  precision?: TrackingPrecision
  kind?: TimeEntryKind
  startEventId?: string
  endEventId?: string
  eventKind?: string
  intakeClass?: IntakeClass
  /** `"exact"` is not stored — omission means exact. */
  clockCertainty?: TrackingClockCertainty
  /** Integer cents. Omitted unless this paint is a spend. */
  spendAmount?: number
  spendOn?: string
  spendSource?: string
  /** Mood reading. Omitted from the block when empty. */
  moodReading?: MoodReading
  /** Later calendar day for an explicit wrap. Not stored — slices carry `date`. */
  endDate?: string
  estimateOf?: { kind: "done" | "import"; id: string }
  /** Task this stroke is for. Omitted on a plain paint. */
  taskId?: string
  /** Step on that task. Omitted when the block is the whole task. */
  stepId?: string
  /** Objectives accomplished on this stroke. */
  nowObjectives?: NowObjective[]
  createdBy?: TimeEntryCreator
}

function entryFromPaint(input: PaintRangeInput, lo: number, hi: number, id: string): TimeEntry {
  return {
    id,
    date: input.date,
    scopeId: input.scopeId,
    penId: input.penId,
    startMin: lo,
    endMin: hi,
    kind: input.kind === "instant" ? "instant" : undefined,
    variantIds: normalizeIds(input.variantIds),
    tagIds: normalizeIds(input.tagIds),
    secondaryPenIds: normalizeSecondaryPenIds(input.penId, input.secondaryPenIds),
    title: input.title,
    notes: input.notes,
    project: input.project,
    books: input.books,
    pages: input.pages,
    fieldValues: input.fieldValues && Object.keys(input.fieldValues).length ? { ...input.fieldValues } : undefined,
    spanId: input.spanId,
    precision: input.clockCertainty === "estimated" ? "estimated" : input.precision,
    startEventId: input.startEventId,
    endEventId: input.endEventId,
    estimateOf: input.estimateOf,
    ...eventFields(input),
    ...moodReadingField(input.moodReading),
    ...spendPaintFields(input),
    ...taskPaintFields(input),
    ...(input.createdBy ? { createdBy: input.createdBy } : {}),
  }
}

function taskPaintFields(
  input: Pick<PaintRangeInput, "taskId" | "stepId" | "nowObjectives">,
): Partial<Pick<TimeEntry, "taskId" | "stepId" | "nowObjectives">> {
  const fields: Partial<Pick<TimeEntry, "taskId" | "stepId" | "nowObjectives">> = {}
  if (input.taskId) fields.taskId = input.taskId
  if (input.stepId) fields.stepId = input.stepId
  const objectives = compactNowObjectives(input.nowObjectives)
  if (objectives) fields.nowObjectives = objectives
  return fields
}

function spendPaintFields(
  input: Pick<PaintRangeInput, "spendAmount" | "spendOn" | "spendSource">,
): ReturnType<typeof compactSpend> | Record<string, never> {
  return compactSpend(input) ?? {}
}

function eventFields(
  input: Pick<PaintRangeInput, "eventKind" | "intakeClass" | "clockCertainty">,
): Partial<Pick<TimeEntry, "eventKind" | "intakeClass" | "clockCertainty">> {
  const fields: Partial<Pick<TimeEntry, "eventKind" | "intakeClass" | "clockCertainty">> = {}
  const eventKind = input.eventKind?.trim()
  if (eventKind) fields.eventKind = eventKind
  if (input.intakeClass) fields.intakeClass = input.intakeClass
  if (input.clockCertainty === "estimated" || input.clockCertainty === "unknown") {
    fields.clockCertainty = input.clockCertainty
  }
  return fields
}

function moodReadingField(reading: MoodReading | undefined): { moodReading: MoodReading } | Record<string, never> {
  const packed = compactMoodReading(reading)
  return packed ? { moodReading: packed } : {}
}

/** Lay a block over `[startMin, endMin)`, replacing whatever was there. */
export function paintRange(
  entries: TimeEntry[],
  input: PaintRangeInput,
  makeId: () => string = defaultId,
): TimeEntry[] {
  if (input.kind === "instant") {
    const at = clampMinute(input.startMin)
    const entry = entryFromPaint(input, at, at, makeId())
    return [...entries.filter((e) => e.id !== entry.id), entry]
  }

  const lo = clampMinute(Math.min(input.startMin, input.endMin))
  const hi = clampMinute(Math.max(input.startMin, input.endMin))
  if (hi <= lo) return entries

  const cleared = clearRange(entries, input.date, input.scopeId, lo, hi, makeId)
  return mergeAdjacent([...cleared, entryFromPaint(input, lo, hi, makeId())], input.date, input.scopeId)
}

/**
 * Paint `[startMin, endMin)`, wrapping past midnight onto the next date when
 * `endMin` is a later clock that is numerically earlier (23:00–02:00). Linked
 * slices share `spanId`.
 */
export function paintWrappingRange(
  entries: TimeEntry[],
  input: PaintRangeInput,
  makeId: () => string = defaultId,
): TimeEntry[] {
  if (input.kind === "instant") return paintRange(entries, input, makeId)
  const slices = wrappingSlices(input.date, input.startMin, input.endMin, input.endDate)
  if (!slices.length) return entries
  const spanId = slices.length > 1 ? input.spanId ?? `span-${makeId()}` : input.spanId
  let next = entries
  for (const slice of slices) {
    next = paintRange(next, { ...input, ...slice, spanId }, makeId)
  }
  return next
}

/** Erase a From/To that may continue onto the next morning. */
export function clearWrappingRange(
  entries: TimeEntry[],
  date: string,
  scopeId: string,
  startMin: number,
  endMin: number,
  makeId: () => string = defaultId,
): TimeEntry[] {
  let next = entries
  for (const slice of wrappingSlices(date, startMin, endMin)) {
    next = clearRange(next, slice.date, scopeId, slice.startMin, slice.endMin, makeId)
  }
  return next
}

/** Move an existing block's bounds, clearing whatever the new span covers. */
export function moveEntry(
  entries: TimeEntry[],
  id: string,
  startMin: number,
  endMin: number,
  makeId: () => string = defaultId,
): TimeEntry[] {
  const entry = entries.find((e) => e.id === id)
  if (!entry) return entries
  if (isInstant(entry)) {
    const at = clampMinute(startMin)
    return entries.map((e) => (e.id === id ? { ...e, startMin: at, endMin: at } : e))
  }
  const lo = clampMinute(Math.min(startMin, endMin))
  const hi = clampMinute(Math.max(startMin, endMin))
  if (hi <= lo) return entries
  const without = entries.filter((e) => e.id !== id)
  const cleared = clearRange(without, entry.date, entry.scopeId, lo, hi, makeId)
  return mergeAdjacent([...cleared, { ...entry, startMin: lo, endMin: hi }], entry.date, entry.scopeId)
}

/** Cut a block at `atMin`, so the halves can be labeled differently. */
export function splitEntry(entries: TimeEntry[], id: string, atMin: number, makeId: () => string = defaultId): TimeEntry[] {
  const entry = entries.find((e) => e.id === id)
  if (!entry || isInstant(entry)) return entries
  const at = clampMinute(atMin)
  if (at <= entry.startMin || at >= entry.endMin) return entries
  const left: TimeEntry = { ...entry, endMin: at, splitAfter: true }
  const right: TimeEntry = { ...entry, id: makeId(), startMin: at }
  return [...entries.filter((e) => e.id !== id), left, right]
}

/** Toggle one variant on a block — the "both were true" case. */
export function toggleEntryVariant(entry: TimeEntry, variantId: string): TimeEntry {
  const current = entry.variantIds ?? []
  const next = current.includes(variantId)
    ? current.filter((v) => v !== variantId)
    : [...current, variantId]
  return { ...entry, variantIds: normalizeIds(next) }
}

/** Toggle a block-only tag — "this zoo trip also counted as exercise". */
export function toggleEntryTag(entry: TimeEntry, tagId: string): TimeEntry {
  const current = entry.tagIds ?? []
  const next = current.includes(tagId) ? current.filter((t) => t !== tagId) : [...current, tagId]
  return { ...entry, tagIds: normalizeIds(next) }
}

/** Persist key for a note on an untracked gap. */
export function untrackedNoteKey(date: string, scopeId: string, startMin: number, endMin: number): string {
  return `${date}|${scopeId}|${startMin}|${endMin}`
}

/** Gaps in a scope-day, for the "untracked" rows in the Activity Log. */
export function untrackedRanges(
  entries: TimeEntry[],
  date: string,
  scopeId: string,
): { startMin: number; endMin: number }[] {
  const day = entriesForDay(entries, date, scopeId).filter((e) => !isInstant(e))
  const gaps: { startMin: number; endMin: number }[] = []
  let cursor = 0
  for (const entry of day) {
    if (entry.startMin > cursor) gaps.push({ startMin: cursor, endMin: entry.startMin })
    cursor = Math.max(cursor, entry.endMin)
  }
  if (cursor < MINUTES_PER_DAY) gaps.push({ startMin: cursor, endMin: MINUTES_PER_DAY })
  return gaps
}

/** Dates holding any entry, newest first. */
export function trackedDates(entries: TimeEntry[]): string[] {
  return [...new Set(entries.map((e) => e.date))].sort((a, b) => b.localeCompare(a))
}

// ---- formatting -------------------------------------------------------------

export function minutesToLabel(minute: number): string {
  const m = clampMinute(minute) % MINUTES_PER_DAY
  const h = Math.floor(m / 60)
  const mins = m % 60
  const period = h >= 12 ? "PM" : "AM"
  const h12 = h % 12 || 12
  return `${h12}:${mins.toString().padStart(2, "0")} ${period}`
}

/** "13:30" → 810. */
export function timeStringToMinutes(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!match) return null
  const h = Number(match[1])
  const m = Number(match[2])
  if (h < 0 || h > 23 || m < 0 || m > 59) return null
  return h * 60 + m
}

/** 810 → "13:30", the shared clock's stored HH:MM. */
export function minutesToTimeString(minute: number): string {
  const m = clampMinute(minute) % MINUTES_PER_DAY
  return `${Math.floor(m / 60).toString().padStart(2, "0")}:${(m % 60).toString().padStart(2, "0")}`
}

export function formatDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes))
  const h = Math.floor(total / 60)
  const m = total % 60
  if (h === 0) return `${m}m`
  return m === 0 ? `${h}h` : `${h}h ${m}m`
}

/**
 * Narrow duration. Under an hour, alone, is a plain count (`25`). An hour or
 * more is `7h07`, minutes always two digits, including a whole hour (`2h00`).
 * Pass `hours` when the other side of a pair is an hour or more, or when an
 * hours switch is on, so a short side stays the same shape (`0h40`, `0h45`).
 */
export function compactDuration(minutes: number, hours = false): string {
  const total = Math.max(0, Math.round(minutes))
  const h = Math.floor(total / 60)
  const m = total % 60
  if (!hours && h === 0) return String(total)
  return `${h}h${String(m).padStart(2, "0")}`
}

/**
 * Minutes from typed duration text: `90`, `1:30`, `1h30`, `1h 30m`, `1.5h`, `45m`.
 * A bare number is minutes. Null when it is not a positive length.
 */
export function parseDurationInput(text: string): number | null {
  const t = text.trim().toLowerCase()
  if (!t) return null
  let minutes: number | null = null
  let m: RegExpMatchArray | null
  if ((m = t.match(/^(\d+):(\d{1,2})$/))) minutes = Number(m[1]) * 60 + Number(m[2])
  else if ((m = t.match(/^(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hours?)(?:\s*(\d+)\s*(?:m|min|mins|minutes?)?)?$/))) minutes = Number(m[1]) * 60 + Number(m[2] ?? 0)
  else if ((m = t.match(/^(\d+(?:\.\d+)?)\s*(?:m|min|mins|minutes?)?$/))) minutes = Number(m[1])
  if (minutes === null || !Number.isFinite(minutes)) return null
  const rounded = Math.round(minutes)
  return rounded > 0 ? rounded : null
}

/** Whole local days from `fromDate` to `toDate`. Same day is 0. */
export function calendarDaysBetween(fromDate: string, toDate: string): number {
  const [ay, am, ad] = fromDate.split("-").map(Number)
  const [by, bm, bd] = toDate.split("-").map(Number)
  const ua = Date.UTC(ay, (am || 1) - 1, ad || 1)
  const ub = Date.UTC(by, (bm || 1) - 1, bd || 1)
  return Math.round((ub - ua) / 86_400_000)
}

/**
 * Start and end as minutes after `fromDate` midnight.
 * A same-day end of 00:00 is the end of that day (1440), not the start of it.
 * Null when the end is not after the start.
 */
export function readSpanClock(
  fromDate: string,
  fromClock: number,
  toDate: string,
  toClock: number,
): { start: number; end: number } | null {
  const days = calendarDaysBetween(fromDate, toDate)
  const end = days === 0 && toClock === 0 ? MINUTES_PER_DAY : toClock + days * MINUTES_PER_DAY
  if (!(end > fromClock)) return null
  return { start: fromClock, end }
}

/**
 * Write absolute minutes (after the current start date's midnight) back to
 * clock strings. An end that lands on midnight stays 00:00 on the day it
 * closes, which save reads as the end of that day.
 */
export function writeSpanClock(
  fromDate: string,
  startAbs: number,
  endAbs: number,
): { from: string; fromDate: string; to: string; toDate: string } | null {
  if (!(endAbs > startAbs)) return null
  const startShift = Math.floor(startAbs / MINUTES_PER_DAY)
  const startClock = ((startAbs % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY
  const origin = shiftDateKey(fromDate, startShift)
  const endRel = endAbs - startShift * MINUTES_PER_DAY
  const endShift = Math.floor((endRel === MINUTES_PER_DAY ? 0 : endRel) / MINUTES_PER_DAY)
  const endClock = ((endRel % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY
  return {
    from: minutesToTimeString(startClock),
    fromDate: origin,
    to: minutesToTimeString(endClock),
    toDate: shiftDateKey(origin, endShift),
  }
}

/**
 * One of start, end, or duration is held. Editing either of the other two
 * rewrites the remaining one. Editing the held value itself keeps the other
 * clock and lets the length follow — except a held length, which keeps start
 * and moves the end.
 * Minutes are absolute, after one midnight. Null when the edit would not
 * leave a positive length.
 */
export function applySpanEdit(args: {
  lock: SpanLock
  start: number
  end: number
  edit: SpanLock
  value: number
}): { start: number; end: number } | null {
  const dur = args.end - args.start
  if (dur <= 0) return null
  if (args.edit === "duration") {
    if (args.value <= 0) return null
    if (args.lock === "end") return { start: args.end - args.value, end: args.end }
    return { start: args.start, end: args.start + args.value }
  }
  if (args.edit === "start") {
    if (args.lock === "duration") return { start: args.value, end: args.value + dur }
    if (args.value >= args.end) return null
    return { start: args.value, end: args.end }
  }
  if (args.lock === "duration") return { start: args.value - dur, end: args.value }
  if (args.value <= args.start) return null
  return { start: args.start, end: args.value }
}

let counter = 0
function defaultId(): string {
  counter += 1
  return `te-${Date.now().toString(36)}-${counter.toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

export { defaultId as makeEntryId }
