/**
 * lib/app-health.ts — Send this user's crashes and screen opens to the hub, for the admin
 *
 * Every signed-in user's uncaught errors, unhandled promise rejections and screen changes go to
 * `POST /api/app-health` (`scripts/app-health-api.mjs`), which keeps them under that user's folder for the admin
 * dashboard's Health page. Sharing with the admin is a condition of the account (`lib/terms.mjs`). Why: with
 * more people on Brain2, a crash on someone else's phone was invisible.
 *
 * Batched: sent every 30 s and when the page hides (a `keepalive` fetch, which the user-scope shim tags with the
 * session). The same error in one page life is sent once with a count. A screen is sent when it changes. At most
 * 60 errors per page life. A 401 or 403 stops sending until the next page load (signed out, or a host that is not
 * the hub). Nothing is shown to the user; a failed send is dropped.
 */
import { defaultHubUrl } from "@/lib/auth"
import { subscribeScreenHistory } from "@/lib/screen-history-controller"
import { readScreenLocation } from "@/lib/screen-location"

export type AppHealthEvent =
  | { t: "screen"; at: string; screen: string }
  | { t: "error"; at: string; msg: string; src: string; stack: string; screen: string; count: number }

const FLUSH_MS = 30_000
const MAX_ERRORS = 60

let installed = false
let stopped = false
let queue: AppHealthEvent[] = []
const errorsByKey = new Map<string, Extract<AppHealthEvent, { t: "error" }>>()
let errorTotal = 0
let lastScreen = ""

/** "home/habits", "lists", "docs" … The main view and its first sub-tab. */
export function screenLabel(): string {
  try {
    const loc = readScreenLocation()
    const sub =
      loc.appTab === "home"
        ? loc.homeTab
        : loc.appTab === "scheduler"
          ? loc.schedulerTab
          : loc.appTab === "analytics"
            ? loc.analyticsTab
            : null
    const base = typeof window !== "undefined" && window.location.pathname.startsWith("/mobile") ? "mobile:" : ""
    return `${base}${[loc.appTab, sub, loc.itemId ? "item" : null].filter(Boolean).join("/")}`
  } catch {
    return typeof window !== "undefined" ? window.location.pathname : ""
  }
}

function deviceLabel(): string {
  if (typeof navigator === "undefined") return ""
  const ua = navigator.userAgent
  if (/iPhone|iPad/.test(ua)) return "iPhone app"
  if (/Electron/.test(ua)) return "Brain2 desktop"
  return "Browser"
}

/** Record one error. Same message and source → one event with a count. */
export function noteError(msg: string, src = "", stack = ""): void {
  const text = String(msg || "").trim()
  if (!text || stopped) return
  const key = `${text}|${src}`
  const had = errorsByKey.get(key)
  if (had) {
    had.count += 1
    if (!queue.includes(had)) queue.push(had)
    return
  }
  if (errorTotal >= MAX_ERRORS) return
  errorTotal += 1
  const ev = { t: "error" as const, at: new Date().toISOString(), msg: text.slice(0, 500), src: src.slice(0, 300), stack: String(stack || "").split("\n").slice(0, 8).join("\n").slice(0, 2000), screen: lastScreen, count: 1 }
  errorsByKey.set(key, ev)
  queue.push(ev)
}

/** Record the screen if it changed. */
export function noteScreen(screen = screenLabel()): void {
  if (!screen || screen === lastScreen || stopped) return
  lastScreen = screen
  queue.push({ t: "screen", at: new Date().toISOString(), screen })
}

/** Send what is queued. Exported for tests. */
export async function flushAppHealth(): Promise<void> {
  if (!queue.length || stopped) return
  const hub = defaultHubUrl()
  if (!hub) return
  const events = queue
  queue = []
  try {
    const res = await fetch(`${hub}/api/app-health`, {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ device: deviceLabel(), events }),
    })
    if (res.status === 401 || res.status === 403) stopped = true
  } catch {
    /* offline or hub asleep: drop it */
  }
}

/** Once per page. Safe to call again. */
export function installAppHealth(): void {
  if (installed || typeof window === "undefined") return
  installed = true
  window.addEventListener("error", (e) => {
    const src = e.filename ? `${e.filename}:${e.lineno}:${e.colno}` : ""
    noteError(e.message || String(e.error ?? "error"), src, e.error instanceof Error ? e.error.stack ?? "" : "")
  })
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason
    noteError(r instanceof Error ? `${r.name}: ${r.message}` : `Unhandled rejection: ${String(r).slice(0, 300)}`, "", r instanceof Error ? r.stack ?? "" : "")
  })
  noteScreen()
  subscribeScreenHistory(() => noteScreen())
  window.setInterval(() => void flushAppHealth(), FLUSH_MS)
  window.addEventListener("pagehide", () => void flushAppHealth())
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void flushAppHealth()
  })
}

/** Tests: forget everything. */
export function resetAppHealthForTests(): void {
  installed = false
  stopped = false
  queue = []
  errorsByKey.clear()
  errorTotal = 0
  lastScreen = ""
}

export function _queueForTests(): readonly AppHealthEvent[] {
  return queue
}
