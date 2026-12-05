/**
 * lib/ingest/bim-chat-resume.ts — Which page owns a queued BIM line, so a closed page's lines run once
 *
 * BIM chat's turn queue lives in the page. Before 2026-12-04 a line still queued when the page closed (a reload,
 * iOS ending the app in the background, a quit) was saved as "Not answered" and never ran; a new user lost three
 * lines that way in one setup run. Now a queued plain-text line keeps its slot (`unwaited`), and the next page runs
 * it (`resumeQueued` in `bim-chat.ts`). Two open pages must not both run it, and must not run a line the page that
 * queued it is still running: each page with queued lines writes a heartbeat, and a page takes a line only when
 * its owner's heartbeat is older than `ALIVE_MS` and no live page has claimed it.
 */

export const PAGE_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
export const ALIVE_MS = 30_000
const BEAT_MS = 10_000
const aliveKey = (page: string) => `bimchat-page-alive:${page}`
const claimKey = (slot: string) => `bimchat-resume:${slot}`

function store(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage
  } catch {
    return null
  }
}

let timer: ReturnType<typeof setInterval> | null = null

/** This page has queued lines: say so every 10 s until `quiet`. */
export function beat(now = Date.now()): void {
  store()?.setItem(aliveKey(PAGE_ID), String(now))
  if (!timer && typeof setInterval !== "undefined") timer = setInterval(() => store()?.setItem(aliveKey(PAGE_ID), String(Date.now())), BEAT_MS)
}

/** This page's queue is empty. */
export function quiet(): void {
  if (timer) clearInterval(timer)
  timer = null
  store()?.removeItem(aliveKey(PAGE_ID))
}

export function pageAlive(page: string, now = Date.now()): boolean {
  if (page === PAGE_ID) return true
  const at = Number(store()?.getItem(aliveKey(page)))
  return Number.isFinite(at) && now - at < ALIVE_MS
}

/** Take a queued line for this page. False when its owner or another live page still has it. */
export function claim(slot: string, owner: string, now = Date.now()): boolean {
  const s = store()
  if (!s) return true
  if (pageAlive(owner, now)) return owner === PAGE_ID
  const held = s.getItem(claimKey(slot))
  if (held && held !== PAGE_ID && pageAlive(held, now)) return false
  s.setItem(claimKey(slot), PAGE_ID)
  beat(now)
  return true
}

/** The line's turn is done: forget the claim. */
export function release(slot: string): void {
  store()?.removeItem(claimKey(slot))
}
