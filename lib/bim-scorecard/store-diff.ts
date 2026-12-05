/**
 * lib/bim-scorecard/store-diff.ts — Read the stores before and after a turn, and grade what changed
 *
 * The reply chip says what BIM thinks it did. The stores say what it did. `readStores` reads every store a BIM
 * lane writes to into one flat snapshot (one record per item, block, cell, timer, chat); `diffStores` compares two
 * snapshots into added, removed and changed records per store. A labelled line may carry `expectWrites`
 * (`"lists +1 grocery 'miso'"`), which `gradeDiff` checks against the diff. That is the write check of the
 * scorecard (`docs/AGENT_LAB_TEST_PROPOSAL.md` §5.3, write verification).
 *
 * `snapshotStores` and `diffSnapshots` (in `snapshot.ts`) are pure; `readStores` reads the live zustand stores and
 * so runs where they do (vitest, jsdom).
 */

import { itemTitle } from "@/lib/item-utils"
import { convoEntries, useBimChatStore } from "@/lib/ingest/bim-chat"
import { useIngestStore } from "@/lib/ingest/ingest-store"
import { isWriteKind } from "@/lib/ingest/phone-undo"
import { useEventStore } from "@/lib/event-store"
import { useHabitsStore } from "@/lib/habits-store"
import { useKitchenStore } from "@/lib/kitchen-store"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { useTimerStore } from "@/lib/timer-bimby/store"
import type { TimeEntry } from "@/lib/time-entries"
import type { TrackScope } from "@/lib/time-tracking-store"
import type { StoreRecord, StoreSnapshot } from "./snapshot"

export * from "./snapshot"

const labelOf = (r: Record<string, unknown>): string => String(r.name ?? r.title ?? r.label ?? r.foodName ?? r.text ?? r.id ?? "")

/** One store read; a store that throws is left out of the snapshot, so one broken read never fails the turn. */
function safe(read: () => StoreRecord[]): StoreRecord[] | null {
  try {
    return read()
  } catch {
    return null
  }
}

/** The pen every plain log line lands on (`lib/ingest/apply-discrete-event.ts`). */
export const TEXT_LOG_PEN = "Text log"

/**
 * What one Tracking block carries, as field tags (`fields.ts`): `mood` (the Mood view or a mood reading),
 * `company` (the Company view, people talking, or a person detail), `place` (the Location view), `intake` (an
 * intake class or an `intake…` event kind), `link` (tied to an item), and `text-log` for a block on the plain
 * Text log pen. Sorted, so a diff compares them as one string.
 */
export function fieldTagsOf(e: TimeEntry, scopes: TrackScope[]): string[] {
  const tags = new Set<string>()
  const scope = scopes.find((s) => s.id === e.scopeId)
  const pen = scope?.pens.find((p) => p.id === e.penId)
  if (e.scopeId === "mood" || e.moodReading) tags.add("mood")
  if (e.scopeId === "company" || e.talkingPenIds?.length) tags.add("company")
  if (e.variantIds?.length) {
    const variants = new Map(scopes.flatMap((s) => s.pens.flatMap((p) => p.variants ?? [])).map((v) => [v.id, v]))
    if (e.variantIds.some((id) => variants.get(id)?.scopeId === "company")) tags.add("company")
  }
  if (e.scopeId === "location") tags.add("place")
  if (e.intakeClass || /^intake\b/.test(e.eventKind ?? "")) tags.add("intake")
  if (e.taskId) tags.add("link")
  if (pen?.name === TEXT_LOG_PEN) tags.add("text-log")
  return [...tags].sort()
}

/**
 * Every store a BIM lane writes to, as records. The store names are the ones a case's `expectWrites` uses:
 *
 * - `lists`: items on any list (grocery, store, cooking, Books, Reminders, Tidy rooms…); `where` is the list
 *   names, lower case, joined by "/".
 * - `todo`: items on no list (To Do, Inbox); `where` is the stage.
 * - `list-defs`: the lists themselves (a list made).
 * - `log`: the applied ingest writes of BIM chat; `where` is the kind (`event-log`, `track`, `mood`…).
 * - `tracking`: Tracking blocks; `where` is the date; `tags` are the fields the block carries (`fieldTagsOf`).
 * - `habits`: daily habit cells marked; `where` is the date.
 * - `kitchen`: foods, recipes, orders, stock, plates; `where` is the collection.
 * - `timers`: BIM timers; `done` when stopped.
 * - `events`: calendar events.
 * - `chats`: BIM chat conversations; the label is the title, so a rename is `chats ~1`.
 */
export function readStores(): StoreSnapshot {
  const out: StoreSnapshot = {}
  const put = (store: string, rows: StoreRecord[] | null) => {
    if (rows) out[store] = rows
  }
  const tasks = useTaskStore.getState()
  const listName = new Map(tasks.lists.map((l) => [l.id, l.name.toLowerCase()]))
  put("lists", safe(() => tasks.tasks.filter((t) => t.lists?.length).map((t) => ({ id: t.id, label: itemTitle(t), where: t.lists.map((id) => listName.get(id) ?? id).join("/"), done: !!t.completed }))))
  put("todo", safe(() => tasks.tasks.filter((t) => !t.lists?.length).map((t) => ({ id: t.id, label: itemTitle(t), where: t.stage, done: !!t.completed }))))
  put("list-defs", safe(() => tasks.lists.map((l) => ({ id: l.id, label: l.name }))))
  put(
    "log",
    safe(() =>
      useIngestStore
        .getState()
        .events.filter((e) => e.status === "applied" && isWriteKind(e.kind))
        .map((e) => ({ id: e.id, label: e.summary || e.raw, where: e.kind })),
    ),
  )
  put(
    "tracking",
    safe(() => {
      const { entries, scopes } = useTimeTrackingStore.getState()
      return entries.map((e) => {
        const tags = fieldTagsOf(e, scopes)
        return { id: e.id, label: e.title || e.penId, where: e.date, extra: `${e.startMin}-${e.endMin ?? ""}`, ...(tags.length ? { tags } : {}) }
      })
    }),
  )
  put(
    "habits",
    safe(() => {
      const h = useHabitsStore.getState()
      const name = new Map(h.tasks.map((t) => [t.id, labelOf(t as unknown as Record<string, unknown>)]))
      const rows: StoreRecord[] = []
      for (const [date, cells] of Object.entries(h.weeklyData ?? {}))
        for (const [id, c] of Object.entries(cells ?? {})) if (c?.completed || c?.value) rows.push({ id: `${date}:${id}`, label: name.get(id) ?? id, where: date, extra: `${c.value ?? ""}` })
      return rows
    }),
  )
  put(
    "kitchen",
    safe(() => {
      const k = useKitchenStore.getState() as unknown as Record<string, unknown>
      const rows: StoreRecord[] = []
      for (const col of ["foods", "recipes", "orders", "stock", "plates"]) {
        const arr = k[col]
        if (Array.isArray(arr)) for (const r of arr as Record<string, unknown>[]) rows.push({ id: `${col}:${String(r.id)}`, label: labelOf(r), where: col })
      }
      return rows
    }),
  )
  put("timers", safe(() => useTimerStore.getState().timers.map((t) => ({ id: t.id, label: t.label, done: !!t.stoppedAt, extra: t.minutes ? `${t.minutes}m` : "stopwatch" }))))
  put("events", safe(() => useEventStore.getState().events.map((e) => ({ id: e.id, label: e.title, where: String(e.date instanceof Date ? e.date.toISOString().slice(0, 10) : e.date) }))))
  put("chats", safe(() => convoEntries(useBimChatStore.getState()).map((c) => ({ id: c.id, label: c.title }))))
  return out
}
