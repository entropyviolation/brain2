/**
 * components/Home/ToDo/span-lens.ts — Season and Year lenses
 *
 * Season and Year are lenses over tasks already scheduled inside that span.
 * They share one list (Required, then Assigned) and one load panel. Day, week,
 * and month keep the period ledger. The desk and the phone page both read this.
 */
import { taskScheduledInYear, type SchedulableFields } from "@/lib/date-utils"
import { quarterKey, quarterLabel, quarterStartDate, seasonOfDate, shiftQuarter, taskTouchesQuarter } from "@/lib/seasons"

export type SpanTab = "quarter" | "year"

export function isSpanTab(tab: string): tab is SpanTab {
  return tab === "quarter" || tab === "year"
}

/** `YYYY-Qn` for a season, `YYYY` for a year. Same keys as `periodKeyFor`. */
export function spanKey(tab: SpanTab, date: Date): string {
  return tab === "year" ? String(date.getFullYear()) : quarterKey(date)
}

/** "Quarter 2026 Q4 (Winter)" or "Year 2026". */
export function spanLabel(tab: SpanTab, key: string): string {
  return tab === "year" ? `Year ${key}` : quarterLabel(key)
}

/** The word on the key and in sentences: "season" or "year". */
export function spanWord(tab: SpanTab): "season" | "year" {
  return tab === "year" ? "year" : "season"
}

/**
 * Season: a day, week, or month in the quarter (year-only rows stay on the year).
 * Year: `scheduledYear`, or a day, week, month, or deadline in that year.
 */
export function taskTouchesSpan(task: SchedulableFields, tab: SpanTab, key: string): boolean {
  return tab === "year" ? taskScheduledInYear(task, key) : taskTouchesQuarter(task, key)
}

export function shiftSpan(tab: SpanTab, date: Date, delta: number): Date {
  return tab === "year" ? new Date(date.getFullYear() + delta, 0, 1) : shiftQuarter(date, delta)
}

/** Nameplate text: "Winter" or "2026". */
export function spanSubLabel(tab: SpanTab, date: Date): string {
  return tab === "year" ? String(date.getFullYear()) : seasonOfDate(date).replace(/^./, (c) => c.toUpperCase())
}

/** Today while the span is current, else the span's first day. Logged done work and month adds use it. */
export function spanAnchorDate(tab: SpanTab, focusedDate: Date, now: Date = new Date()): Date {
  if (spanKey(tab, focusedDate) === spanKey(tab, now)) return now
  return tab === "year" ? new Date(focusedDate.getFullYear(), 0, 1) : quarterStartDate(focusedDate)
}

/**
 * Where a task added on a span lens lands. Season: this month while the season
 * is current, else its first month. Year: `scheduledYear` on that year.
 */
export function spanPlacement(tab: SpanTab, focusedDate: Date, now: Date = new Date()): { period: "month" | "year"; date: Date } {
  return { period: tab === "year" ? "year" : "month", date: spanAnchorDate(tab, focusedDate, now) }
}
