/**
 * lib/plan-bimby/day/schedule.ts — Order the day and see whether it fits (pure)
 *
 * `orderDay` runs once, when the plan is built: urgent first, then must, important, the rest, each in spoken
 * order, and a thing that waits on another goes after it. After that the order is the person's. `layout`
 * puts the rows end to end from now and says which ones run past the end of the day.
 */

import { span } from "./estimate"
import type { DayItem, DayPlan, DayTier } from "./types"

const RANK: Record<DayTier, number> = { must: 0, important: 1, rest: 2 }
export const DEFAULT_UNTIL = "23:00"

export function orderDay<T extends Pick<DayItem, "id" | "tier" | "urgent" | "after">>(items: T[]): T[] {
  const sorted = items.map((item, i) => ({ item, i })).sort((a, b) => Number(b.item.urgent) - Number(a.item.urgent) || RANK[a.item.tier] - RANK[b.item.tier] || a.i - b.i).map((x) => x.item)
  // A thing that waits on another moves to just after it. Bounded, so a loop of waits cannot spin.
  for (let pass = 0; pass < sorted.length; pass++) {
    let moved = false
    for (const item of [...sorted]) {
      if (!item.after) continue
      const at = sorted.indexOf(item)
      const dep = sorted.findIndex((x) => x.id === item.after)
      if (dep > at) {
        sorted.splice(at, 1)
        sorted.splice(sorted.findIndex((x) => x.id === item.after) + 1, 0, item)
        moved = true
      }
    }
    if (!moved) break
  }
  return sorted
}

const toMin = (hhmm: string): number => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim())
  return m ? Math.min(24 * 60, Number(m[1]) * 60 + Number(m[2])) : 23 * 60
}
export const hhmm = (min: number): string => `${String(Math.floor((((min % 1440) + 1440) % 1440) / 60)).padStart(2, "0")}:${String(((min % 1440) + 1440) % 1440 % 60).padStart(2, "0")}`

/** The end of the day when none is given: 23:00, or midnight once it is past 22:00. */
export function defaultUntil(now: Date): string {
  return now.getHours() >= 22 ? "23:59" : DEFAULT_UNTIL
}

export interface Row {
  id: string
  /** Minutes from midnight. */
  start: number
  end: number
  /** Ends after the day does. */
  over: boolean
}

export interface Layout {
  rows: Row[]
  /** Minutes from now to the end of the day. */
  left: number
  need: number
  mustNeed: number
  /** Titles that run past the end, lowest weight first. */
  overflow: string[]
  lines: string[]
}

/** A plan made between midnight and 05:00 is for the day after sleep: its rows start here. */
export const AFTER_SLEEP = "10:00"
/**
 * A night plan that says it runs now: "plan for now", "rn", "stay up", "all night", "tonight", "pulling an
 * all-nighter", "before Ada wakes up". 2026-12-13: such a plan at 4:32 AM was started "10:00 after you sleep".
 */
export const STARTS_NOW =
  /\b(?:plan\s+for\s+(?:now|rn)|plan\s+(?:now|rn)|right\s+now|rn|stay(?:ing)?\s+up|up\s+all\s+n(?:igh)?ite?|all\s+n(?:igh)?ite?|all[\s-]?nighter|tonight|tn|before\s+(?:\p{L}+\s+){1,2}(?:wakes?|gets?)\s+up|before\s+(?:\p{L}+\s+)?(?:wakes|is\s+up))\b/iu

/** Before 5 AM a plan starts after sleep, unless the line says it runs now. */
export function defaultFrom(now: Date, said = ""): string | undefined {
  if (said && STARTS_NOW.test(said)) return undefined
  return now.getHours() < 5 ? AFTER_SLEEP : undefined
}

/** A due word ("this week", "friday", "tomorrow") → the last local date it allows, or null. */
export function dueDate(said: string, now: Date): string | null {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const w = said.toLowerCase()
  const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]
  if (w === "tomorrow") d.setDate(d.getDate() + 1)
  else if (w === "this week" || w === "this weekend") d.setDate(d.getDate() + ((7 - d.getDay()) % 7))
  else if (w === "next week") d.setDate(d.getDate() + ((7 - d.getDay()) % 7) + 7)
  else if (days.includes(w)) d.setDate(d.getDate() + ((days.indexOf(w) - d.getDay() + 7) % 7))
  else return null
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

export function layout(plan: Pick<DayPlan, "items" | "until" | "from">, now: Date): Layout {
  const nowMin = Math.ceil((now.getHours() * 60 + now.getMinutes()) / 5) * 5
  const start = plan.from ? Math.max(nowMin, toMin(plan.from)) : nowMin
  const end = toMin(plan.until)
  const open = plan.items.filter((i) => !i.doneAt)
  let at = start
  const rows: Row[] = open.map((item) => {
    // A row the likely day moved waits until its hour. It never starts before the row ahead of it.
    const begin = item.startAt ? Math.max(at, toMin(item.startAt)) : at
    const row = { id: item.id, start: begin, end: begin + item.estimate.minutes, over: begin + item.estimate.minutes > end }
    at = row.end
    return row
  })
  const left = Math.max(0, end - start)
  const need = open.reduce((n, i) => n + i.estimate.minutes, 0)
  const mustNeed = open.filter((i) => i.tier === "must").reduce((n, i) => n + i.estimate.minutes, 0)
  const lines: string[] = [`${plan.from && start > nowMin ? `From ${hhmm(start)}, ` : ""}${span(left)} until ${plan.until}. Everything needs ${span(need)}${open.some((i) => i.tier === "must") ? `; the musts need ${span(mustNeed)}` : ""}.`]
  // What to let go of when it does not fit: lowest weight first, last in the order first.
  const overflow: string[] = []
  if (need > left) {
    let spare = need - left
    for (const item of [...open].reverse().sort((a, b) => RANK[b.tier] - RANK[a.tier])) {
      if (spare <= 0 || item.tier === "must") break
      overflow.push(item.title)
      spare -= item.estimate.minutes
    }
    if (mustNeed > left) lines.push(`The musts alone do not fit: ${span(mustNeed - left)} over. Shorten one, or move the end of the day.`)
    else lines.push(`It does not all fit: ${span(need - left)} over. First to let go: ${overflow.join(", ")}.`)
  } else if (rows.some((r) => r.over)) {
    const pushed = rows.flatMap((r) => {
      const item = open.find((i) => i.id === r.id)
      return r.over && item ? [item.title] : []
    })
    lines.push(`The work fits, and ${pushed.join(", ")} still starts past ${plan.until}.`)
  } else {
    lines.push(`It fits, with ${span(left - need)} spare.`)
  }
  return { rows, left, need, mustNeed, overflow, lines }
}

const UNIT_MIN = (unit: string): number => (/^h/i.test(unit) ? 60 : 1)

/**
 * The end of a short window the person names: "I have 40 minutes before soundcheck", "got an hour",
 * "half an hour left", "until 5:30", "before soundcheck at 5:30pm". Null when none is said. A clock with no
 * am or pm is the next time it comes round after now. Never past 23:59 and never before now.
 * Why: on 2026-12-03 "I have 40 minutes before soundcheck" was planned until 23:00.
 */
export function windowUntil(text: string, now: Date): { until: string; said: string } | null {
  const nowMin = now.getHours() * 60 + now.getMinutes()
  const cap = (end: number) => (end > nowMin ? hhmm(Math.min(end, 23 * 60 + 59)) : null)
  const dur =
    /\b(?:i\s+(?:only\s+|just\s+)?(?:have|got)|i(?:'|’)?ve\s+(?:only\s+|just\s+)?got|(?:only|just)\s+(?:have\s+|got\s+)?|there(?:'|’)?s|got|with)\s+(?:about\s+|like\s+|around\s+|roughly\s+)?(half\s+an?|an?|\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b(?:\s+(?:left|free|spare|to\s+kill|before|until|till|til)\b[^.,;!?]{0,40})?/i.exec(
      text,
    ) ?? /\b(half\s+an?|an?|\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\s+(?:left|free|before|until|till|til)\b[^.,;!?]{0,40}/i.exec(text)
  if (dur) {
    const n = /^half/i.test(dur[1]!) ? 0.5 : /^an?$/i.test(dur[1]!) ? 1 : Number(dur[1])
    const minutes = Math.round(n * UNIT_MIN(dur[2]!))
    const until = minutes > 0 && minutes <= 16 * 60 ? cap(nowMin + minutes) : null
    if (until) return { until, said: dur[0].trim() }
  }
  const clock = /\b(until|till|til|before|by)\s+(?:[a-z][a-z' ]{0,30}?\s+(?:at|@)\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?(?![\d/])/i.exec(text)
  if (clock && (clock[3] || clock[4] || /^(?:until|till|til)$/i.test(clock[1]!))) {
    let h = Number(clock[2])
    const m = Number(clock[3] ?? 0)
    if (h > 23 || m > 59) return null
    const ap = clock[4]?.[0]?.toLowerCase()
    if (ap === "p" && h < 12) h += 12
    if (ap === "a" && h === 12) h = 0
    if (!ap && h < 12 && h * 60 + m <= nowMin) h += 12
    const until = cap(h * 60 + m)
    if (until) return { until, said: clock[0].trim() }
  }
  return null
}
