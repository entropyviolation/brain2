/**
 * components/Mobile/keyboard/deck-log.ts — A flight recorder for the keycap deck, to find out why it crashes.
 *
 * Three kinds of trouble are caught and sent to the Mac (`/api/phone-kb-log` → `data/phone-kb-close-log.jsonl`,
 * one JSON line each, `kind` set), and kept in `localStorage` `m-kb-crash-log` (last 20) for Safari's inspector:
 *
 * - **`exit`**: the last page ended without unloading. A web view crash (WebKit's content process dies; the
 *   app reloads the page) or the app being killed leaves the page's alive mark behind; the next start finds it.
 *   `hidden: true` means it ended in the background, where iOS reclaims memory as it likes.
 * - **`js-error`**: an uncaught error or rejection while the deck was up or just used.
 * - **`deck-error`**: a key, the deck's render, or dictation threw. The deck catches it and carries on.
 *
 * Each report carries the crumbs before it: field opens and closes, board swaps, key kinds (never the letters),
 * the mic, the text menu, and iOS memory warnings (`BrainKeyboard.lastExit` adds the native side). No typed
 * text is ever recorded.
 */

const ALIVE_KEY = "m-kb-alive"
export const DECK_CRASH_LOG_KEY = "m-kb-crash-log"
const CRUMBS = 30
const SENT_CRUMBS = 25
/** A JS error this soon after deck use is counted as the deck's. */
const RECENT_MS = 10_000
const MAX_REPORTS_PER_PAGE = 8

type Crumb = { at: string; what: string; n?: number }
type Alive = { page: string; started: string; hidden: boolean; deck: boolean; field: string; crumbs: Crumb[] }

const state: { alive: Alive | null; lastUse: number; reports: number; writeTimer: number } = {
  alive: null,
  lastUse: 0,
  reports: 0,
  writeTimer: 0,
}

function clock(date = new Date()): string {
  return date.toISOString().slice(11, 23)
}

function store(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage
  } catch {
    return null
  }
}

function writeAlive(now = false): void {
  const alive = state.alive
  if (!alive) return
  const save = () => {
    state.writeTimer = 0
    try {
      store()?.setItem(ALIVE_KEY, JSON.stringify(alive))
    } catch {
      /* full or blocked: the recorder is a convenience */
    }
  }
  if (now) {
    if (state.writeTimer) window.clearTimeout(state.writeTimer)
    save()
    return
  }
  if (!state.writeTimer) state.writeTimer = window.setTimeout(save, 400)
}

/** Note one thing the deck did. Repeats in a row fold into a count (`key letter ×12`). */
export function crumb(what: string): void {
  state.lastUse = Date.now()
  const alive = state.alive
  if (!alive) return
  const last = alive.crumbs[alive.crumbs.length - 1]
  if (last && last.what === what) last.n = (last.n ?? 1) + 1
  else alive.crumbs.push({ at: clock(), what })
  if (alive.crumbs.length > CRUMBS) alive.crumbs.splice(0, alive.crumbs.length - CRUMBS)
  writeAlive()
}

/** The deck opened on a field, or closed. */
export function deckState(open: boolean, field: string): void {
  if (state.alive) {
    state.alive.deck = open
    state.alive.field = open ? field : ""
  }
  crumb(open ? `open ${field}` : "close")
  writeAlive(true)
}

function crumbsText(list: Crumb[], count = SENT_CRUMBS): string[] {
  return list.slice(-count).map((c) => `${c.at} ${c.what}${c.n && c.n > 1 ? ` ×${c.n}` : ""}`)
}

/** The last few crumbs of this page, for a close note. */
export function recentCrumbs(count = 12): string[] {
  return crumbsText(state.alive?.crumbs ?? [], count)
}

/** Keep a report on the phone and send it to the Mac. */
export function report(kind: "exit" | "js-error" | "deck-error" | "system-keyboard", extra: Record<string, unknown>): void {
  if (state.reports >= MAX_REPORTS_PER_PAGE) return
  state.reports++
  const entry = {
    at: new Date().toISOString(),
    kind,
    deckOpen: state.alive?.deck ?? false,
    field: state.alive?.field ?? "",
    ...extra,
    crumbs: (extra.crumbs as string[] | undefined) ?? crumbsText(state.alive?.crumbs ?? []),
  }
  const s = store()
  try {
    const log = JSON.parse(s?.getItem(DECK_CRASH_LOG_KEY) || "[]") as unknown[]
    log.push(entry)
    s?.setItem(DECK_CRASH_LOG_KEY, JSON.stringify(log.slice(-20)))
  } catch {
    /* the log is a convenience */
  }
  sendToMac(entry)
}

/** Lines the Mac did not take (away from home Wi-Fi, dev server down), sent with the next one that goes. */
export const DECK_UNSENT_KEY = "m-kb-unsent"
const UNSENT_MAX = 40

/** Fit one entry under the Mac's 4000-character cap. Exported for tests. */
export function macBody(entry: Record<string, unknown>): string {
  let body = JSON.stringify(entry)
  if (body.length > 3900 && Array.isArray(entry.crumbs)) body = JSON.stringify({ ...entry, crumbs: (entry.crumbs as string[]).slice(-10) })
  if (body.length > 3900) body = JSON.stringify({ ...entry, crumbs: [], stack: String(entry.stack ?? "").slice(0, 400) })
  return body
}

function unsent(): string[] {
  try {
    const list = JSON.parse(store()?.getItem(DECK_UNSENT_KEY) || "[]") as unknown
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : []
  } catch {
    return []
  }
}

function keepUnsent(list: string[]): void {
  try {
    if (list.length) store()?.setItem(DECK_UNSENT_KEY, JSON.stringify(list.slice(-UNSENT_MAX)))
    else store()?.removeItem(DECK_UNSENT_KEY)
  } catch {
    /* the log is a convenience */
  }
}

let sending = false

/**
 * One line to the Mac's deck log (`data/phone-kb-close-log.jsonl`). A line the Mac does not take waits in
 * `m-kb-unsent` and goes with the next send, so a close away from home still reaches the log.
 */
export function sendToMac(entry?: Record<string, unknown>): void {
  if (!iosApp()) return
  const queue = unsent()
  if (entry) queue.push(macBody(entry))
  keepUnsent(queue)
  if (sending || queue.length === 0) return
  sending = true
  void import("@/lib/phone-window")
    .then(async ({ phoneHubRoute }) => {
      const { url, headers } = await phoneHubRoute()
      if (!url) return
      for (const body of unsent()) {
        const answer = await fetch(`${url}/api/phone-kb-log`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body })
        if (!answer.ok) return
        keepUnsent(unsent().filter((line) => line !== body))
      }
    })
    .catch(() => undefined)
    .finally(() => {
      sending = false
    })
}

function iosApp(): boolean {
  return typeof navigator !== "undefined" && /iPhone|iPad|iPod/i.test(navigator.userAgent)
}

function errorFields(error: unknown): { message: string; stack: string } {
  if (error instanceof Error) return { message: `${error.name}: ${error.message}`.slice(0, 300), stack: (error.stack ?? "").slice(0, 800) }
  return { message: String(error).slice(0, 300), stack: "" }
}

/** A deck part threw. Noted, never rethrown. */
export function deckError(where: string, error: unknown): void {
  crumb(`threw in ${where}`)
  report("deck-error", { where, ...errorFields(error) })
}

/** Run one deck action; an error is noted instead of breaking the deck. */
export function guarded<T>(where: string, run: () => T): T | undefined {
  try {
    return run()
  } catch (error) {
    deckError(where, error)
    return undefined
  }
}

/** What the last page left behind, if it ended without unloading. Exported for tests. */
export function leftover(raw: string | null): Alive | null {
  if (!raw) return null
  try {
    const alive = JSON.parse(raw) as Alive
    return alive && typeof alive.page === "string" && Array.isArray(alive.crumbs) ? alive : null
  } catch {
    return null
  }
}

const NATIVE_CRUMBS: Record<string, string> = {
  brain2SystemKeyboardShow: "iOS keyboard shown",
  brain2SystemKeyboardHide: "iOS keyboard hidden",
  brain2AppResign: "app left active",
  brain2AppActive: "app active",
}

let installed = 0
let uninstall: () => void = () => undefined

/**
 * Start the recorder for this page: report an unclean end of the last one, mark this one alive, and listen
 * for errors, hiding and unloading. Safe to call from more than one mount; the last one out stops it.
 */
export function installDeckLog(nativeExit?: () => Promise<Record<string, unknown> | null>): () => void {
  installed++
  if (installed > 1) return releaseOne
  if (typeof window === "undefined") return releaseOne
  const s = store()
  const before = leftover(s?.getItem(ALIVE_KEY) ?? null)
  state.alive = { page: Math.random().toString(36).slice(2, 8), started: new Date().toISOString(), hidden: document.visibilityState === "hidden", deck: false, field: "", crumbs: [] }
  state.reports = 0
  writeAlive(true)

  void (async () => {
    const native = nativeExit ? await nativeExit().catch(() => null) : null
    if (!before && !native?.exception) return
    report("exit", {
      reason: before ? (before.hidden ? "ended in the background without unloading" : "ended on screen without unloading (web view crash or reload)") : "app threw natively",
      lastPage: before?.page ?? "",
      lastStarted: before?.started ?? "",
      deckOpen: before?.deck ?? false,
      field: before?.field ?? "",
      hidden: before?.hidden ?? false,
      native: native ?? undefined,
      crumbs: crumbsText(before?.crumbs ?? []),
    })
  })()

  const onError = (event: ErrorEvent) => {
    if (!(state.alive?.deck || Date.now() - state.lastUse < RECENT_MS)) return
    const { message, stack } = errorFields(event.error ?? event.message)
    report("js-error", { message, stack, source: `${event.filename ?? ""}:${event.lineno ?? 0}:${event.colno ?? 0}` })
  }
  const onRejection = (event: PromiseRejectionEvent) => {
    if (!(state.alive?.deck || Date.now() - state.lastUse < RECENT_MS)) return
    report("js-error", { rejection: true, ...errorFields(event.reason) })
  }
  const onVisibility = () => {
    if (!state.alive) return
    state.alive.hidden = document.visibilityState === "hidden"
    crumb(state.alive.hidden ? "app hidden" : "app shown")
    writeAlive(true)
  }
  // A clean end: the mark goes, so the next start reports nothing.
  const onPageHide = () => {
    if (state.writeTimer) window.clearTimeout(state.writeTimer)
    state.writeTimer = 0
    try {
      s?.removeItem(ALIVE_KEY)
    } catch {
      /* nothing to do */
    }
  }
  // A bfcache restore comes back alive.
  const onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted) writeAlive(true)
  }
  const onMemory = () => crumb("iOS memory warning")
  // Native signals (AppViewController.swift). The system keyboard showing while the deck is up means a field
  // was focused unarmed; leaving active (a banner, Control Center, a call) blurs the page without a tap.
  const onNative = (event: Event) => {
    const what = NATIVE_CRUMBS[event.type]
    if (!what) return
    crumb(what)
    if (event.type === "brain2SystemKeyboardShow" && state.alive?.deck) report("system-keyboard", { reason: "iOS keyboard showed over the deck" })
  }
  // Lines that missed the Mac last time go now.
  sendToMac()

  window.addEventListener("error", onError)
  window.addEventListener("unhandledrejection", onRejection)
  document.addEventListener("visibilitychange", onVisibility)
  window.addEventListener("pagehide", onPageHide)
  window.addEventListener("pageshow", onPageShow)
  window.addEventListener("brain2MemoryWarning", onMemory)
  for (const name of Object.keys(NATIVE_CRUMBS)) window.addEventListener(name, onNative)
  uninstall = () => {
    for (const name of Object.keys(NATIVE_CRUMBS)) window.removeEventListener(name, onNative)
    window.removeEventListener("error", onError)
    window.removeEventListener("unhandledrejection", onRejection)
    document.removeEventListener("visibilitychange", onVisibility)
    window.removeEventListener("pagehide", onPageHide)
    window.removeEventListener("pageshow", onPageShow)
    window.removeEventListener("brain2MemoryWarning", onMemory)
    onPageHide()
    state.alive = null
  }
  return releaseOne
}

function releaseOne(): void {
  if (installed === 0) return
  installed--
  if (installed === 0) uninstall()
}
