/**
 * lib/screentime/app-use.ts — When an app was used, read from the Mac Screen Time blocks
 *
 * "i was doing it on photoshop so u can use screentime to determine exactly when i stopped" names Screen Time and an
 * app. `appUse` finds that app's pen on the Screen Time scope (`st-app-…`), reads its blocks from yesterday noon to
 * now, joins gaps of 10 minutes or less into sessions, and says when it was last used. Pure; no model, no writes.
 */

import type { TimeEntry } from "@/lib/time-entries"
import type { TrackScope } from "@/lib/time-tracking-store"
import { formatLocalDateKey } from "@/lib/date-utils"

/** Blocks closer than this are one sitting. */
export const SESSION_GAP_MIN = 10

/** The line names Screen Time, or asks when an app was stopped or last used. */
export function asksScreenTime(text: string): boolean {
  return /\bscreen\s*time\b|\bactivity\s*watch\b/i.test(text) || /\bwhen\s+(?:did\s+)?i\s+(?:stop(?:ped)?|last\s+used?|quit|closed?|finish(?:ed)?)\b/i.test(text)
}

/** Words of an app name worth matching on: "Adobe Photoshop 2025" → photoshop (adobe alone is too broad). */
const BROAD = new Set(["adobe", "microsoft", "apple", "google", "app", "the", "pro", "studio", "desktop", "helper"])
const appWords = (name: string) => (name.toLowerCase().match(/[a-z][a-z0-9]{3,}/g) ?? []).filter((w) => !BROAD.has(w))

export interface AppSession {
  /** Minutes from yesterday's midnight: 0–1439 yesterday, 1440+ today. */
  start: number
  end: number
}

export interface AppUse {
  app: string
  sessions: AppSession[]
  /** The newest session's end, as a Date. */
  lastEnd: Date
  totalMin: number
}

/** The Screen Time app pens the line names, by a word of their name. */
export function namedApps(text: string, scopes: TrackScope[]): { id: string; name: string }[] {
  const scope = scopes.find((s) => s.id === "screentime")
  if (!scope) return []
  const words = new Set(text.toLowerCase().match(/[a-z][a-z0-9]{3,}/g) ?? [])
  return scope.pens.filter((p) => p.id.startsWith("st-app-") && appWords(p.name).some((w) => words.has(w))).map((p) => ({ id: p.id, name: p.name }))
}

/** One app's sessions from yesterday noon to now, or null when it has none. */
export function appUse(app: { id: string; name: string }, entries: TimeEntry[], now: Date): AppUse | null {
  const today = formatLocalDateKey(now)
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  const yesterday = formatLocalDateKey(y)
  const spans = entries
    .filter((e) => e.scopeId === "screentime" && e.penId === app.id && e.endMin > e.startMin)
    .map((e) => (e.date === today ? { start: e.startMin + 1440, end: e.endMin + 1440 } : e.date === yesterday ? { start: e.startMin, end: e.endMin } : null))
    .filter((s): s is AppSession => !!s && s.end > 720)
    .sort((a, b) => a.start - b.start)
  if (!spans.length) return null
  const sessions: AppSession[] = []
  for (const s of spans) {
    const last = sessions[sessions.length - 1]
    if (last && s.start - last.end <= SESSION_GAP_MIN) last.end = Math.max(last.end, s.end)
    else sessions.push({ ...s })
  }
  const end = sessions[sessions.length - 1]!.end
  return { app: app.name, sessions, lastEnd: new Date(y.getFullYear(), y.getMonth(), y.getDate(), 0, end), totalMin: sessions.reduce((n, s) => n + s.end - s.start, 0) }
}

const clock = (min: number) => {
  const h = Math.floor(min / 60) % 24
  return `${h % 12 || 12}:${String(min % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`
}
const length = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`)

/** "Photoshop on Screen Time, yesterday noon to now: 9:12 PM–11:40 PM, 12:05 AM–2:47 AM (4 h 10 min). Last used 2:47 AM." */
export function appUseText(use: AppUse): string {
  const shown = use.sessions.slice(-4)
  const list = shown.map((s) => `${clock(s.start)}–${clock(s.end)}`).join(", ")
  const more = use.sessions.length > shown.length ? ` and ${use.sessions.length - shown.length} earlier` : ""
  const day = use.sessions[use.sessions.length - 1]!.end >= 1440 ? "" : " yesterday"
  return `${use.app} on Screen Time, yesterday noon to now: ${list}${more} (${length(use.totalMin)}). Last used ${clock(use.sessions[use.sessions.length - 1]!.end)}${day}, so that is when you stopped.`
}
