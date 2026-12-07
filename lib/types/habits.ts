/** Room types: habits. Split from the old lib/types.ts; import from "@/lib/types". */
import type { HabitWordFeed } from "@/lib/habit-word-feed"
import type { HabitTimeEstimate } from "./task"

// Weekly task tracker types
export enum TaskType {
  BOOLEAN = "BOOLEAN",
  GOAL = "GOAL",
  TIME = "TIME", // legacy — treated as GOAL
  COUNT = "COUNT", // legacy — treated as GOAL
  TEXT = "TEXT",
  INCREMENTAL = "INCREMENTAL",
}

export type HabitFrequency = "daily" | "weekly" | "monthly" | "quarterly"

export type DayOfWeek = "Monday" | "Tuesday" | "Wednesday" | "Thursday" | "Friday" | "Saturday" | "Sunday"

export interface Category {
  id: string
  name: string
  color: string
}

/**
 * Climb (incremental) habit config.
 *
 * `cadence: "weekly"` — like a goal habit whose target rises on Monday only if
 * the previous week had ≥4 days at/above that week's target.
 * `cadence: "daily"` — log a running score; each day's target is last logged
 * score + `increment`. A lower log still updates the next day's base.
 *
 * Legacy multi-key `currentValues` / `weeklyIncrement` maps are still accepted
 * and migrated in `lib/incremental-habits.ts`.
 */
export type IncrementalCadence = "daily" | "weekly"

export interface IncrementalHabitData {
  cadence: IncrementalCadence
  startValue: number
  increment: number
  unit?: string
  /** Local YYYY-MM-DD; week-0 Monday is derived from this (weekly cadence). */
  startedOn?: string
}

/** Pre-cadence multi-metric map still found in persisted stores. */
export interface IncrementalHabitLegacy {
  currentValues?: Record<string, number>
  weeklyIncrement?: Record<string, number>
}

export type IncrementalHabitPersisted = IncrementalHabitData | IncrementalHabitLegacy

/** Unit tracked minutes are converted to before they land on a habit. */
export type HabitTrackingUnit = "minutes" | "hours"

/**
 * How tracked time combines with what the user typed into the habit cell.
 * `add` — tracked time tops up the manual log (default).
 * `max` — the habit shows whichever is larger.
 * `replace` — the tracker is the only source; manual entries are ignored.
 */
export type HabitTrackingMode = "add" | "max" | "replace"

/**
 * Auto-fill a Goal / Yes-No habit from Tracking tags (`lib/time-tracking-store.ts`).
 *
 * Every minute painted with a pen carrying one of `tagIds` counts toward the
 * habit for that day, week, or month (matching `WeeklyTask.frequency`). Minutes
 * are unioned across scopes, so a minute painted "Do dishes" in Activity and
 * "Home" in Location only counts once even if both pens carry the tag. Math
 * lives in `lib/habit-tracking.ts`; the store bridge is `lib/habit-tracking-sync.ts`.
 */
export interface HabitTrackingLink {
  /** Tag ids; a pen matches when it carries any one of them. */
  tagIds: string[]
  /** Converted unit for the habit value. Default `minutes`. */
  unit?: HabitTrackingUnit
  /** Default `add`. */
  mode?: HabitTrackingMode
  /** BOOLEAN habits: converted amount needed to auto-check. Default: any tracked time. */
  threshold?: number
  /** Default true. Keeps the tag selection when switched off. */
  enabled?: boolean
  /**
   * Sum this number detail field (`lib/pen-fields.ts`, e.g. Pages read) on the
   * tagged blocks instead of counting minutes. `unit` is ignored while set.
   */
  fieldId?: string
}

/**
 * Habit value autofilled from Tracking period coverage (paint %).
 * Completes when coverage ≥ `threshold` (default 75). Editable on the habit.
 */
export interface HabitCoverageLink {
  /** Percent of the period that must be painted. Default 75. */
  threshold?: number
  /** Default true. */
  enabled?: boolean
}

/**
 * Weekly yes/no: complete when every daily habit ends the period above `floorPercent`
 * (default 0 = above 0). `allowAtZero` is how many daily habits may sit at 0
 * and the habit still counts as met. Missing means 0.
 */
export interface HabitDailyFloorLink {
  /** Min period-% each daily habit must clear. Default 0. */
  floorPercent?: number
  /** How many daily habits may be at 0. Default 0 (every one must be above 0). */
  allowAtZero?: number
  /** Default true. */
  enabled?: boolean
}

/**
 * Phone-ingest keyword that marks this habit when the *whole* message matches
 * (see `lib/ingest/text-triggers.ts`). Editable on the habit in Settings / Habits.
 */
export interface HabitTextTrigger {
  id: string
  /** Whole-message keyword, e.g. `hemisync`, `read`, `exercise`, `chess`. */
  keyword: string
  /**
   * - `done` — bare keyword (optional trailing note) marks complete
   * - `quantity` — keyword + number + optional unit words + trailing note
   * - `score` — keyword + connector (default `score`) + number + trailing note
   */
  mode: "done" | "quantity" | "score"
  /** Unit tokens consumed after the number (`pages`, `min`, …). */
  unitWords?: string[]
  /** Phrase between keyword and number for `score` mode (default `score`). */
  connector?: string
}

export type HabitPriorityEventKind = "set" | "refreshed" | "ritual" | "permanent-on" | "permanent-off"

export type HabitPriorityEventSource = "manual" | "ritual" | "permanent"

/**
 * One prioritize press. Oldest first on `WeeklyTask.priorityEvents`.
 * Display lines stay on `priorityLog`. Grades and priority weight do not read this.
 * `reasoning` is optional free text on a manual press; omit when blank.
 * Ritual and permanent events do not carry it.
 */
export interface HabitPriorityEvent {
  id: string
  /** ISO instant. */
  at: string
  /** Local calendar day (`YYYY-MM-DD`). */
  dayKey: string
  kind: HabitPriorityEventKind
  source: HabitPriorityEventSource
  /** Why this habit is being prioritized. Omitted when empty. Manual presses only. */
  reasoning?: string
  weightBefore?: number
  weightAfter?: number
  /** Star strength (0–100) before this press. */
  starBefore?: number
}

export interface WeeklyTask {
  id: string
  name: string
  /** Short label for the iOS period grid. "read 5 pages" → "read". */
  shorthandName?: string
  /** Paused spans. The last span with no `to` is the active pause. Days are YYYY-MM-DD, `to` inclusive. */
  pauses?: { from: string; to?: string }[]
  type: TaskType
  goal?: number
  unit?: string
  categoryId?: string // deprecated — kept for data compat
  rewardValue?: number
  frequency?: HabitFrequency // default daily
  incrementalData?: IncrementalHabitPersisted
  /** Optional auto-fill from Tracking tags (daily / weekly / monthly GOAL/BOOLEAN habits). */
  trackingLink?: HabitTrackingLink
  /**
   * Autofill from Tracking period coverage % (day / week / month / season paint).
   * `undefined` uses the name preset ("log 75% of the …"). `null` turns it off.
   */
  coverageLink?: HabitCoverageLink | null
  /**
   * Period habit: add up one daily habit's logged amount across the days of
   * this week, month, or season (`lib/habit-value-sync.ts`).
   */
  habitValueLink?: HabitValueLink | null
  /** Goal cells draw a thin tube under the number, filled by value / goal. */
  showGoalBar?: boolean
  /**
   * Weekly: auto-check when no daily habit is still at 0% for the week.
   * `undefined` uses the name preset. `null` turns it off.
   */
  dailyFloorLink?: HabitDailyFloorLink | null
  /**
   * How long completing this habit is assumed to take, so the Done row it writes
   * carries a duration and a clock window instead of a bare date
   * (`lib/habit-time-estimate.ts`).
   */
  timeEstimate?: HabitTimeEstimate
  /**
   * This habit has no meaningful duration. Minutes are not stored.
   * Grades and planning treat it as no estimate, not as 0 minutes.
   */
  timeEstimateNA?: boolean
  /**
   * Optional wording for the Done line written the next time this habit is met.
   * `{value}` is the number logged, which can differ from the goal.
   * Empty or absent keeps the habit name. Already-logged Done rows stay as they are.
   */
  doneTaskPhrase?: string
  /**
   * Text habits: the Done line is the text entered in the cell.
   * The link back to this habit stays; only the displayed wording changes.
   */
  doneTaskUseText?: boolean
  /**
   * Tag whose Done tasks each count as 1 toward this habit's numeric goal
   * (`lib/habit-tagged-count.ts`). "cooking" with a goal of 2 is met by two
   * Done tasks tagged cooking in the period. Missing means that source is off.
   * This is not the minute Tracking-tags link.
   */
  taggedTaskTag?: string
  /**
   * Telegram / phone keywords for this habit. Empty/undefined falls back to
   * built-in presets that match the habit name (`hemisync`, `read`, …).
   */
  textTriggers?: HabitTextTrigger[]
  /**
   * Dated BIM messages that matched this habit's keyword phrase or logged pattern.
   * Kept so a count survives the 200-line ingest log. A hit with no timestamp is not stored.
   * No persist bump.
   */
  keywordReceipts?: HabitKeywordReceipt[]
  /** User pin: stays until they turn it off. Adds +1 to effective priority. */
  priorityPinned?: boolean
  /** Drop missed-period auto-priority (manual deprioritize). Pin still applies. */
  priorityMuted?: boolean
  /**
   * Priority refresh lines, oldest first. Missing means none.
   * Shown newest first. Lines are appended and never dropped.
   * No persist version bump.
   */
  priorityLog?: string[]
  /**
   * Structured prioritize presses, oldest first. Missing means none.
   * Appended and never dropped. Not parsed from `priorityLog`.
   * Grades, the star fade, and priority weight ignore this list.
   * No persist version bump.
   */
  priorityEvents?: HabitPriorityEvent[]
  /**
   * Local calendar day (`YYYY-MM-DD`) the star was last refreshed.
   * Missing means it has never been refreshed. The fade counts from this day.
   */
  priorityRefreshedOn?: string
  /**
   * Holds the star and the sheet highlight at full strength.
   * Turning it off returns to the fade from `priorityRefreshedOn`.
   */
  priorityPermanent?: boolean
  /** When the habit was created (ISO). Sort by date created; stamped on add. */
  createdAt?: string
  /** Row gem (catalog path or uploaded data URL). Assigned at create / one-time migrate; never a type or category default. */
  gem?: string
  /**
   * Log blocks that lift this daily habit (`lib/habit-exemption.ts`).
   * `undefined` uses the name preset. `[]` means that preset was cleared.
   * All-nighter nights are the morning date: `evening-before` is the day that
   * led into the night, `morning-of` is that morning.
   */
  logExemptions?: HabitLogExemption[]
  /**
   * Sleep clock that checks this habit (`lib/habit-connections.ts`).
   * `undefined` uses the name preset. `null` means the preset was turned off.
   */
  sleepLink?: HabitSleepLink | null
  /**
   * Next-action list that checks this habit. `undefined` uses the name preset.
   * `null` means that preset was turned off. The to-do block is the template.
   */
  listLink?: HabitListLink | null
  /**
   * List whose sent-this-period ratio fills this habit (`lib/list-sent.ts`).
   * Missing means the source is off. Grace defaults to 100 when omitted.
   */
  listSentLink?: HabitListSentLink | null
  /**
   * Completion sources, most trusted first. When two disagree, the earlier one
   * wins. Absent on old rows: derived from the links already stored.
   * This is the flat engine list. Pipeline rows live on `completionPipelines`.
   */
  completionSources?: HabitCompletionSourceId[]
  /**
   * The completion-sources form: ordered rows the person added.
   * Each row's `sources` flatten into `completionSources`.
   * `name` is display-only. Absent on old rows: one row per stored source id.
   * No persist version bump.
   */
  completionPipelines?: HabitCompletionPipeline[]
  /**
   * Modules allowed to log into this habit (`lib/habit-feeds.ts`). A module's
   * normalized output (`lib/module-output.ts`) lands here when its `moduleId`
   * and `measure` match a row that is not turned off. No persist bump.
   */
  moduleFeeds?: HabitModuleFeed[] | null
  /**
   * Docs documents whose words added each day count toward this habit (`lib/habit-word-feed.ts`):
   * "every 300 words = 1 page". Written by the Habits BIMBY on Accept. No persist bump.
   */
  wordFeeds?: HabitWordFeed[] | null
  /**
   * The double-click view for this habit's cell (`lib/habit-detail-view.ts`).
   * Absent means the stock view: the source account, plus a breakdown when
   * `moduleFeeds` has a row. No persist bump.
   */
  detailView?: HabitDetailView | null
}

/** One module allowed to log into a habit. `measure` is a `lib/module-output.ts` measure id. */
export interface HabitModuleFeed {
  moduleId: string
  measure: string
  enabled?: boolean
}

/** A section of a habit's double-click view. Plain data; a new kind is a new row here. */
export type HabitDetailPanel =
  | { kind: "sources" }
  /** What made up the number, grouped by the item it was about (a Book). */
  | { kind: "breakdown"; measure: string; subjectType?: string }
  /** A small form: how much, and which item of `subjectType` it was about. */
  | { kind: "entry"; measure: string; subjectType?: string; attach?: boolean; verb?: string; label?: string }

export interface HabitDetailView {
  panels: HabitDetailPanel[]
}

/** A logged fact that can lift a daily habit. All-nighter is the morning date. */
export type HabitLogSignal = "all-nighter"

/**
 * Which day that log lifts.
 * `evening-before` — the day that led into the night (bedtime).
 * `morning-of` — the morning the night is keyed by (wake, dream).
 */
export type HabitLogDay = "evening-before" | "morning-of"

export interface HabitLogExemption {
  when: HabitLogSignal
  day: HabitLogDay
}

/** Sleep log that can check a daily yes/no habit. Thresholds use sleep-offset minutes. */
export interface HabitSleepLink {
  end: "bed" | "wake"
  /** Met when the logged end is at or before this offset. */
  beforeMinutes: number
}

/** Done next actions on a named list that can check a daily yes/no habit. */
export interface HabitListLink {
  listName: string
  /** How many finished next actions on that list complete the day. */
  count: number
}

/**
 * How a Lists pipeline reads the attached list.
 * Missing means sent-this-week when `listSent` is one of the habit's sources.
 */
export type HabitListPipelineMode = "allComplete" | "oneComplete" | "oneAdded" | "sentThisWeek"

/**
 * What a Lists pipeline counts.
 * `sent` / `completed` — items whose yes/no of that name is true.
 * `added` — items added during the period.
 */
export type HabitListMeasure = "sent" | "completed" | "added"

/**
 * What the counted number is compared with.
 * `periodSet` — still on the list without the yes/no, plus items that tripped it this period.
 * `listLength` — how many items are on the list.
 * `one` — a fixed 1 (one complete, one added).
 */
export type HabitListTarget = "periodSet" | "listLength" | "one"

/**
 * A list's sent ratio for this period. `grace` is the raw percent that
 * reports as 100 (default 100). Missing link means the source is off.
 * `mode` is the old Lists pipeline. Omit it for sent-this-week.
 * Sent this week is measure `sent` and target `periodSet` (8 sent and 5 unsent is 8/13).
 * `measure` and `target` are stored when the routing is not one of the four old modes.
 */
export interface HabitListSentLink {
  listId: string
  grace?: number
  enabled?: boolean
  mode?: HabitListPipelineMode
  measure?: HabitListMeasure
  target?: HabitListTarget
}

/**
 * Where a habit may learn that it is done. Order is trust: index 0 wins when
 * two sources disagree. Missing means "derive from the links already on the habit"
 * (`lib/habit-completion-trust.ts`). An empty list trusts nothing.
 */
/** Daily habit whose logged amount is summed into a weekly, monthly, or season cell. */
export interface HabitValueLink {
  habitId: string
  enabled?: boolean
}

export type HabitCompletionSourceId =
  | "manual"
  | "tags"
  | "taggedTasks"
  | "coverage"
  | "sleep"
  | "list"
  | "dailyFloor"
  | "habitValue"
  | "dailyCompletionAverage"
  | "listSent"
  | "keywords"

/**
 * A row in the completion-sources pipeline. Trust is still the flattened
 * `sources` list on the habit. `name` is shown in place of the type label.
 */
export type HabitPipelineKind =
  | "manual"
  | "tags"
  | "trackingTags"
  | "trackingStats"
  | "habitsStats"
  | "lists"
  | "keywords"

/** Which habit sheet a Habits stats row is reading. */
export type HabitStatSet = "daily" | "weekly" | "monthly"

/**
 * One reading on a Habits stats row.
 * `ref` is a day key (`YYYY-MM-DD`) or a habit id when the point is one member of a set.
 */
export type HabitStatPointKind =
  | "weekGrade"
  | "perfectOutput"
  | "dayPercent"
  | "dayPercents"
  | "habitWeekPercent"
  | "habitWeekPercents"
  | "dailyFloor"
  | "habitValue"
  | "dailyCompletionAverage"
  | "periodGrade"
  | "periodOutput"
  | "habitCompletion"
  | "habitCompletions"

export interface HabitStatPoint {
  kind: HabitStatPointKind
  ref?: string
}

/**
 * Configuration on a Habits stats pipeline row.
 * `comparePrevious` with `mustBeHigher` is the “better than last week” rule:
 * that many of `points` must be strictly higher than the previous period.
 */
export interface HabitStatsConfig {
  set: HabitStatSet
  points: HabitStatPoint[]
  comparePrevious?: boolean
  mustBeHigher?: number
}

/**
 * How a BIM keyword source uses the count of exact whole messages in the period.
 * `received` — one message marks the period done.
 * `after` — done only after `count` messages.
 * `logged` — `pattern` parses `{n}` / `{x}` / `{minutes}` (and `{hours}`) and named slots onto the period. A minutes or hours pattern also paints the prior tracking span.
 */
export type HabitKeywordUse = "received" | "after" | "logged"

export interface HabitKeywordSource {
  use: HabitKeywordUse
  /** Exact messages required when `use` is `after`. */
  count?: number
  /** Whole-message pattern when `use` is `logged`. `{n}`, `{x}`, and `{minutes}` are the amount. `{hours}` is hours. A trailing clock is the end of a duration span, not part of the pattern. */
  pattern?: string
}

/** One dated BIM message kept after the ingest log rotates. No `at` means it is not stored. */
export interface HabitKeywordReceipt {
  text: string
  at: string
}

export interface HabitCompletionPipeline {
  id: string
  kind: HabitPipelineKind
  /** Display-only. Blank uses the type label. */
  name?: string
  /** Engine ids this row turns on, in the order they join the trust list. */
  sources: HabitCompletionSourceId[]
  /**
   * BIM Keywords row: how exact whole messages in the period are used.
   * The phrases stay on `textTriggers`. No persist bump.
   */
  keyword?: HabitKeywordSource
  /** Habits stats: which set, which points, and an optional previous-period compare. */
  stats?: HabitStatsConfig
  /**
   * Named pipelines and how they combine. Absent unless this row saved one.
   * Old rows keep `stats`; `migrateHabitStatsSource` reads that at evaluation time.
   * Shape: `lib/habit-stat-pipeline.ts`.
   */
  statBinding?: import("@/lib/habit-stat-pipeline").HabitStatBinding
}

export interface TaskCompletion {
  completed?: boolean
  value?: number
  goal?: number
  text?: string
  incrementalValues?: Record<string, number>
  /** Part of `value` contributed by the habit's tracking link. */
  trackedValue?: number
  /** Part of `value` the user typed, kept so tracked time can recompute `value`. */
  manualValue?: number
  /** BOOLEAN habits: `completed` was set by the tracking link, not by hand. */
  trackedCompleted?: boolean
  /** BOOLEAN habits: checked because the sleep log met this habit's clock. */
  sleepCompleted?: boolean
  /** BOOLEAN habits: checked because enough next actions on the linked list were done. */
  listCompleted?: boolean
  /** Goal / Yes-No: value or check came from Tracking period coverage %. */
  coverageCompleted?: boolean
  /** Sum of a linked daily habit across the days of this period so far. */
  habitSumValue?: number
  /**
   * Raw mean of daily-habit row percents for this week, month, or season
   * (`lib/habit-daily-completion-average.ts`). Kept when a hand-typed number
   * owns `value`.
   */
  dailyCompletionAverage?: number
  /**
   * Grace-adjusted percent of a linked list marked sent during this period
   * (`lib/list-sent.ts`). Kept when a hand-typed number owns `value`.
   */
  listSentPercent?: number
  /**
   * How many Done tasks carrying `taggedTaskTag` fell on a day of this period
   * that has already happened. 0 is a reading, not a number typed by hand.
   */
  taggedTaskCount?: number
  /** Weekly Yes-No: checked because every daily habit cleared the week floor. */
  dailyFloorCompleted?: boolean
  /**
   * The person typed or ticked this cell. `true` / `false` is their opinion,
   * kept apart from auto flags so a higher-trust source can disagree.
   * Absent means they have not touched the cell.
   */
  handCompleted?: boolean
  /**
   * This period was definitely not done. Absence is not marked.
   * Not a completion and not an exemption: grades, percents, streaks, gems,
   * and points do not read it. They do not read `missReason` either.
   */
  missedOpportunity?: boolean
  /**
   * Optional words for why this cell was marked a missed opportunity.
   * A free string (a preset label, or whatever was typed). Grades ignore it.
   */
  missReason?: string
  /** A phone keyword line logged into this cell (`lib/ingest/apply-habit-trigger.ts`). */
  keywordLogged?: boolean
  /** Amount that keyword lines have added (quantity) or set (score), or `{n}` / `{x}` / `{minutes}` from a logged phrase. */
  keywordValue?: number
  /**
   * How this period's BIM keyword count was used. Set when the source row has a mode.
   * Absent keeps the older `keywordLogged` reading. No persist bump.
   */
  keywordUse?: HabitKeywordUse
  /** Exact messages required for `keywordUse: "after"`. */
  keywordAfter?: number
  /**
   * Exact whole-message hits whose timestamp fell in this period.
   * A missing timestamp is not a hit here, and it is not copied onto every period.
   */
  keywordHitCount?: number
  /** Named slots from a logged phrase, such as `{ bookname: "Dune" }`. Amount slots are not copied here; `{n}` is the summed amount. */
  keywordSlots?: Record<string, string>
  /**
   * Wall clock of the last edit to this cell. A stale window's copy of the
   * day loses to this, so a check cannot be unmarked by an older snapshot.
   */
  updatedAt?: number
  /** Append-only change log for this cell. Newest last. */
  changes?: HabitCellChange[]
}

export type HabitCellChangeSource =
  | "manual-desktop"   // a person in Electron / desktop web
  | "manual-ios"       // a person in the phone shell
  | "llm-suggestion"   // an approved proposal from a helper (E)
  | "auto-tracking"    // Tracking minutes / coverage
  | "auto-link"        // sleep, list, tag, keyword, daily-floor links
  | "wand"             // exemption / missed-op wand
export interface HabitCellChange {
  at: string                 // ISO time
  source: HabitCellChangeSource
  from?: number | boolean | string | null
  to: number | boolean | string | null
  note?: string              // e.g. a verbatim missReason
}

// Updated to use date strings as keys instead of day names
export interface WeeklyData {
  [dateString: string]: {
    [taskId: string]: TaskCompletion
  }
}
