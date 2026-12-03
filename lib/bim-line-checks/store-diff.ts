/**
 * lib/bim-line-checks/store-diff.ts — What a BIM chat turn wrote, read from the stores, not from the reply
 *
 * `snapshot` flattens each watched store into `path = value` leaves. `diffSnapshots` keeps the leaves that are new
 * after the turn. A check then asks "did a new leaf in the task store carry the word 'dentist'?". It does not know
 * any store's schema, so it keeps working when a store grows a field. It reads the store state only; nothing here
 * runs BIM. Functions (actions) and the ingest log's own bookkeeping are left out.
 */

import { useEventStore } from "@/lib/event-store"
import { useHabitsStore } from "@/lib/habits-store"
import { useIngestStore } from "@/lib/ingest/ingest-store"
import { useKitchenStore } from "@/lib/kitchen-store"
import { usePlannedActionStore } from "@/lib/planned-action-store"
import { useSleepStore } from "@/lib/sleep-store"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"

/** The rooms a line can write to. `ingest` is the chat's event log: a plain log lands there and nowhere else. */
export const WATCHED = {
  tasks: () => useTaskStore.getState(),
  habits: () => useHabitsStore.getState(),
  tracking: () => useTimeTrackingStore.getState(),
  kitchen: () => useKitchenStore.getState(),
  events: () => useEventStore.getState(),
  planned: () => usePlannedActionStore.getState(),
  sleep: () => useSleepStore.getState(),
  ingest: () => useIngestStore.getState(),
} as const

export type Room = keyof typeof WATCHED

export type Snapshot = Record<Room, Set<string>>

const MAX_DEPTH = 8

function flatten(value: unknown, path: string, out: Set<string>, depth: number): void {
  if (value === null || value === undefined || typeof value === "function") return
  if (typeof value !== "object") {
    out.add(`${path}=${String(value)}`)
    return
  }
  if (depth >= MAX_DEPTH) return
  if (Array.isArray(value)) {
    // Array items keyed by their id when they have one, so a new item reads as new and an old one does not move.
    value.forEach((v, i) => {
      const id = v && typeof v === "object" && "id" in v ? String((v as { id: unknown }).id) : String(i)
      flatten(v, `${path}[${id}]`, out, depth + 1)
    })
    return
  }
  for (const [k, v] of Object.entries(value)) flatten(v, path ? `${path}.${k}` : k, out, depth + 1)
}

export function snapshot(): Snapshot {
  const snap = {} as Snapshot
  for (const room of Object.keys(WATCHED) as Room[]) {
    const out = new Set<string>()
    flatten(WATCHED[room](), "", out, 0)
    snap[room] = out
  }
  return snap
}

/** New leaves per room, after minus before. Rooms with nothing new are left out. */
export type StoreDiff = Partial<Record<Room, string[]>>

export function diffSnapshots(before: Snapshot, after: Snapshot): StoreDiff {
  const diff: StoreDiff = {}
  for (const room of Object.keys(after) as Room[]) {
    const fresh = [...after[room]].filter((leaf) => !before[room].has(leaf))
    if (fresh.length) diff[room] = fresh
  }
  return diff
}

/** Pure: true when one new leaf's value in `room` carries every word (case-blind). With no words, any new leaf counts. */
export function wroteTo(diff: StoreDiff, room: Room, words: readonly string[] = []): boolean {
  const leaves = diff[room] ?? []
  const want = words.map((w) => w.toLowerCase())
  return leaves.some((leaf) => {
    const l = (room === "habits" ? leaf : leaf.slice(leaf.indexOf("=") + 1)).toLowerCase()
    return want.every((w) => l.includes(w))
  })
}

/** Rooms other than the chat log that changed: "did this line write anything real?". */
export function realRooms(diff: StoreDiff): Room[] {
  return (Object.keys(diff) as Room[]).filter((r) => r !== "ingest")
}

/**
 * Pure: the record a leaf belongs to. That is the path up to its last `[id]` that is not a bare index
 * (`tasks[todo-1].lists[0]=…` → `tasks[todo-1]`), or the path less its last field when it has none
 * (`weeklyData.2026-11-28.dance.value=1` → `weeklyData.2026-11-28.dance`).
 */
export function recordOf(leaf: string): string {
  const path = leaf.slice(0, leaf.indexOf("=") < 0 ? leaf.length : leaf.indexOf("="))
  let cut = -1
  for (const m of path.matchAll(/\[([^\]]*)\]/g)) if (!/^\d+$/.test(m[1]!)) cut = m.index! + m[0].length
  if (cut > 0) return path.slice(0, cut)
  const dot = path.lastIndexOf(".")
  return dot > 0 ? path.slice(0, dot) : path
}

/**
 * Pure: new records in a room, each the joined values of its new leaves. Paths are left out ("pen" must not match
 * the tracking store's `pens[…]`), except in `habits`, where a check-off carries only the habit's id in its path.
 */
export function recordsIn(diff: StoreDiff, room: Room): Map<string, string> {
  const out = new Map<string, string>()
  for (const leaf of diff[room] ?? []) {
    const key = recordOf(leaf)
    const value = leaf.slice(leaf.indexOf("=") + 1)
    out.set(key, `${out.get(key) ?? (room === "habits" ? key : "")}\n${value}`.toLowerCase())
  }
  return out
}
