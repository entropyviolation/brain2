/** Room types: schedule. Split from the old lib/types.ts; import from "@/lib/types". */
import type { StoredBlockedReason } from "./review"

// Scheduling types
export type SchedulePeriod = "always" | "year" | "month" | "week" | "day"

/** One recorded period placement (live or historical after roll-up). */
export type SchedulePlacementPeriod = Exclude<SchedulePeriod, "always">

/** How a past placement left the Scheduler's working queue. History stays on the row. */
export type SchedulePlacementResolution = "assimilated" | "pushed" | "discarded" | "clarified" | "missed"

export interface SchedulePlacement {
  period: SchedulePlacementPeriod
  /** Day `YYYY-MM-DD`, week range, month `YYYY-MM`, or year `YYYY`. */
  value: string
  /**
   * `pushed`, `clarified`, and `missed` leave the Scheduler queue for this period.
   * Home → To Do and the period's Undone list still show them.
   * `missed` is Missed on a past Scheduler card: hidden here, still that period's record.
   * `discarded` drops the period from those lists too.
   * The placement itself stays for analytics either way.
   */
  resolved?: SchedulePlacementResolution
  /**
   * Why a push left this period. Optional. A preset is the token.
   * Words are `{ reason, note }`. Dismiss does not write this.
   */
  missReason?: StoredBlockedReason
}

export interface ScheduleBox {
  id: string
  label: string
  period: SchedulePeriod
  date?: Date
  tasks: string[] // task IDs
}

/**
 * How firmly a completion's length or start is known.
 * `unknown` carries no minutes and no start time. `estimated` carries a value
 * the person does not treat as exact.
 */
export type ClockCertainty = "exact" | "estimated" | "unknown"

/** How firmly a completion's length is known. */
export type DurationCertainty = ClockCertainty

/**
 * How firmly a completion's start is known. Same three states as a length.
 * Older saved reviews may still store `"known"`; `readStartCertainty` maps that to `exact`.
 */
export type StartCertainty = ClockCertainty

/**
 * How firmly a completion's finish is known.
 * `unknown` means the person does not know when it finished. The mark-done
 * stamp stays (a done task still has a day) and is not treated as the real clock.
 * `estimated` is a day and time the person does not treat as exact.
 */
export type CompletedCertainty = "exact" | "estimated" | "unknown"

/**
 * Optional 1–10 reflections on a completion. A missing score was not asked —
 * it is not a 5.
 */
export interface CompletionReflections {
  /** How hard the person thought the work would be. */
  expectedDifficulty?: number
  /** How hard the work was. */
  actualDifficulty?: number
  /** How much they enjoyed it. */
  enjoyment?: number
  /** How hard it was to start. */
  resistance?: number
  /** The energy they had. */
  energy?: number
  /** How absorbed they were. */
  focus?: number
  /** Whether it was worth it. */
  meaning?: number
}

// Task completion review
export interface TaskCompletionReview extends CompletionReflections {
  taskId: string
  completedAt: Date
  /**
   * How firmly `completedAt` is known. Mirrors `Task.completedCertainty`.
   * `estimated` is an approximate finish. `unknown` keeps the stamp and
   * does not treat that clock as the real finish.
   */
  completedCertainty?: CompletedCertainty
  /**
   * Minutes. Present for exact and estimated lengths.
   * Absent when `durationCertainty` is `unknown` — never 0 as a stand-in.
   * Older reviews may still carry a number and no certainty field.
   */
  actualDuration?: number
  durationCertainty?: DurationCertainty
  /**
   * Person-corrected start. Mirrors `Task.startedAt` when the review saved one.
   * Absent when `startCertainty` is `unknown` — never an invented midnight.
   */
  startedAt?: Date
  startCertainty?: StartCertainty
  /** Legacy 1–10. Optional on new reviews. */
  satisfaction?: number
  /** Legacy 1–10. Optional on new reviews. */
  distraction?: number
  /**
   * Notes from the completion popup's quick review. Word-count points read this
   * string only. A later Reflect note is `reflectNotes`, not this field.
   */
  notes?: string
  /** Later Reflect note. Separate from the quick-review `notes`. */
  reflectNotes?: string
  /**
   * Whitespace-separated tokens in the quick-review `notes` when the person
   * agreed. Written only by that award. See `reviewWordCount` in
   * `lib/completion-review.ts`.
   */
  reviewWordCount?: number
  /**
   * 3 points for agreeing to the quick review, plus 0.1 per word in `notes`.
   * The same number is written to the points ledger under `review:${taskId}`.
   * A later Reflect save does not create, revise, or delete this.
   */
  reviewPoints?: number
}

// Hard-coded events for day planning
export interface DayEvent {
  id: string
  title: string
  startTime: string // "09:00"
  endTime: string // "10:00"
  date: Date
  type: "event" | "task"
  taskId?: string // if type is "task"
  color?: string
}
