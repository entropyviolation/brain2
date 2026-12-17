/**
 * lib/item-expert-bimby/folder-watch.ts — File changes in a folder become sittings on an item
 *
 * An item can name folders it is worked in (`Task.watchedFolders`, set from an
 * Item Expert proposal). On the Mac app, every 2 minutes and on focus, each
 * open item's folders are asked for save times after a cursor
 * (`window.desktop.folderWatch.scan`, `electron/folder-watch.js`). Saves less
 * than 20 minutes apart are one sitting. A sitting starts 10 minutes before
 * its first save (the work before a save) and ends at its last save.
 *
 * Each sitting is one `timeLogs` entry (`fw-…` id, `activityLabel`
 * "Files: <folder>"). A sitting that runs on across scans extends the same
 * entry. When the folder has a pen, the sitting is also a Tracking block on
 * that Activity pen, layered (never over painted time), stamped
 * `generatedBy: llm / folder:<log id>` so an extension replaces its own block.
 *
 * The cursor per item and folder is in localStorage
 * (`brain2-item-expert-folder-seen`), this Mac only. The iPhone gets the time
 * logs through the item, like any edit.
 */

import { useEffect } from "react"
import { formatLocalDateKey, formatLocalHhmm } from "@/lib/date-utils"
import { withItemWriteSource } from "@/lib/item-write-source"
import { itemTitle } from "@/lib/item-utils"
import { persistKey } from "@/lib/storage-keys"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import type { TimeEntry } from "@/lib/time-entries"
import type { Task, TimeLogEntry, WatchedFolder } from "@/lib/types"

export const FOLDER_GAP_MS = 20 * 60_000
export const FOLDER_LEAD_MS = 10 * 60_000
export const FOLDER_SCAN_EVERY_MS = 2 * 60_000
export const SEEN_KEY = persistKey("item-expert-folder-seen")

export interface Sitting {
  startMs: number
  endMs: number
  /** Saves in the sitting. */
  count: number
}

export interface ScanResult {
  ok: boolean
  exists?: boolean
  times?: number[]
  files?: string[]
  newestMs?: number
  error?: string
}

/** Save times grouped into sittings, oldest first. */
export function sittingsFrom(times: readonly number[], gapMs = FOLDER_GAP_MS, leadMs = FOLDER_LEAD_MS): Sitting[] {
  const sorted = [...times].filter((t) => Number.isFinite(t)).sort((a, b) => a - b)
  const out: Sitting[] = []
  for (const t of sorted) {
    const last = out.at(-1)
    if (last && t - last.endMs <= gapMs) {
      last.endMs = t
      last.count++
    } else out.push({ startMs: t - leadMs, endMs: t, count: 1 })
  }
  return out
}

export const folderName = (p: string) => p.replace(/\/+$/, "").split("/").pop() || p
const folderLabel = (p: string) => `Files: ${folderName(p)}`

/** A log's span in ms, from its local day and clock. A clock end before its start ran past midnight. */
export function logSpanMs(log: Pick<TimeLogEntry, "date" | "startTime" | "endTime" | "durationMinutes">): { startMs: number; endMs: number } | null {
  if (!log.startTime) return null
  const start = new Date(`${log.date}T${log.startTime}:00`).getTime()
  if (Number.isNaN(start)) return null
  return { startMs: start, endMs: start + (log.durationMinutes || 0) * 60_000 }
}

function logFor(id: string, s: Sitting, path: string, taskId: string, files: number): TimeLogEntry {
  const start = new Date(s.startMs)
  const end = new Date(s.endMs)
  return {
    id,
    date: formatLocalDateKey(start),
    startTime: formatLocalHhmm(start),
    endTime: formatLocalHhmm(end),
    durationMinutes: Math.max(1, Math.round((s.endMs - s.startMs) / 60_000)),
    notes: `${files} file save${files === 1 ? "" : "s"} in ${path}. Times read from file changes; the start is 10 minutes before the first save.`,
    taskId,
    activityLabel: folderLabel(path),
  }
}

const saves = (log: TimeLogEntry) => Number(/^(\d+) file save/.exec(log.notes ?? "")?.[1] ?? 0)

/**
 * The item's time logs with these sittings in: the first one joins the newest
 * folder log for the same folder when it is within the gap, the rest are new.
 * Returns the new list and the logs that changed.
 */
export function withSittings(item: Pick<Task, "id" | "timeLogs">, path: string, sittings: readonly Sitting[], now = Date.now()): { logs: TimeLogEntry[]; changed: TimeLogEntry[] } {
  const logs = [...(item.timeLogs ?? [])]
  const changed: TimeLogEntry[] = []
  for (const s of sittings) {
    const mine = logs
      .map((l, i) => ({ l, i, span: l.id.startsWith("fw-") && l.activityLabel === folderLabel(path) ? logSpanMs(l) : null }))
      .filter((x) => x.span)
      .sort((a, b) => b.span!.endMs - a.span!.endMs)[0]
    if (mine && s.startMs + FOLDER_LEAD_MS - mine.span!.endMs <= FOLDER_GAP_MS && s.endMs >= mine.span!.endMs) {
      const joined = { startMs: mine.span!.startMs, endMs: s.endMs, count: 0 }
      const next = { ...logFor(mine.l.id, joined, path, item.id, saves(mine.l) + s.count), ...(mine.l.entryIds ? { entryIds: mine.l.entryIds } : {}) }
      logs[mine.i] = next
      const at = changed.findIndex((c) => c.id === next.id)
      if (at >= 0) changed[at] = next
      else changed.push(next)
    } else {
      const next = logFor(`fw-${s.startMs.toString(36)}-${(now % 1296).toString(36)}`, s, path, item.id, s.count)
      logs.push(next)
      changed.push(next)
    }
  }
  return { logs, changed }
}

// ---------------------------------------------------------------- cursor

function readSeen(): Record<string, { cursor: number; newest?: number }> {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) || "{}")
    return v && typeof v === "object" ? v : {}
  } catch {
    return {}
  }
}

const seenKey = (itemId: string, path: string) => `${itemId}|${path}`

function writeSeen(itemId: string, path: string, value: { cursor: number; newest?: number }): void {
  try {
    const all = readSeen()
    all[seenKey(itemId, path)] = value
    localStorage.setItem(SEEN_KEY, JSON.stringify(all))
  } catch {
    // Storage off: the next scan reads from `since` again and joins what it finds.
  }
}

/** The newest save seen in any of the item's folders, for the Holdup facts. */
export function lastFolderChange(item: Pick<Task, "id" | "watchedFolders">): { path: string; at: Date } | null {
  const all = readSeen()
  let best: { path: string; at: Date } | null = null
  for (const w of item.watchedFolders ?? []) {
    const n = all[seenKey(item.id, w.path)]?.newest
    if (n && (!best || n > best.at.getTime())) best = { path: w.path, at: new Date(n) }
  }
  return best
}

// ---------------------------------------------------------------- the Mac runner

type Bridge = { scan: (root: string, sinceMs: number) => Promise<ScanResult> }

export function folderBridge(): Bridge | null {
  if (typeof window === "undefined") return null
  return (window as unknown as { desktop?: { folderWatch?: Bridge } }).desktop?.folderWatch ?? null
}

/** Paint or repaint the Tracking block for each changed log. Returns the logs with their block ids. */
function paint(item: Task, watch: WatchedFolder, changed: TimeLogEntry[]): TimeLogEntry[] {
  if (!watch.penId) return changed
  const store = useTimeTrackingStore.getState()
  return changed.map((log) => {
    const span = logSpanMs(log)
    if (!span) return log
    const start = new Date(span.startMs)
    const startMin = start.getHours() * 60 + start.getMinutes()
    const endMin = Math.min(24 * 60, startMin + Math.max(1, Math.round((span.endMs - span.startMs) / 60_000)))
    const gen = `folder:${log.id}`
    const old = store.entries.filter((e) => e.generatedBy?.kind === "llm" && e.generatedBy.id === gen).map((e) => e.id)
    const ids = store.layerEntries(
      [
        {
          date: log.date,
          scopeId: "activity",
          penId: watch.penId!,
          startMin,
          endMin,
          title: itemTitle(item) || "Folder work",
          notes: log.notes,
          taskId: item.id,
          generatedBy: { kind: "llm", id: gen },
          createdBy: { surface: "item-expert", name: "folder watch" },
        } as Omit<TimeEntry, "id">,
      ],
      old,
    )
    return ids.length ? { ...log, entryIds: ids } : log
  })
}

/** One pass over every open item with folders. Returns how many sittings were written. */
export async function scanWatchedFolders(bridge: Bridge | null = folderBridge(), now = Date.now()): Promise<number> {
  if (!bridge) return 0
  let wrote = 0
  const items = useTaskStore.getState().tasks.filter((t) => !t.completed && t.watchedFolders?.length)
  for (const first of items) {
    for (const watch of first.watchedFolders ?? []) {
      const seen = readSeen()[seenKey(first.id, watch.path)]
      const since = Math.max(seen?.cursor ?? 0, Date.parse(watch.since) || 0)
      let res: ScanResult
      try {
        res = await bridge.scan(watch.path, since)
      } catch {
        continue
      }
      if (!res.ok || !res.exists) continue
      const times = (res.times ?? []).filter((t) => t > since && t <= now + 60_000)
      writeSeen(first.id, watch.path, { cursor: Math.max(since, ...times), newest: res.newestMs || seen?.newest })
      if (!times.length) continue
      const item = useTaskStore.getState().tasks.find((t) => t.id === first.id)
      if (!item) continue
      const { logs, changed } = withSittings(item, watch.path, sittingsFrom(times), now)
      const painted = withItemWriteSource({ surface: "item-expert", name: "folder watch" }, () => paint(item, watch, changed))
      const byId = new Map(painted.map((l) => [l.id, l]))
      withItemWriteSource({ surface: "item-expert", name: "folder watch" }, () =>
        useTaskStore.getState().updateTask({ ...item, timeLogs: logs.map((l) => byId.get(l.id) ?? l) }),
      )
      wrote += changed.length
    }
  }
  return wrote
}

/** Mounted once in the app. Runs only in the Mac app, where the bridge exists. */
export function useFolderWatch(): void {
  useEffect(() => {
    const bridge = folderBridge()
    if (!bridge) return
    let running = false
    const run = () => {
      if (running) return
      running = true
      void scanWatchedFolders(bridge).finally(() => {
        running = false
      })
    }
    const first = window.setTimeout(run, 8_000)
    const every = window.setInterval(run, FOLDER_SCAN_EVERY_MS)
    window.addEventListener("focus", run)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(every)
      window.removeEventListener("focus", run)
    }
  }, [])
}
