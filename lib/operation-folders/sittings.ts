/**
 * lib/operation-folders/sittings.ts — File events in an operation's folders, joined into work sittings (pure)
 *
 * The Mac's folder watcher (`scripts/folder-watch-api.mjs`) records each file added or saved in a watched folder.
 * Here those events become sittings: events no more than `gapMin` apart are one sitting, from the first event to
 * the last. A sitting with one event, or only a few minutes between its first and last, still counts as
 * `MIN_SITTING_MIN` minutes, since saving a file took some work before it. Every sitting is inferred, never told.
 */

import { sameFolder } from "./folders"

export interface FolderEvent {
  /** Epoch ms. */
  at: number
  k: "new" | "mod"
  /** The watched folder, as kept on the operation. */
  f: string
  /** Path inside that folder. */
  p: string
}

export interface FolderSitting {
  /** Local day, `YYYY-MM-DD`. */
  date: string
  startMin: number
  endMin: number
  /** Distinct files touched. */
  files: number
  added: number
  edited: number
  /** A few of the file names, for the evidence fold. */
  names: string[]
  folders: string[]
}

/** Events further apart than this start a new sitting. */
export const FOLDER_GAP_MIN = 20
/** The shortest a sitting is counted. */
export const MIN_SITTING_MIN = 5

const pad = (n: number) => String(n).padStart(2, "0")
export const dayKey = (at: number) => {
  const d = new Date(at)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const minOf = (at: number) => {
  const d = new Date(at)
  return d.getHours() * 60 + d.getMinutes()
}
const baseName = (p: string) => p.split("/").filter(Boolean).at(-1) ?? p

/** The events that fall in any of these folders. */
export function eventsIn(events: readonly FolderEvent[], folders: readonly string[]): FolderEvent[] {
  return events.filter((e) => folders.some((f) => sameFolder(f, e.f)))
}

/** Events joined into sittings, oldest first. A sitting never crosses midnight. */
export function folderSittings(events: readonly FolderEvent[], gapMin = FOLDER_GAP_MIN): FolderSitting[] {
  const sorted = [...events].sort((a, b) => a.at - b.at)
  const out: (FolderSitting & { last: number; paths: Set<string>; newPaths: Set<string> })[] = []
  for (const e of sorted) {
    const date = dayKey(e.at)
    const cur = out[out.length - 1]
    const key = `${e.f}\u0000${e.p}`
    if (cur && cur.date === date && e.at - cur.last <= gapMin * 60_000) {
      cur.last = e.at
      cur.endMin = Math.max(cur.endMin, minOf(e.at))
      cur.paths.add(key)
      if (e.k === "new") cur.newPaths.add(key)
      if (!cur.folders.some((f) => sameFolder(f, e.f))) cur.folders.push(e.f)
      if (cur.names.length < 6 && !cur.names.includes(baseName(e.p))) cur.names.push(baseName(e.p))
      continue
    }
    out.push({
      date,
      startMin: minOf(e.at),
      endMin: minOf(e.at),
      files: 0,
      added: 0,
      edited: 0,
      names: [baseName(e.p)],
      folders: [e.f],
      last: e.at,
      paths: new Set([key]),
      newPaths: new Set(e.k === "new" ? [key] : []),
    })
  }
  return out.map(({ last: _l, paths, newPaths, ...s }) => ({
    ...s,
    endMin: Math.min(24 * 60, Math.max(s.endMin, s.startMin + MIN_SITTING_MIN)),
    files: paths.size,
    added: newPaths.size,
    edited: paths.size - newPaths.size,
  }))
}

/** One day's sittings in these folders. */
export function folderSittingsOn(events: readonly FolderEvent[], folders: readonly string[], date: string, gapMin = FOLDER_GAP_MIN): FolderSitting[] {
  return folderSittings(eventsIn(events, folders), gapMin).filter((s) => s.date === date)
}

/** The newest day with a sitting in these folders, or null. */
export function lastFolderDay(events: readonly FolderEvent[], folders: readonly string[]): string | null {
  const mine = eventsIn(events, folders)
  if (!mine.length) return null
  return dayKey(Math.max(...mine.map((e) => e.at)))
}

export const folderMinutes = (s: readonly FolderSitting[]) => s.reduce((n, x) => n + x.endMin - x.startMin, 0)

/** "3 files: 2 edited, 1 added". */
export function filesWords(s: FolderSitting): string {
  const parts = [s.edited ? `${s.edited} edited` : "", s.added ? `${s.added} added` : ""].filter(Boolean)
  return `${s.files} file${s.files === 1 ? "" : "s"}${parts.length ? `: ${parts.join(", ")}` : ""}`
}
