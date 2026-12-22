/**
 * lib/ops-bimby/last.ts — "When did I last work on X?" and the follow-ups after it (pure)
 *
 * Why (2026-12-14, live): "when did I last work on brain2?" was answered from a kept note about a different
 * project (a tide clock app) that happened to share words. When you worked on something is in Tracking: the
 * operation's pens, its clocked items, its logs. A note says what a page says, not when you did things.
 *
 * - `readLastAsk`: the question, and the name it asks about.
 * - `readFollowUp`: "for how long?", "how many hours?" (`long`); "what did I get done?", "what did I do?" (`done`).
 * - `sittings`: a day's blocks joined into sittings, so "2:10–5:40 PM" reads as one stretch.
 */

const LAST = /\b(?:when\s+(?:did|was|were)\s+(?:i|we)\s+last\s+(?:work(?:ing|ed)?|do(?:ing)?|touch(?:ed)?|spend\s+time)\s+(?:on|at|with)|when\s+(?:was|is)\s+the\s+last\s+time\s+(?:i|we)\s+(?:work(?:ed)?|did\s+anything|touched|spent\s+time)\s+(?:on|at|with)|last\s+time\s+(?:i|we)\s+(?:worked|did\s+anything|touched)\s+(?:on|at|with)|how\s+long\s+(?:since|ago\s+(?:did|was))\s+(?:i|we)\s+(?:last\s+)?(?:work(?:ed)?|touched)\s+(?:on)?)\s+(.+?)\s*[?.!]*$/i

/** The name asked about in "when did I last work on brain2?", or null. */
export function readLastAsk(text: string): string | null {
  const t = text.trim()
  if (!t || t.length > 200) return null
  const m = LAST.exec(t)
  if (!m) return null
  const name = m[1]!.replace(/^(?:the|my|our)\s+/i, "").replace(/\s+(?:project|operation|op)$/i, "").trim()
  return name.length >= 2 ? name : null
}

const WHEN_DAY = /^\s*(?:so\s+|ok(?:ay)?\s+)?when\s+(?:did|have)\s+(?:i|we)\s+(?:work(?:ed)?|been\s+working)\s+on\s+(.+?)\s+(today|yesterday|this\s+morning|this\s+afternoon|tonight)\s*[?.!]*$/i

/**
 * "When did I work on the lighthouse film today?" (2026-12-20): the name and the day asked about, `today` or
 * `yesterday`. A morning or afternoon is today. Null for anything else.
 */
export function readWhenAsk(text: string): { name: string; day: "today" | "yesterday" } | null {
  const t = text.trim()
  if (!t || t.length > 200) return null
  const m = WHEN_DAY.exec(t)
  if (!m) return null
  const name = m[1]!.replace(/^(?:the|my|our)\s+/i, "").replace(/\s+(?:project|operation|op)$/i, "").trim()
  if (name.length < 2) return null
  return { name, day: /yesterday/i.test(m[2]!) ? "yesterday" : "today" }
}

export type FollowUp = "long" | "done"

/** A short follow-up to a "last worked" answer. Null for anything else. */
export function readFollowUp(text: string): FollowUp | null {
  const t = text.trim().toLowerCase()
  if (!t || t.length > 80) return null
  if (/^(?:and\s+|so\s+|ok(?:ay)?\s+)?(?:for\s+)?how\s+(?:long|much\s+time|many\s+(?:hours|minutes|hrs))\b|^for\s+how\s+long\b|^how\s+long\s+(?:was\s+(?:it|that)|for)\b/.test(t)) return "long"
  if (/^(?:and\s+|so\s+|ok(?:ay)?\s+)?what\s+(?:did\s+i|did\s+we|got|was)\s+(?:get\s+)?(?:done|do|did|finish(?:ed)?|accomplish(?:ed)?|work(?:ed)?\s+on)\b|^what\s+did\s+i\s+get\s+done\b|^what\s+got\s+done\b|^what\s+was\s+(?:i|it)\s+(?:doing|working\s+on)\b/.test(t)) return "done"
  return null
}

export interface Block {
  date: string
  startMin: number
  endMin: number
  title?: string
  notes?: string
}

export interface Sitting {
  startMin: number
  endMin: number
  titles: string[]
}

/** One day's blocks joined into sittings (gaps of `gap` minutes or less). */
export function sittings(blocks: readonly Block[], date: string, gap = 15): Sitting[] {
  const day = blocks.filter((b) => b.date === date && b.endMin > b.startMin).sort((a, b) => a.startMin - b.startMin)
  const out: Sitting[] = []
  for (const b of day) {
    const last = out[out.length - 1]
    const title = b.title?.trim()
    if (last && b.startMin - last.endMin <= gap) {
      last.endMin = Math.max(last.endMin, b.endMin)
      if (title && !last.titles.includes(title)) last.titles.push(title)
    } else out.push({ startMin: b.startMin, endMin: b.endMin, titles: title ? [title] : [] })
  }
  return out
}

/** Minutes covered once, however the sittings overlap. */
export const sittingMinutes = (s: readonly Sitting[]) => s.reduce((n, x) => n + x.endMin - x.startMin, 0)

export const clock = (min: number) => {
  const h = Math.floor(min / 60) % 24
  return `${h % 12 || 12}:${String(min % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`
}
export const length = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`)

/** "yesterday (Sat, Dec 12)", "today (…)", "Thu, Dec 10 (4 days ago)". */
export function dayWords(date: string, now: Date): string {
  const d = new Date(`${date}T12:00:00`)
  const nice = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
  const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12).getTime() - d.getTime()) / 86_400_000)
  return days <= 0 ? `today (${nice})` : days === 1 ? `yesterday (${nice})` : `${nice} (${days} days ago)`
}

/** A told "what I got done" line: a statement, not a question or a new ask. */
export function looksLikeDoneTell(text: string): boolean {
  const t = text.trim()
  return t.length >= 4 && t.length <= 400 && !/\?\s*$/.test(t) && !/^(?:what|when|where|who|why|how|which|is|are|did|do|does|can|could|should|would)\b/i.test(t)
}
