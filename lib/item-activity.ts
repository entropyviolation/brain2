/**
 * lib/item-activity.ts — Append-only per-item activity ledger
 *
 * `lib/action-history.ts` is last-write undo (in-memory snapshots). This module
 * is the durable "what changed, when" log for a single item — plan-vs-reality
 * at the item, and the History tab on item detail. Entries are never rewritten.
 *
 * Storage: localStorage `brain2-item-activity`. A full Settings backup carries
 * this key in `extras` and writes it back on restore. Each item keeps its last
 * 200 lines and the whole ledger stays under `MAX_ACTIVITY_LEDGER_CHARS`,
 * oldest lines dropped first. A full origin never throws out of a write, and
 * other keys' quota retries shrink the ledger (`registerQuotaRelief`). There is no persist
 * version: `source`, `order`, and `dedupeKey` are optional, and lines written
 * before them still load.
 *
 * `addTask` appends one created line (`recordItemCreate`). `updateTask` appends
 * one line per changed field (`recordItemWrite`). A no-op save writes nothing.
 * A rule `setAttribute` on a field this save just wrote does not change the item;
 * the rule's value is one suggestion line (`recordRuledHistory`).
 * Each new line carries an attribution object (`lib/item-write-source.ts`).
 * The History line ends with `source …`. A create reads `created {time} — source …`.
 * A later edit keeps `{time} — {event} — {detail}` and adds the same clause.
 * Working-on-now sittings are lines too, recorded when the time log is written
 * (or, under a minute, when the pen clock stops), with surface `working-on-now`.
 * Reading the ledger does not append. `modifiedAt`, `estimateLog`, `listAddedAt`,
 * and `listRuleAddedIds` are stamps beside the field they follow, so they do
 * not get a second line. `order` stays on the row and is not printed.
 */

import { itemTitle } from "@/lib/item-utils"
import {
  formatItemWriteClause,
  itemWriteActor,
  resolveItemWriteAttribution,
  type ItemWriteAttribution,
} from "@/lib/item-write-source"
import { backfillLedgerOnce, queueLedgerRows } from "@/lib/ledger-sync"
import { recordReversals } from "@/lib/bim-scorecard/reversals"
import { reversalsFor, type ReversalRow } from "@/lib/graph-integrity/reversal"
import { serializeSnapshot } from "@/lib/unsaved-changes"
import { persistKey, readAliasedLocal, registerQuotaRelief, removeAliasedLocal, writeAliasedLocal } from "@/lib/storage-keys"
import type { ItemLink, ItemNoteEntry, ItemResource, List, Subtask, Task, TimeLogEntry, TodoPeriodMark } from "@/lib/types"

export const ITEM_ACTIVITY_STORAGE_KEY = persistKey("item-activity")
export const MAX_ACTIVITY_PER_ITEM = 200

/**
 * G7: a person correction of a machine write (not an undo of the whole run, which traces forward itself) sends
 * what was built on that write back to recheck. The import is deferred so the ledger module does not load the
 * write door while it is still starting. `flushCorrectedRecheck` lets a test wait for it.
 */
let correctedTail: Promise<void> = Promise.resolve()

export function flushCorrectedRecheck(): Promise<void> {
  return correctedTail
}

export function noteCorrectedMachineWrites(rows: readonly ReversalRow[], by?: ItemWriteAttribution): void {
  if (!rows.length || by?.surface === "undo-run") return
  const batch = rows
  correctedTail = correctedTail
    .then(() => import("@/lib/graph-integrity/recheck-corrected").then((m) => void m.recheckCorrectedWrites(batch)))
    .catch(() => undefined)
}

/**
 * The pen clock's block note starts with this. Duplicated here so this module
 * does not import `task-clock-log.ts` (that file imports the task store, and
 * the store imports this ledger).
 */
const WORKING_ON_NOW_NOTE_PREFIX = "added from Working On Now"

export interface ItemActivityChange {
  field: string
  label: string
  /** Previous value. */
  from: string
  /** Next value. */
  to: string
  /** Console detail. The History tab shows `from → to` when this is absent. */
  detail?: string
  /**
   * G3 (`docs/GRAPH_INTEGRITY_PLAN.md`): the ids a structural change put on (list ids, link target ids, the type id).
   * `from` and `to` are names for the History tab; these keep the ids. Older rows leave them off.
   */
  added?: string[]
  /** The ids a structural change took off. */
  removed?: string[]
}

/** G3: an item's structure when it was made (lists, link targets, type), so probation knows who placed them. */
export interface ItemActivityStructure {
  lists?: string[]
  links?: string[]
  type?: string
}

/** Abstraction order on a ledger line. Leaving it off is valid. */
export type ItemActivityOrder = "observed" | "recorded" | "derived" | "inferred"

export interface ItemActivityEntry {
  id: string
  itemId: string
  at: string
  summary: string
  changes: ItemActivityChange[]
  /**
   * Who wrote this row. New creates and edits store this. Older lines leave it off.
   */
  attribution?: ItemWriteAttribution
  /**
   * Legacy free-string source. Older lines may still have it. New rows use
   * `attribution` and leave this off.
   */
  source?: string
  /** Absent on older lines and on writes that do not name an order. Not printed. */
  order?: ItemActivityOrder
  /**
   * Law 2 of `docs/BRAIN_MODEL_PLAN.md`: the Stream addresses, claims, and rule a reader-made write stands on.
   * Set by readers (`commitItemEdit(…, derivedFrom)`); hand edits leave it off.
   */
  derivedFrom?: string[]
  /** The created line. One row for the create, not a field-by-field dump. */
  create?: boolean
  /** On a created line: the caller's lists, link targets and type (G3). Rule lines that follow record their own. */
  structure?: ItemActivityStructure
  /** Set on a sitting line so the same stop cannot be recorded twice. */
  dedupeKey?: string
}

export interface ItemActivityLookup {
  tasks?: Task[]
  lists?: Pick<List, "id" | "name">[]
}

export interface ItemActivityMeta {
  /** Who wrote this edit. The store fills unknown when this and the frame are both absent. */
  attribution?: ItemWriteAttribution
  /** Legacy free string. Still loaded. New writes use `attribution`. */
  source?: string
  order?: ItemActivityOrder
  /** What a reader-made write stands on (law 2). */
  derivedFrom?: string[]
}

const FIELD_LABELS: Record<string, string> = {
  title: "Title",
  description: "Description",
  notes: "Notes",
  body: "Body",
  completed: "Completed",
  status: "Status",
  stage: "Stage",
  estimatedDuration: "Estimate",
  actualDuration: "Actual duration",
  minimumChunkSize: "Minimum chunk",
  scheduledDate: "Scheduled date",
  scheduledTime: "Scheduled time",
  scheduledWeek: "Scheduled week",
  scheduledMonth: "Scheduled month",
  scheduledYear: "Scheduled year",
  deadline: "Deadline",
  completedDate: "Completed date",
  startedAt: "Started",
  missedAt: "Missed",
  dependencies: "Depends on",
  lists: "Lists",
  tags: "Tags",
  links: "Links",
  context: "Context",
  why: "Why",
  importance: "Importance",
  urgency: "Urgency",
  cognitiveLoad: "Cognitive load",
  entropy: "Entropy",
  rewardValue: "Reward",
  pointsOverride: "On done points",
  todoMarks: "Required / prioritized",
  scheduleable: "Send to Scheduler",
  autoPush: "Auto-push",
  reminder: "Reminder",
  penLinks: "Pens",
  personProfile: "Profile",
  missReason: "Miss reason",
  missRegretLog: "Regret log",
  hiddenFromTodo: "Hidden from To do",
  definitionOfDone: "Definition of done",
  taskDescription: "Task description",
  icon: "Icon",
  type: "Type",
}

const MINUTE_FIELDS = new Set(["estimatedDuration", "actualDuration", "minimumChunkSize"])
const DATE_FIELDS = new Set([
  "scheduledDate",
  "deadline",
  "completedDate",
  "startedAt",
  "missedAt",
  "attachedDate",
  "createdAt",
])
const SKIP_FIELDS = new Set([
  "id",
  "modifiedAt",
  "estimateLog",
  "listAddedAt",
  "listRuleAddedIds",
  "title",
  "description",
])

/** Human label for a History / activity field key. */
export function activityFieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? humanize(field)
}

interface DraftLine {
  summary: string
  changes: ItemActivityChange[]
  dedupeKey?: string
  sitting?: boolean
}

const empty = (): Record<string, ItemActivityEntry[]> => ({})

function readAll(): Record<string, ItemActivityEntry[]> {
  if (typeof localStorage === "undefined") return empty()
  try {
    const raw = readAliasedLocal(ITEM_ACTIVITY_STORAGE_KEY)
    if (!raw) return empty()
    const parsed = JSON.parse(raw) as Record<string, ItemActivityEntry[]>
    if (!parsed || typeof parsed !== "object") return empty()
    return parsed
  } catch {
    return empty()
  }
}

/**
 * Whole-ledger budget in JSON characters. WebKit stores two bytes per
 * character and gives the origin about 5 MB, so 1M chars leaves room for
 * every other key. Past this, the oldest lines across all items go first.
 */
export const MAX_ACTIVITY_LEDGER_CHARS = 1_000_000

/**
 * Drop the oldest lines (any item) until the JSON fits `budget`. The person's own edits go before machine writes
 * (G2): the vault keeps every row anyway, and later checks read machine rows from this cache. Mutates and returns `all`.
 */
export function trimActivityLedger(
  all: Record<string, ItemActivityEntry[]>,
  budget = MAX_ACTIVITY_LEDGER_CHARS,
): Record<string, ItemActivityEntry[]> {
  let size = JSON.stringify(all).length
  if (size <= budget) return all
  const rows: { itemId: string; entry: ItemActivityEntry; at: number }[] = []
  for (const [itemId, list] of Object.entries(all)) {
    if (!Array.isArray(list)) continue
    for (const entry of list) rows.push({ itemId, entry, at: Date.parse(entry?.at ?? "") || 0 })
  }
  const machine = (e: ItemActivityEntry) => (e?.attribution ? itemWriteActor(e.attribution) === "machine" : false)
  rows.sort((a, b) => Number(machine(a.entry)) - Number(machine(b.entry)) || a.at - b.at)
  const drop = new Set<ItemActivityEntry>()
  for (const row of rows) {
    if (size <= budget) break
    drop.add(row.entry)
    size -= JSON.stringify(row.entry).length + 1
  }
  for (const [itemId, list] of Object.entries(all)) {
    if (!Array.isArray(list)) continue
    const kept = list.filter((entry) => !drop.has(entry))
    if (kept.length > 0) all[itemId] = kept
    else delete all[itemId]
  }
  return all
}

/**
 * Quota relief for every other key: halve the ledger in place. Writes the raw
 * key directly, never through `writeAliasedLocal` (which is mid-retry).
 */
function relieveLedger(): void {
  const raw = localStorage.getItem(ITEM_ACTIVITY_STORAGE_KEY)
  if (!raw || raw.length <= MAX_ACTIVITY_LEDGER_CHARS / 4) return
  const trimmed = JSON.stringify(trimActivityLedger(readAll(), MAX_ACTIVITY_LEDGER_CHARS / 2))
  try {
    localStorage.setItem(ITEM_ACTIVITY_STORAGE_KEY, trimmed)
  } catch {
    localStorage.removeItem(ITEM_ACTIVITY_STORAGE_KEY)
    localStorage.setItem(ITEM_ACTIVITY_STORAGE_KEY, trimmed)
  }
}
registerQuotaRelief(relieveLedger)

/**
 * The ledger is history, not a source of truth. A full origin must never throw
 * out of a task save: that took the iPhone app down at launch when this key
 * reached 5 MB. On a quota error, halve the budget once and retry, then give up.
 */
function writeAll(all: Record<string, ItemActivityEntry[]>): void {
  if (typeof localStorage === "undefined") return
  trimActivityLedger(all)
  try {
    writeAliasedLocal(ITEM_ACTIVITY_STORAGE_KEY, JSON.stringify(all))
    return
  } catch {
    /* fall through: retry smaller */
  }
  try {
    writeAliasedLocal(ITEM_ACTIVITY_STORAGE_KEY, JSON.stringify(trimActivityLedger(all, MAX_ACTIVITY_LEDGER_CHARS / 2)))
  } catch (error) {
    console.warn("[item-activity] ledger not saved; storage is full", error)
  }
}

function humanize(field: string): string {
  if (FIELD_LABELS[field]) return FIELD_LABELS[field]
  const spaced = field.replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2")
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

function clip(value: string, max = 180): string {
  const text = value.replace(/\s+/g, " ").trim()
  if (text.length <= max) return text
  return `${text.slice(0, max - 1)}…`
}

function q(name: string): string {
  return `“${name.trim()}”`
}

function isPlain(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date)
}

function emptyAsNull(value: unknown): unknown {
  if (value === undefined || value === null || value === "") return null
  if (Array.isArray(value) && value.length === 0) return null
  if (isPlain(value) && Object.keys(value).length === 0) return null
  return value
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  return serializeSnapshot(emptyAsNull(a)) === serializeSnapshot(emptyAsNull(b))
}

function formatValue(value: unknown): string {
  if (value === undefined || value === null || value === "") return "(empty)"
  if (typeof value === "boolean") return value ? "yes" : "no"
  if (typeof value === "number" && Number.isFinite(value)) return String(value)
  if (typeof value === "string") return clip(value)
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "(empty)" : value.toLocaleDateString()
  try {
    return clip(JSON.stringify(value))
  } catch {
    return clip(String(value))
  }
}

function formatMinutes(value: unknown): string {
  if (value === undefined || value === null || value === "") return "(empty)"
  const n = typeof value === "number" ? value : Number(value)
  if (!Number.isFinite(n)) return formatValue(value)
  return `${Math.max(0, Math.round(n))}m`
}

function formatDateish(value: unknown): string {
  if (value === undefined || value === null || value === "") return "(empty)"
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "(empty)" : value.toLocaleDateString()
  if (typeof value === "string" || typeof value === "number") {
    const date = new Date(value)
    if (!Number.isNaN(date.getTime())) return date.toLocaleDateString()
  }
  return formatValue(value)
}

function titleFor(id: string, lookup?: ItemActivityLookup): string {
  const task = lookup?.tasks?.find((t) => t.id === id)
  return task ? itemTitle(task) || id : id
}

function listName(id: string, lookup?: ItemActivityLookup): string {
  return lookup?.lists?.find((l) => l.id === id)?.name ?? id
}

function formatTodoMarks(value: unknown): string {
  if (!Array.isArray(value) || value.length === 0) return "(none)"
  return (value as TodoPeriodMark[])
    .map((mark) => {
      const flags = [mark.required ? "required" : null, mark.prioritized ? "prioritized" : null]
        .filter(Boolean)
        .join(" + ")
      return `${mark.period} ${mark.periodKey}${flags ? ` (${flags})` : ""}`
    })
    .join("; ")
}

function joinIds(value: unknown, nameOf: (id: string) => string): string {
  const ids = Array.isArray(value) ? (value as string[]) : []
  if (!ids.length) return "(none)"
  return ids.map((id) => nameOf(id)).join(", ")
}

function line(field: string, label: string, from: string, to: string, detail?: string, dedupeKey?: string): DraftLine | null {
  if (from === to) return null
  const shown = detail ?? `${from} → ${to}`
  return {
    summary: `${label} — ${shown}`,
    dedupeKey,
    changes: [{ field, label, from, to, detail: shown }],
  }
}

/** G3: stamp the ids a structural line added and removed onto its one change. */
function ids(draft: DraftLine | null, added: readonly string[], removed: readonly string[]): DraftLine | null {
  const change = draft?.changes[0]
  if (!change) return draft
  if (added.length) change.added = [...added]
  if (removed.length) change.removed = [...removed]
  return draft
}

function push(lines: DraftLine[], draft: DraftLine | null): void {
  if (draft) lines.push(draft)
}

function flattenSteps(steps: readonly Subtask[] | undefined): Map<string, Subtask> {
  const map = new Map<string, Subtask>()
  const walk = (list: readonly Subtask[] | undefined) => {
    for (const step of list ?? []) {
      if (step?.id) map.set(step.id, step)
      if (step?.subtasks?.length) walk(step.subtasks)
    }
  }
  walk(steps)
  return map
}

function stepDone(step: Subtask): boolean {
  return !!step.completed
}

function diffSteps(before: Task, after: Task, lines: DraftLine[]): void {
  if (sameValue(before.subtasks, after.subtasks)) return
  const prev = flattenSteps(before.subtasks)
  const next = flattenSteps(after.subtasks)
  for (const [id, step] of next) {
    if (prev.has(id)) continue
    const name = step.description?.trim() || id
    push(lines, line("subtasks", "Substep added", "(none)", name, q(name)))
    if (stepDone(step)) push(lines, line("subtasks", "Substep completed", "no", "yes", q(name)))
  }
  for (const [id, step] of prev) {
    if (next.has(id)) continue
    const name = step.description?.trim() || id
    push(lines, line("subtasks", "Substep deleted", name, "(none)", q(name)))
  }
  for (const [id, step] of next) {
    const old = prev.get(id)
    if (!old) continue
    const oldName = old.description?.trim() || id
    const name = step.description?.trim() || id
    if (oldName !== name) push(lines, line("subtasks", "Substep renamed", oldName, name, `${q(oldName)} → ${q(name)}`))
    if (stepDone(old) !== stepDone(step)) {
      push(
        lines,
        stepDone(step)
          ? line("subtasks", "Substep completed", "no", "yes", q(name))
          : line("subtasks", "Substep reopened", "yes", "no", q(name)),
      )
    }
    const skip = new Set(["id", "subtasks", "estimateLog", "description", "completed", "completedAt"])
    if (stepDone(old) !== stepDone(step)) skip.add("completedAt")
    const beforeRec = old as unknown as Record<string, unknown>
    const afterRec = step as unknown as Record<string, unknown>
    const keys = new Set([...Object.keys(beforeRec), ...Object.keys(afterRec)])
    for (const key of [...keys].sort()) {
      if (skip.has(key) || sameValue(beforeRec[key], afterRec[key])) continue
      const from = key === "estimatedDuration" || key === "actualDuration" ? formatMinutes(beforeRec[key]) : formatValue(beforeRec[key])
      const to = key === "estimatedDuration" || key === "actualDuration" ? formatMinutes(afterRec[key]) : formatValue(afterRec[key])
      const label = key === "estimatedDuration" ? "Estimate" : `Substep ${humanize(key).toLowerCase()}`
      push(lines, line("subtasks", label, from, to, `${q(name)} ${from} → ${to}`))
    }
  }
}

function isClockSittingLog(entry: TimeLogEntry): boolean {
  if (entry.id.startsWith("op-work-log-")) return true
  return (entry.notes ?? "").includes(WORKING_ON_NOW_NOTE_PREFIX)
}

function formatLogWhen(entry: Pick<TimeLogEntry, "date" | "startTime">): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(entry.date ?? "")
  if (!match) return entry.date || "(empty)"
  const [, year, month, day] = match
  const [hh, mm] = (entry.startTime ?? "00:00").split(":").map(Number)
  const date = new Date(Number(year), Number(month) - 1, Number(day), hh || 0, mm || 0, 0, 0)
  return formatActivityWhen(date.toISOString())
}

function stepLabel(task: Task, stepId: string): string {
  return flattenSteps(task.subtasks).get(stepId)?.description?.trim() || stepId
}

export function workedOnHistoryLine(duration: string, when: string): string {
  return `Worked on — ${duration} — ${when}`
}

export function workedOnSubstepHistoryLine(name: string, duration: string, when: string): string {
  return `Worked on substep — ${name} — ${duration} — ${when}`
}

export function formatSittingDuration(activeMs: number): string {
  const minutes = Math.round(activeMs / 60_000)
  if (minutes >= 1) return `${minutes}m`
  const seconds = Math.max(1, Math.round(activeMs / 1000))
  return `${seconds}s`
}

function sittingLine(summary: string, dedupeKey: string, label: string, to: string): DraftLine {
  return {
    summary,
    dedupeKey,
    sitting: true,
    changes: [{ field: "timeLogs", label, from: "(none)", to, detail: summary }],
  }
}

function diffTimeLogs(before: Task, after: Task, lines: DraftLine[]): void {
  if (sameValue(before.timeLogs, after.timeLogs)) return
  const prev = new Map((before.timeLogs ?? []).map((entry) => [entry.id, entry]))
  const next = new Map((after.timeLogs ?? []).map((entry) => [entry.id, entry]))
  for (const [id, entry] of next) {
    const old = prev.get(id)
    if (!old) {
      const duration = formatMinutes(entry.durationMinutes)
      const when = formatLogWhen(entry)
      if (isClockSittingLog(entry)) {
        lines.push(sittingLine(workedOnHistoryLine(duration, when), `timelog:${id}`, "Worked on", duration))
        if (entry.stepId) {
          const name = stepLabel(after, entry.stepId)
          lines.push(
            sittingLine(workedOnSubstepHistoryLine(name, duration, when), `timelog:${id}:step`, "Worked on substep", name),
          )
        }
      } else {
        push(lines, line("timeLogs", "Time log", "(none)", duration, `${duration} — ${when}`))
      }
      continue
    }
    if (sameValue(old, entry)) continue
    push(
      lines,
      line(
        "timeLogs",
        "Time log",
        `${formatMinutes(old.durationMinutes)} — ${formatLogWhen(old)}`,
        `${formatMinutes(entry.durationMinutes)} — ${formatLogWhen(entry)}`,
      ),
    )
  }
  for (const [id, entry] of prev) {
    if (next.has(id)) continue
    const duration = formatMinutes(entry.durationMinutes)
    push(lines, line("timeLogs", "Time log removed", duration, "(none)", `${duration} — ${formatLogWhen(entry)}`))
  }
}

function diffLinks(before: Task, after: Task, lookup: ItemActivityLookup | undefined, lines: DraftLine[]): void {
  if (sameValue(before.links, after.links)) return
  const text = (link: ItemLink) => `${link.relation} ${titleFor(link.targetId, lookup)}`
  const prev = new Map((before.links ?? []).map((link) => [link.id, link]))
  const next = new Map((after.links ?? []).map((link) => [link.id, link]))
  for (const [id, link] of next) {
    const old = prev.get(id)
    if (!old) {
      push(lines, ids(line("links", "Link added", "(none)", text(link), text(link)), [link.targetId], []))
      continue
    }
    if (sameValue(old, link)) continue
    push(lines, ids(line("links", "Link", text(old), text(link)), [link.targetId], old.targetId !== link.targetId ? [old.targetId] : []))
  }
  for (const [id, link] of prev) {
    if (next.has(id)) continue
    push(lines, ids(line("links", "Link removed", text(link), "(none)", text(link)), [], [link.targetId]))
  }
}

function diffNotes(before: Task, after: Task, lines: DraftLine[]): void {
  if (sameValue(before.noteLog, after.noteLog)) return
  const prev = new Map((before.noteLog ?? []).map((entry) => [entry.id, entry]))
  const next = new Map((after.noteLog ?? []).map((entry) => [entry.id, entry]))
  const blurb = (entry: ItemNoteEntry) => clip(entry.text || "(empty)", 80)
  for (const [id, entry] of next) {
    const old = prev.get(id)
    if (!old) {
      push(lines, line("noteLog", "Note added", "(none)", blurb(entry), `${entry.date} ${blurb(entry)}`.trim()))
      continue
    }
    if (sameValue(old, entry)) continue
    push(lines, line("noteLog", "Note", blurb(old), blurb(entry)))
  }
  for (const [id, entry] of prev) {
    if (next.has(id)) continue
    push(lines, line("noteLog", "Note removed", blurb(entry), "(none)", blurb(entry)))
  }
}

function diffResources(before: Task, after: Task, lines: DraftLine[]): void {
  if (sameValue(before.resources, after.resources)) return
  const prev = new Map((before.resources ?? []).map((entry) => [entry.id, entry]))
  const next = new Map((after.resources ?? []).map((entry) => [entry.id, entry]))
  const name = (entry: ItemResource) => entry.name?.trim() || entry.id
  for (const [id, entry] of next) {
    const old = prev.get(id)
    if (!old) {
      push(lines, line("resources", "Resource added", "(none)", name(entry), q(name(entry))))
      continue
    }
    if (sameValue(old, entry)) continue
    if ((old.caption ?? "") !== (entry.caption ?? "") || (old.useNote ?? "") !== (entry.useNote ?? "")) {
      push(
        lines,
        line(
          "resources",
          "Resource",
          old.useNote || old.caption || "(empty)",
          entry.useNote || entry.caption || "(empty)",
          `${q(name(entry))} ${old.useNote || old.caption || "(empty)"} → ${entry.useNote || entry.caption || "(empty)"}`,
        ),
      )
      continue
    }
    if (name(old) !== name(entry)) {
      push(lines, line("resources", "Resource renamed", name(old), name(entry), `${q(name(old))} → ${q(name(entry))}`))
      continue
    }
    push(lines, line("resources", "Resource", "(previous)", name(entry), `${q(name(entry))} updated`))
  }
  for (const [id, entry] of prev) {
    if (next.has(id)) continue
    push(lines, line("resources", "Resource removed", name(entry), "(none)", q(name(entry))))
  }
}

function diffBag(
  field: string,
  before: unknown,
  after: unknown,
  lines: DraftLine[],
  labelOf: (key: string) => string,
  fieldOf: (key: string) => string,
): void {
  if (!isPlain(before) || !isPlain(after)) {
    if (!sameValue(before, after)) push(lines, line(field, humanize(field), formatValue(before), formatValue(after)))
    return
  }
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  for (const key of [...keys].sort()) {
    if (sameValue(before[key], after[key])) continue
    push(lines, line(fieldOf(key), labelOf(key), formatValue(before[key]), formatValue(after[key])))
  }
}

function collectHistoryLines(before: Task, after: Task, lookup?: ItemActivityLookup): DraftLine[] {
  const lines: DraftLine[] = []
  const beforeName = itemTitle(before)
  const afterName = itemTitle(after)
  if (beforeName !== afterName) push(lines, line("title", "Title", beforeName || "(empty)", afterName || "(empty)"))

  diffSteps(before, after, lines)
  diffTimeLogs(before, after, lines)
  diffLinks(before, after, lookup, lines)
  diffNotes(before, after, lines)
  diffResources(before, after, lines)

  if (!sameValue(before.tags, after.tags)) {
    push(lines, line("tags", "Tags", joinIds(before.tags, (id) => id), joinIds(after.tags, (id) => id)))
  }
  if (!sameValue(before.lists, after.lists)) {
    const was = new Set(before.lists ?? [])
    const now = new Set(after.lists ?? [])
    push(
      lines,
      ids(
        line("lists", "Lists", joinIds(before.lists, (id) => listName(id, lookup)), joinIds(after.lists, (id) => listName(id, lookup))),
        [...now].filter((id) => !was.has(id)),
        [...was].filter((id) => !now.has(id)),
      ),
    )
  }
  if (!sameValue(before.dependencies, after.dependencies)) {
    push(
      lines,
      line(
        "dependencies",
        "Depends on",
        joinIds(before.dependencies, (id) => titleFor(id, lookup)),
        joinIds(after.dependencies, (id) => titleFor(id, lookup)),
      ),
    )
  }
  if (!sameValue(before.todoMarks, after.todoMarks)) {
    push(lines, line("todoMarks", "Required / prioritized", formatTodoMarks(before.todoMarks), formatTodoMarks(after.todoMarks)))
  }

  const labels = { ...before.attributeLabels, ...after.attributeLabels }
  if (!sameValue(before.attributes, after.attributes)) {
    diffBag(
      "attributes",
      before.attributes,
      after.attributes,
      lines,
      (key) => labels?.[key] || key,
      (key) => key,
    )
  }

  const beforeRec = before as unknown as Record<string, unknown>
  const afterRec = after as unknown as Record<string, unknown>
  const keys = new Set([...Object.keys(beforeRec), ...Object.keys(afterRec)])
  for (const key of [...keys].sort()) {
    if (SKIP_FIELDS.has(key)) continue
    if (
      key === "subtasks" ||
      key === "timeLogs" ||
      key === "links" ||
      key === "noteLog" ||
      key === "resources" ||
      key === "tags" ||
      key === "lists" ||
      key === "dependencies" ||
      key === "todoMarks" ||
      key === "attributes"
    ) {
      continue
    }
    if (sameValue(beforeRec[key], afterRec[key])) continue
    if (isPlain(beforeRec[key]) || isPlain(afterRec[key])) {
      diffBag(key, beforeRec[key], afterRec[key], lines, (child) => humanize(child), (child) => `${key}.${child}`)
      continue
    }
    if (MINUTE_FIELDS.has(key)) {
      push(lines, line(key, activityFieldLabel(key), formatMinutes(beforeRec[key]), formatMinutes(afterRec[key])))
      continue
    }
    if (DATE_FIELDS.has(key)) {
      push(lines, line(key, activityFieldLabel(key), formatDateish(beforeRec[key]), formatDateish(afterRec[key])))
      continue
    }
    const drafted = line(key, activityFieldLabel(key), formatValue(beforeRec[key]), formatValue(afterRec[key]))
    if (key === "type") {
      const typeId = (v: unknown) => (typeof v === "string" && v.trim() ? [v] : [])
      push(lines, ids(drafted, typeId(afterRec[key]), typeId(beforeRec[key])))
      continue
    }
    push(lines, drafted)
  }
  return lines
}

function newEntryId(): string {
  return `act-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** Every item's lines (weekly graph review reads link edits from it). */
export function allItemActivity(): Record<string, ItemActivityEntry[]> {
  return readAll()
}

/** Newest-first ledger for one item. Equal timestamps keep the later write first. */
export function listItemActivity(itemId: string): ItemActivityEntry[] {
  if (!itemId) return []
  const rows = readAll()[itemId] ?? []
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      if (a.row.at !== b.row.at) return a.row.at < b.row.at ? 1 : -1
      return b.index - a.index
    })
    .map((item) => item.row)
}

/** Append one entry. Caps per-item length by dropping the oldest. A repeated `dedupeKey` is ignored. */
export function appendItemActivity(entry: Omit<ItemActivityEntry, "id"> & { id?: string }): ItemActivityEntry {
  const all = readAll()
  const existing = all[entry.itemId] ?? []
  if (entry.dedupeKey) {
    const prior = existing.find((row) => row.dedupeKey === entry.dedupeKey)
    if (prior) return prior
  }
  const next: ItemActivityEntry = {
    id: entry.id ?? newEntryId(),
    itemId: entry.itemId,
    at: entry.at,
    summary: entry.summary,
    changes: entry.changes,
  }
  // G1: the attribution's `from` lands as the row's `derivedFrom`, so one field holds what a write stands on.
  const { from, ...attribution } = entry.attribution ?? ({} as ItemWriteAttribution)
  if (entry.attribution !== undefined) next.attribution = attribution as ItemWriteAttribution
  if (entry.source !== undefined) next.source = entry.source
  if (entry.order !== undefined) next.order = entry.order
  const derivedFrom = entry.derivedFrom?.length ? entry.derivedFrom : from
  if (derivedFrom?.length) next.derivedFrom = [...derivedFrom]
  if (entry.create) next.create = true
  if (entry.structure) next.structure = entry.structure
  if (entry.dedupeKey !== undefined) next.dedupeKey = entry.dedupeKey
  // G4: a person row that takes off a list, link or type a machine placed inside the window is that writer's No.
  const reverted = reversalsFor(existing, next)
  const rows = [...existing, next]
  all[entry.itemId] = rows.length > MAX_ACTIVITY_PER_ITEM ? rows.slice(rows.length - MAX_ACTIVITY_PER_ITEM) : rows
  // G2: this cache is capped; the vault keeps every row (`lib/ledger-sync.ts`). Rows from before G2 go once.
  backfillLedgerOnce("item-activity", () => Object.values(all).flat())
  queueLedgerRows("item-activity", [next])
  writeAll(all)
  if (reverted.length) {
    recordReversals(reverted)
    noteCorrectedMachineWrites(reverted, entry.attribution)
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(ITEM_ACTIVITY_STORAGE_KEY))
    window.dispatchEvent(new Event("cogs-item-activity"))
  }
  return next
}

/**
 * If `after` differs from `before`, append one ledger row per change.
 * No-op when there is nothing to record. Returns the first row of this write.
 */
export function recordItemWrite(
  before: Task | null | undefined,
  after: Task,
  lookup?: ItemActivityLookup,
  at: Date = new Date(),
  meta?: ItemActivityMeta,
): ItemActivityEntry | null {
  if (!after?.id || !before || before.id !== after.id) return null
  const lines = collectHistoryLines(before, after, lookup)
  if (!lines.length) return null
  let first: ItemActivityEntry | null = null
  for (const draft of [...lines].reverse()) {
    const saved = appendItemActivity({
      itemId: after.id,
      at: at.toISOString(),
      summary: draft.summary,
      changes: draft.changes,
      ...(draft.dedupeKey ? { dedupeKey: draft.dedupeKey } : {}),
      ...activityFields(meta, !!draft.sitting),
    })
    first = saved
  }
  return first
}

/**
 * `recordItemWrite` for many items at once: the ledger is read and written one time, not once per line.
 * A bulk edit of a thousand items would otherwise re-save the whole ledger a thousand times.
 */
export function recordItemWritesBatch(
  pairs: { before: Task; after: Task }[],
  lookup?: ItemActivityLookup,
  at: Date = new Date(),
  meta?: ItemActivityMeta,
): number {
  const all = readAll()
  let wrote = 0
  const reverted: ReversalRow[] = []
  const batchRows: ItemActivityEntry[] = []
  for (const { before, after } of pairs) {
    if (!after?.id || before?.id !== after.id) continue
    const lines = collectHistoryLines(before, after, lookup)
    if (!lines.length) continue
    const rows = all[after.id] ?? []
    const added: ItemActivityEntry[] = [...lines].reverse().map(
      (draft): ItemActivityEntry => ({
        id: newEntryId(),
        itemId: after.id,
        at: at.toISOString(),
        summary: draft.summary,
        changes: draft.changes,
        ...(draft.dedupeKey ? { dedupeKey: draft.dedupeKey } : {}),
        ...activityFields(meta, !!draft.sitting),
      }),
    )
    for (let i = 0; i < added.length; i++) reverted.push(...reversalsFor([...rows, ...added.slice(0, i)], added[i]!))
    batchRows.push(...added)
    const next = [...rows, ...added]
    all[after.id] = next.length > MAX_ACTIVITY_PER_ITEM ? next.slice(next.length - MAX_ACTIVITY_PER_ITEM) : next
    wrote += added.length
  }
  if (!wrote) return 0
  writeAll(all)
  // G2: batch rows reach the vault too; the outbox dedupes by id.
  queueLedgerRows("item-activity", batchRows)
  if (reverted.length) {
    recordReversals(reverted)
    noteCorrectedMachineWrites(reverted, meta?.attribution)
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(ITEM_ACTIVITY_STORAGE_KEY))
    window.dispatchEvent(new Event("cogs-item-activity"))
  }
  return wrote
}

/**
 * A pen sitting shorter than a minute never reaches `timeLogs`. Record it once,
 * on the task that was on the clock. A later read does not call this.
 */
export function recordClockSitting(input: {
  itemId: string
  activeMs: number
  sittingAt: Date
  recordedAt?: Date
  stepName?: string
  dedupeKey: string
}): void {
  if (!input.itemId || !(input.activeMs > 0)) return
  const duration = formatSittingDuration(input.activeMs)
  const when = formatActivityWhen(input.sittingAt.toISOString())
  const at = (input.recordedAt ?? input.sittingAt).toISOString()
  const sitting = sittingAttribution()
  appendItemActivity({
    itemId: input.itemId,
    at,
    summary: workedOnHistoryLine(duration, when),
    changes: [{ field: "timeLogs", label: "Worked on", from: "(none)", to: duration, detail: duration }],
    dedupeKey: input.dedupeKey,
    attribution: sitting,
  })
  const step = input.stepName?.trim()
  if (!step) return
  appendItemActivity({
    itemId: input.itemId,
    at,
    summary: workedOnSubstepHistoryLine(step, duration, when),
    changes: [{ field: "timeLogs", label: "Worked on substep", from: "(none)", to: step, detail: step }],
    dedupeKey: `${input.dedupeKey}:step`,
    attribution: sitting,
  })
}

/** Diff the item. Empty when nothing meaningful changed. */
export function diffItemActivity(before: Task, after: Task, lookup?: ItemActivityLookup): ItemActivityChange[] {
  return collectHistoryLines(before, after, lookup).flatMap((draft) => draft.changes)
}

/** Test helper: wipe the ledger. */
export function resetItemActivity(): void {
  if (typeof localStorage === "undefined") return
  removeAliasedLocal(ITEM_ACTIVITY_STORAGE_KEY)
}

/** Format an ISO timestamp for the History well. */
export function formatActivityWhen(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })
}

function activityFields(meta: ItemActivityMeta | undefined, sitting: boolean): Pick<ItemActivityEntry, "attribution" | "source" | "order" | "derivedFrom"> {
  if (sitting) return { attribution: sittingAttribution() }
  const out: Pick<ItemActivityEntry, "attribution" | "source" | "order" | "derivedFrom"> = {}
  if (meta?.attribution) out.attribution = meta.attribution
  else if (meta?.source) out.source = meta.source
  if (meta?.order) out.order = meta.order
  if (meta?.derivedFrom?.length) out.derivedFrom = [...meta.derivedFrom]
  return out
}

function sittingAttribution(): ItemWriteAttribution {
  return resolveItemWriteAttribution({ surface: "working-on-now" })
}

/** One created line. Rule-changed fields on that same create are separate writes. */
export function recordItemCreate(
  item: Task,
  attribution: ItemWriteAttribution,
  at: Date = new Date(),
  order?: ItemActivityOrder,
  /** Whose structure the caller set (G3). Defaults to `item`. Rule lines after the create record the rest. */
  placed: Task = item,
): ItemActivityEntry | null {
  if (!item?.id) return null
  const structure = structureOf(placed)
  return appendItemActivity({
    itemId: item.id,
    at: at.toISOString(),
    summary: "created",
    changes: [],
    create: true,
    attribution,
    ...(structure ? { structure } : {}),
    ...(order ? { order } : {}),
  })
}

function structureOf(item: Task): ItemActivityStructure | undefined {
  const out: ItemActivityStructure = {}
  if (item.lists?.length) out.lists = [...item.lists]
  const targets = (item.links ?? []).map((l) => l.targetId).filter(Boolean)
  if (targets.length) out.links = [...new Set(targets)]
  if (typeof item.type === "string" && item.type.trim()) out.type = item.type
  return Object.keys(out).length ? out : undefined
}

export interface RuledHistoryInput {
  create: boolean
  /** Stored item. The created line uses its id. */
  item: Task
  caller: ItemWriteAttribution
  order?: ItemActivityOrder
  /** What a reader-made write stands on (law 2). */
  derivedFrom?: string[]
  /** Stored item before this update. Absent on create. */
  previous?: Task
  /** Caller snapshot, after the store's own date stamps and before rules. */
  userSnapshot: Task
  rules: { name: string; item: Task }[]
  /** `setAttribute` values that did not replace a field this save just wrote. */
  suggestions?: { name: string; field: string; value: unknown }[]
  afterRules: Task
  afterLinks: Task
  afterJoin: Task
  afterMembership: Task
  lookup?: ItemActivityLookup
  lists?: Pick<List, "id" | "name" | "membershipRules">[]
  at?: Date
}

/**
 * One create line, or the caller's field lines, then rule / list-link /
 * membership lines for the fields those steps changed.
 */
export function recordRuledHistory(input: RuledHistoryInput): void {
  const at = input.at ?? new Date()
  const lookup = input.lookup
  if (input.create) {
    recordItemCreate(input.item, input.caller, at, input.order, input.userSnapshot)
  } else if (input.previous) {
    recordItemWrite(input.previous, input.userSnapshot, lookup, at, {
      attribution: input.caller,
      ...(input.order ? { order: input.order } : {}),
      ...(input.derivedFrom?.length ? { derivedFrom: input.derivedFrom } : {}),
    })
  }
  let cursor = input.userSnapshot
  for (const hint of input.suggestions ?? []) {
    const said = hint.value == null ? "" : typeof hint.value === "string" ? hint.value : typeof hint.value === "object" ? JSON.stringify(hint.value) : String(hint.value)
    appendItemActivity({
      itemId: input.item.id,
      at: at.toISOString(),
      summary: `${hint.field} — suggested ${said}; kept the value just written`,
      changes: [{ field: hint.field, label: hint.field, from: "", to: said, detail: `suggested ${said}; the value just written stands` }],
      attribution: resolveItemWriteAttribution({ surface: "rule", name: hint.name }),
    })
  }
  for (const step of input.rules) {
    recordItemWrite(cursor, step.item, lookup, at, {
      attribution: resolveItemWriteAttribution({ surface: "rule", name: step.name }),
    })
    cursor = step.item
  }
  if (cursor !== input.afterRules) {
    recordItemWrite(cursor, input.afterRules, lookup, at, {
      attribution: resolveItemWriteAttribution({ surface: "rule" }),
    })
  }
  const lists = input.lists
  recordItemWrite(input.afterRules, input.afterLinks, lookup, at, {
    attribution: resolveItemWriteAttribution(namedSurface("list-link", changedListNames(input.afterRules, input.afterLinks, lists))),
  })
  recordItemWrite(input.afterLinks, input.afterJoin, lookup, at, {
    attribution: resolveItemWriteAttribution(
      namedSurface("membership-rule", changedListNames(input.afterLinks, input.afterJoin, lists, true)),
    ),
  })
  recordItemWrite(input.afterJoin, input.afterMembership, lookup, at, {
    attribution: resolveItemWriteAttribution(namedSurface("list-link", changedListNames(input.afterJoin, input.afterMembership, lists))),
  })
}

/**
 * Batch membership and list-link writes never enter `updateTask`.
 * Append only when `lists` actually changed.
 */
export function recordListMembershipHistory(
  before: readonly Task[],
  after: readonly Task[],
  lists: Pick<List, "id" | "name" | "membershipRules">[],
  surface: "membership-rule" | "list-link",
): void {
  const lookup: ItemActivityLookup = { tasks: [...after], lists }
  const at = new Date()
  const prevById = new Map(before.map((task) => [task.id, task]))
  for (const next of after) {
    const prev = prevById.get(next.id)
    if (!prev || sameStringList(prev.lists, next.lists)) continue
    const name = changedListNames(prev, next, lists, surface === "membership-rule")
    recordItemWrite(prev, next, lookup, at, {
      attribution: resolveItemWriteAttribution(namedSurface(surface, name)),
    })
  }
}

function namedSurface(surface: "rule" | "membership-rule" | "list-link", name?: string): ItemWriteAttribution {
  return name ? { surface, name } : { surface }
}

function sameStringList(a: string[] | undefined, b: string[] | undefined): boolean {
  const left = a ?? []
  const right = b ?? []
  if (left.length !== right.length) return false
  for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return false
  return true
}

function changedListNames(
  before: Task,
  after: Task,
  lists: Pick<List, "id" | "name" | "membershipRules">[] | undefined,
  preferRules = false,
): string | undefined {
  const prev = new Set(before.lists ?? [])
  const next = new Set(after.lists ?? [])
  const ids = [...next].filter((id) => !prev.has(id)).concat([...prev].filter((id) => !next.has(id)))
  const rows = ids
    .map((id) => lists?.find((list) => list.id === id))
    .filter((list): list is Pick<List, "id" | "name" | "membershipRules"> => !!list)
  const ruled = preferRules
    ? rows.filter((list) => (list.membershipRules ?? []).some((rule) => rule.enabled !== false && rule.conditions.length > 0))
    : rows
  const names = (ruled.length ? ruled : rows).map((list) => list.name.trim()).filter(Boolean)
  const unique = [...new Set(names)]
  return unique.length ? unique.join(", ") : undefined
}

/** One console line. A sitting line already carries its date. The source clause is last. */
export function formatHistoryLine(entry: ItemActivityEntry): string {
  const create = entry.create === true || (entry.summary === "created" && entry.changes.length === 0)
  const clause = formatItemWriteClause(entry, { create })
  const suffix = clause ? ` — ${clause}` : ""
  if (create) return `created ${formatActivityWhen(entry.at)}${suffix}`
  if (entry.summary.startsWith("Worked on")) return `${entry.summary}${suffix}`
  const when = formatActivityWhen(entry.at)
  if (entry.changes.length > 1 && !entry.summary.includes("—")) {
    return (
      entry.changes
        .map((change) => `${when} — ${change.label} — ${change.detail ?? `${change.from} → ${change.to}`}`)
        .join("\n") + suffix
    )
  }
  return `${when} — ${entry.summary}${suffix}`
}
