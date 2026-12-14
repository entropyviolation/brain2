/**
 * lib/stream/stream.ts — One read of a day: every source's rows in one shape (pure)
 *
 * The Stream layer of the brain model (`docs/BRAIN_MODEL_PLAN.md` §4, slice S1). James's stream of thought, as
 * records: small dated rows with a source. Nothing here writes. Each source already keeps its own log; this reads
 * them into `StreamRow`s so every reader (claim readers, open loops, narration) sees one shape.
 *
 * Sources read today: BIM chat lines you said, applied ingest events from other channels (Telegram, the hub),
 * the item activity ledger, time-grid blocks (pens, sleep, screen time, phone life, places), and Items created
 * or done with no ledger line that day. Self-claims (`DERIVED_ITEM_TYPES`) are left out: they are built from the
 * Stream, not part of it.
 *
 * Every row has an `address`. Chat, ingest, block, and ledger addresses are day-spine observation addresses
 * (`isObservationAddress` in `lib/graph/vault-graph.ts`), so a self-claim can cite a row as evidence and
 * `lib/belief-strength.ts` counts it at observation trust.
 */
import { formatLocalDateKey } from "@/lib/date-utils"
import { parseStatementCsv, parseStatementText, type StatementLine } from "@/lib/bank-statement"
import type { SpineEntry, SpineScope } from "@/lib/graph/vault-graph"
import { calendarDays, calendarRows, readsAsCalendarRow, type StreamCalendarEvent } from "./calendar"

/** Where a row came from. One per reader below. */
export type StreamSource = "chat" | "ingest" | "activity" | "block" | "item" | "text" | "spend" | "calendar"

/** How close to the world the row is. `said` is your words; `observed` a sensor; `recorded` an entry someone made. */
export type StreamOrder = "said" | "observed" | "recorded"

export interface StreamRow {
  /** Unique within a day's stream. */
  id: string
  /** Address a claim cites as evidence (`message:`, `block:`, `activity:`, `item:`). */
  address: string
  source: StreamSource
  order: StreamOrder
  /** Local `YYYY-MM-DD`. */
  day: string
  /** ISO time when known. Blocks use their start minute on `day`. */
  at: string
  /** Minutes from local midnight, for blocks. */
  startMin?: number
  endMin?: number
  /** One plain line: your words, the pen name, or the ledger summary. */
  text: string
  /** A finer label inside the source: the ingest kind, the block's generator, `created` / `done`. */
  kind?: string
  /** Item ids the row touches. */
  itemIds?: string[]
  /** The other side: the person a text went to or came from, the shop a spend went to. */
  with?: string
  /** A spend's amount, positive cents. */
  cents?: number
  /**
   * A model or a rule wrote it, not a person or a sensor (law 11). Readers never count it as evidence; narration
   * and the trace may still show it. Set on ledger lines whose order is `derived` or `inferred`.
   */
  machine?: true
}

export interface StreamChatLine {
  id: string
  at: string
  who: "you" | "bim"
  text: string
  waiting?: boolean
}

export interface StreamIngestEvent {
  id: string
  at: string
  channel: string
  chatId?: string
  raw: string
  kind?: string
  status?: string
  itemIds?: string[]
}

export interface StreamActivityLine {
  id: string
  itemId: string
  at: string
  summary: string
  create?: boolean
  /** The ledger line's abstraction order. `derived` and `inferred` lines are machine rows. */
  order?: string
}

export interface StreamItem {
  id: string
  type?: string
  title?: string
  createdAt?: Date | string
  completed?: boolean
  completedDate?: Date | string
}

/** A time-grid entry with the spend fields an instant may carry (`lib/spend.ts`). */
export type StreamEntry = SpineEntry & { eventKind?: string; spendOn?: string; spendAmount?: number }

/** A pasted bank statement (`useBudgetStore` → `statements`). Parsed by `lib/bank-statement.ts`. */
export interface StreamStatement {
  id: string
  name: string
  text: string
}

/** Everything `streamOf` can read. Every field is optional, so a test or a reader passes only what it has. */
export interface StreamVault {
  chat?: readonly StreamChatLine[]
  ingest?: readonly StreamIngestEvent[]
  /** The item activity ledger, by item id. */
  activity?: Readonly<Record<string, readonly StreamActivityLine[]>>
  entries?: readonly StreamEntry[]
  scopes?: readonly SpineScope[]
  items?: readonly StreamItem[]
  statements?: readonly StreamStatement[]
  /** Calendar events (`lib/stream/calendar.ts`). Left out while the person has the source off. */
  calendar?: readonly StreamCalendarEvent[]
}

/** Ingest events from BIM chat itself. Chat lines already carry them, so they are not read twice. */
export const BIM_CHAT_CHANNEL = "simulate"

/**
 * Item types built from the Stream (self-claims, `lib/self-image/`). Their creates and edits are not Stream rows,
 * or a claim could cite its own writing as evidence.
 */
export const DERIVED_ITEM_TYPES: ReadonlySet<string> = new Set(["claim"])

/** Statuses of ingest events that never reached the vault. */
const NOT_APPLIED = new Set(["ignored", "error"])

/** Generators whose blocks a sensor wrote, not a hand. Same set as the day spine's `observed` edges. */
const OBSERVED_GENERATORS = new Set(["sleep", "screentime", "phone-sync"])

function dayOf(value: Date | string | undefined | null): string | null {
  if (!value) return null
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return formatLocalDateKey(date)
}

function isoOf(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString()
}

/** ISO time of a minute on a local day. */
export function minuteIso(day: string, minute: number): string {
  const [y, m, d] = day.split("-").map(Number)
  return new Date(y!, m! - 1, d!, 0, Math.max(0, Math.min(1439, Math.round(minute)))).toISOString()
}

function oneLine(text: string, max = 280): string {
  const flat = text.replace(/\s+/g, " ").trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

export function chatRows(lines: readonly StreamChatLine[], day: string): StreamRow[] {
  const out: StreamRow[] = []
  for (const line of lines) {
    if (line.who !== "you" || line.waiting || !line.text.trim()) continue
    if (dayOf(line.at) !== day) continue
    out.push({ id: `chat:${line.id}`, address: `message:bim:${line.id}`, source: "chat", order: "said", day, at: isoOf(line.at), text: oneLine(line.text) })
  }
  return out
}

export function ingestRows(events: readonly StreamIngestEvent[], day: string): StreamRow[] {
  const out: StreamRow[] = []
  for (const event of events) {
    if (event.channel === BIM_CHAT_CHANNEL) continue
    if (event.status && NOT_APPLIED.has(event.status)) continue
    if (!event.raw.trim() || dayOf(event.at) !== day) continue
    out.push({
      id: `ingest:${event.id}`,
      address: `message:${event.id}`,
      source: "ingest",
      order: "said",
      day,
      at: isoOf(event.at),
      text: oneLine(event.raw),
      kind: event.kind ? `${event.channel} · ${event.kind}` : event.channel,
      itemIds: event.itemIds?.length ? [...event.itemIds] : undefined,
    })
  }
  return out
}

export function activityRows(ledger: Readonly<Record<string, readonly StreamActivityLine[]>>, day: string, skipItemIds: ReadonlySet<string> = new Set()): StreamRow[] {
  const out: StreamRow[] = []
  for (const [itemId, lines] of Object.entries(ledger)) {
    if (skipItemIds.has(itemId)) continue
    for (const line of lines) {
      if (dayOf(line.at) !== day || !line.summary.trim()) continue
      out.push({
        id: `activity:${line.id}`,
        address: `activity:${line.id}`,
        source: "activity",
        order: "recorded",
        day,
        at: isoOf(line.at),
        text: oneLine(line.summary),
        kind: line.create ? "created" : "edited",
        itemIds: [line.itemId],
        ...(line.order === "derived" || line.order === "inferred" ? { machine: true as const } : {}),
      })
    }
  }
  return out
}

/** A synced phone text: the title starts with → (sent) or ← (received); the pen is the person. */
const TEXT_ARROW = /^\s*([→←])\s*/

export function blockRows(entries: readonly StreamEntry[], scopes: readonly SpineScope[], day: string): StreamRow[] {
  const penName = new Map<string, string>()
  for (const scope of scopes) for (const pen of scope.pens) penName.set(`${scope.id}|${pen.id}`, pen.name)
  const out: StreamRow[] = []
  for (const entry of entries) {
    if (entry.date !== day) continue
    const name = penName.get(`${entry.scopeId}|${entry.penId}`) ?? entry.title ?? entry.penId
    const generator = entry.generatedBy?.kind
    const base = { address: `block:${entry.id}@${entry.date}`, day, at: minuteIso(day, entry.startMin) }
    const arrow = entry.generatedBy?.id.startsWith("messages:") && entry.title ? TEXT_ARROW.exec(entry.title) : null
    if (arrow) {
      // A text you sent is your words; one you got is seen, like a sensor row.
      const sent = arrow[1] === "→"
      out.push({ ...base, id: `text:${entry.id}`, source: "text", order: sent ? "said" : "observed", text: oneLine(entry.title!.slice(arrow[0].length)), kind: sent ? "sent" : "received", with: name })
      continue
    }
    if (entry.eventKind === "spend" && entry.spendAmount) {
      const on = entry.spendOn?.trim() || entry.title?.trim() || name
      out.push({ ...base, id: `spend:${entry.id}`, source: "spend", order: "recorded", text: oneLine(on), kind: "spend", with: on, cents: entry.spendAmount })
      continue
    }
    out.push({
      ...base,
      id: `block:${entry.id}`,
      source: "block",
      order: generator && OBSERVED_GENERATORS.has(generator) ? "observed" : "recorded",
      startMin: entry.startMin,
      endMin: entry.endMin,
      text: oneLine(entry.title && entry.title !== name ? `${name} · ${entry.title}` : name),
      kind: generator ?? entry.scopeId,
    })
  }
  return out
}

const parsedStatements = new WeakMap<StreamStatement, StatementLine[]>()

/** Lines of a statement, parsed once per statement object. */
export function statementLines(statement: StreamStatement): StatementLine[] {
  let lines = parsedStatements.get(statement)
  if (!lines) {
    try {
      lines = /\.csv$/i.test(statement.name) ? parseStatementCsv(statement.text) : parseStatementText(statement.text)
    } catch {
      lines = []
    }
    parsedStatements.set(statement, lines)
  }
  return lines
}

/** Money out on a bank statement, one row per line on `day`. Money in is not a purchase. */
export function statementRows(statements: readonly StreamStatement[], day: string): StreamRow[] {
  const out: StreamRow[] = []
  for (const statement of statements) {
    statementLines(statement).forEach((line, n) => {
      if (line.date !== day || line.kind !== "spend") return
      out.push({ id: `statement:${statement.id}:${n}`, address: `statement:${statement.id}:${n}`, source: "spend", order: "observed", day, at: minuteIso(day, 720), text: oneLine(line.name), kind: "statement", with: line.name, cents: line.cents })
    })
  }
  return out
}

/** Items made or done on `day` that the ledger does not already cover (older items, imports). */
export function itemRows(items: readonly StreamItem[], day: string, ledgerItemIds: ReadonlySet<string>): StreamRow[] {
  const out: StreamRow[] = []
  for (const item of items) {
    if (ledgerItemIds.has(item.id) || (item.type && DERIVED_ITEM_TYPES.has(item.type))) continue
    const title = oneLine(item.title || "Untitled")
    if (item.createdAt && dayOf(item.createdAt) === day) {
      out.push({ id: `item:${item.id}:created`, address: `item:${item.id}`, source: "item", order: "recorded", day, at: isoOf(item.createdAt), text: title, kind: "created", itemIds: [item.id] })
    }
    if (item.completed && item.completedDate && dayOf(item.completedDate) === day) {
      out.push({ id: `item:${item.id}:done`, address: `item:${item.id}`, source: "item", order: "recorded", day, at: isoOf(item.completedDate), text: title, kind: "done", itemIds: [item.id] })
    }
  }
  return out
}

/** Every source's rows for one local day, in time order. Ties keep source order: said, then sensed, then recorded. */
export function streamOf(day: string, vault: StreamVault): StreamRow[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return []
  const derived = new Set((vault.items ?? []).filter((i) => i.type && DERIVED_ITEM_TYPES.has(i.type)).map((i) => i.id))
  const activity = activityRows(vault.activity ?? {}, day, derived)
  const ledgerItemIds = new Set(activity.flatMap((row) => row.itemIds ?? []))
  const rows = [
    ...chatRows(vault.chat ?? [], day),
    ...ingestRows(vault.ingest ?? [], day),
    ...blockRows(vault.entries ?? [], vault.scopes ?? [], day),
    ...activity,
    ...itemRows(vault.items ?? [], day, ledgerItemIds),
    ...statementRows(vault.statements ?? [], day),
    ...calendarRows(vault.calendar ?? [], day),
  ]
  return rows.sort(byTime)
}

const RANK: Record<StreamSource, number> = { chat: 0, ingest: 1, text: 2, block: 3, spend: 4, activity: 5, item: 6, calendar: 7 }
const byTime = (a: StreamRow, b: StreamRow) => (a.at < b.at ? -1 : a.at > b.at ? 1 : RANK[a.source] - RANK[b.source])

/** Rows per source, for a coverage line ("12 said, 40 blocks, 3 edits"). */
export function streamCounts(rows: readonly StreamRow[]): Record<StreamSource, number> {
  const counts: Record<StreamSource, number> = { chat: 0, ingest: 0, text: 0, activity: 0, block: 0, spend: 0, item: 0, calendar: 0 }
  for (const row of rows) counts[row.source] += 1
  return counts
}

// ── Many days ───────────────────────────────────────────────────────────

/** Local days from `from` to `to`, inclusive. */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = []
  const [y, m, d] = from.split("-").map(Number)
  const cur = new Date(y!, m! - 1, d!, 12)
  for (let i = 0; i < 3660; i++) {
    const key = formatLocalDateKey(cur)
    if (key > to) break
    out.push(key)
    cur.setDate(cur.getDate() + 1)
  }
  return out
}

/**
 * The Stream for every day from `from` to `to`, by day. The vault is sorted into days once, so a 60-day read costs
 * one pass over each store, not sixty. Each day's rows are exactly what `streamOf(day)` gives.
 */
export function streamRange(from: string, to: string, vault: StreamVault): Map<string, StreamRow[]> {
  const days = daysBetween(from, to)
  const want = new Set(days)
  interface Bucket {
    chat: StreamChatLine[]
    ingest: StreamIngestEvent[]
    entries: StreamEntry[]
    items: StreamItem[]
    activity: Record<string, StreamActivityLine[]>
    calendar: StreamCalendarEvent[]
  }
  const buckets = new Map<string, Bucket>()
  const bucket = (day: string | null): Bucket | null => {
    if (!day || !want.has(day)) return null
    let b = buckets.get(day)
    if (!b) buckets.set(day, (b = { chat: [], ingest: [], entries: [], items: [], activity: {}, calendar: [] }))
    return b
  }
  for (const line of vault.chat ?? []) bucket(dayOf(line.at))?.chat.push(line)
  for (const event of vault.ingest ?? []) bucket(dayOf(event.at))?.ingest.push(event)
  for (const entry of vault.entries ?? []) bucket(entry.date)?.entries.push(entry)
  for (const event of vault.calendar ?? []) if (readsAsCalendarRow(event)) for (const day of calendarDays(event)) bucket(day)?.calendar.push(event)
  for (const [itemId, lines] of Object.entries(vault.activity ?? {})) {
    for (const line of lines) {
      const b = bucket(dayOf(line.at))
      if (b) (b.activity[itemId] ??= []).push(line)
    }
  }
  // Derived items stay in every bucket that sees them, so `streamOf` can still leave their ledger lines out.
  const derived = (vault.items ?? []).filter((i) => i.type && DERIVED_ITEM_TYPES.has(i.type))
  for (const item of vault.items ?? []) {
    if (item.type && DERIVED_ITEM_TYPES.has(item.type)) continue
    const made = item.createdAt ? dayOf(item.createdAt) : null
    const done = item.completed && item.completedDate ? dayOf(item.completedDate) : null
    bucket(made)?.items.push(item)
    if (done && done !== made) bucket(done)?.items.push(item)
  }
  // Statements are parsed once, then sorted into days with the rest.
  const statementsByDay = new Map<string, StreamRow[]>()
  for (const statement of vault.statements ?? []) {
    for (const line of new Set(statementLines(statement).map((l) => l.date))) {
      if (!want.has(line)) continue
      const rows = statementRows([statement], line)
      statementsByDay.set(line, [...(statementsByDay.get(line) ?? []), ...rows])
    }
  }
  const out = new Map<string, StreamRow[]>()
  for (const day of days) {
    const b = buckets.get(day)
    const statements = statementsByDay.get(day) ?? []
    out.set(day, b || statements.length ? [...(b ? streamOf(day, { ...b, items: [...b.items, ...derived], scopes: vault.scopes }) : []), ...statements].sort(byTime) : [])
  }
  return out
}

// ── Source heartbeat ────────────────────────────────────────────────────

/**
 * One source on one day (`docs/BRAIN_MODEL_PLAN.md` §4, law 12). `off`: no rows at all. `quiet`: under a quarter of
 * its usual. `on`: otherwise. A reader may say "did not" only for a day its source was `on`.
 * `usual` is the median row count over that source's days with any rows in the window.
 */
export interface SourceBeat {
  source: StreamSource
  day: string
  rows: number
  usual: number
  state: "on" | "quiet" | "off"
}

const SOURCES: StreamSource[] = ["chat", "ingest", "text", "block", "spend", "activity", "item", "calendar"]

function median(values: number[]): number {
  if (!values.length) return 0
  const s = [...values].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}

export function heartbeat(byDay: ReadonlyMap<string, readonly StreamRow[]>): SourceBeat[] {
  const counts = new Map<string, Record<StreamSource, number>>()
  for (const [day, rows] of byDay) counts.set(day, streamCounts(rows))
  const out: SourceBeat[] = []
  for (const source of SOURCES) {
    const usual = median([...counts.values()].map((c) => c[source]).filter((n) => n > 0))
    for (const [day, c] of counts) {
      const rows = c[source]
      out.push({ source, day, rows, usual, state: rows === 0 ? "off" : usual > 0 && rows < usual / 4 ? "quiet" : "on" })
    }
  }
  return out
}

/** Was `source` live on `day`? Absence on a day that is not live is no evidence (law 12). */
export function sourceLive(beats: readonly SourceBeat[], source: StreamSource, day: string): boolean {
  return beats.some((b) => b.source === source && b.day === day && b.state === "on")
}
