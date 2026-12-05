/**
 * lib/ingest/apply-discrete-event.ts — Tracker notes from text
 *
 * `log:` points are vertical instants. A parsed range is a block (start and
 * end). `intake:` is always a point. Switch and transit are point flags.
 * A line under the event is the note; the clock stays on the first line.
 * Whole-message trigger phrases (left home, ate …) stay instants.
 * `logDiscreteNote` is the `n` / `note:` tick. `applyThoughtProcess` is the
 * `tp:` / `thought process:` / `log: tp:` tick: the same paint, with
 * `eventKind` `thought-process`. Points sit on a scope and open in the block
 * editor. A later block paint does not remove them.
 * `log: … loc: home` paints a Location-scope instant at that minute.
 * `applyTransferredLogLine` is an inbox transfer: the same Text log instant,
 * at the time the caller passes, with the line kept whole.
 */
import { formatLocalDateKey } from "@/lib/date-utils"
import { recordCountForKeyword, useCountStatusesStore } from "@/lib/count-statuses"
import { formatLogKeywordList, isLogKeywordListQuery } from "@/lib/log-keywords"
import { savedLogKeywordPhrases } from "@/lib/log-keywords-store"
import { eventKindSlug, type IntakeClass, type LogSource, type TimeEntry } from "@/lib/time-entries"
import { appendTrackingInstants, PEN_PALETTE, useTimeTrackingStore } from "@/lib/time-tracking-store"
import { minutesPastMidnight } from "./times"
import {
  parseIntakePayload,
  parseLogPayload,
  parseSwitchCommand,
  parseSwitchPayload,
  parseThoughtPayload,
  type BoundNote,
  type NoteClockCertainty,
  type SwitchNote,
} from "./parse-tracking-note"
import {
  DEFAULT_DISCRETE_EVENT_TRIGGERS,
  fromTextMessageNote,
  matchDiscreteEventTrigger,
  type DiscreteTriggerDef,
} from "./text-triggers"
import { dropMirroredTrackingEntry, mirrorTrackingEntry } from "@/lib/tracking-lists"
import { awardCapturePoints } from "@/lib/capture-points"
import type { ApplyResult, IngestIntentKind } from "./types"

const ACTIVITY = "activity"
const LOCATION = "location"
const DEFAULT_PEN = "Text log"
const TEXT_LABEL = "from text pipeline"
/** Crystallized thought of this moment. A specialized note, not a general note. */
export const THOUGHT_PROCESS_KIND = "thought-process"

interface OpenStart {
  at: string
  entryId: string
  note?: string
}

const openStarts = new Map<string, OpenStart>()

export function clearOpenLogStarts(): void {
  openStarts.clear()
}

function startKey(title: string): string {
  return title.trim().toLowerCase()
}

/** One point per saved log line. A missing id paid nothing. */
function payLog(id: string | null, title: string, at: Date): void {
  if (!id) return
  awardCapturePoints("capture.logPoints", `log:${id}`, title.slice(0, 80), at)
}

export function applyDiscreteLog(
  payload: string,
  now = new Date(),
  opts?: { keywordQuery?: boolean },
): ApplyResult {
  const phrases = savedLogKeywordPhrases()
  // Prefix-less text turns this off, so a bare `keywords` is logged, not listed.
  if (opts?.keywordQuery !== false && isLogKeywordListQuery(payload)) {
    return {
      status: "ok",
      kind: "event-log",
      reply: formatLogKeywordList(phrases),
      summary: "Log keywords",
    }
  }
  const parsed = parseLogPayload(payload, now, phrases)
  if (!parsed) {
    return {
      status: "error",
      kind: "event-log",
      reply: "Log what? Example: log: drink water",
    }
  }
  if (parsed.shape === "start") return paintLogStart(parsed, now)
  if (parsed.shape === "end") return paintLogEnd(parsed, now)
  // "fixing the router #brain2": the first hashtag is the pen the line goes on, not words in it (2026-12-04 review).
  const tag = peelHashtag(parsed.title)
  if (tag) parsed.title = tag.title
  const pen = tag?.pen ?? DEFAULT_PEN
  const onPen = tag ? ` · on ${tag.pen}` : ""
  if (parsed.shape === "range") {
    const id = paintSpan(
    parsed.title,
    parsed.start,
    parsed.end,
    pen,
    "event-log",
    parsed.note,
    logMeta(parsed.title, parsed.clockCertainty),
  )
    const placeId = pairLocation(parsed, parsed.start)
    if (id) mirrorTrackingEntry(id, "log")
    tallySavedKeyword(parsed.title, parsed.end, phrases, parsed.clockCertainty)
    payLog(id ?? null, parsed.title, parsed.end)
    return {
      status: "ok",
      kind: "event-log",
      reply: `Logged: ${parsed.title} · ${clockLabel(parsed.start)}–${clockLabel(parsed.end)}${placeSuffix(parsed.location)}${onPen}`,
      summary: `Event → ${parsed.title}`,
      itemIds: loggedIds(id, placeId),
    }
  }
  const id = paintInstant(
    parsed.title,
    parsed.at,
    "event-log",
    pen,
    parsed.note,
    ACTIVITY,
    logMeta(parsed.title, parsed.clockCertainty),
  )
  if (!id) {
    return { status: "error", kind: "event-log", reply: "Could not save that log note." }
  }
  const placeId = pairLocation(parsed, parsed.at)
  tallySavedKeyword(parsed.title, parsed.at, phrases, parsed.clockCertainty)
  mirrorTrackingEntry(id, "log")
  payLog(id, parsed.title, parsed.at)
  return {
    status: "ok",
    kind: "event-log",
    reply: `Logged: ${parsed.title} · ${whenLabel(parsed.at, now, parsed.clockCertainty)}${placeSuffix(parsed.location)}${onPen}`,
    summary: `Event → ${parsed.title}`,
    itemIds: loggedIds(id, placeId),
  }
}

/**
 * One Tracking log event from an inbox transfer.
 * Same Text log instant as a clock-less `log:` line (`eventKind` slug, pen
 * Text log). Clocks and durations inside `line` stay in the title — they are
 * not peeled into a range or a different minute. `at` is the instant.
 */
export function applyTransferredLogLine(line: string, at: Date): ApplyResult {
  const title = line.trim()
  if (!title || Number.isNaN(at.getTime())) {
    return { status: "error", kind: "event-log", reply: "Nothing to log." }
  }
  const applied = applyTransferredLogLines([{ line, at }])
  if (!applied.ok) {
    return { status: "error", kind: "event-log", reply: "Could not save that log note." }
  }
  const entry = applied.entries[0]
  if (!entry) {
    return { status: "error", kind: "event-log", reply: "Could not save that log note." }
  }
  return {
    status: "ok",
    kind: "event-log",
    reply: `Logged: ${entry.title} · ${clockLabel(at)}`,
    summary: `Event → ${entry.title}`,
    itemIds: [entry.id],
  }
}

/**
 * Text log instants for an inbox transfer, in one tracking-store write.
 * Same shape as `applyTransferredLogLine`: caller-supplied minute, line kept
 * whole, `generatedBy.kind === "text"`. An empty batch or a blank line does
 * not write.
 */
export function applyTransferredLogLines(
  lines: readonly { line: string; at: Date }[],
): { ok: true; entries: TimeEntry[] } | { ok: false; entries: [] } {
  const ready: { title: string; at: Date }[] = []
  for (const item of lines) {
    const title = item.line.trim()
    if (!title || Number.isNaN(item.at.getTime())) return { ok: false, entries: [] }
    ready.push({ title, at: item.at })
  }
  if (ready.length === 0) return { ok: false, entries: [] }
  const penId = ensurePen(DEFAULT_PEN, ACTIVITY)
  const stamp = Date.now().toString(36)
  const created: TimeEntry[] = ready.map((item, index) => {
    const date = formatLocalDateKey(item.at)
    const minute = minutesPastMidnight(item.at)
    const eventKind = eventKindSlug(item.title)
    return {
      id: `te-${stamp}-${index.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      date,
      scopeId: ACTIVITY,
      penId,
      startMin: minute,
      endMin: minute,
      kind: "instant",
      title: item.title,
      notes: eventNotes(undefined, item.at),
      generatedBy: { kind: "text", id: date },
      logSource: "inbox-transfer",
      ...(eventKind ? { eventKind } : {}),
    }
  })
  appendTrackingInstants(created)
  const live = new Set(useTimeTrackingStore.getState().entries.map((entry) => entry.id))
  if (!created.every((entry) => live.has(entry.id))) return { ok: false, entries: [] }
  for (const entry of created) mirrorTrackingEntry(entry.id, "log")
  return { ok: true, entries: created }
}

/** Text log pen, created once so a later batch does not open its own undo step. */
export function ensureTransferLogPen(): string {
  return ensurePen(DEFAULT_PEN, ACTIVITY)
}

/** A saved `log` / `log:` phrase increments a bound count. No binding is a no-op. */
function tallySavedKeyword(
  title: string,
  at: Date,
  phrases: readonly string[],
  clockCertainty?: NoteClockCertainty,
): void {
  const key = title.trim().toLowerCase()
  if (!key) return
  const listed = phrases.some((phrase) => phrase.trim().toLowerCase() === key)
  const bound = useCountStatusesStore
    .getState()
    .counts.some((count) => count.keyword && count.keyword.trim().toLowerCase() === key)
  if (!listed && !bound) return
  recordCountForKeyword(title, {
    date: formatLocalDateKey(at),
    startMin: minutesPastMidnight(at),
    clockCertainty: clockCertainty ?? "exact",
  })
}

/**
 * `tp:` / `thought process:` / `log: tp:`. Same Activity instant as a note,
 * pen Text log, with `eventKind` `thought-process`. The first line is the
 * title: why you are doing something, what you expect next, and how it lands.
 * Later lines are `notes`. A general note stays `note:`. A one-word mood and
 * a short activity log stay off this verb.
 */
export function applyThoughtProcess(payload: string, now = new Date()): ApplyResult {
  const parsed = parseThoughtPayload(payload, now)
  if (!parsed?.title.trim()) {
    return {
      status: "error",
      kind: "thought-process",
      reply: "Thought process what? Example: tp: Opening the editor to fix the clock, then the dishes, relieved it is a small fix.",
    }
  }
  const id = paintInstant(
    parsed.title,
    parsed.at,
    "thought-process",
    DEFAULT_PEN,
    parsed.note,
    ACTIVITY,
    {
      eventKind: THOUGHT_PROCESS_KIND,
      ...(parsed.clockCertainty ? { clockCertainty: parsed.clockCertainty } : {}),
    },
  )
  if (!id) {
    return { status: "error", kind: "thought-process", reply: "Could not save that thought process." }
  }
  mirrorTrackingEntry(id, "thought-process")
  return {
    status: "ok",
    kind: "thought-process",
    reply: `Thought process: ${parsed.title} · ${clockLabel(parsed.at)}`,
    summary: `Thought process → ${parsed.title}`,
    itemIds: [id],
  }
}

export function applyIntake(payload: string, now = new Date(), intakeClass?: IntakeClass, logSource?: LogSource): ApplyResult {
  const parsed = parseIntakePayload(payload, now)
  if (!parsed) {
    return { status: "error", kind: "intake", reply: "Intake what? Example: intake: coffee" }
  }
  const id = paintInstant(
    parsed.title,
    parsed.at,
    "intake",
    "Intake",
    parsed.note,
    ACTIVITY,
    intakeMeta(intakeClass, parsed.clockCertainty, logSource),
  )
  return {
    status: "ok",
    kind: "intake",
    reply: `Intake: ${parsed.title} · ${clockLabel(parsed.at)}`,
    summary: `Intake → ${parsed.title}`,
    itemIds: id ? [id] : undefined,
  }
}

export function applySwitchTask(payload: string, now = new Date()): ApplyResult {
  return applySwitchFlag(payload, now, "switch-task", "Switch", "task")
}

/**
 * `switch:` — colon, then an optional scope word, then from/to.
 * Activity (omitted, or activity) is the `st:` instant: Switch pen, `started …`.
 * Any other real scope paints on that scope. `to` is the pen (found or created
 * with `addPen`). `from` is found or created the same way and stored; the
 * tick’s color is the destination. There is no Goal scope — `so:` stays
 * `applySwitchObjective`.
 */
export function applyScopeSwitch(payload: string, scopeLabel?: string, now = new Date()): ApplyResult {
  const parsed = parseSwitchCommand(payload, now)
  if (!parsed?.to.trim()) {
    return { status: "error", kind: "switch", reply: "Switch to what? Example: switch: to cleaning" }
  }
  const scope = findTrackingScope(scopeLabel?.trim() || parsed.scope)
  if (!scope) {
    const name = (scopeLabel?.trim() || parsed.scope || "that view").trim()
    return { status: "error", kind: "switch", reply: `No tracking view named "${name}".` }
  }
  if (scope.id === ACTIVITY) {
    const rebuilt = parsed.from ? `from: ${parsed.from} to: ${parsed.to}` : parsed.to
    const result = applySwitchTask(rebuilt, parsed.at)
    if (result.status !== "ok") return { ...result, kind: "switch" }
    const id = result.itemIds?.[0]
    if (id && parsed.clockCertainty) {
      useTimeTrackingStore.getState().updateEntry(id, { clockCertainty: parsed.clockCertainty })
    }
    return {
      ...result,
      kind: "switch",
      reply: `${scopeReply(scope.name, parsed)} · ${clockLabel(parsed.at)}`,
      summary: `Switch ${scope.name} → ${parsed.to}`,
    }
  }
  if (parsed.from) ensurePen(parsed.from, scope.id)
  const title = parsed.from ? `${parsed.from} → ${parsed.to}` : parsed.to
  const id = paintInstant(title, parsed.at, "switch", parsed.to, parsed.note, scope.id, {
    eventKind: "switch",
    ...(parsed.clockCertainty ? { clockCertainty: parsed.clockCertainty } : {}),
  })
  if (id) stampSwitchEnds(id, parsed)
  return {
    status: "ok",
    kind: "switch",
    reply: `${scopeReply(scope.name, parsed)} · ${clockLabel(parsed.at)}`,
    summary: `Switch ${scope.name} → ${parsed.to}`,
    itemIds: id ? [id] : undefined,
  }
}

/** Numbered tracking views for `log categories`. Not a logged event. */
export function applyLogCategories(): ApplyResult {
  const lines = useTimeTrackingStore.getState().scopes.map((scope, index) => {
    const depth = typeof scope.displayDepth === "number" ? ` — depth ${scope.displayDepth}` : ""
    return `${index + 1}. ${scope.name} — ${scope.id}${depth}`
  })
  return {
    status: "ok",
    kind: "log-categories",
    reply: lines.length ? `Tracking views\n${lines.join("\n")}` : "No tracking views.",
    summary: "Tracking views",
  }
}

/** A store scope by id or name. Empty and "activity" are the Activity view. */
export function findTrackingScope(label: string | undefined): { id: string; name: string } | null {
  const scopes = useTimeTrackingStore.getState().scopes
  const raw = (label ?? "").trim().toLowerCase()
  if (!raw || raw === "activity") {
    const activity =
      scopes.find((row) => row.id === ACTIVITY) ?? scopes.find((row) => row.name.trim().toLowerCase() === "activity")
    if (activity) return { id: activity.id, name: activity.name }
    return { id: ACTIVITY, name: "Activity" }
  }
  const hit = scopes.find((row) => row.id.toLowerCase() === raw || row.name.trim().toLowerCase() === raw)
  return hit ? { id: hit.id, name: hit.name } : null
}

export function applySwitchObjective(payload: string, now = new Date()): ApplyResult {
  return applySwitchFlag(payload, now, "switch-objective", "Objective", "objective")
}

export function applyTransit(payload: string, now = new Date()): ApplyResult {
  return applySwitchFlag(payload, now, "transit", "Transit", "transit")
}

function applySwitchFlag(
  payload: string,
  now: Date,
  kind: IngestIntentKind,
  pen: string,
  noun: "task" | "objective" | "transit",
): ApplyResult {
  const parsed = parseSwitchPayload(payload, now)
  if (!parsed) {
    return { status: "error", kind, reply: `Say what you switched ${noun === "transit" ? "to" : noun}.` }
  }
  const title = flagTitle(parsed, noun)
  const id = paintInstant(
    title,
    parsed.at,
    kind,
    pen,
    parsed.note,
    ACTIVITY,
    parsed.clockCertainty ? { clockCertainty: parsed.clockCertainty } : undefined,
  )
  if (id && noun !== "transit") stampSwitchEnds(id, parsed)
  return {
    status: "ok",
    kind,
    reply: `${flagReply(noun)}: ${title} · ${clockLabel(parsed.at)}`,
    summary: `${flagReply(noun)} → ${title}`,
    itemIds: id ? [id] : undefined,
  }
}

function scopeReply(scopeName: string, parsed: SwitchNote): string {
  const arrow = parsed.from ? `${parsed.from} → ${parsed.to}` : parsed.to
  return `Switched ${scopeName}: ${arrow}`
}

function stampSwitchEnds(id: string, parsed: SwitchNote): void {
  const from = parsed.from?.trim()
  const to = parsed.to?.trim()
  const patch: Partial<Omit<TimeEntry, "id">> = {}
  if (from) patch.switchFrom = from
  if (to) patch.switchTo = to
  if (from || to) useTimeTrackingStore.getState().updateEntry(id, patch)
}

function flagReply(noun: "task" | "objective" | "transit"): string {
  if (noun === "task") return "Switched task"
  if (noun === "objective") return "Switched objective"
  return "Transit"
}

function flagTitle(parsed: SwitchNote, noun: "task" | "objective" | "transit"): string {
  if (noun === "transit") {
    return parsed.from ? `left ${parsed.from} · arrived ${parsed.to}` : `to ${parsed.to}`
  }
  if (noun === "objective") {
    return parsed.from ? `left ${parsed.from} · objective ${parsed.to}` : `objective ${parsed.to}`
  }
  return parsed.from ? `stopped ${parsed.from} · started ${parsed.to}` : `started ${parsed.to}`
}

function paintLogStart(parsed: BoundNote, now: Date): ApplyResult {
  const title = `START ${parsed.title}`
  const id = paintInstant(
    title,
    parsed.at,
    "event-log",
    DEFAULT_PEN,
    parsed.note,
    ACTIVITY,
    logMeta(parsed.title, parsed.clockCertainty),
  )
  if (id) {
    openStarts.set(startKey(parsed.title), { at: parsed.at.toISOString(), entryId: id, note: parsed.note })
    mirrorTrackingEntry(id, "log")
    payLog(id, title, parsed.at)
  }
  const placeId = pairLocation(parsed, parsed.at)
  void now
  return {
    status: "ok",
    kind: "event-log",
    reply: `Started: ${parsed.title} · ${clockLabel(parsed.at)}${placeSuffix(parsed.location)}`,
    summary: `Start → ${parsed.title}`,
    itemIds: loggedIds(id, placeId),
  }
}

function paintLogEnd(parsed: BoundNote, now: Date): ApplyResult {
  const open = openStarts.get(startKey(parsed.title))
  openStarts.delete(startKey(parsed.title))
  const carried = joinUserNotes(open?.note, parsed.note)
  const start = open ? new Date(open.at) : null
  if (!start || Number.isNaN(start.getTime())) {
    const id = paintInstant(
      `END ${parsed.title}`,
      parsed.at,
      "event-log",
      DEFAULT_PEN,
      carried,
      ACTIVITY,
      logMeta(parsed.title, parsed.clockCertainty),
    )
    const placeId = pairLocation(parsed, parsed.at)
    void now
    if (id) {
      mirrorTrackingEntry(id, "log")
      payLog(id, parsed.title, parsed.at)
    }
    return {
      status: "ok",
      kind: "event-log",
      reply: `No open start for ${parsed.title}. Logged the end · ${clockLabel(parsed.at)}${placeSuffix(parsed.location)}`,
      summary: `End → ${parsed.title}`,
      itemIds: loggedIds(id, placeId),
    }
  }
  if (open?.entryId) {
    dropMirroredTrackingEntry(open.entryId)
    useTimeTrackingStore.getState().removeEntry(open.entryId)
  }
  const id = paintSpan(
    parsed.title,
    start,
    parsed.at,
    DEFAULT_PEN,
    "event-log",
    carried,
    logMeta(parsed.title, parsed.clockCertainty),
  )
  const placeId = pairLocation(parsed, start)
  if (id) {
    mirrorTrackingEntry(id, "log")
    payLog(id, parsed.title, parsed.at)
  }
  return {
    status: "ok",
    kind: "event-log",
    reply: `Logged: ${parsed.title} · ${clockLabel(start)}–${clockLabel(parsed.at)}${placeSuffix(parsed.location)}`,
    summary: `Event → ${parsed.title}`,
    itemIds: loggedIds(id, placeId),
  }
}

/** The first "#tag" on a log line, as a pen name, and the title without it. A lone "#brain2" keeps "brain2" as its title. */
export function peelHashtag(title: string): { title: string; pen: string } | null {
  const m = /(^|\s)#([\p{L}\p{N}_-]{2,40})\b/u.exec(title)
  if (!m) return null
  const rest = `${title.slice(0, m.index)}${m[1]}${title.slice(m.index + m[0].length)}`.replace(/\s+/g, " ").trim()
  return { title: rest || m[2]!, pen: m[2]! }
}

/** The clock, or on another day "Fri, Nov 27" and the clock (none when it is unknown): "yesterday" is filed there. */
function whenLabel(at: Date, now: Date, certainty?: NoteClockCertainty): string {
  if (formatLocalDateKey(at) === formatLocalDateKey(now)) return clockLabel(at)
  const day = at.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
  return certainty === "unknown" ? `${day}, time not said` : `${day}, ${clockLabel(at)}`
}

function clockLabel(date: Date): string {
  const h = date.getHours()
  const m = date.getMinutes()
  const suffix = h >= 12 ? "PM" : "AM"
  const hour = h % 12 || 12
  return `${hour}:${String(m).padStart(2, "0")} ${suffix}`
}

export function applyDiscreteTriggerLine(
  raw: string,
  triggers: DiscreteTriggerDef[],
  now = new Date(),
): ApplyResult | null {
  const list = triggers.length > 0 ? triggers : DEFAULT_DISCRETE_EVENT_TRIGGERS
  const hit = matchDiscreteEventTrigger(raw, list)
  if (!hit) return null
  const intakeClass = intakeClassForTriggerPattern(hit.trigger.pattern)
  const id = paintInstant(
    hit.title,
    now,
    "event-trigger",
    DEFAULT_PEN,
    undefined,
    ACTIVITY,
    intakeClass ? intakeMeta(intakeClass) : undefined,
  )
  return {
    status: "ok",
    kind: "event-trigger",
    reply: `Logged: ${hit.title}`,
    summary: `Event → ${hit.title}`,
    itemIds: id ? [id] : undefined,
  }
}

/** A point-in-time note (`n` / `note:`) on a tracking scope. Not the day jot. */
export function logDiscreteNote(
  scopeId: string,
  title: string,
  when: Date,
  userNote?: string,
  clockCertainty?: NoteClockCertainty,
): string | undefined {
  const text = title.trim()
  if (!text) return undefined
  return paintInstant(
    text,
    when,
    "note",
    DEFAULT_PEN,
    userNote,
    scopeId,
    clockCertainty ? { clockCertainty } : undefined,
  )
}

/** Find or create a Location-scope pen. Same `addPen` the location view uses. */
export function ensureLocationPen(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return ""
  const store = useTimeTrackingStore.getState()
  const scope = store.scopes.find((row) => row.id === LOCATION)
  if (!scope) return ""
  const existing = scope.pens.find((pen) => pen.name.trim().toLowerCase() === trimmed.toLowerCase())
  if (existing) return existing.id
  return store.addPen(LOCATION, {
    name: trimmed,
    color: PEN_PALETTE[scope.pens.length % PEN_PALETTE.length] ?? PEN_PALETTE[0],
  })
}

function pairLocation(parsed: { location?: string; clockCertainty?: NoteClockCertainty }, when: Date): string | undefined {
  const name = parsed.location?.trim()
  if (!name) return undefined
  const penId = ensureLocationPen(name)
  if (!penId) return undefined
  return paintPairedLocationInstant(when, penId, parsed.clockCertainty)
}

function placeSuffix(location?: string): string {
  const name = location?.trim()
  return name ? ` · ${name}` : ""
}

function loggedIds(eventId: string | undefined, placeId: string | undefined): string[] | undefined {
  const ids = [eventId, placeId].filter((id): id is string => Boolean(id))
  return ids.length ? ids : undefined
}

/** Location attached to one log: a Location-scope instant at that minute. */
function paintPairedLocationInstant(
  when: Date,
  penId: string,
  clockCertainty?: NoteClockCertainty,
): string | undefined {
  const date = formatLocalDateKey(when)
  const minute = minutesPastMidnight(when)
  const precision = clockCertainty === "estimated" ? "estimated" : undefined
  const before = new Set(useTimeTrackingStore.getState().entries.map((entry) => entry.id))
  useTimeTrackingStore.getState().paintMinutes(date, LOCATION, minute, minute, penId, undefined, undefined, precision, {
    kind: "instant",
    ...(clockCertainty ? { clockCertainty } : {}),
  })
  const created = useTimeTrackingStore
    .getState()
    .entries.find((entry) => !before.has(entry.id) && entry.kind === "instant" && entry.scopeId === LOCATION && entry.date === date)
  if (!created) return undefined
  useTimeTrackingStore.getState().updateEntry(created.id, {
    generatedBy: { kind: "text", id: date },
    logSource: "bim",
    ...(clockCertainty ? { clockCertainty } : {}),
  })
  return created.id
}

function eventNotes(userNote: string | undefined, when: Date): string {
  const stamp = fromTextMessageNote(when, TEXT_LABEL)
  const extra = userNote?.trim()
  if (!extra) return stamp
  return `${extra}\n${stamp}`
}

function joinUserNotes(...parts: (string | undefined)[]): string | undefined {
  const seen = new Set<string>()
  const lines: string[] = []
  for (const part of parts) {
    const text = part?.trim()
    if (!text || seen.has(text)) continue
    seen.add(text)
    lines.push(text)
  }
  return lines.length ? lines.join("\n") : undefined
}

interface EntryMeta {
  eventKind?: string
  intakeClass?: IntakeClass
  clockCertainty?: NoteClockCertainty
  logSource?: LogSource
}

function logMeta(phrase: string, clockCertainty?: NoteClockCertainty): EntryMeta {
  const eventKind = eventKindSlug(phrase)
  return {
    ...(eventKind ? { eventKind } : {}),
    ...(clockCertainty ? { clockCertainty } : {}),
  }
}

export type FeedLogShelf = "event" | "food" | "drink" | "drug" | "thought"

function shelfFields(shelf: FeedLogShelf, title: string): { eventKind: string; intakeClass?: IntakeClass } {
  if (shelf === "food" || shelf === "drink" || shelf === "drug") {
    return { eventKind: `intake.${shelf}`, intakeClass: shelf }
  }
  if (shelf === "thought") return { eventKind: THOUGHT_PROCESS_KIND }
  return { eventKind: eventKindSlug(title) || "event" }
}

/**
 * File one text onto a Tracking log shelf at `at`.
 * An existing entry is reclassified in place. A missing id paints a new instant.
 * Returns the entry id, or undefined when the write did not land.
 */
export function fileTextAsShelf(input: {
  title: string
  at: Date
  shelf: FeedLogShelf
  entryId?: string
}): string | undefined {
  const title = input.title.trim()
  if (!title || Number.isNaN(input.at.getTime())) return undefined
  const fields = shelfFields(input.shelf, title)
  const existing = input.entryId
    ? useTimeTrackingStore.getState().entries.find((entry) => entry.id === input.entryId)
    : undefined
  if (existing) {
    useTimeTrackingStore.getState().updateEntry(existing.id, {
      title,
      eventKind: fields.eventKind,
      intakeClass: fields.intakeClass,
    })
    if (input.shelf === "thought") mirrorTrackingEntry(existing.id, "thought-process")
    else if (input.shelf === "event") mirrorTrackingEntry(existing.id, "log")
    return existing.id
  }
  const pen = input.shelf === "food" || input.shelf === "drink" || input.shelf === "drug" ? "Intake" : DEFAULT_PEN
  const id = paintInstant(title, input.at, input.shelf === "thought" ? "thought-process" : "event-log", pen, undefined, ACTIVITY, {
    eventKind: fields.eventKind,
    ...(fields.intakeClass ? { intakeClass: fields.intakeClass } : {}),
    logSource: "telegram-feed",
  })
  if (!id) return undefined
  if (input.shelf === "thought") mirrorTrackingEntry(id, "thought-process")
  else if (input.shelf === "event") mirrorTrackingEntry(id, "log")
  return id
}

function intakeMeta(intakeClass: IntakeClass | undefined, clockCertainty?: NoteClockCertainty, logSource?: LogSource): EntryMeta {
  return {
    ...(logSource ? { logSource } : {}),
    eventKind: intakeClass ? `intake.${intakeClass}` : "intake",
    ...(intakeClass ? { intakeClass } : {}),
    ...(clockCertainty ? { clockCertainty } : {}),
  }
}

/** `ate` / `drank` / `took` keep today's pen. The class is only set when that word already matched. */
function intakeClassForTriggerPattern(pattern: string): IntakeClass | undefined {
  const head = pattern.trim().toLowerCase().split(/\s+/)[0] ?? ""
  if (head === "ate") return "food"
  if (head === "drank") return "drink"
  if (head === "took") return "drug"
  return undefined
}

function paintInstant(
  title: string,
  when: Date,
  _kind: IngestIntentKind,
  penName: string,
  userNote?: string,
  scopeId = ACTIVITY,
  meta?: EntryMeta,
): string | undefined {
  const penId = ensurePen(penName, scopeId)
  const date = formatLocalDateKey(when)
  const minute = minutesPastMidnight(when)
  return paintEntry(date, minute, minute, penId, title, eventNotes(userNote, when), "instant", undefined, scopeId, meta)
}

function paintSpan(
  title: string,
  start: Date,
  end: Date,
  penName: string,
  _kind: IngestIntentKind,
  userNote?: string,
  meta?: EntryMeta,
): string | undefined {
  const penId = ensurePen(penName)
  const date = formatLocalDateKey(start)
  const endKey = formatLocalDateKey(end)
  const startMin = minutesPastMidnight(start)
  let endMin = minutesPastMidnight(end)
  let endDate: string | undefined
  if (endKey !== date) {
    const next = formatLocalDateKey(new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1))
    if (endKey === next && endMin === 0) endMin = 1440
    else if (!(endKey === next && endMin < startMin)) endDate = endKey
  }
  return paintEntry(date, startMin, endMin, penId, title, eventNotes(userNote, start), undefined, endDate, ACTIVITY, meta)
}

function paintEntry(
  date: string,
  startMin: number,
  endMin: number,
  penId: string,
  title: string,
  notes: string,
  kind: TimeEntry["kind"],
  endDate?: string,
  scopeId = ACTIVITY,
  meta?: EntryMeta,
): string | undefined {
  const precision = meta?.clockCertainty === "estimated" ? "estimated" : undefined
  const before = new Set(useTimeTrackingStore.getState().entries.map((entry) => entry.id))
  useTimeTrackingStore.getState().paintMinutes(date, scopeId, startMin, endMin, penId, undefined, undefined, precision, {
    kind,
    title,
    notes,
    endDate,
    eventKind: meta?.eventKind,
    intakeClass: meta?.intakeClass,
    clockCertainty: meta?.clockCertainty,
  })
  const wantInstant = kind === "instant"
  const just = useTimeTrackingStore
    .getState()
    .entries.filter(
      (e) =>
        !before.has(e.id) &&
        e.date === date &&
        e.scopeId === scopeId &&
        e.penId === penId &&
        e.startMin === startMin &&
        e.title === title &&
        (wantInstant ? e.kind === "instant" : e.kind !== "instant"),
    )
    .sort((a, b) => b.id.localeCompare(a.id))[0]
  if (!just) {
    // paintMinutes can no-op while a restore is settling, and a late rehydrate
    // can drop the row before this read. Put the same instant back once.
    const fallback: TimeEntry = {
      id: `te-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      date,
      scopeId,
      penId,
      startMin,
      endMin,
      ...(kind ? { kind } : {}),
      title,
      notes,
      ...(endDate ? { endDate } : {}),
      generatedBy: { kind: "text", id: date },
      logSource: meta?.logSource ?? "bim",
      ...(meta?.eventKind ? { eventKind: meta.eventKind } : {}),
      ...(meta?.intakeClass ? { intakeClass: meta.intakeClass } : {}),
      ...(meta?.clockCertainty ? { clockCertainty: meta.clockCertainty } : {}),
      ...(precision ? { precision } : {}),
    }
    appendTrackingInstants([fallback])
    if (!useTimeTrackingStore.getState().entries.some((entry) => entry.id === fallback.id)) return undefined
    return fallback.id
  }
  useTimeTrackingStore.getState().updateEntry(just.id, {
    notes,
    generatedBy: { kind: "text", id: date },
    logSource: meta?.logSource ?? "bim",
    ...(meta?.eventKind ? { eventKind: meta.eventKind } : {}),
    ...(meta?.intakeClass ? { intakeClass: meta.intakeClass } : {}),
    ...(meta?.clockCertainty ? { clockCertainty: meta.clockCertainty } : {}),
    ...(meta?.clockCertainty === "estimated" ? { precision: "estimated" as const } : {}),
  })
  return just.id
}

function ensurePen(name: string, scopeId = ACTIVITY): string {
  const store = useTimeTrackingStore.getState()
  const scope = store.scopes.find((s) => s.id === scopeId) ?? store.scopes.find((s) => s.id === ACTIVITY) ?? store.scopes[0]
  if (!scope) {
    store.addScope("Activity")
    const created = useTimeTrackingStore.getState().scopes.find((s) => s.id === ACTIVITY) ?? useTimeTrackingStore.getState().scopes[0]
    if (!created) throw new Error("No tracking scope")
    return store.addPen(created.id, { name, color: PEN_PALETTE[0] })
  }
  const existing = scope.pens.find((p) => p.name.trim().toLowerCase() === name.toLowerCase())
  if (existing) return existing.id
  return store.addPen(scope.id, {
    name,
    color: PEN_PALETTE[scope.pens.length % PEN_PALETTE.length],
  })
}
