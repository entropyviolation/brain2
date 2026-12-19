/** Room types: goals. Split from the old lib/types.ts; import from "@/lib/types". */

// ===========================================================================
// Objectives & Goals (redesigned)
// ===========================================================================
//
// Objectives are *all-time, aspirational life directions* — qualitative, with
// no inherent target or deadline (e.g. "Read a lot", "Be healthy"). They can be
// **prioritized** for a given period (day/week/month/year), which carries a
// user-set points multiplier on contributing actions.
//
// Goals are *quantifiable metrics* over a period that move you toward one or
// more Objectives (no goal without an objective) — e.g. "Read 20 books this
// year". Tasks can contribute to goals (incrementing their value) and/or
// objectives (earning stacking point multipliers).

/** Periods an objective can be prioritized for (and reviewed against). */
export type PriorityPeriod = "day" | "week" | "month" | "quarter" | "year"

/**
 * A period-scoped prioritization of an objective. While the current date falls
 * within `period`/`periodKey`, contributing actions earn `multiplier`× points.
 */
export interface ObjectivePriority {
  period: PriorityPeriod
  /** day=YYYY-MM-DD, week=getWeekString, month=YYYY-MM, quarter=YYYY-Qn, year=YYYY. */
  periodKey: string
  /** User-set points multiplier for actions serving this objective this period. */
  multiplier: number
}

/** A written end-of-period analysis of progress on one objective. */
export interface ObjectiveReview {
  /** `${period}:${periodKey}`. */
  id: string
  period: PriorityPeriod
  periodKey: string
  /** Free-text analysis of success in furthering this objective. */
  summary: string
  completedAt: Date
}

export interface Objective {
  id: string
  title: string
  description?: string
  /** Optional icon (orb path or data URL) / accent color. */
  icon?: string
  color?: string
  /** Period prioritizations with custom point multipliers. */
  priorities?: ObjectivePriority[]
  /** End-of-period written reviews of this objective. */
  reviews?: ObjectiveReview[]
  /** Hidden from the active list without deleting. */
  archived?: boolean
  /**
   * Standing links: operations and items this objective always serves. A
   * finished task that is one of them, or sits under one, counts toward it
   * without a pick. See `lib/objective-links.ts`.
   */
  linkedItemIds?: string[]
  /** Standing links to habits (their Done rows and list-checked items). */
  linkedHabitIds?: string[]
  createdAt: Date
}

/** How a goal's time horizon is expressed. */
export type GoalPeriodKind = "day" | "week" | "month" | "quarter" | "year" | "custom" | "aspirational"

export interface Goal {
  id: string
  title: string
  description?: string
  type: "numerical" | "boolean" | "count"
  target: number
  current: number
  /** Display unit for numerical/count goals (e.g. "books", "pages"). */
  unit?: string
  /** Time horizon kind. "custom" uses startDate/endDate + periodLabel. */
  periodKind: GoalPeriodKind
  /** Free-form label for custom ranges, e.g. "while in South America". */
  periodLabel?: string
  startDate?: Date
  endDate?: Date
  /** Objectives this goal moves toward. Required: a goal always serves ≥1. */
  objectiveIds: string[]
  points: number
  deadline?: Date
  completed: boolean
  createdAt: Date
}
