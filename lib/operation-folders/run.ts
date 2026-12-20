/**
 * lib/operation-folders/run.ts — "Assume I'm working on this operation when files change in '<folder>'"
 *
 * - `tryFolderTell`: reads the line (`readFolderTell`), finds the operation (named; else the one named here in the
 *   last 6 hours; else the live work sitting's), keeps the folders on it (`workFolders`, one undo step) and tells the
 *   Mac's watcher. Saying it again adds nothing.
 * - `folderLines`: the inferred sittings for one operation on one day, for the ops-ask answers. Always labeled as
 *   inferred from the folder, and never added into tracked time.
 * - `watchedFolders`: every folder the operations hold, so the app can re-send the list (`syncWatchFolders`).
 */
"use client"

import { runAsAction } from "@/lib/action-history"
import { itemTitle } from "@/lib/item-utils"
import { withItemWriteSource } from "@/lib/item-write-source"
import { isArchivedOperation, isOperation } from "@/lib/operations"
import { useTaskStore } from "@/lib/task-store"
import { useWorkSessionStore } from "@/lib/work-session-store"
import type { Task } from "@/lib/types"
import { namedIn } from "@/lib/ops-bimby/ask"
import { recentOperationId, rememberOperation, type OpsReply } from "@/lib/ops-bimby/run"
import { clock, length } from "@/lib/ops-bimby/last"
import { readFolderTell, readWorkFolders, sameFolder, WORK_FOLDERS_ATTR } from "./folders"
import { filesWords, folderMinutes, folderSittingsOn, lastFolderDay, type FolderSitting } from "./sittings"
import { folderEvents, postWatchFolders, refreshFolderEvents } from "./client"

const tasks = (): Task[] => useTaskStore.getState().tasks
const say = (text: string, route: string, extra: Partial<OpsReply> = {}): OpsReply => ({ text, route: `OPS · ${route} · code`, ...extra })
/** "This operation" reaches back this far. */
export const THIS_OP_MS = 6 * 60 * 60_000

/** Every folder any operation holds, once. */
export function watchedFolders(all: readonly Task[] = tasks()): string[] {
  const out: string[] = []
  for (const t of all) if (isOperation(t)) for (const f of readWorkFolders(t)) if (!out.some((x) => sameFolder(x, f))) out.push(f)
  return out
}

/** Send the whole folder list to the Mac. Safe to call on every app start. */
export function syncWatchFolders(): Promise<{ folder: string; exists: boolean }[] | null> {
  const folders = watchedFolders()
  return folders.length ? postWatchFolders(folders) : Promise.resolve(null)
}

function whichOperation(name: string | null, now: Date): Task | null {
  const all = tasks().filter((t) => isOperation(t))
  const live = [...all.filter((t) => !isArchivedOperation(t)), ...all.filter((t) => isArchivedOperation(t))]
  if (name) return namedIn(name, live, itemTitle)?.op ?? null
  const recent = recentOperationId(now, THIS_OP_MS)
  const sessionOp = useWorkSessionStore.getState().session?.operationId ?? null
  return live.find((t) => t.id === recent) ?? live.find((t) => t.id === sessionOp) ?? null
}

/** The folder tell, written. Null when the line is not one. */
export async function tryFolderTell(text: string, now = new Date()): Promise<OpsReply | null> {
  const tell = readFolderTell(text)
  if (!tell) return null
  const op = whichOperation(tell.name, now)
  if (!op) {
    return say(
      tell.name
        ? `No operation is called “${tell.name}”, so the folder is not kept. Say “<operation name>: assume I'm working on it when files change in '<folder>'”.`
        : `Which operation? Say “<operation name>: assume I'm working on it when files change in '<folder>'”.`,
      "folder · which",
    )
  }
  const title = itemTitle(op)
  rememberOperation(op.id, now)
  const had = readWorkFolders(op)
  const added = tell.folders.filter((f) => !had.some((h) => sameFolder(h, f)))
  let undoLabel: string | undefined
  if (added.length) {
    undoLabel = `Operations BIMBY: folder for ${title}`
    const fresh = tasks().find((t) => t.id === op.id) ?? op
    withItemWriteSource({ surface: "bim", name: "Operations BIMBY" }, () =>
      runAsAction(undoLabel!, () => useTaskStore.getState().updateTask({ ...fresh, attributes: { ...(fresh.attributes ?? {}), [WORK_FOLDERS_ATTR]: [...had, ...added] } })),
    )
  }
  const seen = await postWatchFolders(watchedFolders())
  if (seen) void refreshFolderEvents()
  const missing = seen ? tell.folders.filter((f) => seen.some((s) => sameFolder(s.folder, f) && !s.exists)) : []
  const lines = [
    added.length
      ? `${title}: files added or saved in ${added.map((f) => `“${f}”`).join(" and ")} now count as working on it. Close saves (${20} minutes apart or less) make one sitting, marked inferred from the folder.`
      : `${title} already watches ${tell.folders.map((f) => `“${f}”`).join(" and ")}.`,
    "Opening a file without saving it leaves no trace, so only saves and new files count.",
    ...(seen === null ? ["The Mac's hub did not answer; it starts watching the next time the app reaches it."] : []),
    ...(missing.length ? [`Not found on this Mac: ${missing.map((f) => `“${f}”`).join(", ")}. Check the path; it is kept, and counts once it exists.`] : []),
  ]
  return say(lines.join("\n"), added.length ? "folder" : "folder · already", {
    ...(undoLabel ? { undoLabel } : {}),
    openItemId: op.id,
    evidence: [`Operation: ${title}`, ...[...had, ...added].map((f) => `Folder: ${f}`)],
  })
}

/** The folder sittings for one operation on one day. Empty when it holds no folder. */
export function folderSittingsFor(op: Task, day: string): FolderSitting[] {
  const folders = readWorkFolders(op)
  return folders.length ? folderSittingsOn(folderEvents(), folders, day) : []
}

/** The newest day with a folder sitting on this operation. */
export function lastFolderDayFor(op: Task): string | null {
  const folders = readWorkFolders(op)
  return folders.length ? lastFolderDay(folderEvents(), folders) : null
}

/** "From its folder (inferred): 10:05 AM–10:40 AM (4 files: 3 edited, 1 added), …". Null when there are none. */
export function folderLine(s: readonly FolderSitting[]): string | null {
  if (!s.length) return null
  const parts = s.map((x) => `${clock(x.startMin)}–${clock(x.endMin)} (${filesWords(x)})`)
  return `From its folder (inferred, not tracked): ${parts.join(", ")}; about ${length(folderMinutes(s))}.`
}

export function folderEvidence(s: readonly FolderSitting[]): string[] {
  return s.map((x) => `${x.date} ${clock(x.startMin)}–${clock(x.endMin)} · folder · ${filesWords(x)}${x.names.length ? ` · ${x.names.join(", ")}` : ""}`)
}

/** True when this operation holds a folder, so an answer about it should wait for fresh events. */
export const holdsFolder = (op: Task | null | undefined) => readWorkFolders(op).length > 0
