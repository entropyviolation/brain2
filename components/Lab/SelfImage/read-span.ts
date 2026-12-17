/**
 * components/Lab/SelfImage/read-span.ts — The span a Self-image read covers
 *
 * Presets end today. Dates is an inclusive range, swapped if the ends are backwards. All time starts at the
 * earliest chat line on the device, or ten years back when there is none, so a read can take the whole chat
 * without walking every day since year zero.
 */
import { formatLocalDateKey } from "@/lib/date-utils"

export const SPAN_PRESETS = [
  { id: "30", label: "30 days", days: 30 },
  { id: "120", label: "120 days", days: 120 },
  { id: "180", label: "6 months", days: 182 },
  { id: "365", label: "1 year", days: 365 },
  { id: "all", label: "All time", days: null },
  { id: "dates", label: "Dates", days: null },
] as const

export type SpanId = (typeof SPAN_PRESETS)[number]["id"]

const DAY = 86_400_000
const ALL_TIME_DAYS = 3650

export function localDay(iso: string): string | null {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return formatLocalDateKey(d)
}

function shift(day: string, delta: number): string {
  const [y, m, d] = day.split("-").map(Number)
  return formatLocalDateKey(new Date(y!, (m ?? 1) - 1, (d ?? 1) + delta, 12))
}

export function daysInSpan(from: string, to: string): number {
  const [y, m, d] = from.split("-").map(Number)
  const [y2, m2, d2] = to.split("-").map(Number)
  const a = new Date(y!, (m ?? 1) - 1, d ?? 1, 12).getTime()
  const b = new Date(y2!, (m2 ?? 1) - 1, d2 ?? 1, 12).getTime()
  if (Number.isNaN(a) || Number.isNaN(b)) return 1
  return Math.round((b - a) / DAY) + 1
}

export function earliestChatDay(lines: readonly { at: string }[]): string | null {
  let best: string | null = null
  for (const line of lines) {
    const day = localDay(line.at)
    if (!day) continue
    if (!best || day < best) best = day
  }
  return best
}

export function inSpan(at: string, from: string, to: string): boolean {
  const day = localDay(at)
  return !!day && day >= from && day <= to
}

/** Inclusive `from` / `to` for the preset or the date fields. */
export function spanBounds(opts: {
  id: SpanId
  today: string
  customFrom?: string
  customTo?: string
  earliest?: string | null
}): { from: string; to: string; days: number; label: string } {
  const today = /^\d{4}-\d{2}-\d{2}$/.test(opts.today) ? opts.today : formatLocalDateKey(new Date())
  if (opts.id === "dates") {
    const rawFrom = opts.customFrom && /^\d{4}-\d{2}-\d{2}$/.test(opts.customFrom) ? opts.customFrom : shift(today, -29)
    const rawTo = opts.customTo && /^\d{4}-\d{2}-\d{2}$/.test(opts.customTo) ? opts.customTo : today
    const from = rawFrom <= rawTo ? rawFrom : rawTo
    const to = rawFrom <= rawTo ? rawTo : rawFrom
    return { from, to, days: daysInSpan(from, to), label: `${from} → ${to}` }
  }
  if (opts.id === "all") {
    const floor = shift(today, -(ALL_TIME_DAYS - 1))
    const from = opts.earliest && opts.earliest < floor ? opts.earliest : opts.earliest && opts.earliest <= today ? opts.earliest : floor
    const start = from <= today ? from : today
    return { from: start, to: today, days: daysInSpan(start, today), label: `All time · ${start} → ${today}` }
  }
  const preset = SPAN_PRESETS.find((p) => p.id === opts.id)
  const n = preset?.days ?? 120
  const from = shift(today, -(n - 1))
  return { from, to: today, days: n, label: preset?.label ?? "120 days" }
}
