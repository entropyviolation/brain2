/**
 * lib/operation-folders/client.ts — Talk to the Mac's folder watcher (`/api/folder-watch`)
 *
 * `postWatchFolders` sends every folder the operations hold; `refreshFolderEvents` loads the recorded file events
 * into memory, and `folderEvents` reads that copy without waiting, so a code answer stays synchronous. Offline, the
 * last copy stands. Tests set events with `setFolderEventsForTests`.
 */

import { isPhoneWebStorage } from "@/lib/phone-device"
import type { FolderEvent } from "./sittings"

let events: FolderEvent[] = []
let loadedAt = 0
let inFlight: Promise<boolean> | null = null
/** Tests inject the hub. */
let fetcher: typeof fetch | null = null

export const folderEvents = (): readonly FolderEvent[] => events
export const folderEventsAt = () => loadedAt

export function setFolderEventsForTests(rows: FolderEvent[], fetchImpl: typeof fetch | null = null): void {
  events = rows
  loadedAt = rows.length ? Date.now() : 0
  fetcher = fetchImpl
  inFlight = null
}

async function hub(): Promise<{ base: string; headers: Record<string, string> } | null> {
  let base = ""
  let headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" }
  if (typeof window !== "undefined" && isPhoneWebStorage()) {
    const route = await import("@/lib/phone-window").then((m) => m.phoneHubRoute())
    if (!route.url) return null
    base = route.url.replace(/\/+$/, "")
    headers = { ...headers, ...route.headers }
  }
  return { base, headers }
}

const doFetch = (url: string, init?: RequestInit) => (fetcher ?? fetch)(url, init)

/** Tell the Mac which folders to watch. Returns each folder and whether it is on disk, or null offline. */
export async function postWatchFolders(folders: readonly string[]): Promise<{ folder: string; exists: boolean }[] | null> {
  if (!fetcher && typeof window === "undefined") return null
  try {
    const h = await hub()
    if (!h) return null
    const res = await doFetch(`${h.base}/api/folder-watch`, { method: "POST", headers: h.headers, body: JSON.stringify({ folders }) })
    if (!res.ok) return null
    return ((await res.json()) as { folders?: { folder: string; exists: boolean }[] }).folders ?? null
  } catch {
    return null
  }
}

/** Load the recorded events (last `days`). True when the copy was refreshed. */
export function refreshFolderEvents(days = 14): Promise<boolean> {
  if (!fetcher && typeof window === "undefined") return Promise.resolve(false)
  if (inFlight) return inFlight
  inFlight = (async () => {
    try {
      const h = await hub()
      if (!h) return false
      const res = await doFetch(`${h.base}/api/folder-watch?days=${days}`, { headers: h.headers })
      if (!res.ok) return false
      const rows = ((await res.json()) as { rows?: FolderEvent[] }).rows
      if (!Array.isArray(rows)) return false
      events = rows
      loadedAt = Date.now()
      return true
    } catch {
      return false
    } finally {
      inFlight = null
    }
  })()
  return inFlight
}
