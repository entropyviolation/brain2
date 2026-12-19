/** Room types: task. Split from the old lib/types.ts; import from "@/lib/types". */
import type { AttributeLogEntry, AttributeValue, ItemNoteEntry, ItemResource, WatchedFolder } from "./attributes"
import type { DependencyCombine, Item, StepTier, Subtask } from "./item"
import type { StoredBlockedReason } from "./review"
import type { CompletedCertainty, DurationCertainty, SchedulePlacement, StartCertainty, TaskCompletionReview } from "./schedule"

// ---- Richer completion status (Feature 9, Worker I) -----------------------
/** One regret reading on a missed opportunity. */
export interface MissRegretEntry {
  /** When it was logged, ISO timestamp. */
  at: string
  /** 0 (no regret) to 100. */
  value: number
}

export type CompletionStatus = "active" | "done" | "partial" | "deferred" | "cancelled" | "missed"

/** Period grain a To Do commitment mark can name. Day / week / month drive Home → To Do. */
export type TodoMarkPeriod = "day" | "week" | "month" | "quarter" | "year"

/**
 * Extra commitment on a task already assigned to one To Do period.
 * The period key matches the To Do / ritual key: day `YYYY-MM-DD`, week
 * `getWeekString`, month `YYYY-MM`, quarter `YYYY-Qn`, year `YYYY`.
 */
/** One prioritize press on a task, oldest first on `Task.priorityLog`. `reasoning` is plain text. */
export interface TaskPriorityEntry {
  at: string
  dayKey: string
  kind: "set" | "refreshed" | "off"
  reasoning?: string
}

export interface TodoPeriodMark {
  period: TodoMarkPeriod
  periodKey: string
  /** Absolutely must be done this period. Shown on the Required list. */
  required?: boolean
  /** Highlighted on the Assigned list. */
  prioritized?: boolean
  /**
   * Bare minimum / Goal / Exceptional for this task on this one list (To Do → B/G/E mode).
   * Missing reads as Goal. The same task can hold a different tier on another list.
   */
  tier?: StepTier
}

/**
 * Which door created a record. The walk sheet labels these in plain language
 * (`lib/capture-origin.ts`). Not a guess for older rows that never stored one.
 */
export type CaptureOriginKind =
  | "telegram"
  | "quick-add"
  | "bulk-add"
  | "notes"
  | "iphone-notes"
  | "reminder"

/** Where a saved link points (Inbox → Links). Helpers: `lib/saved-links.ts`. */
export type SavedLinkKind =
  | "tiktok"
  | "instagram"
  | "youtube"
  | "x"
  | "reddit"
  | "spotify"
  | "pinterest"
  | "substack"
  | "wikipedia"
  | "article"

export interface SavedLink {
  /** As sent, with `https://` added when the message had no scheme. */
  url: string
  kind: SavedLinkKind
}

/** Set once at capture. `detail` is only what that door already knew. */
export interface CaptureOrigin {
  kind: CaptureOriginKind
  detail?: string
}

/**
 * Persisted document for one row in the brain (v1 name: Task).
 *
 * Ontology: the row is an Item. Task-the-kind is `type: "task"` (and Next
 * Actions membership via `isTaskItem`). Fields below `Item` are type
 * capabilities (schedule, complete, priority, subtasks, …) — not a second noun.
 */
export interface Task extends Item {
  id: string
  /**
   * The v1 name for the task's text, kept because every persisted vault and
   * backup carries it. `Item.title` is the field of record — read a name with
   * `itemTitle()` / `itemTitleOrUntitled()` (`lib/item-utils.ts`), never this
   * field directly. Persist v18 makes this a **pure mirror of `title`**.
   * Parked Apple Note prose lives in `body` (search indexes `body`). Detailed
   * user prose that is not the name is `taskDescription` or `body`.
   */
  description: string
  // Built-in task lifecycle bucket (inbox → clarified → scheduled → completed,
  // or "list" for plain list items). Task-type behavior, not a core Item concept.
  // Historically named `category`; renamed to `stage` in the category→list
  // migration to disambiguate from list membership (`lists`).
  stage: "inbox" | "clarified" | "scheduled" | "completed" | "list"
  /**
   * Inbox partition. `true` is Monkey brain: a dump of compulsive, repetitive
   * thoughts the user does not mean to revisit the way they revisit Inbox.
   * Absent on a normal Inbox capture. Leaving Inbox (clarify, file) drops it.
   */
  monkeyBrain?: boolean
  /**
   * Inbox partition. Set means Inbox → Links: a BIM message that started with
   * a link (`lib/saved-links.ts`). The note after the link is `notes`.
   * Not on the revisit pile or Monkey brain. Only `stage: "inbox"` rows sit
   * on Links; clarify and file keep the link on the item.
   */
  savedLink?: SavedLink
  /**
   * How this record was captured. Set once, at the door that created it.
   * Clarify, file, a later edit, bulk edit, and Transfer to log leave it.
   * Absent when that door did not record one (older rows). Not `createdAt`.
   */
  captureOrigin?: CaptureOrigin
  createdAt: Date
  /**
   * ISO time of the last content change through `updateTask`. Absent on rows
   * that have not been saved since this field existed. Not `createdAt`.
   * Stays a string so the persist Date reviver does not turn it into a Date.
   */
  modifiedAt?: string
  completed: boolean
  /**
   * When the task last transitioned to completed. Stamped centrally by the task
   * store on every completion path so "Done today/this week/this month" lists
   * bucket by *when it was finished* (not when it was scheduled/created). Cleared
   * when a task is re-opened.
   */
  completedDate?: Date
  /**
   * How firmly `completedDate` is known.
   * `estimated` is a day and time the person does not treat as exact.
   * Omitted means the stamp was not marked either way.
   * A finish always has a date, so this is never `unknown`.
   */
  completedCertainty?: CompletedCertainty
  /**
   * Wall-clock start of the work window that `completedDate` closes. Autogenerated
   * completions derive it from the duration (`completedDate` − minutes) or from
   * painted Tracking slots; see `lib/completion-window.ts`.
   */
  startedAt?: Date
  /**
   * Which of this record's values were assumed/derived rather than observed, and
   * on what basis. Nothing is silently synthesized: an autogenerated time carries
   * a `FieldEstimate` here until the user confirms or corrects it in the review.
   * Helpers: `lib/estimated-values.ts`.
   */
  estimates?: FieldEstimate[]
  /**
   * The person marked this completion's duration, start, or finish as a rough
   * estimate. Distinct from autogenerated `estimates`: those say the app filled
   * a number in; this says the person still treats the clock or the length as
   * approximate. Shown wherever that window is read.
   */
  timeRough?: boolean
  /** Took no meaningful time. Duration is 0 on purpose, not missing (Assumed times → Negligible). */
  timeNegligible?: boolean
  /**
   * Richer completion status (Feature 9, Worker I). Invariant:
   * `status === "done"` ⇔ `completed === true`; helpers in
   * `lib/completion-status.ts` keep the two in sync.
   * `"missed"` is too-late (not done): it leaves To Do / Next Actions the same
   * way done does, but lands on the automatic Missed Opportunities list instead
   * of Completed.
   */
  status?: CompletionStatus
  /**
   * When the task was marked a missed opportunity (too late). Stamped by
   * `withStatus(..., "missed")` / `markMissedOpportunity`. Cleared on reopen.
   */
  missedAt?: Date
  /**
   * Why a missed opportunity was not done. Optional. A preset is the token.
   * Words are `{ reason, note }`. Absence means the prompt was skipped.
   * This is not `why` (what the item is for). Grades do not read it.
   */
  missReason?: StoredBlockedReason
  /**
   * Regret over a missed opportunity, logged over time: each entry is how much
   * missing it stings on that day, 0 (none) to 100. Append-only; the last entry
   * is the current feeling. Asked when the miss is marked, and logged any time
   * after in the Regret log. Kept on reopen, because it is history. Not the
   * accrued regret ledger (`lib/regret-store.ts`), which counts overdue days.
   */
  missRegretLog?: MissRegretEntry[]
  /**
   * Past values of logged attributes (`AttributeDefinition.keepLog`), by attribute id, oldest first. The last
   * entry equals the current value. Appended by the task store (`lib/attribute-log.ts`); read by the Lists
   * BIMBY's "how long does X last" answer.
   */
  attributeLog?: Record<string, AttributeLogEntry[]>
  lists: string[] // ids of the lists this task belongs to; attrs inherited
  /**
   * List ids this item was manually removed from. Connected-list links
   * (`List.linkedTargetListIds`) will not auto-add these again until the user
   * explicitly adds the item back. See `components/Lists/LIST_LINKS.md`.
   */
  listMembershipExclusions?: string[]
  /**
   * Lists this item joined because a list's membership rule matched
   * (`lib/list-membership-rules.ts`). Only these can leave again when the
   * list's "remove when it stops matching" is on. Items you add by hand never do.
   */
  listRuleAddedIds?: string[]
  /**
   * When this item joined each list, keyed by list id (ISO instant). Stamped
   * centrally by the task store when `lists` gains an id after creation, and
   * dropped when the item leaves that list (so re-adding restamps). A list the
   * item was created into has no entry — read it with `listAddedAt()`
   * (`lib/list-added-at.ts`), which falls back to `createdAt`.
   */
  listAddedAt?: Record<string, string>
  // ---- Next-actions / scheduling fields (optional; only meaningful for items
  // in the Next Actions folder tree — see lib/item-utils.ts) ----------------
  estimatedDuration?: number // minutes — the typed estimate, not the sum of parts
  /**
   * Every value this task's own estimate has had, oldest first.
   * Same shape as `Subtask.estimateLog`. `updateTask` appends a row when
   * `estimatedDuration` changes (`noteTaskEstimate` in `lib/task-card.ts`).
   * Setting the same minutes again does not add a row. Step edits stay on the step.
   */
  estimateLog?: { at: string; minutes: number }[]
  actualDuration?: number // minutes - set when task is completed
  /**
   * How firmly `actualDuration` is known.
   * `unknown` is explicit: the length is absent, never stored as 0.
   * Omitted on older rows — a positive `actualDuration` with no flag is exact
   * unless `timeRough` or an unconfirmed `actualDuration` estimate says otherwise.
   */
  durationCertainty?: DurationCertainty
  /**
   * How firmly `startedAt` is known. Same three states as `durationCertainty`.
   * `unknown` stores no start. `estimated` stores an approximate time.
   * Omitted beside a `startedAt` means exact, unless an estimate flag says otherwise.
   * Older rows may still say `"known"`; readers treat that as `exact`.
   */
  startCertainty?: StartCertainty
  cognitiveLoad?: number // 1-3
  urgency?: number // 1-5
  importance?: number // 1-5
  dependencies?: string[] // task IDs
  /**
   * How `dependencies` combine. Omitted means every open dependency blocks.
   * Edges stay on `dependencies`; they are not copied onto `links`.
   */
  dependencyCombine?: DependencyCombine
  /** Task card: items or lists (`list:{id}`) holding what this task needs. */
  resourceIds?: string[]
  /** Task card: `event` items this task waits on (see `Subtask.awaitIds`). */
  awaitIds?: string[]
  /**
   * Tracking pens joined to this task. The first one that still exists is the
   * pen its clock paints with (To Do ▶, Just Start, the focus bar). Phase 5 of
   * docs/archive/TODO_REDESIGN.md adds editing from item detail and pen settings, and totals.
   */
  penLinks?: { scopeId: string; penId: string }[]
  context?: string // @home, @work, etc.
  entropy?: number // 0-1
  rewardValue?: number
  allowPartialCompletion?: boolean
  minimumChunkSize?: number // minimum minutes for partial completion
  /**
   * Send to Scheduler. `true` shows this item in the Scheduler even when no
   * list is sent; `false` hides it. Omitted inherits from lists.
   * Dates, a deadline, or a trip itinerary do not set this.
   */
  scheduleable?: boolean
  deadline?: Date // Optional deadline
  why?: string // Why this task needs to be done
  consequences?: string // What happens if not done
  scheduledDate?: Date // When task is scheduled
  /** A date found in the text (quick add, BIM) with no `due` / `on` word. Attached only; schedules nothing. */
  attachedDate?: Date
  scheduledTime?: string // Time of day if scheduled
  /**
   * Timed reminder clock. The fire instant is `scheduledDate` (local day) plus
   * `scheduledTime` (`HH:mm`). `repeat` is once, every day, weekdays, every
   * week, every month, every year, or each new / full moon. `repeatSettings`
   * stays the count/frequency completion model and does not clock a reminder.
   * `deliveredKey` is the occurrence already sent to Inbox
   * (`YYYY-MM-DDTHH:mm`, local). `dismissedKey` is the occurrence dismissed
   * from the header bell; a recurring reminder only hides that occurrence.
   * `telegramNote` is why the text was skipped or failed for that send; absent
   * when the text went out. `textMe` and `persistent` omit to yes, so a
   * reminder already in the vault still texts and still nags until turned off.
   */
  reminder?: {
    /** once / daily / weekdays / weekly / monthly / yearly, or each new / full moon night. */
    repeat: "once" | "daily" | "weekdays" | "weekly" | "monthly" | "yearly" | "new-moon" | "full-moon"
    deliveredKey?: string
    dismissedKey?: string
    /**
     * "MM-DD" of the first occurrence. Monthly / yearly reminders clamp to a
     * short month (31st to Apr 30, Feb 29 to Feb 28) and use this to go back.
     */
    anchorDay?: string
    telegramNote?: string
    /** Telegram text for a due occurrence. Omitted means yes. */
    textMe?: boolean
    /** Stay in the header bell until dismissed. Omitted means yes. */
    persistent?: boolean
  }
  scheduledWeek?: string // Week range (e.g., "2024-05-19_2024-05-25")
  scheduledMonth?: string // Month (e.g., "2024-05")
  scheduledYear?: string // Year (e.g., "2024")
  /**
   * When true, an unfinished day, week, or month is pushed onto the next one
   * when that period ends, and the ended period stays Undone. Omitted and
   * `false` leave the task on the coarser To Do list instead. This is not the
   * Scheduler (`scheduleable`).
   */
  autoPush?: boolean
  /**
   * Every period this task was on and did not finish. Periods are independent:
   * Monday and Tuesday can both be Undone. Gray Scheduler cells read these.
   * Roll-up does not increment push counters; a push and auto-push do.
   * `resolved: "pushed"`, `"clarified"`, and `"missed"` clear it from a Scheduler
   * card's working queue and leave it on Home → To Do Undone. `"missed"` is the
   * past card's Missed button and does not set the task status. `"discarded"`
   * drops it from both working lists. A task already placed on a current or
   * future day, week, or month stays off the default past-cell queue too.
   * The placement stays for analytics either way.
   */
  schedulePlacements?: SchedulePlacement[]
  /** How many times this task was pushed forward in the To-Do day/week/month views. */
  daysPushed?: number
  weeksPushed?: number
  monthsPushed?: number
  /** Hide from To-Do lists without marking complete. */
  hiddenFromTodo?: boolean
  /**
   * Required / prioritized marks for a To Do period. Being on that period's
   * list already means assigned. `required` is non-negotiable and leaves the
   * Assigned list. `prioritized` stays on Assigned and is marked. Both can be
   * set. Absent means just assigned.
   */
  todoMarks?: TodoPeriodMark[]
  /** Task-card star: every prioritize, reaffirm and removal, with the reason given. */
  priorityLog?: TaskPriorityEntry[]
  /** Local day (`YYYY-MM-DD`) the task's star was last set or reaffirmed. Shine fades 10 points a day; the prioritized mark comes off after 14 days. */
  priorityRefreshedOn?: string
  /**
   * True when this record is a generated implied-action (e.g. "read 12 pages of Dune").
   * Counts toward Done / points / goals without being a user-authored Task.
   */
  loggedAction?: boolean
  /**
   * Standing note: one free-text field. Ingest and older screens append here,
   * so it stays a string. Item detail pins it above the dated `noteLog`.
   */
  notes?: string
  /** Dated note entries (the Notes tab log). Newest is shown first. */
  noteLog?: ItemNoteEntry[]
  /**
   * Folders on the Mac this item is worked in. File changes there count as
   * sittings on the item (`lib/item-expert-bimby/folder-watch.ts`).
   */
  watchedFolders?: WatchedFolder[]
  /** Files attached to this item as resources (PDFs, images, anything). Bytes live in IndexedDB. */
  resources?: ItemResource[]
  parentTaskId?: string // For subtasks
  /** Phase 12: the task card's quick points. Set, it wins over the list rule; cleared, the rule returns. */
  pointsOverride?: number
  /** Default points paid by every step of this task that sets none of its own (`Subtask.stepPoints` nearer wins). */
  stepPoints?: number
  /** Phase 10: the step level reached when it was marked Done (Done at Bare minimum / Goal, or the top level). Cleared on reopen. */
  tierReached?: StepTier
  /** Phase 11: this item is a step's item (`Subtask.itemId`). Never a To Do row, lens, list or search hit (`isStepItem`). */
  stepOf?: { taskId: string; stepId: string }
  subtasks?: Subtask[] // Array of subtask objects
  // ---- Brain2 additions (see docs/BRAIN2_FEATURE_IDEAS.md) ----
  /** Gantt: a "summary"/rollup task that completes when its children do. */
  isSummary?: boolean
  /** Concurrency map: tasks sharing a group can run in parallel. */
  parallelGroup?: string
  /** "Tricky step" flag — likely to go wrong; attach a helper checklist. */
  riskFlag?: boolean
  /** PERT three-point estimate (minutes). Coexists with estimatedDuration. */
  pertEstimate?: { optimistic: number; likely: number; pessimistic: number }
  /** Perfectionism guardrail: an explicit "good enough" definition of done. */
  definitionOfDone?: string
  /** Post-mortem captured when this task was completed (spec §13.7). */
  completionReview?: TaskCompletionReview
  /**
   * Per-day morning walkthrough ratings (1–10). Key = local `YYYY-MM-DD`.
   * `importance` / `excitement` are for that day; not the 1–5 priority `importance`.
   */
  dayRatings?: Record<string, { importance?: number; excitement?: number }>
  /**
   * Resistance samples over time (morning walkthrough and elsewhere). Append-only;
   * each reading keeps its timestamp so Data can show the series.
   */
  resistanceReadings?: Array<{
    at: string
    value: number
    source?: "morning-telegram" | "morning-desktop"
  }>
  completedChunks?: { date: Date; duration: number; notes?: string }[] // track partial completions
  // New fields
  taskDescription?: string // Optional detailed description
  // Scheduling constraints
  schedulingConstraints?: {
    canOnlyBeDoneAt?: string[] // specific times like ["09:00", "14:00"]
    canOnlyBeDoneOnDays?: string[] // specific days like ["monday", "wednesday"]
    canOnlyBeDoneOnDates?: Date[] // specific dates
    mustBeDoneAfter?: Date
    mustBeDoneBefore?: Date
    timeOfDayPreference?: "morning" | "afternoon" | "evening" | "night"
    dayConstraints?: string // free-form text for day constraints
  }
  // Repeated task settings
  isRepeated?: boolean
  repeatSettings?: {
    type: "count" | "frequency"
    totalCount?: number // must be completed X times total
    frequency?: {
      times: number // X times per period
      period: "day" | "week" | "month"
    }
    completedCount?: number // how many times completed so far
  }
  // Optional custom icon (orb path under /orbs-removebackground or a data URL
  // from the user's uploaded icon library). Used by the Lists "File Manager".
  icon?: string
  // Flexible, list-driven attributes (spec §5). Keyed by AttributeDefinition.id.
  attributes?: Record<string, AttributeValue>
  /** Logged actual time segments (distinct from estimatedDuration plan). */
  timeLogs?: TimeLogEntry[]
  // ---- Objective / goal contribution (redesigned Goals layer) -------------
  /** Objectives this task contributes to (earns stacking point multipliers). */
  contributesToObjectiveIds?: string[]
  /** Goals this task contributes to (increments their tracked value). */
  contributesToGoalIds?: string[]
  /**
   * When this item was marked sent, keyed by list id (ISO). Missing key means
   * not sent on that list. Sent is not completion and not deletion.
   * Absent means the item has never been marked sent.
   */
  sentAtByList?: Record<string, string>
  /**
   * Visible joins from this person to other records. `company-pen` is the
   * association: Company time is the blocks painted with that pen.
   * `company-timeblock` is still read so an older row is not erased; it does
   * not decide which blocks count. A later kind keeps `id` and `kind`.
   * See `lib/people-i-know.ts`.
   */
  personPipelines?: PersonPipeline[]
  /**
   * Biography on a person: full name, nicknames, optional relation, date met,
   * Instagram, address, dated notes, interactions, gift notes, and Close.
   * Birthday and standing notes stay on `attributes`. Derived spans are not
   * stored. Relation and Close live here so a Person type already saved still
   * shows them. Inline type so this file does not import `lib/person-profile`
   * at runtime.
   */
  personProfile?: import("@/lib/person-profile").PersonProfile
  /** Derived link suggestions (`lib/self-relations.ts`) hidden on this item, by edge key. */
  dismissedLinkSuggestions?: string[]
}

/**
 * One visible join from a person to another record.
 * `company-pen` joins a Company pen. Blocks painted with that pen are this
 * person's Company time. `company-timeblock` is kept so an older per-block
 * row is not erased. Anything else with an `id` and a `kind` stays too.
 */
export type PersonPipeline =
  | { id: string; kind: "company-pen"; penId: string }
  | { id: string; kind: "company-timeblock"; entryId: string }
  | ({ id: string; kind: string } & Record<string, unknown>)

/**
 * Preferred name for “a row in the brain” on new signatures.
 *
 * Same type as {@link Task}: storage, persist key `brain2-task-storage`, and the
 * JSON array `tasks` are unchanged. `Task` stays exported so existing call
 * sites compile. Prefer `ItemRecord` when the code means the record, and keep
 * saying Task when the code means the completable/scheduleable kind.
 */
export type ItemRecord = Task

export interface TimeLogEntry {
  id: string
  date: string // YYYY-MM-DD
  startTime?: string // HH:mm
  endTime?: string
  durationMinutes: number
  notes?: string
  taskId?: string
  /** The step that was on the clock (Just Start, the pen clock). */
  stepId?: string
  /** Tracking blocks painted for this same span, so a total never counts it twice. */
  entryIds?: string[]
  location?: string
  activityLabel?: string
  /**
   * Answers from the sitting review after Working on now stops.
   * Satisfaction is 1–5 for that sitting, not the completion review's 1–10.
   * Omitted when the review was closed without saving.
   */
  sessionReview?: TimeLogSessionReview
  /**
   * Reasons for pausing this sitting. One span per Pause.
   * `stoppedAt` is set when Stop closed a gap that never resumed.
   * Omitted when the sitting was not paused. No persist bump.
   */
  pauseSpans?: import("@/lib/work-pause").WorkPauseSpan[]
}

/** What the sitting review wrote onto one time log. A missing score was not asked. */
export interface TimeLogSessionReview {
  /** 1–5. How satisfied you were with what this sitting got done. */
  satisfaction?: number
  energy?: "low" | "steady" | "high"
  /** What got in the way, when you wrote one. */
  blocker?: string
  /** The note left for the next time this task or pen is on the clock. */
  handoff?: string
}

// ---- Estimated / autogenerated value provenance --------------------------
// The app fills in a lot of time data on the user's behalf (a habit's minutes
// from its per-unit rate, the clock window a completion occupied). Every such
// value is *flagged* rather than passed off as observed, so the review can ask
// the user to confirm or correct it. Helpers: `lib/estimated-values.ts`.

/** Task fields that may hold an autogenerated value. */
export type EstimatedField = "completedDate" | "startedAt" | "actualDuration"

/** How an autogenerated value was produced (drives copy and review ordering). */
export type EstimateKind =
  /** Read off painted Tracking slots — the most trustworthy autogeneration. */
  | "tracked"
  /** The user's own logged number already was minutes (habit unit minutes/hours). */
  | "logged"
  /** Logged amount × a per-unit rate (e.g. 4 pages × 10 min/page). */
  | "rate"
  /** A flat per-completion length configured on the habit. */
  | "flat"
  /** Assumed the work finished just now (habit ticked off today). */
  | "now"
  /** Assumed a default time of day because the day is already over. */
  | "anchor"

export interface FieldEstimate {
  field: EstimatedField
  kind: EstimateKind
  /** One-line explanation shown on the badge and in the review row. */
  basis: string
  /** ISO timestamp of when the value was autogenerated. */
  generatedAt: string
  /** ISO timestamp of the user confirming or correcting it. Absent = unconfirmed. */
  confirmedAt?: string
}

/**
 * How much clock time one period's worth of a habit is assumed to consume.
 * `minutesPerUnit` scales with what was logged (10 min per page × 4 pages);
 * `minutes` is a flat length for Yes/No habits. `precision: "definite"` means the
 * length is known, so the derived duration is not flagged for confirmation.
 * A habit with no meaningful duration stores `WeeklyTask.timeEstimateNA` instead
 * of a zero-minute estimate.
 */
export interface HabitTimeEstimate {
  minutesPerUnit?: number
  minutes?: number
  precision?: "estimated" | "definite"
}
