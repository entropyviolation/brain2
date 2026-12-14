/**
 * lib/screentime/work-span.ts — "The whole time I was on Photoshop and Acrobat yesterday I was working on that" (pure)
 *
 * Why (2026-12-14, live): right after BIM closed a to-do, that line was logged word for word, with "time not
 * said". The times were already on the Mac: Screen Time blocks for those apps on that day. The line only says
 * which apps, which day, and what the time was for ("that": the to-do just closed).
 *
 * Read here, in code: the apps (Screen Time app pens the line names), the day (yesterday, a weekday, a date; today
 * when none), that the time was for a thing ("working on that", "doing it", "was for the forms"), and any words in
 * quotes ("I said 'finally finished documents'") to find in the chat as evidence. Then each app's blocks on that day
 * are joined into sittings (gaps of `SESSION_GAP_MIN` or less), all apps together.
 */
import type { TimeEntry } from "@/lib/time-entries"
import { SESSION_GAP_MIN } from "./app-use"

const FOR_THING = /\b(?:work(?:ing|ed)?|doing|did|spent|was)\s+(?:on|for|at)\s+(that|it|this|those|them|th[ea]t\s+stuff|the\s+[a-z][\w\s-]{1,40}?)(?=[\s,.!;)(]|$)|\bthat\s+was\s+(?:all\s+)?(?:for|on)\s+(?:that|it)\b/i
const ON_APP = /\b(?:on|in|using|with|in\s+the)\s+[a-z]/i

export interface WorkSpanAsk {
  /** What the time was for, as said ("that", "the forms"). */
  forWhat: string
  /** True when it points back ("that", "it") rather than naming a thing. */
  pointsBack: boolean
  /** Quoted words to look for in the chat. */
  quotes: string[]
}

/** The line says app time was spent on a thing. Null for any other line. The app pens are matched by the caller. */
export function readWorkSpan(text: string): WorkSpanAsk | null {
  const t = text.trim()
  if (!t || t.length > 400 || /\?\s*$/.test(t) || !ON_APP.test(t)) return null
  const m = FOR_THING.exec(t)
  if (!m) return null
  const forWhat = (m[1] ?? "that").trim()
  const quotes = [...t.matchAll(/["“'‘]([^"”'’]{6,120})["”'’]/g)].map((q) => q[1]!.trim())
  return { forWhat, pointsBack: /^(?:that|it|this|those|them|th[ea]t\s+stuff)$/i.test(forWhat), quotes }
}

export interface Sitting {
  startMin: number
  endMin: number
  apps: string[]
}

/** The apps' Screen Time blocks on `date`, joined into sittings. Apps used at once count once. */
export function sittingsOn(date: string, apps: readonly { id: string; name: string }[], entries: readonly TimeEntry[], gap = SESSION_GAP_MIN): Sitting[] {
  const names = new Map(apps.map((a) => [a.id, a.name]))
  const blocks = entries
    .filter((e) => e.scopeId === "screentime" && e.date === date && names.has(e.penId) && e.endMin > e.startMin)
    .sort((a, b) => a.startMin - b.startMin)
  const out: Sitting[] = []
  for (const b of blocks) {
    const last = out[out.length - 1]
    const app = names.get(b.penId)!
    if (last && b.startMin - last.endMin <= gap) {
      last.endMin = Math.max(last.endMin, b.endMin)
      if (!last.apps.includes(app)) last.apps.push(app)
    } else out.push({ startMin: b.startMin, endMin: b.endMin, apps: [app] })
  }
  return out
}

const words = (s: string) => new Set(s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [])

/** Chat lines that say the quoted words (most of them), for the fold. */
export function quotedLines<L extends { text: string }>(quotes: readonly string[], lines: readonly L[]): L[] {
  if (!quotes.length) return []
  return lines.filter((l) =>
    quotes.some((q) => {
      const want = [...words(q)]
      if (!want.length) return false
      const have = words(l.text)
      return want.filter((w) => have.has(w)).length / want.length >= 0.6
    }),
  )
}

export const clockOf = (min: number) => {
  const h = Math.floor(min / 60) % 24
  return `${h % 12 || 12}:${String(min % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`
}
export const lengthOf = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`)
