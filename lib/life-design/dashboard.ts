/**
 * lib/life-design/dashboard.ts — Health / Work / Play / Love gauges (Designing Your Life, ch. 1)
 *
 * Four gauges, each 0 (empty) to 4 (full) in quarter steps, plus one
 * sentence per area. No total and no ideal balance: the point is noticing.
 * A low or dropped gauge is a red light, and the follow-up is one question:
 * is it a design problem (you can act) or a gravity problem (a circumstance
 * you accept and steer around)?
 *
 * One dashboard per ritual period (`week:2026-W49`, `month:2026-12`). Balance
 * is judged over weeks, not a single day, so there is no day dashboard.
 */

export type LifeArea = "health" | "work" | "play" | "love"
export type LifeCause = "design" | "gravity"

export const LIFE_AREAS: { id: LifeArea; label: string; hint: string }[] = [
  { id: "health", label: "Health", hint: "Body, mind, spirit. Sleep, food, movement, space." },
  { id: "work", label: "Work", hint: "Anything you do, paid or not, household work too." },
  { id: "play", label: "Play", hint: "Done for the joy of it, not to win or to get ahead." },
  { id: "love", label: "Love", hint: "Love given and love received." },
]

export interface LifeDashboard {
  /** `${period}:${periodKey}`, the same id as the ritual's `PeriodReview`. */
  id: string
  period: string
  periodKey: string
  /** ISO time of the last edit. */
  at: string
  gauges: Partial<Record<LifeArea, number>>
  notes?: Partial<Record<LifeArea, string>>
  causes?: Partial<Record<LifeArea, LifeCause>>
}

export const GAUGE_MAX = 4
/** At or below this, a gauge is a red light. */
export const RED_LIGHT = 1
/** A drop of this much since the last dashboard is a red light too. */
export const DROP = 1

export function clampGauge(n: number): number {
  if (!Number.isFinite(n)) return 0
  return Math.min(GAUGE_MAX, Math.max(0, Math.round(n * 4) / 4))
}

export function dashboardId(period: string, periodKey: string): string {
  return `${period}:${periodKey}`
}

export function isComplete(d: Pick<LifeDashboard, "gauges"> | undefined): boolean {
  return !!d && LIFE_AREAS.every((a) => d.gauges[a.id] != null)
}

/** The dashboard of the same period type saved just before `periodKey`. */
export function previousDashboard(
  list: LifeDashboard[],
  period: string,
  periodKey: string,
): LifeDashboard | undefined {
  return list
    .filter((d) => d.period === period && d.periodKey < periodKey)
    .sort((a, b) => b.periodKey.localeCompare(a.periodKey))[0]
}

export interface RedLight {
  area: LifeArea
  value: number
  /** How far it fell since the last dashboard, when it fell. */
  drop?: number
}

/** Areas that are low, or fell by `DROP` or more since `prev`. */
export function redLights(cur: Pick<LifeDashboard, "gauges">, prev?: Pick<LifeDashboard, "gauges">): RedLight[] {
  const out: RedLight[] = []
  for (const { id } of LIFE_AREAS) {
    const v = cur.gauges[id]
    if (v == null) continue
    const before = prev?.gauges[id]
    const drop = before != null && before - v >= DROP ? before - v : undefined
    if (v <= RED_LIGHT || drop != null) out.push({ area: id, value: v, ...(drop != null ? { drop } : {}) })
  }
  return out
}

export const CAUSE_FOLLOW_UP: Record<LifeCause, string> = {
  design:
    "Something you can act on. Pick one bare-minimum step, or a small prototype that answers one question.",
  gravity:
    "A circumstance, not a problem to solve. Accept it and aim around it: which part of it can you still change?",
}

/** Last `n` values of one area for this period type, oldest first. */
export function gaugeHistory(
  list: LifeDashboard[],
  period: string,
  area: LifeArea,
  n = 8,
): { periodKey: string; value: number }[] {
  return list
    .filter((d) => d.period === period && d.gauges[area] != null)
    .sort((a, b) => a.periodKey.localeCompare(b.periodKey))
    .slice(-n)
    .map((d) => ({ periodKey: d.periodKey, value: d.gauges[area]! }))
}
