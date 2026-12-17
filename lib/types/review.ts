/** Room types: review. Split from the old lib/types.ts; import from "@/lib/types". */
import type { FileValue } from "./attributes"

// ---- Period reviews / rituals (day / week / month / quarter / year) ------
export type ReviewPeriod = "day" | "week" | "month" | "quarter" | "year"

/**
 * Ritual phase on a period. Day uses morning (start) / night (end);
 * week–year use start / end (review). User-facing label is Rituals.
 */
export type RitualPhase = "start" | "end"

/** Day-pair roles for the sun / moon UI (aliases of start / end). */
export type DayRitualRole = "morning" | "night"

/**
 * Start-of-period planning ritual (week/month/quarter/year).
 * Day start lives on `morning` instead so existing morning data stays intact.
 */
export interface PeriodStartRitual {
  /**
   * `false` while answers are saved but the ritual is unfinished.
   * `true` after a full submit. Omitted on older saves — populated slices count as done.
   */
  completed?: boolean
  /** Next text step when the person left off. */
  resumeStep?: string
  /** Free-text priorities for the coming period. */
  priorities?: string
  /** Tasks / outcomes that MUST be done this period. */
  mustDo?: string
  /** Notes on unfinished items carried from the previous period. */
  undoneNotes?: string
  /** Task ids pulled from the previous period into this one during start. */
  pulledTaskIds?: string[]
  /** Intentions / what matters most. */
  summary?: string
  /** Concrete plan for the coming period. */
  nextPlans?: string
  /**
   * Plans for the smaller periods inside this one (week → days, month → weeks,
   * season → months, year → seasons), keyed `${plan period}:${plan key}`.
   * Appended to those periods' Plan logs when the ritual is finished.
   */
  childPlans?: Record<string, string>
  /** Last text appended to the Plan tab per target (`lib/start-plans.ts`), so a re-save does not repeat it. */
  planLogged?: Record<string, string>
  gratitude?: string[]
  reflections?: Record<string, string>
  source?: "telegram" | "desktop"
}

export interface PeriodReview {
  id: string // `${period}:${periodKey}`
  period: ReviewPeriod
  periodKey: string // day=YYYY-MM-DD, week=getWeekString, month=YYYY-MM, quarter=YYYY-Qn, year=YYYY
  completedAt: Date
  summary: string
  gratitude: string[]
  nextPlans: string
  planReflection?: string
  /**
   * Optional note for the next morning: things to remember on waking.
   * Empty or omitted means the morning ritual shows nothing.
   */
  wakeReminder?: string
  /**
   * Optional "what matters most" for the day after this ritual.
   * Shown on that next morning after `wakeReminder`.
   */
  tomorrowMatters?: string
  /** Short analysis from the night's glance at the time grid / day log / activity log. */
  timeReflection?: string
  /**
   * Goals to focus on the day after this ritual. Tasks that serve them earn the
   * goal-focus multiplier (see `lib/goal-focus.ts`) on that next day.
   */
  tomorrowFocusGoalIds?: string[]
  reflections: Record<string, string> // reflection question id -> answer
  // Snapshot of how the carried-over tasks were resolved during the review.
  resolvedTaskIds: string[] // marked done
  pushedTaskIds: string[] // pushed to the next period
  /** Marked a missed opportunity from this ritual (no longer possible). */
  missedTaskIds?: string[]
  /** End ritual: note on the plan beside what happened (Look back step). */
  lookBack?: string
  /** Push answer per task: did you work on it that day. Reason stays in `blockedReasons`. */
  workedToday?: Record<string, "yes" | "some" | "no">
  /**
   * End / night / review ritual completion.
   * `true` after Save Review / Telegram end save. `false` while partial.
   * Omitted on legacy rows — inferred from end-body content (see `endRitualPhase`).
   */
  endCompleted?: boolean
  /**
   * The Gardener's pass for this night (`lib/gardener/ritual.ts`): run when Night was submitted, or by the nightly
   * loop when it was skipped. A record of what was proposed; the live card is the Gardener's, shown as the next
   * Morning's Tidy-ups step. `saveReview` keeps it when a Night save leaves it out.
   */
  gardener?: {
    at: string
    by: "night-ritual" | "nightly-loop"
    headline: string
    counts: Record<string, number>
    tidyUpIds: string[]
  }
  // ---- Morning review ritual (HM2) + structured blocked reasons (HM3), Worker G ----
  morning?: {
    wakeTime?: string
    dream?: string
    intentions?: string[]
    affirmations?: string[]
    postponedTaskIds?: string[]
    /** Clock the person fell asleep, when this ritual recorded one. */
    bedTime?: string
    /** Did not sleep — skips bed/wake/dream. */
    allNighter?: boolean
    /**
     * `false` while answers are saved but the ritual is unfinished.
     * `true` after a full submit. Omitted on reviews saved before partial
     * progress existed — those count as finished.
     */
    completed?: boolean
    /** Next text question when the person left off (or jumped). */
    resumeStep?: string
    /** Affirmation lines shown this session, so a resume does not re-roll. */
    shownAffirmations?: string[]
    /** Index into `shownAffirmations` of the line still waiting. */
    affirmationIndex?: number
    /** To-do walk cursor when they left off mid-list. */
    walkIndex?: number
    /** Last plaintext day plan written by this ritual (skips a second append). */
    dayPlanText?: string
    /** Circumstance prompts still selected (1 must-not, 2 events, 3 excited). Required tasks are asked earlier. */
    circumstanceNums?: number[]
    /** To-do items created during the morning ritual. */
    todosAddedIds?: string[]
    /** Task ids marked required during the text ritual. Empty means the question was answered. */
    requiredTaskIds?: string[]
    /** 3–5 highest-priority to-do ids for the day (Home → To Do). */
    priorityTaskIds?: string[]
    /** 1–3 daily habit ids prioritized for the day (Home → Habits). */
    priorityHabitIds?: string[]
    /** True when this ritual appended a day-plan log entry. */
    dayPlanLogged?: boolean
    /** The Likely day key, when that step was shown: keep the plan, use the forecast, or change it. */
    likelyChoice?: "keep" | "use" | "change"
    mustDo?: string
    mustNotDo?: string
    newEvents?: string
    excitedAbout?: string
    bestDayWhy?: string
    /** Morning gratitude list (often 10). Distinct from evening `gratitude`. */
    gratitude?: string[]
    /** Where the ritual was completed — label text-pipeline rows in Data. */
    source?: "telegram" | "desktop"
  }
  /**
   * Start ritual for week/month/quarter/year (planning the coming period).
   * Day start is `morning` (sun). End / night body fields stay on the review root.
   */
  start?: PeriodStartRitual
  /**
   * Why each carried-over/skipped task was blocked, keyed by taskId.
   * A preset is the token. Other is `{ reason: "other", note }` when the person typed words.
   */
  blockedReasons?: Record<string, StoredBlockedReason>
  /**
   * Week / month / season / year reflection. One shape so analytics can read
   * every longer ritual the same way. Empty answers are omitted.
   */
  arc?: PeriodArcReflection
  /** Items created during the review (e.g. follow-ups spawned). */
  spawnedItemIds?: string[]
}

// ---- Structured "why blocked/skipped" reasons (HM3, Worker G) -------------
export type BlockedReason =
  | "no-energy"
  | "missing-input"
  | "procrastination"
  | "no-time"
  | "blocked-by-other"
  | "other"

/**
 * A blocked reason as stored on a review. Presets stay a token.
 * Other keeps the token and, when the person wrote something, the words.
 * An empty Other is the token alone — it does not invent a custom reason.
 */
export type StoredBlockedReason = BlockedReason | { reason: BlockedReason; note?: string }

/** Longer-period reflection. All optional. Photos use the attachment store (`FileValue`). */
export interface PeriodArcReflection {
  wins?: string
  lessons?: string
  timeManagement?: string
  energyStress?: string
  physical?: string
  joyBalance?: string
  social?: string
  boundaries?: string
  primaryFocus?: string
  obstacles?: string
  anticipate?: string
  inspired?: string
  inspiredPhotos?: FileValue[]
  joy?: string
  fear?: string
  fearReframe?: string
  bestWorst?: string
  idealNext?: string
}
