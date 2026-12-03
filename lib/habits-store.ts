/**
 * lib/habits-store.ts — Shared daily-habits store
 *
 * Single source of truth for the weekly/daily habit tracker: habit definitions
 * (`WeeklyTask`), per-day completion data (`WeeklyData`, ISO-date keyed) and habit
 * categories. Previously this lived as local component state in
 * `habit-tracker.tsx` (localStorage keys `weekly-habits-*`); promoting it to a
 * Zustand store lets the dashboard Habit Tracker AND the Lists "Daily Habits"
 * view read/write the exact same data, so marking a habit done in one place
 * updates the other. Daily habits award 50 pts × day completion (partial counts)
 * plus per-day grade bonuses (100 if either Week grade or Perfect output is 75%+,
 * 300 if both), the user accomplishment bonus when that day's raw column
 * score meets `accomplishmentThreshold` (default 80% → 50 pts), editable
 * lift bonuses when raw daily completion beats yesterday or Week grade /
 * Perfect output beat last week, and two average bonuses (default 5 each)
 * when that day's raw completion is above the prior 7-day average and above
 * the prior 30-day average, via `lib/habit-points.ts` /
 * `lib/habit-accomplishment.ts`. Rehydrate writes the open week on the
 * hydrate microtask and walks the rest of history on idle so the desk can
 * paint. A settings change still walks every week immediately.
 * Completing a habit also writes a
 * Done-list `loggedAction` (`lib/habit-done-log.ts`).
 *
 * A Goal / Yes-No habit may also carry a `trackingLink`: tagged time from the
 * Tracking tab lands on the day, week, or month via `applyTrackedValue`, keeping
 * the manual and tracked halves of the value apart (`lib/habit-tracking.ts`).
 *
 * Persist version 27 adds `showPausedHabits` (default false). Paused spans live
 * on `WeeklyTask.pauses` (`lib/habit-pause.ts`); every cell write appends to
 * `TaskCompletion.changes` (`lib/habit-cell-history.ts`). The write functions
 * take an optional `source`; a person is `manual-desktop` or `manual-ios`.
 * Persist version 22 adds `quarterlyHabitData` (season habits, keyed `YYYY-Qn`).
 * Persist version 26 adds `weeklyAverageBeatBonus` / `monthlyAverageBeatBonus`
 * (default 5). Each pays once on a local day when that day's raw completion
 * is above the prior 7-day average, or above the prior 30-day average.
 * A missing value migrates to 5. 0 turns that rule off. Editing the amount
 * rewrites the ledger row for that day; dropping back to or below the average
 * removes it, the same way the other habit bonuses do.
 * `defaultHabitPoints` (daily / weekly / monthly / seasonal, default 10) is
 * stamped onto a new habit once, when `rewardValue` is missing. Later edits
 * to the default do not rewrite a habit that already has its own number.
 * A missing blob fills 10. No persist version bump.
 * Persist version 21 adds `dayGradeLiftBonus` / `weeklyGradeLiftBonus`
 * (points when raw daily completion beats yesterday, and per rail grade that
 * beats last week's Week grade / Perfect output). 0 turns a lift off.
 * Persist version 20 adds the exemption wand: `exemptionWand` plus
 * `habitExemptions` (explicit waive / require overrides). Periods that end
 * before the habit existed are exempt without a stored flag. The day comes
 * from `createdAt`, or from a `task-{unix ms}` id when that field was never
 * written.
 * Persist version 19 adds `contentRev`, a wall-clock stamp bumped on every
 * habit title, detail, and completion write. A late hub rehydrate or a second
 * window that still holds an older snapshot cannot roll those edits back —
 * the same failure `appearanceRev` already stops for LED / tube hues.
 * Persist version 24 lifts leftover `willpowerPhysics.stirHop` still at the old
 * default (160) to 480 so a normal plate press clears ~a gem diameter of z.
 * Persist version 18 resets `willpowerPhysics` to the calm default whirl so
 * leftover scatter-bomb knobs do not survive a lab rewrite. Persist version 17
 * pins `habitsControlPanelWidth` back to the compact 196px (seam resize
 * retired; Physics enlarges Willpower gems). Persist version 16 added
 * `habitsControlPanelWidth`, `willpowerPhysicsHud`, and `willpowerPhysics`
 * (editable bouncing-ball knobs for Willpower gems). Persist version 15 adds
 * `habitSmallLeds` (Daily/period Yes/No lamps stay 15px when on — default; off
 * fills the spreadsheet cell). Willpower gems satellites are
 * derived from that week's completions, not a second collected-id persist.
 * Persist version 14 adds `gradeTubeColor` / `outputGradeTubeColor` (hex
 * discharge hues for Week/Span grade and Perfect output tubes).
 * Persist version 13 stamps a random catalog `WeeklyTask.gem` on habits that
 * only had a type-slot fallback (user-picked / uploaded gems are kept).
 * Persist version 12 adds `habitDayView` (Daily sheet: today + week % only)
 * and `percentLoadingBar` (glass-tube totals; default on).
 * `hideCompletedToday` is a control-panel rocker (same boolean on Daily /
 * Weekly / Monthly; label changes). Default false; migrate fills it like the
 * other UI prefs — no persist version bump.
 * `missedOpportunity` on a completion cell is optional. Absence means not
 * marked. Readers of grades, percents, streaks, gems, and points do not
 * look at it. `missReason` on that cell is an optional string and is ignored
 * the same way. `missedOpWand` and `hideCompletedAndMissed` are control-panel
 * prefs (default false). `migrateHabitsState` fills a missing key; no
 * persist version bump. A blank `missReason` is deleted on write.
 * `habitMonthWindow` (default `yearToDate`) and `habitBirthday`
 * (`{ month: 5, day: 5 }`) choose the monthly sheet. A missing value fills
 * those defaults. No persist version bump — same rule as `hideCompletedToday`.
 * `habitWeekWindow` (default `sevenWeeks`) chooses the weekly sheet the same
 * way. A missing value fills `sevenWeeks`. No persist version bump.
 * `habitWeekView`, `habitMonthView`, and `habitSeasonView` collapse that
 * sheet to the current period and open its plan log. They do not change
 * `habitWeekWindow` or `habitMonthWindow`. A missing value fills false.
 * No persist version bump.
 * `highlightHabitPriorities` (default false) and `showStreakMarks` (default true)
 * are Priority-bar prefs. A missing highlight flag stays off. A missing streak
 * flag stays on, so the × and streak marks under a name keep showing.
 * `morningRitualPointMultiplier` (default 5) is the × a morning-ritual habit
 * shows. A missing value migrates to 5. 0 hides that extra ×. No persist
 * version bump — same rule as `hideCompletedToday`.
 * `timeEstimateNA`, `doneTaskPhrase`, and `doneTaskUseText` are optional on
 * each habit. A missing key keeps the previous behavior (a stored estimate
 * still counts; the Done line stays the habit name). No persist version bump.
 * `completionPipelines` is an optional ordered form of the same completion
 * source ids (a display name does not change trust). A missing array is one
 * row per stored source. No persist version bump.
 * Persist version 11 adds `percentLedTint` (hex for row/column completion lamps and Yes/No cells)
 * and keeps per-habit `WeeklyTask.gem`. Persist version 10 adds `habitSortMode`
 * (default / A–Z / created / priority / weekly completion %). The old
 * `sortHabitsByPriorityFlag` migrates: true → priority, false → default.
 * `migrateHabitsState` spreads any recent persisted blob and only fills missing
 * keys — it never replaces `tasks` or completions with `[]` / `{}` because a
 * field is new, and it never replaces a present `percentLedTint` /
 * `gradeTubeColor` / `outputGradeTubeColor` with the Home overview defaults
 * (`#7d6bb8` / `#508b51` / `#25366a`).
 * `appearanceRev` is bumped on each hue pick so a late hub rehydrate cannot
 * roll tubes / LEDs back to an older snapshot. `cogs-habit-led-tint` (and the
 * tube pins) are written from a successful persist of that pick; a stale pin
 * must not paint the previous purple back onto a newer blob.
 * Zustand persist writes the merge; an empty `tasks` array would
 * wipe the vault.
 * Persist version 9 adds `habitGems` (per-slot
 * photographed gems). Persist
 * version 8 adds `willpowerImage` (user-uploaded Daily Habits orb; null
 * uses the built-in default). Persist version 7 adds habit priority flags
 * (`priorityPinned` / `priorityMuted` on each task) and optional grade / Good-day
 * blend toggles (`gradeUsePriority`, `outputUsePriority`, `goodDaysUsePriority`)
 * plus UI prefs (`habitViewMode`, `sortHabitsByPriority`).
 * Persist version 6 adds `accomplishmentThreshold` / `accomplishmentBonus` (Good day).
 * Persist version 5 adds `outputGradeTolerance` for Perfect Output (elapsed row %).
 * Persist version 4 adds `gradeTolerance` for the week-grade daily curve.
 * Version 3 migrates climb habits (`lib/incremental-habits.ts`): one metric per
 * habit, logs on `TaskCompletion.value`. Legacy `weekly-habits-*` data is
 * imported once on first load.
 *
 * Spec: §9 (Habit Tracker). Storage: localStorage today; target MongoDB
 * `habits` / `habitCompletions` collections (§3).
 */
"use client"

import { rowsMissingMass } from "@/lib/vault-guard.js"
import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage, registerPersistRehydrator } from "@/lib/persist-storage"
import { isPhoneWebStorage } from "@/lib/phone-device"
import { persistKey, readAliasedLocal, writeAliasedLocal } from "@/lib/storage-keys"
import { migrateHabitSortMode, type HabitSortMode } from "@/lib/habit-sort"
import { applyHabitOrder } from "@/lib/habit-order"
import { clampMorningRitualPointMultiplier, DEFAULT_MORNING_RITUAL_POINT_MULTIPLIER } from "@/lib/habit-priority"
import {
  DEFAULT_HABIT_BIRTHDAY,
  DEFAULT_HABIT_MONTH_WINDOW,
  parseHabitMonthWindowMode,
  sanitizeHabitBirthday,
  type HabitBirthday,
  type HabitMonthWindowMode,
} from "@/lib/habit-month-window"
import {
  DEFAULT_HABIT_WEEK_WINDOW,
  parseHabitWeekWindowMode,
  type HabitWeekWindowMode,
} from "@/lib/habit-week-window"
import {
  clampHabitsControlPanelWidth,
  HABITS_CONTROL_PANEL_DEFAULT_WIDTH,
} from "@/lib/habits-control-panel"
import {
  DEFAULT_WILLPOWER_PHYSICS,
  sanitizeWillpowerPhysics,
  type WillpowerPhysicsParams,
} from "@/lib/willpower-physics"
import { rememberWorld } from "@/lib/action-history"
import {
  type WeeklyTask,
  TaskType,
  type TaskCompletion,
  type WeeklyData,
  type Category,
  type HabitCellChangeSource,
  type HabitFrequency,
} from "@/lib/types"
import { resolveCellSource, withCellHistory, withExemptionChange } from "@/lib/habit-cell-history"
import { addCalendarDays, formatLocalDateKey, formatLocalMonthKey, getWeekString, getWeekStartDate, getWeekDates, parseLocalDate } from "@/lib/date-utils"
import { quarterKey, quarterStartDate } from "@/lib/seasons"
import { usePointsStore } from "@/lib/points-store"
import { isHabitGoalMet, completionWithGoalFlag, normalizeTaskType, isGoalType } from "@/lib/habit-utils"
import { deriveCompletionSources } from "@/lib/habit-completion-source"
import { patchIsHandEdit, textEditNeedsHeavySync } from "@/lib/habit-completion-trust"
import {
  activeTrackingLink,
  applyTrackedToCompletion,
  clearTrackedFromCompletion,
  reconcileManualEntry,
} from "@/lib/habit-tracking"
import { migrateIncrementalHabits, migrateIncrementalTask } from "@/lib/incremental-habits"
import { syncHabitDoneLog } from "@/lib/habit-done-log"
import {
  calculateWeekToDateGrade,
  calculateWeekToDateOutputGrade,
  clampGradeTolerance,
  DEFAULT_GRADE_TOLERANCE,
  weekToDateDays,
} from "@/lib/calculations"
import {
  dailyHabitDayPoints,
  dayGradeLiftTaskId,
  DEFAULT_DAY_GRADE_LIFT_BONUS,
  DEFAULT_WEEKLY_GRADE_LIFT_BONUS,
  gradeBonusDescription,
  gradeBonusPoints,
  gradeBonusTaskId,
  gradesBeatPrior,
  habitCompletionReason,
  habitDayPointTaskId,
  isDailyHabit,
  monthlyAverageBeatTaskId,
  rawDayBeatsAverage,
  rawDayBeatsPrior,
  rawDayBonusDescription,
  rawDayBonusPoints,
  rawDayBonusTaskId,
  weeklyAverageBeatTaskId,
  weeklyGradeLiftTaskId,
  DEFAULT_MONTHLY_AVERAGE_BEAT_BONUS,
  DEFAULT_WEEKLY_AVERAGE_BEAT_BONUS,
  habitPeriodPointsKey,
  sanitizeHabitPeriodPoints,
  type HabitPeriodPointDefaults,
} from "@/lib/habit-points"
import { bindHabitPointsRules } from "@/lib/points-rules-live"
import {
  clampAccomplishmentBonus,
  clampAccomplishmentThreshold,
  DEFAULT_ACCOMPLISHMENT_BONUS,
  DEFAULT_ACCOMPLISHMENT_THRESHOLD,
  GOOD_DAYS_LOOKBACK,
  PRIOR_WEEK_DAYS,
  priorCalendarDays,
  priorRawAverage,
  rawDayCompletionPercent,
} from "@/lib/habit-accomplishment"
import {
  blendPriorityScore,
  prioritizedHabits,
} from "@/lib/habit-priority"
import {
  ensureTaskGem,
  sanitizeHabitGems,
  seedRng,
  stampMissingTaskGems,
  type HabitGemMap,
  type HabitGemSlot,
} from "@/lib/habit-gems"
import { nextAppearanceRev, nextContentRev } from "@/lib/appearance-rev"
import {
  emptyExemptionBooks,
  exemptionBooksEmpty,
  currentExemptionContext,
  isHabitPeriodExempt,
  onAllNighterLogged,
  sanitizeExemptionBooks,
  stripTaskExemptions,
  withExemptionOverride,
  type ExemptionBooks,
} from "@/lib/habit-exemption"
import { applyAutoFlag } from "@/lib/habit-connections"
import { DEFAULT_PERCENT_LED_TINT, sanitizePercentLedTint, readSessionPercentLedTint, readStoredPercentLedTint, writeStoredPercentLedTint } from "@/lib/habit-led"
import {
  DEFAULT_GRADE_TUBE_COLOR,
  DEFAULT_OUTPUT_TUBE_COLOR,
  GRADE_TUBE_COLOR_STORAGE_KEY,
  OUTPUT_TUBE_COLOR_STORAGE_KEY,
  sanitizeTubeColor,
  readStoredTubeColor,
  writeStoredTubeColor,
} from "@/lib/habit-tube"

function migrateTaskTypes(tasks: WeeklyTask[]): WeeklyTask[] {
  return tasks.map((t) => ({
    ...t,
    type: normalizeTaskType(t.type),
    frequency: t.frequency || "daily",
  }))
}

function migratePersistedHabits(state: HabitsState): HabitsState {
  const incoming = Array.isArray(state.tasks) ? state.tasks : null
  if (!incoming) return state
  const { tasks, weeklyData } = migrateIncrementalHabits(migrateTaskTypes(incoming), asWeeklyData(state.weeklyData))
  return {
    ...state,
    tasks,
    weeklyData,
    weeklyHabitData: asWeeklyData(state.weeklyHabitData),
    monthlyHabitData: asWeeklyData(state.monthlyHabitData),
    quarterlyHabitData: asWeeklyData(state.quarterlyHabitData),
  }
}

/** Persist bump. Zustand requires `migrate` when `version` changes or it drops the blob. */
export const HABITS_STORE_PERSIST_VERSION = 27

/**
 * Text edits that do not cross empty ↔ filled skip grade and coverage work.
 * The coverage subscriber reads this during the Zustand `set` that writes the cell.
 */
let quietHabitWrite = false

export function habitWriteIsQuiet(): boolean {
  return quietHabitWrite
}

function quietTextPatch(task: WeeklyTask, previous: TaskCompletion | undefined, patch: TaskCompletion): boolean {
  if (normalizeTaskType(task.type) !== TaskType.TEXT) return false
  if (!("text" in patch)) return false
  return !textEditNeedsHeavySync(task, previous, patch.text ?? "")
}

function withHandMark(task: WeeklyTask, patch: TaskCompletion, cell: TaskCompletion): TaskCompletion {
  // A keyword line just wrote a new total. The old hand tick was about the previous number.
  if (patch.keywordLogged) {
    if (cell.handCompleted === undefined) return cell
    const { handCompleted: _stale, ...rest } = cell
    return rest
  }
  if (!patchIsHandEdit(patch)) return cell
  const type = normalizeTaskType(task.type)
  if (type === TaskType.TEXT) return { ...cell, handCompleted: !!(patch.text ?? "").trim() }
  if (type === TaskType.BOOLEAN) return { ...cell, handCompleted: !!patch.completed }
  if (isGoalType(type)) {
    const amount = cell.manualValue ?? cell.value ?? 0
    const goal = task.goal || cell.goal || 0
    return { ...cell, handCompleted: goal ? amount >= goal : amount > 0 }
  }
  return cell
}

function unwrapPersistedHabits(persisted: unknown): Record<string, unknown> {
  if (!persisted || typeof persisted !== "object") return {}
  const obj = persisted as Record<string, unknown>
  if (
    obj.state &&
    typeof obj.state === "object" &&
    !Array.isArray(obj.state) &&
    typeof obj.version === "number"
  ) {
    return { ...(obj.state as Record<string, unknown>) }
  }
  return { ...obj }
}

function asWeeklyData(value: unknown): WeeklyData {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as WeeklyData) : {}
}

/**
 * Incoming state + defaults for new keys. Never writes `tasks: []` when the
 * blob omitted `tasks` (that would persist over a real vault on the next save).
 */
export function migrateHabitsState(persisted: unknown, version: number): HabitsState {
  const state = unwrapPersistedHabits(persisted)
  const incomingTasks = Array.isArray(state.tasks) ? (state.tasks as WeeklyTask[]) : null

  try {
    if (version < 3 && incomingTasks) {
      const migrated = migratePersistedHabits({
        ...(state as unknown as HabitsState),
        tasks: incomingTasks,
        weeklyData: asWeeklyData(state.weeklyData),
      })
      Object.assign(state, migrated)
    } else if (version < 2 && incomingTasks) {
      state.tasks = migrateTaskTypes(incomingTasks)
      state.weeklyHabitData = asWeeklyData(state.weeklyHabitData)
      state.monthlyHabitData = asWeeklyData(state.monthlyHabitData)
    }
  } catch {
    if (incomingTasks) state.tasks = incomingTasks
  }

  const tasksNow = Array.isArray(state.tasks) ? (state.tasks as WeeklyTask[]) : incomingTasks
  if (tasksNow) {
    try {
      state.tasks = stampMissingTaskGems(tasksNow)
    } catch {
      state.tasks = tasksNow
    }
  } else {
    delete state.tasks
  }

  const habitSortMode = migrateHabitSortMode(state)
  const has = (key: string) => Object.prototype.hasOwnProperty.call(state, key)
  const appearanceRevRaw =
    typeof state.appearanceRev === "number" && Number.isFinite(state.appearanceRev)
      ? state.appearanceRev
      : 0
  const blobLed = has("percentLedTint") ? sanitizePercentLedTint(state.percentLedTint) : DEFAULT_PERCENT_LED_TINT
  const blobGrade = has("gradeTubeColor") ? sanitizeTubeColor(state.gradeTubeColor, DEFAULT_GRADE_TUBE_COLOR) : DEFAULT_GRADE_TUBE_COLOR
  const blobOutput = has("outputGradeTubeColor")
    ? sanitizeTubeColor(state.outputGradeTubeColor, DEFAULT_OUTPUT_TUBE_COLOR)
    : DEFAULT_OUTPUT_TUBE_COLOR
  const appearanceRev =
    appearanceRevRaw > 0
      ? appearanceRevRaw
      : blobLed !== DEFAULT_PERCENT_LED_TINT ||
          blobGrade !== DEFAULT_GRADE_TUBE_COLOR ||
          blobOutput !== DEFAULT_OUTPUT_TUBE_COLOR
        ? 1
        : 0
  const contentRevRaw = state.contentRev
  const contentRev =
    typeof contentRevRaw === "number" && Number.isFinite(contentRevRaw) && contentRevRaw > 0
      ? contentRevRaw
      : 0
  const pickHue = (pin: string | null, fromBlob: string) =>
    appearanceRev > 0 ? fromBlob : (pin ?? fromBlob)
  const next = {
    ...state,
    weeklyData: asWeeklyData(state.weeklyData),
    weeklyHabitData: asWeeklyData(state.weeklyHabitData),
    monthlyHabitData: asWeeklyData(state.monthlyHabitData),
    quarterlyHabitData: asWeeklyData(state.quarterlyHabitData),
    gradeTolerance: clampGradeTolerance((state.gradeTolerance as number) ?? DEFAULT_GRADE_TOLERANCE),
    outputGradeTolerance: clampGradeTolerance(
      (state.outputGradeTolerance as number) ?? DEFAULT_GRADE_TOLERANCE,
    ),
    accomplishmentThreshold: clampAccomplishmentThreshold(
      (state.accomplishmentThreshold as number) ?? DEFAULT_ACCOMPLISHMENT_THRESHOLD,
    ),
    accomplishmentBonus: clampAccomplishmentBonus(
      (state.accomplishmentBonus as number) ?? DEFAULT_ACCOMPLISHMENT_BONUS,
    ),
    dayGradeLiftBonus: clampAccomplishmentBonus(
      (state.dayGradeLiftBonus as number) ?? DEFAULT_DAY_GRADE_LIFT_BONUS,
    ),
    weeklyGradeLiftBonus: clampAccomplishmentBonus(
      (state.weeklyGradeLiftBonus as number) ?? DEFAULT_WEEKLY_GRADE_LIFT_BONUS,
    ),
    weeklyAverageBeatBonus: clampAccomplishmentBonus(
      (state.weeklyAverageBeatBonus as number) ?? DEFAULT_WEEKLY_AVERAGE_BEAT_BONUS,
    ),
    monthlyAverageBeatBonus: clampAccomplishmentBonus(
      (state.monthlyAverageBeatBonus as number) ?? DEFAULT_MONTHLY_AVERAGE_BEAT_BONUS,
    ),
    defaultHabitPoints: sanitizeHabitPeriodPoints(state.defaultHabitPoints),
    gradeUsePriority: !!state.gradeUsePriority,
    outputUsePriority: !!state.outputUsePriority,
    goodDaysUsePriority: !!state.goodDaysUsePriority,
    habitViewMode: state.habitViewMode === "heatmap" ? "heatmap" : "grid",
    habitSortMode,
    habitSortDirection: state.habitSortDirection === "asc" || state.habitSortDirection === "desc" ? state.habitSortDirection : null,
    sortHabitsByPriorityFlag: habitSortMode === "priority",
    willpowerImage: typeof state.willpowerImage === "string" && state.willpowerImage ? state.willpowerImage : null,
    habitGems: sanitizeHabitGems(state.habitGems),
    // Trust a blob that already has a hue pick (`appearanceRev` > 0). A stale
    // LED pin must not replace a newer hex on refresh. Pins fill missing /
    // seed-rev snapshots only.
    percentLedTint: pickHue(
      readStoredPercentLedTint(),
      has("percentLedTint") ? sanitizePercentLedTint(state.percentLedTint) : DEFAULT_PERCENT_LED_TINT,
    ),
    gradeTubeColor: pickHue(
      readStoredTubeColor(GRADE_TUBE_COLOR_STORAGE_KEY),
      has("gradeTubeColor")
        ? sanitizeTubeColor(state.gradeTubeColor, DEFAULT_GRADE_TUBE_COLOR)
        : DEFAULT_GRADE_TUBE_COLOR,
    ),
    outputGradeTubeColor: pickHue(
      readStoredTubeColor(OUTPUT_TUBE_COLOR_STORAGE_KEY),
      has("outputGradeTubeColor")
        ? sanitizeTubeColor(state.outputGradeTubeColor, DEFAULT_OUTPUT_TUBE_COLOR)
        : DEFAULT_OUTPUT_TUBE_COLOR,
    ),
    appearanceRev,
    contentRev,
    habitDayView: !!state.habitDayView,
    percentLoadingBar: state.percentLoadingBar !== false,
    habitSmallLeds: state.habitSmallLeds !== false,
    hideCompletedToday: !!state.hideCompletedToday,
    hideCompletedAndMissed: !!state.hideCompletedAndMissed,
    showPausedHabits: !!state.showPausedHabits,
    habitMonthWindow: parseHabitMonthWindowMode(state.habitMonthWindow),
    habitBirthday: sanitizeHabitBirthday(has("habitBirthday") ? state.habitBirthday : DEFAULT_HABIT_BIRTHDAY),
    habitWeekWindow: parseHabitWeekWindowMode(state.habitWeekWindow),
    habitWeekView: !!state.habitWeekView,
    habitMonthView: !!state.habitMonthView,
    habitSeasonView: !!state.habitSeasonView,
    exemptionWand: !!state.exemptionWand,
    missedOpWand: !!state.missedOpWand,
    highlightHabitPriorities: !!state.highlightHabitPriorities,
    showStreakMarks: state.showStreakMarks !== false,
    groupHabitsByKind: state.groupHabitsByKind !== false,
    morningRitualPointMultiplier: clampMorningRitualPointMultiplier(
      has("morningRitualPointMultiplier") ? state.morningRitualPointMultiplier : DEFAULT_MORNING_RITUAL_POINT_MULTIPLIER,
    ),
    habitExemptions: sanitizeExemptionBooks(state.habitExemptions),
    habitsControlPanelWidth: HABITS_CONTROL_PANEL_DEFAULT_WIDTH,
    willpowerPhysicsHud: !!state.willpowerPhysicsHud,
    willpowerGemSpots:
      state.willpowerGemSpots && typeof state.willpowerGemSpots === "object" ? state.willpowerGemSpots : {},
    willpowerPhysics: (() => {
      const base =
        version < 18
          ? { ...DEFAULT_WILLPOWER_PHYSICS }
          : sanitizeWillpowerPhysics(state.willpowerPhysics)
      // Old default hop was invisible under foreshortening; bump only that leftover.
      if (version < 24 && base.stirHop === 160) {
        return { ...base, stirHop: DEFAULT_WILLPOWER_PHYSICS.stirHop }
      }
      return base
    })(),
  } as HabitsState

  if (!Array.isArray(next.tasks)) {
    delete (next as { tasks?: WeeklyTask[] }).tasks
  } else if (version < 23 && version >= 20) {
    // Production vaults on the exemption-wand era pick up coverage / floor habits.
    next.tasks = ensurePeriodLinkHabits(next.tasks)
  }
  if (Array.isArray(next.tasks) && version < 25) {
    next.tasks = next.tasks.map((task) =>
      Array.isArray(task.completionSources) ? task : { ...task, completionSources: deriveCompletionSources(task) },
    )
  }
  return next
}

/** Append coverage / daily-floor habits when a vault is missing them (no duplicates). */
export function ensurePeriodLinkHabits(tasks: WeeklyTask[]): WeeklyTask[] {
  const extras = getDefaultHabits().filter((seed) => {
    if (seed.coverageLink) {
      return !tasks.some(
        (task) =>
          task.id === seed.id ||
          ((task.frequency || "daily") === (seed.frequency || "daily") &&
            (task.coverageLink || /log\s+\d+\s*%\s+of\s+the/.test((task.name || "").toLowerCase()))),
      )
    }
    if (seed.dailyFloorLink) {
      return !tasks.some(
        (task) =>
          task.id === seed.id ||
          (task.frequency === "weekly" &&
            (task.dailyFloorLink || (/0\s*%/.test((task.name || "").toLowerCase()) && /daily/.test((task.name || "").toLowerCase())))),
      )
    }
    return false
  })
  return extras.length ? [...tasks, ...extras] : tasks
}

export const getDefaultHabits = (): WeeklyTask[] =>
  stampMissingTaskGems([
  { id: "task-1", name: "Work for at least 1 hour", type: TaskType.GOAL, goal: 60, unit: "minutes", rewardValue: 50, frequency: "daily" },
  { id: "task-2", name: "Exercise for at least 30 minutes", type: TaskType.GOAL, goal: 30, unit: "minutes", rewardValue: 30, frequency: "daily" },
  { id: "task-3", name: "Clean for at least 15 minutes", type: TaskType.GOAL, goal: 15, unit: "minutes", rewardValue: 15, frequency: "daily" },
  { id: "task-4", name: "Drink water", type: TaskType.BOOLEAN, rewardValue: 10 },
  { id: "task-5", name: "Practice language", type: TaskType.BOOLEAN, rewardValue: 20 },
  { id: "task-6", name: "Practice an instrument", type: TaskType.BOOLEAN, rewardValue: 25 },
  {
    id: "task-7",
    name: "Chess match score (+10/day)",
    type: TaskType.INCREMENTAL,
    rewardValue: 20,
    unit: "rating",
    frequency: "daily",
    incrementalData: { cadence: "daily", startValue: 265, increment: 10, unit: "rating" },
  },
  {
    id: "task-7-puzzle",
    name: "Chess puzzle score (+10/day)",
    type: TaskType.INCREMENTAL,
    rewardValue: 20,
    unit: "rating",
    frequency: "daily",
    incrementalData: { cadence: "daily", startValue: 850, increment: 10, unit: "rating" },
  },
  { id: "task-8", name: "Write at least 3 pages per day (⅓)", type: TaskType.GOAL, goal: 3, unit: "pages", rewardValue: 30, frequency: "daily" },
  { id: "task-9", name: "Read at least 10 pages per day (+5/week)", type: TaskType.GOAL, goal: 10, unit: "pages", rewardValue: 20, frequency: "daily" },
  { id: "task-10", name: "Plan the day", type: TaskType.BOOLEAN, rewardValue: 15 },
  { id: "task-11", name: "Stretch", type: TaskType.BOOLEAN, rewardValue: 10 },
  {
    id: "task-12",
    name: "Meditate (+1 min/week after 4+ days)",
    type: TaskType.INCREMENTAL,
    rewardValue: 25,
    incrementalData: { cadence: "weekly", startValue: 4, increment: 1, unit: "minutes" },
    unit: "minutes",
    frequency: "daily",
  },
  { id: "task-13", name: "Act of kindness", type: TaskType.BOOLEAN, rewardValue: 20 },
  { id: "task-14", name: "Do something artistic/creative", type: TaskType.TEXT, rewardValue: 30 },
  {
    id: "task-w-review",
    name: "Weekly review",
    type: TaskType.BOOLEAN,
    rewardValue: 40,
    frequency: "weekly",
    timeEstimate: { minutes: 45 },
  },
  {
    id: "task-w-coverage",
    name: "Log 75% of the week",
    type: TaskType.GOAL,
    goal: 75,
    unit: "%",
    rewardValue: 35,
    frequency: "weekly",
    coverageLink: { threshold: 75, enabled: true },
  },
  {
    id: "task-w-daily-floor",
    name: "No 0% completed daily tasks",
    type: TaskType.BOOLEAN,
    rewardValue: 30,
    frequency: "weekly",
    dailyFloorLink: { floorPercent: 0, enabled: true },
  },
  {
    id: "task-w-deep",
    name: "Deep work hours this week",
    type: TaskType.GOAL,
    goal: 10,
    unit: "hours",
    rewardValue: 50,
    frequency: "weekly",
    trackingLink: { tagIds: ["tag-work"], unit: "hours", mode: "add", enabled: true },
  },
  {
    id: "task-w-workout",
    name: "Get one workout in this week",
    type: TaskType.BOOLEAN,
    rewardValue: 25,
    frequency: "weekly",
    trackingLink: { tagIds: ["tag-exercise"], unit: "minutes", mode: "add", threshold: 30, enabled: true },
  },
  {
    id: "task-w-lesson",
    name: "One lesson from this week",
    type: TaskType.TEXT,
    rewardValue: 20,
    frequency: "weekly",
  },
  {
    id: "task-m-bills",
    name: "Pay recurring bills",
    type: TaskType.BOOLEAN,
    rewardValue: 30,
    frequency: "monthly",
  },
  {
    id: "task-m-coverage",
    name: "Log 75% of the month",
    type: TaskType.GOAL,
    goal: 75,
    unit: "%",
    rewardValue: 35,
    frequency: "monthly",
    coverageLink: { threshold: 75, enabled: true },
  },
  {
    id: "task-m-book",
    name: "Finish 1 book this month",
    type: TaskType.GOAL,
    goal: 1,
    unit: "books",
    rewardValue: 50,
    frequency: "monthly",
  },
  {
    id: "task-m-chores",
    name: "Chore hours this month",
    type: TaskType.GOAL,
    goal: 6,
    unit: "hours",
    rewardValue: 35,
    frequency: "monthly",
    trackingLink: { tagIds: ["tag-cleaning"], unit: "hours", mode: "add", enabled: true },
  },
  {
    id: "task-m-theme",
    name: "This month's theme",
    type: TaskType.TEXT,
    rewardValue: 15,
    frequency: "monthly",
  },
  {
    id: "task-d-coverage",
    name: "Log 75% of the day",
    type: TaskType.GOAL,
    goal: 75,
    unit: "%",
    rewardValue: 25,
    frequency: "daily",
    coverageLink: { threshold: 75, enabled: true },
  },
  {
    id: "task-q-coverage",
    name: "Log 75% of the season",
    type: TaskType.GOAL,
    goal: 75,
    unit: "%",
    rewardValue: 40,
    frequency: "quarterly",
    coverageLink: { threshold: 75, enabled: true },
  },
], seedRng(0x68616231))

export const getDefaultHabitCategories = (): Category[] => [
  { id: "category-1", name: "Health", color: "#8cd4a5" },
  { id: "category-2", name: "Work", color: "#8b7ecc" },
  { id: "category-3", name: "Learning", color: "#b89fbf" },
  { id: "category-4", name: "Personal", color: "#9fc2a5" },
]

interface HabitsState {
  tasks: WeeklyTask[]
  categories: Category[]
  weeklyData: WeeklyData
  /** Weekly-frequency habits keyed by week string */
  weeklyHabitData: WeeklyData
  /** Monthly-frequency habits keyed by YYYY-MM */
  monthlyHabitData: WeeklyData
  /** Quarterly (season) habits keyed by YYYY-Qn */
  quarterlyHabitData: WeeklyData
  /** Raw daily % that counts as 100 on the week grade curve (1–100, default 100). */
  gradeTolerance: number
  setGradeTolerance: (tolerance: number) => void
  /** Raw elapsed row % that counts as 100 on the Perfect Output curve. */
  outputGradeTolerance: number
  setOutputGradeTolerance: (tolerance: number) => void
  /**
   * Raw daily % that counts as a Good day ("completion to feel accomplished").
   * Independent of Week grade / Perfect output curves. Default 80.
   */
  accomplishmentThreshold: number
  setAccomplishmentThreshold: (threshold: number) => void
  /** Points awarded on a Good day. Default 50. */
  accomplishmentBonus: number
  setAccomplishmentBonus: (bonus: number) => void
  /**
   * Points paid once for Week grade and once for Perfect output when that
   * grade is higher than yesterday. Default 25. 0 turns it off.
   */
  dayGradeLiftBonus: number
  setDayGradeLiftBonus: (bonus: number) => void
  /**
   * Points paid once for the weekly-habit grade and once for weekly output
   * when that grade is higher than last week. Default 25. 0 turns it off.
   */
  weeklyGradeLiftBonus: number
  setWeeklyGradeLiftBonus: (bonus: number) => void
  /**
   * Points paid once when that day's raw completion is above the prior 7-day
   * average. Default 5. 0 turns it off. Persist v26.
   */
  weeklyAverageBeatBonus: number
  setWeeklyAverageBeatBonus: (bonus: number) => void
  /**
   * Points paid once when that day's raw completion is above the prior 30-day
   * average. Default 5. 0 turns it off. Persist v26. Independent of the weekly rule.
   */
  monthlyAverageBeatBonus: number
  setMonthlyAverageBeatBonus: (bonus: number) => void
  /**
   * Completion points a new habit of that period starts with.
   * Stamped once in `addTask` when `rewardValue` is missing.
   * Changing these does not rewrite a habit that already has its own number.
   * A missing blob fills 10 on every period. No persist version bump.
   */
  defaultHabitPoints: HabitPeriodPointDefaults
  setDefaultHabitPoints: (period: keyof HabitPeriodPointDefaults, points: number) => void
  setAllDefaultHabitPoints: (points: number) => void
  /** Blend prioritized habits into Week / Span grade (50% floor). */
  gradeUsePriority: boolean
  setGradeUsePriority: (value: boolean) => void
  /** Same blend for Perfect output. */
  outputUsePriority: boolean
  setOutputUsePriority: (value: boolean) => void
  /** Use the same blend when deciding Good days / accomplishment bonus. */
  goodDaysUsePriority: boolean
  setGoodDaysUsePriority: (value: boolean) => void
  /** Optional compact heatmap instead of the spreadsheet. */
  habitViewMode: "grid" | "heatmap"
  setHabitViewMode: (mode: "grid" | "heatmap") => void
  /** Row order for every Habits tab. Persist v10. */
  habitSortMode: HabitSortMode
  setHabitSortMode: (mode: HabitSortMode) => void
  /**
   * Explicit ascending / descending. `null` keeps each mode's usual order
   * (A→Z, newest, pin first, high %).
   */
  habitSortDirection: "asc" | "desc" | null
  setHabitSortDirection: (direction: "asc" | "desc") => void
  /** Priority bar: green / red name wash. Default off. */
  groupHabitsByKind: boolean
  setGroupHabitsByKind: (value: boolean) => void
  highlightHabitPriorities: boolean
  setHighlightHabitPriorities: (value: boolean) => void
  /** Priority bar: streak and × marks under the name. Default on. */
  showStreakMarks: boolean
  setShowStreakMarks: (value: boolean) => void
  /**
   * × a habit in today's morning ritual shows on the row and in the form.
   * Default 5. Edited in Habits Settings with the other point rules.
   */
  morningRitualPointMultiplier: number
  setMorningRitualPointMultiplier: (value: number) => void
  /**
   * Rewrite one frequency's place in the task array. Completion maps stay.
   */
  reorderHabits: (frequency: HabitFrequency, orderedIds: readonly string[]) => void
  /** Sleep-log and next-action checks. Does not push an undo step. */
  applyAutoChecks: (
    updates: { taskId: string; dateKey: string; flag: "sleepCompleted" | "listCompleted"; met: boolean }[],
  ) => void
  /** Legacy boolean; kept in sync with `habitSortMode === "priority"`. */
  sortHabitsByPriorityFlag: boolean
  setSortHabitsByPriorityFlag: (value: boolean) => void
  /** User-uploaded central willpower crystal (data URL). Null uses the built-in default. */
  willpowerImage: string | null
  setWillpowerImage: (value: string | null) => void
  /**
   * Home Dashboard Habits Tab Control Panel width in px. Seam-drag persists.
   * Willpower gems scale with this. Persist v16.
   */
  habitsControlPanelWidth: number
  setHabitsControlPanelWidth: (value: number) => void
  /** Optional bouncing-ball lab on Willpower gems. Persist v16. */
  willpowerPhysicsHud: boolean
  setWillpowerPhysicsHud: (value: boolean) => void
  /** Editable Willpower gems physics knobs. Persist v16. */
  willpowerPhysics: WillpowerPhysicsParams
  /** Where each gem last came to rest, as fractions of the plate. Missing id = halo. */
  willpowerGemSpots: Record<string, [number, number]>
  setWillpowerGemSpots: (spots: Record<string, [number, number]>) => void
  setWillpowerPhysics: (value: Partial<WillpowerPhysicsParams> | WillpowerPhysicsParams) => void
  /** Photographed gem per Daily Habits mark. Empty slot uses catalog default. */
  habitGems: HabitGemMap
  setHabitGem: (slot: HabitGemSlot, value: string | null) => void
  /** Hex tint for row/column percent LED modules (and Yes/No cell lamps). */
  percentLedTint: string
  setPercentLedTint: (value: string) => void
  /** Discharge hue for Week / Span grade tubes. Default argon cyan. */
  gradeTubeColor: string
  setGradeTubeColor: (value: string) => void
  /** Discharge hue for Perfect output tubes. Default xenon magenta. */
  outputGradeTubeColor: string
  setOutputGradeTubeColor: (value: string) => void
  /**
   * Bumped on each LED / tube hue pick so a late hub rehydrate cannot roll
   * colors back to an older snapshot.
   */
  appearanceRev: number
  /**
   * Bumped on each habit title, detail, or completion write so a late
   * rehydrate cannot roll the vault back to an older snapshot. Persist v19.
   */
  contentRev: number
  /** Daily spreadsheet: only today's column + the week % column. Persist v12. */
  habitDayView: boolean
  setHabitDayView: (value: boolean) => void
  /** Row/column totals as a thin glass tube (default) vs numeric LED. Persist v12. */
  percentLoadingBar: boolean
  setPercentLoadingBar: (value: boolean) => void
  /**
   * Yes/No cell lamps stay 15px when true (default). False = lamp fills the
   * spreadsheet cell. Persist v15.
   */
  habitSmallLeds: boolean
  setHabitSmallLeds: (value: boolean) => void
  /**
   * Hide rows already done for the focused day / period. One flag for Daily,
   * Weekly, and Monthly (label changes). Default false so existing vaults keep
   * showing completed rows.
   */
  hideCompletedToday: boolean
  setHideCompletedToday: (value: boolean) => void
  /**
   * Paint completed cells and missed-op cells with the exemption hatch.
   * Does not remove rows. Default false, so the sheet looks as it does today.
   */
  hideCompletedAndMissed: boolean
  setHideCompletedAndMissed: (value: boolean) => void
  /** Lists keep habits that are paused today, with their paused span exempt. Default false. */
  showPausedHabits: boolean
  setShowPausedHabits: (v: boolean) => void
  /**
   * Which months the monthly sheet and its span grade share.
   * Default `yearToDate`. Missing values fill that default. No version bump.
   */
  habitMonthWindow: HabitMonthWindowMode
  setHabitMonthWindow: (mode: HabitMonthWindowMode) => void
  /** Birthday month/day for the since-birthday window. Default 5 May. */
  habitBirthday: HabitBirthday
  setHabitBirthday: (birthday: HabitBirthday) => void
  /**
   * Which weeks the weekly sheet and its span grade share.
   * Default `sevenWeeks`. Missing values fill that default. No version bump.
   */
  habitWeekWindow: HabitWeekWindowMode
  setHabitWeekWindow: (mode: HabitWeekWindowMode) => void
  /**
   * Weekly sheet shows only this week, and that week's plan log.
   * Does not change `habitWeekWindow`. Default false.
   */
  habitWeekView: boolean
  setHabitWeekView: (value: boolean) => void
  /**
   * Monthly sheet shows only this month, and that month's plan log.
   * Does not change `habitMonthWindow`. Default false.
   */
  habitMonthView: boolean
  setHabitMonthView: (value: boolean) => void
  /**
   * Season sheet shows only this season, and that season's plan log.
   * Default false.
   */
  habitSeasonView: boolean
  setHabitSeasonView: (value: boolean) => void
  /**
   * Exemption wand is on: every cell is a yes/no lamp for “this period is
   * waived”, not for completion. Shared across Daily / Weekly / Monthly.
   * Turns the missed-op wand off.
   */
  exemptionWand: boolean
  setExemptionWand: (value: boolean) => void
  /**
   * Missed op wand is on: an eligible cell toggles `missedOpportunity`.
   * Complete and exempt cells cannot take the mark. Turns the exemption wand off.
   */
  missedOpWand: boolean
  setMissedOpWand: (value: boolean) => void
  /** Explicit waive / require overrides. Automatic pre-creation waivers are not stored. */
  habitExemptions: ExemptionBooks
  setHabitExemption: (
    frequency: HabitFrequency,
    periodKey: string,
    taskId: string,
    exempt: boolean,
    source?: HabitCellChangeSource,
  ) => void
  addTask: (task: WeeklyTask) => void
  updateTask: (task: WeeklyTask) => void
  deleteTask: (taskId: string) => void
  /** Delete many habits and every cell they hold, in one write (the Habits BIMBY's confirmed "delete all …"). */
  deleteTasks: (taskIds: string[]) => void
  /** `contentRev` of the last `deleteTasks`. A copy older than it never heals the deleted rows back. */
  purgedRev?: number
  setTasks: (tasks: WeeklyTask[]) => void
  setCategories: (categories: Category[]) => void
  /**
   * The cell writers below append a `HabitCellChange` with `source`. Without
   * one: a missed-op patch is `wand`, otherwise `manual-ios` in the phone
   * shell and `manual-desktop` elsewhere.
   */
  updateCompletion: (taskId: string, date: Date, completion: TaskCompletion, source?: HabitCellChangeSource, note?: string) => void
  /**
   * Write the tracking-link contribution (`lib/habit-tracking-sync.ts`).
   * Daily habits land on `date`; weekly/monthly habits land on the week/month
   * containing `date`. `tracked` is already converted to the link's unit.
   * No-ops when nothing changes, so repainting does not re-fire points / Done-log.
   */
  applyTrackedValue: (taskId: string, date: Date, tracked: number) => void
  updateWeeklyHabitCompletion: (
    taskId: string,
    weekStart: Date,
    completion: TaskCompletion,
    source?: HabitCellChangeSource,
  ) => void
  updateMonthlyHabitCompletion: (
    taskId: string,
    monthDate: Date,
    completion: TaskCompletion,
    source?: HabitCellChangeSource,
  ) => void
  updateQuarterlyHabitCompletion: (
    taskId: string,
    quarterStart: Date,
    completion: TaskCompletion,
    source?: HabitCellChangeSource,
  ) => void
  setWeeklyData: (data: WeeklyData) => void
  importData: (data: {
    tasks: WeeklyTask[]
    weeklyData: WeeklyData
    weeklyHabitData?: WeeklyData
    monthlyHabitData?: WeeklyData
    quarterlyHabitData?: WeeklyData
    categories?: Category[]
  }) => void
  resetData: () => void
}

function awardPointsIfNewlyMet(
  task: WeeklyTask,
  previous: TaskCompletion | undefined,
  completion: TaskCompletion,
  date: Date,
  weeklyData: WeeklyData,
) {
  const ctx = { date, weeklyData }
  const wasMet = previous ? isHabitGoalMet(task, previous, ctx) : false
  const nowMet = isHabitGoalMet(task, completion, ctx)
  if (nowMet && !wasMet) {
    usePointsStore.getState().addPoints(task.id, task.rewardValue || 0, habitCompletionReason(task.name), date)
  }
}

function periodBookField(
  frequency: HabitFrequency,
): "weeklyData" | "weeklyHabitData" | "monthlyHabitData" | "quarterlyHabitData" {
  if (frequency === "weekly") return "weeklyHabitData"
  if (frequency === "monthly") return "monthlyHabitData"
  if (frequency === "quarterly") return "quarterlyHabitData"
  return "weeklyData"
}

function stampCompletion<T extends TaskCompletion>(cell: T): T {
  return { ...cell, updatedAt: Date.now() }
}

/** Merge a cell patch. A blank `missReason` is removed so old cells stay unchanged. */
function mergeCompletionPatch(previous: TaskCompletion | undefined, patch: TaskCompletion): TaskCompletion {
  const next: TaskCompletion = { ...previous, ...patch }
  if ("missReason" in patch) {
    const text = typeof next.missReason === "string" ? next.missReason.trim() : ""
    if (!text) delete next.missReason
    else next.missReason = text
  }
  return next
}

function syncDailyHabitDayPoints(task: WeeklyTask, date: Date, weeklyData: WeeklyData) {
  const dateKey = formatLocalDateKey(date)
  const books = useHabitsStore.getState().habitExemptions ?? emptyExemptionBooks()
  const points = isHabitPeriodExempt(task, dateKey, "daily", books)
    ? 0
    : dailyHabitDayPoints(task, weeklyData[dateKey]?.[task.id], weeklyData, date)
  usePointsStore
    .getState()
    .upsertPoints(habitDayPointTaskId(task.id, dateKey), points, habitCompletionReason(task.name), date)
}

type GradeSyncState = Pick<
  HabitsState,
  | "tasks"
  | "weeklyData"
  | "weeklyHabitData"
  | "gradeTolerance"
  | "outputGradeTolerance"
  | "accomplishmentThreshold"
  | "accomplishmentBonus"
  | "dayGradeLiftBonus"
  | "weeklyGradeLiftBonus"
  | "weeklyAverageBeatBonus"
  | "monthlyAverageBeatBonus"
  | "gradeUsePriority"
  | "outputUsePriority"
  | "goodDaysUsePriority"
  | "habitExemptions"
>

/**
 * Daily prioritized habits depend on the week of `day` only (the lookback
 * starts at that week's Sunday), so one week shares one answer. Keyed by the
 * store's own `weeklyData` and `tasks` objects, which a write replaces. A
 * full-history grade walk used to redo the six-week lookback for every day
 * and every habit: about a second on the Mac, longer on the phone.
 */
const prioByWeek = new WeakMap<object, WeakMap<object, Map<string, WeeklyTask[]>>>()

function prioritizedDailyForWeek(state: GradeSyncState, daily: WeeklyTask[], day: Date): WeeklyTask[] {
  const data = state.weeklyData ?? {}
  let byTasks = prioByWeek.get(data)
  if (!byTasks) prioByWeek.set(data, (byTasks = new WeakMap()))
  let byWeek = byTasks.get(state.tasks)
  if (!byWeek) byTasks.set(state.tasks, (byWeek = new Map()))
  const weekKey = getWeekString(getWeekStartDate(day))
  let prio = byWeek.get(weekKey)
  if (!prio) byWeek.set(weekKey, (prio = prioritizedHabits(daily, data, day, "daily")))
  return prio
}

function dailyShownGrades(state: GradeSyncState, day: Date): { week: number; output: number; dayScore: number } {
  const weekDates = getWeekDates(getWeekStartDate(day))
  const daily = state.tasks.filter(isDailyHabit)
  const books = state.habitExemptions ?? emptyExemptionBooks()
  const isExempt = (task: WeeklyTask, key: string) => isHabitPeriodExempt(task, key, "daily", books)
  const weekGrade = calculateWeekToDateGrade(daily, state.weeklyData, weekDates, day, state.gradeTolerance, isExempt)
  const outputGrade = calculateWeekToDateOutputGrade(
    daily,
    state.weeklyData,
    weekDates,
    day,
    state.outputGradeTolerance,
    isExempt,
  )
  const prio = prioritizedDailyForWeek(state, daily, day)
  const prioWeekGrade =
    prio.length > 0
      ? calculateWeekToDateGrade(prio, state.weeklyData, weekDates, day, state.gradeTolerance, isExempt)
      : null
  const prioWeek = prioWeekGrade ? prioWeekGrade.grade : null
  const prioOut =
    prio.length > 0
      ? calculateWeekToDateOutputGrade(prio, state.weeklyData, weekDates, day, state.outputGradeTolerance, isExempt)
          .grade
      : null
  const dateKey = formatLocalDateKey(day)
  const rawDay = weekGrade.days.find((d) => d.dateKey === dateKey)?.raw ?? 0
  const prioRaw = prioWeekGrade ? (prioWeekGrade.days.find((d) => d.dateKey === dateKey)?.raw ?? 0) : null
  return {
    week: blendPriorityScore(weekGrade.grade, prioWeek, !!state.gradeUsePriority),
    output: blendPriorityScore(outputGrade.grade, prioOut, !!state.outputUsePriority),
    dayScore: blendPriorityScore(rawDay, prioRaw, !!state.goodDaysUsePriority),
  }
}

/**
 * Prior targets for the Habits settings grade-lift fields.
 * Yesterday = raw daily-habit completion % (partial credit). Last week = rail
 * Week grade + Perfect output for the prior full calendar week (Sunday end).
 */
function priorWindowHasHistory(weeklyData: WeeklyData, days: Date[]): boolean {
  if (days.length === 0) return false
  const keys = new Set(days.map((day) => formatLocalDateKey(day)))
  return Object.keys(weeklyData || {}).some((key) => keys.has(key))
}

export function getGradeLiftComparisonTargets(asOf: Date = new Date()): {
  yesterdayRaw: number | null
  todayRaw: number | null
  yesterdayDelta: number | null
  lastWeek: { week: number; output: number } | null
  thisWeek: { week: number; output: number } | null
  lastWeekDeltas: { week: number; output: number } | null
  /** Mean raw daily completion over the prior 7 days. Null when that window has no logged days. */
  prior7Average: number | null
  /** Mean raw daily completion over the prior 30 days. Null when that window has no logged days. */
  prior30Average: number | null
  prior7Delta: number | null
  prior30Delta: number | null
} {
  const state = useHabitsStore.getState()
  const today = new Date(asOf.getFullYear(), asOf.getMonth(), asOf.getDate())
  const yesterday = addCalendarDays(today, -1)
  const yesterdayKey = formatLocalDateKey(yesterday)
  const daily = state.tasks.filter(isDailyHabit)
  const books = state.habitExemptions ?? emptyExemptionBooks()
  const isExempt = (task: WeeklyTask, key: string) => isHabitPeriodExempt(task, key, "daily", books)
  const hasDayHistory = Object.keys(state.weeklyData || {}).some((key) => key <= yesterdayKey)
  const yesterdayRaw = hasDayHistory
    ? rawDayCompletionPercent(daily, state.weeklyData, yesterday, isExempt)
    : null
  const todayRaw = rawDayCompletionPercent(daily, state.weeklyData, today, isExempt)
  const lastWeekStart = addCalendarDays(getWeekStartDate(asOf), -7)
  const lastWeekEnd = addCalendarDays(lastWeekStart, 6)
  const lastWeekEndKey = formatLocalDateKey(lastWeekEnd)
  const hasWeekHistory = Object.keys(state.weeklyData || {}).some((key) => key <= lastWeekEndKey)
  const weekPrior = hasWeekHistory ? dailyShownGrades(state, lastWeekEnd) : null
  const weekCurrent = dailyShownGrades(state, today)
  const prior7Days = priorCalendarDays(today, PRIOR_WEEK_DAYS)
  const prior30Days = priorCalendarDays(today, GOOD_DAYS_LOOKBACK)
  const prior7Average = priorWindowHasHistory(state.weeklyData, prior7Days)
    ? priorRawAverage(daily, state.weeklyData, today, PRIOR_WEEK_DAYS, isExempt)
    : null
  const prior30Average = priorWindowHasHistory(state.weeklyData, prior30Days)
    ? priorRawAverage(daily, state.weeklyData, today, GOOD_DAYS_LOOKBACK, isExempt)
    : null
  const signedGap = (average: number | null) =>
    average === null ? null : Math.round(todayRaw) - Math.round(average)
  return {
    yesterdayRaw,
    todayRaw,
    yesterdayDelta:
      yesterdayRaw === null ? null : Math.round(todayRaw) - Math.round(yesterdayRaw),
    lastWeek: weekPrior ? { week: weekPrior.week, output: weekPrior.output } : null,
    thisWeek: { week: weekCurrent.week, output: weekCurrent.output },
    lastWeekDeltas: weekPrior
      ? {
          week: Math.round(weekCurrent.week) - Math.round(weekPrior.week),
          output: Math.round(weekCurrent.output) - Math.round(weekPrior.output),
        }
      : null,
    prior7Average,
    prior30Average,
    prior7Delta: signedGap(prior7Average),
    prior30Delta: signedGap(prior30Average),
  }
}

function syncGradeBonusesForWeek(
  anchor: Date,
  state: GradeSyncState,
  cache: Map<string, ReturnType<typeof dailyShownGrades>>,
) {
  const weekDates = getWeekDates(getWeekStartDate(anchor))
  const now = new Date()
  const asOf = now.getTime() > anchor.getTime() ? now : anchor
  const elapsed = weekToDateDays(weekDates, asOf)
  const upsert = usePointsStore.getState().upsertPoints
  const liftEach = state.dayGradeLiftBonus ?? DEFAULT_DAY_GRADE_LIFT_BONUS
  const weekAvgEach = state.weeklyAverageBeatBonus ?? DEFAULT_WEEKLY_AVERAGE_BEAT_BONUS
  const monthAvgEach = state.monthlyAverageBeatBonus ?? DEFAULT_MONTHLY_AVERAGE_BEAT_BONUS
  const rawCache = new Map<string, number>()
  const shownFor = (day: Date) => {
    const key = formatLocalDateKey(day)
    const hit = cache.get(key)
    if (hit) return hit
    const next = dailyShownGrades(state, day)
    cache.set(key, next)
    return next
  }
  for (const day of elapsed) {
    const shown = shownFor(day)
    const bonus = gradeBonusPoints(shown.week, shown.output)
    const dateKey = formatLocalDateKey(day)
    upsert(gradeBonusTaskId(dateKey), bonus, gradeBonusDescription(bonus, shown.week, shown.output), day)
    const rawBonus = rawDayBonusPoints(
      shown.dayScore,
      state.accomplishmentThreshold ?? DEFAULT_ACCOMPLISHMENT_THRESHOLD,
      state.accomplishmentBonus ?? DEFAULT_ACCOMPLISHMENT_BONUS,
    )
    upsert(
      rawDayBonusTaskId(dateKey),
      rawBonus,
      rawDayBonusDescription(rawBonus, state.accomplishmentThreshold ?? DEFAULT_ACCOMPLISHMENT_THRESHOLD),
      day,
    )
    const priorDay = addCalendarDays(day, -1)
    const books = state.habitExemptions ?? emptyExemptionBooks()
    const isExempt = (task: WeeklyTask, key: string) => isHabitPeriodExempt(task, key, "daily", books)
    const daily = state.tasks.filter(isDailyHabit)
    const currentRaw = rawDayCompletionPercent(daily, state.weeklyData, day, isExempt)
    const priorRaw = rawDayCompletionPercent(daily, state.weeklyData, priorDay, isExempt)
    const lift = rawDayBeatsPrior(currentRaw, priorRaw, liftEach)
    upsert(dayGradeLiftTaskId(dateKey), lift.points, lift.description, day)
    rawCache.set(formatLocalDateKey(day), currentRaw)
    rawCache.set(formatLocalDateKey(priorDay), priorRaw)
    const weekAvg = priorRawAverage(daily, state.weeklyData, day, PRIOR_WEEK_DAYS, isExempt, rawCache)
    const monthAvg = priorRawAverage(daily, state.weeklyData, day, GOOD_DAYS_LOOKBACK, isExempt, rawCache)
    const weekBeat = rawDayBeatsAverage(currentRaw, weekAvg, weekAvgEach, "week")
    const monthBeat = rawDayBeatsAverage(currentRaw, monthAvg, monthAvgEach, "month")
    upsert(weeklyAverageBeatTaskId(dateKey), weekBeat.points, weekBeat.description, day)
    upsert(monthlyAverageBeatTaskId(dateKey), monthBeat.points, monthBeat.description, day)
  }
}

function syncWeeklyGradeLifts(state: GradeSyncState, only?: Date[]) {
  const starts = new Map<string, Date>()
  const add = (date: Date) => {
    const start = getWeekStartDate(date)
    starts.set(getWeekString(start), start)
  }
  if (only && only.length > 0) {
    for (const date of only) add(date)
  } else {
    add(new Date())
    for (const key of Object.keys(state.weeklyData || {})) {
      const parsed = parseLocalDate(key)
      if (parsed) add(parsed)
    }
    for (const key of Object.keys(state.weeklyHabitData || {})) {
      const parsed = parseLocalDate(key.split("_")[0] ?? "")
      if (parsed) add(parsed)
    }
  }
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const upsert = usePointsStore.getState().upsertPoints
  const liftEach = state.weeklyGradeLiftBonus ?? DEFAULT_WEEKLY_GRADE_LIFT_BONUS
  for (const [weekKey, start] of starts) {
    if (start > today) continue
    const end = addCalendarDays(start, 6)
    const asOf = today >= start && today <= end ? today : end
    const priorEnd = addCalendarDays(start, -1)
    const current = dailyShownGrades(state, asOf)
    const prior = dailyShownGrades(state, priorEnd)
    const lift = gradesBeatPrior(
      { week: current.week, output: current.output },
      { week: prior.week, output: prior.output },
      liftEach,
      "week",
    )
    const dated = today >= start && today <= end ? today : end
    upsert(weeklyGradeLiftTaskId(weekKey), lift.points, lift.description, dated)
  }
}

function resyncAllNighterMornings(mornings: Iterable<string>) {
  const days: Date[] = []
  for (const key of mornings) {
    const morning = parseLocalDate(key)
    if (!morning) continue
    days.push(addCalendarDays(morning, -1), morning)
  }
  if (!days.length) return
  const state = useHabitsStore.getState()
  for (const day of days) {
    for (const task of state.tasks) {
      if (!isDailyHabit(task)) continue
      syncDailyHabitDayPoints(task, day, state.weeklyData)
    }
  }
  const seen = new Set<string>()
  for (const day of days) {
    const week = formatLocalDateKey(getWeekStartDate(day))
    if (seen.has(week)) continue
    seen.add(week)
    syncGradeBonusesFromState(useHabitsStore.getState(), day)
  }
}

/** History that can wait until the desk has painted. */
function scheduleIdle(work: () => void): void {
  if (typeof requestIdleCallback === "function") requestIdleCallback(() => work())
  else setTimeout(work, 0)
}

function syncGradeBonusesFromState(state: HabitsState, extraAnchor?: Date) {
  const seen = new Set<string>()
  const anchors: Date[] = [new Date()]
  const cache = new Map<string, ReturnType<typeof dailyShownGrades>>()
  if (extraAnchor) anchors.push(extraAnchor)
  // A dated edit only rewrites that week and today. Settings changes (no
  // anchor) still walk the vault so older weeks pick up a new bonus.
  if (!extraAnchor) {
    for (const key of Object.keys(state.weeklyData || {})) {
      const parsed = parseLocalDate(key)
      if (parsed) anchors.push(parsed)
    }
  }
  for (const anchor of anchors) {
    const weekKey = getWeekString(anchor)
    if (seen.has(weekKey)) continue
    seen.add(weekKey)
    syncGradeBonusesForWeek(anchor, state, cache)
  }
  syncWeeklyGradeLifts(state, extraAnchor ? anchors : undefined)
}

function stripCompletionFromData(data: WeeklyData, taskId: string): WeeklyData {
  const next = { ...data }
  Object.keys(next).forEach((key) => {
    if (next[key]?.[taskId]) {
      const day = { ...next[key] }
      delete day[taskId]
      next[key] = day
    }
  })
  return next
}

/** Stock seed rows use `task-*` ids. A hollow seed must not beat a real vault. */
function looksLikeSeedHabits(tasks: WeeklyTask[] | undefined): boolean {
  if (!tasks || tasks.length === 0) return true
  return tasks.every((t) => typeof t.id === "string" && /^task-/.test(t.id))
}

/**
 * Prefer live cells (an edit that beat the disk stamp), but fill empty live maps
 * and missing buckets from disk so a gem-stamp or seed contentRev cannot blank
 * the checklist that grades read.
 */
function mergeCompletionData(live: WeeklyData, disk: WeeklyData | undefined): WeeklyData {
  const fromDisk = asWeeklyData(disk)
  if (Object.keys(live).length === 0) return fromDisk
  if (Object.keys(fromDisk).length === 0) return live
  const out: WeeklyData = { ...fromDisk }
  for (const bucketKey of Object.keys(live)) {
    out[bucketKey] = { ...(out[bucketKey] || {}), ...live[bucketKey] }
  }
  return out
}

export const useHabitsStore = create<HabitsState>()(
  persist(
    (set, get) => ({
      tasks: getDefaultHabits(),
      categories: getDefaultHabitCategories(),
      weeklyData: {},
      weeklyHabitData: {},
      monthlyHabitData: {},
      quarterlyHabitData: {},
      gradeTolerance: DEFAULT_GRADE_TOLERANCE,
      setGradeTolerance: (tolerance) => {
        set({ gradeTolerance: clampGradeTolerance(tolerance) })
        syncGradeBonusesFromState(get())
      },
      outputGradeTolerance: DEFAULT_GRADE_TOLERANCE,
      setOutputGradeTolerance: (tolerance) => {
        set({ outputGradeTolerance: clampGradeTolerance(tolerance) })
        syncGradeBonusesFromState(get())
      },
      accomplishmentThreshold: DEFAULT_ACCOMPLISHMENT_THRESHOLD,
      setAccomplishmentThreshold: (threshold) => {
        set({ accomplishmentThreshold: clampAccomplishmentThreshold(threshold) })
        syncGradeBonusesFromState(get())
      },
      accomplishmentBonus: DEFAULT_ACCOMPLISHMENT_BONUS,
      setAccomplishmentBonus: (bonus) => {
        set({ accomplishmentBonus: clampAccomplishmentBonus(bonus) })
        syncGradeBonusesFromState(get())
      },
      dayGradeLiftBonus: DEFAULT_DAY_GRADE_LIFT_BONUS,
      setDayGradeLiftBonus: (bonus) => {
        set({ dayGradeLiftBonus: clampAccomplishmentBonus(bonus) })
        syncGradeBonusesFromState(get())
      },
      weeklyGradeLiftBonus: DEFAULT_WEEKLY_GRADE_LIFT_BONUS,
      setWeeklyGradeLiftBonus: (bonus) => {
        set({ weeklyGradeLiftBonus: clampAccomplishmentBonus(bonus) })
        syncGradeBonusesFromState(get())
      },
      weeklyAverageBeatBonus: DEFAULT_WEEKLY_AVERAGE_BEAT_BONUS,
      setWeeklyAverageBeatBonus: (bonus) => {
        set({ weeklyAverageBeatBonus: clampAccomplishmentBonus(bonus) })
        syncGradeBonusesFromState(get())
      },
      monthlyAverageBeatBonus: DEFAULT_MONTHLY_AVERAGE_BEAT_BONUS,
      setMonthlyAverageBeatBonus: (bonus) => {
        set({ monthlyAverageBeatBonus: clampAccomplishmentBonus(bonus) })
        syncGradeBonusesFromState(get())
      },
      defaultHabitPoints: sanitizeHabitPeriodPoints(undefined),
      setDefaultHabitPoints: (period, points) => {
        set((state) => ({
          defaultHabitPoints: {
            ...sanitizeHabitPeriodPoints(state.defaultHabitPoints),
            [period]: clampAccomplishmentBonus(points),
          },
        }))
      },
      setAllDefaultHabitPoints: (points) => {
        const n = clampAccomplishmentBonus(points)
        set({
          defaultHabitPoints: { daily: n, weekly: n, monthly: n, seasonal: n },
        })
      },
      gradeUsePriority: false,
      setGradeUsePriority: (value) => {
        set({ gradeUsePriority: value })
        syncGradeBonusesFromState(get())
      },
      outputUsePriority: false,
      setOutputUsePriority: (value) => {
        set({ outputUsePriority: value })
        syncGradeBonusesFromState(get())
      },
      goodDaysUsePriority: false,
      setGoodDaysUsePriority: (value) => {
        set({ goodDaysUsePriority: value })
        syncGradeBonusesFromState(get())
      },
      habitViewMode: "grid",
      setHabitViewMode: (mode) => set({ habitViewMode: mode === "heatmap" ? "heatmap" : "grid" }),
      habitSortMode: "default",
      habitSortDirection: null,
      setHabitSortMode: (mode) =>
        set({ habitSortMode: mode, sortHabitsByPriorityFlag: mode === "priority" }),
      setHabitSortDirection: (direction) => set({ habitSortDirection: direction }),
      highlightHabitPriorities: false,
      setHighlightHabitPriorities: (value) => set({ highlightHabitPriorities: !!value }),
      groupHabitsByKind: true,
      setGroupHabitsByKind: (value) => set({ groupHabitsByKind: !!value }),
      showStreakMarks: true,
      setShowStreakMarks: (value) => set({ showStreakMarks: !!value }),
      morningRitualPointMultiplier: DEFAULT_MORNING_RITUAL_POINT_MULTIPLIER,
      setMorningRitualPointMultiplier: (value) =>
        set({ morningRitualPointMultiplier: clampMorningRitualPointMultiplier(value) }),
      reorderHabits: (frequency, orderedIds) =>
        set((state) => ({
          contentRev: nextContentRev(state.contentRev),
          tasks: applyHabitOrder(state.tasks, frequency, orderedIds),
        })),
      sortHabitsByPriorityFlag: false,
      setSortHabitsByPriorityFlag: (value) =>
        set({ sortHabitsByPriorityFlag: value, habitSortMode: value ? "priority" : "default" }),
      willpowerImage: null,
      setWillpowerImage: (value) => set({ willpowerImage: value || null }),
      habitsControlPanelWidth: HABITS_CONTROL_PANEL_DEFAULT_WIDTH,
      setHabitsControlPanelWidth: (value) =>
        set({ habitsControlPanelWidth: clampHabitsControlPanelWidth(value) }),
      willpowerPhysicsHud: false,
      setWillpowerPhysicsHud: (value) => set({ willpowerPhysicsHud: !!value }),
      willpowerPhysics: { ...DEFAULT_WILLPOWER_PHYSICS },
      willpowerGemSpots: {},
      setWillpowerGemSpots: (spots) => set({ willpowerGemSpots: spots }),
      setWillpowerPhysics: (value) =>
        set((state) => ({
          willpowerPhysics: sanitizeWillpowerPhysics({ ...state.willpowerPhysics, ...value }),
        })),
      habitGems: {},
      setHabitGem: (slot, value) =>
        set((state) => {
          const next = { ...state.habitGems }
          if (value) next[slot] = value
          else delete next[slot]
          return { habitGems: next }
        }),
      percentLedTint: DEFAULT_PERCENT_LED_TINT,
      setPercentLedTint: (value) =>
        set((state) => ({
          percentLedTint: writeStoredPercentLedTint(value),
          appearanceRev: nextAppearanceRev(state.appearanceRev),
        })),
      gradeTubeColor: DEFAULT_GRADE_TUBE_COLOR,
      setGradeTubeColor: (value) =>
        set((state) => ({
          gradeTubeColor: writeStoredTubeColor(GRADE_TUBE_COLOR_STORAGE_KEY, value, DEFAULT_GRADE_TUBE_COLOR),
          appearanceRev: nextAppearanceRev(state.appearanceRev),
        })),
      outputGradeTubeColor: DEFAULT_OUTPUT_TUBE_COLOR,
      setOutputGradeTubeColor: (value) =>
        set((state) => ({
          outputGradeTubeColor: writeStoredTubeColor(
            OUTPUT_TUBE_COLOR_STORAGE_KEY,
            value,
            DEFAULT_OUTPUT_TUBE_COLOR,
          ),
          appearanceRev: nextAppearanceRev(state.appearanceRev),
        })),
      appearanceRev: 0,
      contentRev: 0,
      habitDayView: false,
      setHabitDayView: (value) => set({ habitDayView: !!value }),
      percentLoadingBar: true,
      setPercentLoadingBar: (value) => set({ percentLoadingBar: !!value }),
      habitSmallLeds: true,
      setHabitSmallLeds: (value) => set({ habitSmallLeds: !!value }),
      hideCompletedToday: false,
      setHideCompletedToday: (value) => set({ hideCompletedToday: !!value }),
      hideCompletedAndMissed: false,
      setHideCompletedAndMissed: (value) => set({ hideCompletedAndMissed: !!value }),
      showPausedHabits: false,
      setShowPausedHabits: (v) => set({ showPausedHabits: !!v }),
      habitMonthWindow: DEFAULT_HABIT_MONTH_WINDOW,
      setHabitMonthWindow: (mode) => set({ habitMonthWindow: parseHabitMonthWindowMode(mode) }),
      habitBirthday: { ...DEFAULT_HABIT_BIRTHDAY },
      setHabitBirthday: (birthday) => set({ habitBirthday: sanitizeHabitBirthday(birthday) }),
      habitWeekWindow: DEFAULT_HABIT_WEEK_WINDOW,
      setHabitWeekWindow: (mode) => set({ habitWeekWindow: parseHabitWeekWindowMode(mode) }),
      habitWeekView: false,
      setHabitWeekView: (value) => set({ habitWeekView: !!value }),
      habitMonthView: false,
      setHabitMonthView: (value) => set({ habitMonthView: !!value }),
      habitSeasonView: false,
      setHabitSeasonView: (value) => set({ habitSeasonView: !!value }),
      exemptionWand: false,
      setExemptionWand: (value) =>
        set(value ? { exemptionWand: true, missedOpWand: false } : { exemptionWand: false }),
      missedOpWand: false,
      setMissedOpWand: (value) =>
        set(value ? { missedOpWand: true, exemptionWand: false } : { missedOpWand: false }),
      habitExemptions: emptyExemptionBooks(),
      setHabitExemption: (frequency, periodKey, taskId, exempt, source = "wand") => {
        const task = get().tasks.find((row) => row.id === taskId)
        if (!task) return
        set((state) => {
          const books = state.habitExemptions ?? emptyExemptionBooks()
          const habitExemptions = withExemptionOverride(books, frequency, periodKey, task, exempt)
          const field = periodBookField(frequency)
          const cell = state[field][periodKey]?.[taskId]
          const logged = withExemptionChange(
            cell,
            isHabitPeriodExempt(task, periodKey, frequency, books),
            isHabitPeriodExempt(task, periodKey, frequency, habitExemptions),
            source,
          )
          return {
            habitExemptions,
            ...(logged
              ? {
                  [field]: {
                    ...state[field],
                    [periodKey]: { ...(state[field][periodKey] || {}), [taskId]: stampCompletion(logged) },
                  },
                }
              : {}),
            contentRev: nextContentRev(state.contentRev),
          }
        })
        if (frequency === "daily") {
          const date = periodKey.match(/^\d{4}-\d{2}-\d{2}$/)
            ? new Date(Number(periodKey.slice(0, 4)), Number(periodKey.slice(5, 7)) - 1, Number(periodKey.slice(8, 10)))
            : null
          if (date) {
            syncDailyHabitDayPoints(task, date, get().weeklyData)
            syncGradeBonusesFromState(get(), date)
          }
        }
      },

      addTask: (task) =>
        set((state) => {
          const frequency = task.frequency || "daily"
          const points = sanitizeHabitPeriodPoints(state.defaultHabitPoints)
          const rewardValue =
            task.rewardValue !== undefined && task.rewardValue !== null
              ? task.rewardValue
              : points[habitPeriodPointsKey(frequency)]
          return {
            contentRev: nextContentRev(state.contentRev),
            tasks: [
              ...state.tasks,
              ensureTaskGem(
                migrateIncrementalTask({
                  ...task,
                  type: normalizeTaskType(task.type),
                  frequency,
                  rewardValue,
                  createdAt: task.createdAt || new Date().toISOString(),
                }),
              ),
            ],
          }
        }),
      updateTask: (task) => {
        const prev = get().tasks.find((row) => row.id === task.id)
        const linksChanged = JSON.stringify(prev?.logExemptions ?? null) !== JSON.stringify(task.logExemptions ?? null)
        set((state) => ({
          contentRev: nextContentRev(state.contentRev),
          tasks: state.tasks.map((t) =>
            t.id === task.id
              ? ensureTaskGem(
                  migrateIncrementalTask({
                    ...t,
                    ...task,
                    type: normalizeTaskType(task.type ?? t.type),
                    frequency: task.frequency || t.frequency || "daily",
                    createdAt: task.createdAt || t.createdAt,
                  }),
                )
              : t,
          ),
        }))
        if (linksChanged) resyncAllNighterMornings(currentExemptionContext().allNighterMornings)
      },
      applyAutoChecks: (updates) => {
        if (!updates.length) return
        const touched: Date[] = []
        set((state) => {
          let weeklyData = state.weeklyData
          let changed = false
          for (const update of updates) {
            const task = state.tasks.find((row) => row.id === update.taskId)
            if (!task || (task.frequency && task.frequency !== "daily")) continue
            if (normalizeTaskType(task.type) !== TaskType.BOOLEAN) continue
            const date = parseLocalDate(update.dateKey)
            if (!date) continue
            const previous = weeklyData[update.dateKey]?.[update.taskId]
            const next = applyAutoFlag(previous, update.flag, update.met)
            if (!next) continue
            if (!changed) {
              weeklyData = { ...weeklyData }
              changed = true
            }
            const day = { ...(weeklyData[update.dateKey] || {}) }
            day[update.taskId] = stampCompletion(
              withCellHistory(
                task,
                previous,
                completionWithGoalFlag(task, next, { date, weeklyData: state.weeklyData }),
                "auto-link",
              ),
            )
            weeklyData[update.dateKey] = day
            touched.push(date)
          }
          if (!changed) return state
          return { weeklyData, contentRev: nextContentRev(state.contentRev) }
        })
        if (!touched.length) return
        const live = get()
        const seen = new Set<string>()
        for (const date of touched) {
          const key = formatLocalDateKey(date)
          if (seen.has(key)) continue
          seen.add(key)
          for (const task of live.tasks) {
            if (!isDailyHabit(task)) continue
            syncDailyHabitDayPoints(task, date, live.weeklyData)
          }
          syncGradeBonusesFromState(live, date)
        }
      },
      deleteTasks: (taskIds) =>
        set((state) => {
          const gone = new Set(taskIds)
          if (!state.tasks.some((t) => gone.has(t.id))) return state
          let weeklyData = state.weeklyData
          let weeklyHabitData = state.weeklyHabitData
          let monthlyHabitData = state.monthlyHabitData
          let quarterlyHabitData = state.quarterlyHabitData
          let habitExemptions = state.habitExemptions ?? emptyExemptionBooks()
          for (const id of gone) {
            weeklyData = stripCompletionFromData(weeklyData, id)
            weeklyHabitData = stripCompletionFromData(weeklyHabitData, id)
            monthlyHabitData = stripCompletionFromData(monthlyHabitData, id)
            quarterlyHabitData = stripCompletionFromData(quarterlyHabitData, id)
            habitExemptions = stripTaskExemptions(habitExemptions, id)
          }
          const contentRev = nextContentRev(state.contentRev)
          return {
            contentRev,
            // A deliberate wipe: the rehydrate merge must not "heal" these rows back from an older copy.
            purgedRev: contentRev,
            tasks: state.tasks.filter((t) => !gone.has(t.id)),
            weeklyData,
            weeklyHabitData,
            monthlyHabitData,
            quarterlyHabitData,
            habitExemptions,
          }
        }),
      deleteTask: (taskId) =>
        set((state) => ({
          contentRev: nextContentRev(state.contentRev),
          tasks: state.tasks.filter((t) => t.id !== taskId),
          weeklyData: stripCompletionFromData(state.weeklyData, taskId),
          weeklyHabitData: stripCompletionFromData(state.weeklyHabitData, taskId),
          monthlyHabitData: stripCompletionFromData(state.monthlyHabitData, taskId),
          quarterlyHabitData: stripCompletionFromData(state.quarterlyHabitData, taskId),
          habitExemptions: stripTaskExemptions(state.habitExemptions ?? emptyExemptionBooks(), taskId),
        })),
      setTasks: (tasks) =>
        set((state) => ({
          contentRev: nextContentRev(state.contentRev),
          tasks: stampMissingTaskGems(tasks),
        })),
      setCategories: (categories) =>
        set((state) => ({
          contentRev: nextContentRev(state.contentRev),
          categories,
        })),

      updateCompletion: (taskId, date, completion, source, note) => {
        const cellSource = resolveCellSource(completion, source)
        const liveTask = get().tasks.find((t) => t.id === taskId)
        const dateKey = formatLocalDateKey(date)
        const quiet = liveTask ? quietTextPatch(liveTask, get().weeklyData[dateKey]?.[taskId], completion) : false
        if (!quiet) rememberWorld("habit")
        quietHabitWrite = quiet
        let sync:
          | { task: WeeklyTask; previous: TaskCompletion | undefined; final: TaskCompletion; priorData: WeeklyData }
          | undefined
        set((state) => {
          const task = state.tasks.find((t) => t.id === taskId)
          if (!task || (task.frequency && task.frequency !== "daily")) return state

          const weeklyData = { ...state.weeklyData }
          const day = { ...(weeklyData[dateKey] || {}) }
          const previous = day[taskId]
          const reconciled = reconcileManualEntry(task, previous, mergeCompletionPatch(previous, completion))
          const marked = withHandMark(task, completion, reconciled)
          const finalCompletion = completionWithGoalFlag(task, marked, { date, weeklyData: state.weeklyData })
          day[taskId] = stampCompletion(withCellHistory(task, previous, finalCompletion, cellSource, new Date(), note))
          weeklyData[dateKey] = day
          sync = { task, previous, final: day[taskId], priorData: state.weeklyData }
          return { weeklyData, contentRev: nextContentRev(state.contentRev) }
        })
        quietHabitWrite = false
        if (sync && !quiet) {
          syncDailyHabitDayPoints(sync.task, date, get().weeklyData)
          syncGradeBonusesFromState(get(), date)
          syncHabitDoneLog(sync.task, date, sync.previous, sync.final, sync.priorData)
        }
      },

      applyTrackedValue: (taskId, date, tracked) => {
        let sync:
          | {
              task: WeeklyTask
              previous: TaskCompletion | undefined
              final: TaskCompletion
              priorData: WeeklyData
              frequency: "daily" | "weekly" | "monthly" | "quarterly"
              anchor: Date
            }
          | undefined
        set((state) => {
          const task = state.tasks.find((t) => t.id === taskId)
          if (!task) return state

          const frequency = task.frequency || "daily"
          const link = activeTrackingLink(task)
          if (frequency === "weekly") {
            const weekStart = getWeekStartDate(date)
            const weekKey = getWeekString(weekStart)
            const previous = state.weeklyHabitData[weekKey]?.[taskId]
            const next = link
              ? applyTrackedToCompletion(task, link, previous, tracked)
              : clearTrackedFromCompletion(task, previous)
            if (!next) return state
            const weeklyHabitData = { ...state.weeklyHabitData }
            const bucket = { ...(weeklyHabitData[weekKey] || {}) }
            const finalCompletion = completionWithGoalFlag(task, next, {
              date: weekStart,
              weeklyData: state.weeklyHabitData,
            })
            bucket[taskId] = stampCompletion(withCellHistory(task, previous, finalCompletion, "auto-tracking"))
            weeklyHabitData[weekKey] = bucket
            sync = {
              task,
              previous,
              final: finalCompletion,
              priorData: state.weeklyHabitData,
              frequency,
              anchor: weekStart,
            }
            return { weeklyHabitData, contentRev: nextContentRev(state.contentRev) }
          }
          if (frequency === "monthly") {
            const monthDate = new Date(date.getFullYear(), date.getMonth(), 1)
            const monthKey = formatLocalMonthKey(monthDate)
            const previous = state.monthlyHabitData[monthKey]?.[taskId]
            const next = link
              ? applyTrackedToCompletion(task, link, previous, tracked)
              : clearTrackedFromCompletion(task, previous)
            if (!next) return state
            const monthlyHabitData = { ...state.monthlyHabitData }
            const bucket = { ...(monthlyHabitData[monthKey] || {}) }
            const finalCompletion = completionWithGoalFlag(task, next, {
              date: monthDate,
              weeklyData: state.monthlyHabitData,
            })
            bucket[taskId] = stampCompletion(withCellHistory(task, previous, finalCompletion, "auto-tracking"))
            monthlyHabitData[monthKey] = bucket
            sync = {
              task,
              previous,
              final: finalCompletion,
              priorData: state.monthlyHabitData,
              frequency,
              anchor: monthDate,
            }
            return { monthlyHabitData, contentRev: nextContentRev(state.contentRev) }
          }
          if (frequency === "quarterly") {
            const seasonStart = quarterStartDate(date)
            const seasonKey = quarterKey(seasonStart)
            const previous = state.quarterlyHabitData[seasonKey]?.[taskId]
            const next = link
              ? applyTrackedToCompletion(task, link, previous, tracked)
              : clearTrackedFromCompletion(task, previous)
            if (!next) return state
            const quarterlyHabitData = { ...state.quarterlyHabitData }
            const bucket = { ...(quarterlyHabitData[seasonKey] || {}) }
            const finalCompletion = completionWithGoalFlag(task, next, {
              date: seasonStart,
              weeklyData: state.quarterlyHabitData,
            })
            bucket[taskId] = stampCompletion(withCellHistory(task, previous, finalCompletion, "auto-tracking"))
            quarterlyHabitData[seasonKey] = bucket
            sync = {
              task,
              previous,
              final: finalCompletion,
              priorData: state.quarterlyHabitData,
              frequency,
              anchor: seasonStart,
            }
            return { quarterlyHabitData, contentRev: nextContentRev(state.contentRev) }
          }

          const dateKey = formatLocalDateKey(date)
          const previous = state.weeklyData[dateKey]?.[taskId]
          const next = link
            ? applyTrackedToCompletion(task, link, previous, tracked)
            : clearTrackedFromCompletion(task, previous)
          if (!next) return state

          const weeklyData = { ...state.weeklyData }
          const day = { ...(weeklyData[dateKey] || {}) }
          const finalCompletion = completionWithGoalFlag(task, next, { date, weeklyData: state.weeklyData })
          day[taskId] = stampCompletion(withCellHistory(task, previous, finalCompletion, "auto-tracking"))
          weeklyData[dateKey] = day
          sync = { task, previous, final: day[taskId], priorData: state.weeklyData, frequency: "daily", anchor: date }
          return { weeklyData, contentRev: nextContentRev(state.contentRev) }
        })
        if (sync) {
          if (sync.frequency === "daily") {
            syncDailyHabitDayPoints(sync.task, sync.anchor, get().weeklyData)
            syncGradeBonusesFromState(get(), sync.anchor)
          } else {
            awardPointsIfNewlyMet(sync.task, sync.previous, sync.final, sync.anchor, sync.priorData)
            syncGradeBonusesFromState(get(), sync.anchor)
          }
          syncHabitDoneLog(sync.task, sync.anchor, sync.previous, sync.final, sync.priorData)
        }
      },

      updateWeeklyHabitCompletion: (taskId, weekStart, completion, source) => {
        const cellSource = resolveCellSource(completion, source)
        const weekKey = getWeekString(weekStart)
        const liveTask = get().tasks.find((t) => t.id === taskId)
        const quiet = liveTask ? quietTextPatch(liveTask, get().weeklyHabitData[weekKey]?.[taskId], completion) : false
        if (!quiet) rememberWorld("habit")
        quietHabitWrite = quiet
        let sync:
          | { task: WeeklyTask; previous: TaskCompletion | undefined; final: TaskCompletion; priorData: WeeklyData }
          | undefined
        set((state) => {
          const task = state.tasks.find((t) => t.id === taskId)
          if (!task) return state
          const weeklyHabitData = { ...state.weeklyHabitData }
          const bucket = { ...(weeklyHabitData[weekKey] || {}) }
          const previous = bucket[taskId]
          const reconciled = reconcileManualEntry(task, previous, mergeCompletionPatch(previous, completion))
          const marked = withHandMark(task, completion, reconciled)
          const finalCompletion = completionWithGoalFlag(task, marked, { date: weekStart, weeklyData: state.weeklyHabitData })
          bucket[taskId] = stampCompletion(withCellHistory(task, previous, finalCompletion, cellSource))
          weeklyHabitData[weekKey] = bucket
          sync = { task, previous, final: bucket[taskId], priorData: state.weeklyHabitData }
          return { weeklyHabitData, contentRev: nextContentRev(state.contentRev) }
        })
        quietHabitWrite = false
        if (sync && !quiet) {
          awardPointsIfNewlyMet(sync.task, sync.previous, sync.final, weekStart, sync.priorData)
          syncHabitDoneLog(sync.task, weekStart, sync.previous, sync.final, sync.priorData)
          syncGradeBonusesFromState(get(), weekStart)
        }
      },

      updateMonthlyHabitCompletion: (taskId, monthDate, completion, source) => {
        const cellSource = resolveCellSource(completion, source)
        const monthKey = formatLocalMonthKey(monthDate)
        const liveTask = get().tasks.find((t) => t.id === taskId)
        const quiet = liveTask ? quietTextPatch(liveTask, get().monthlyHabitData[monthKey]?.[taskId], completion) : false
        if (!quiet) rememberWorld("habit")
        quietHabitWrite = quiet
        let sync:
          | { task: WeeklyTask; previous: TaskCompletion | undefined; final: TaskCompletion; priorData: WeeklyData }
          | undefined
        set((state) => {
          const task = state.tasks.find((t) => t.id === taskId)
          if (!task) return state
          const monthlyHabitData = { ...state.monthlyHabitData }
          const bucket = { ...(monthlyHabitData[monthKey] || {}) }
          const previous = bucket[taskId]
          const reconciled = reconcileManualEntry(task, previous, mergeCompletionPatch(previous, completion))
          const marked = withHandMark(task, completion, reconciled)
          const finalCompletion = completionWithGoalFlag(task, marked, { date: monthDate, weeklyData: state.monthlyHabitData })
          bucket[taskId] = stampCompletion(withCellHistory(task, previous, finalCompletion, cellSource))
          monthlyHabitData[monthKey] = bucket
          sync = { task, previous, final: bucket[taskId], priorData: state.monthlyHabitData }
          return { monthlyHabitData, contentRev: nextContentRev(state.contentRev) }
        })
        quietHabitWrite = false
        if (sync && !quiet) {
          awardPointsIfNewlyMet(sync.task, sync.previous, sync.final, monthDate, sync.priorData)
          syncHabitDoneLog(sync.task, monthDate, sync.previous, sync.final, sync.priorData)
        }
      },

      updateQuarterlyHabitCompletion: (taskId, quarterStart, completion, source) => {
        const cellSource = resolveCellSource(completion, source)
        const seasonKey = quarterKey(quarterStartDate(quarterStart))
        const liveTask = get().tasks.find((t) => t.id === taskId)
        const quiet = liveTask
          ? quietTextPatch(liveTask, get().quarterlyHabitData[seasonKey]?.[taskId], completion)
          : false
        if (!quiet) rememberWorld("habit")
        quietHabitWrite = quiet
        let sync:
          | { task: WeeklyTask; previous: TaskCompletion | undefined; final: TaskCompletion; priorData: WeeklyData }
          | undefined
        set((state) => {
          const task = state.tasks.find((t) => t.id === taskId)
          if (!task) return state
          const quarterlyHabitData = { ...state.quarterlyHabitData }
          const bucket = { ...(quarterlyHabitData[seasonKey] || {}) }
          const previous = bucket[taskId]
          const reconciled = reconcileManualEntry(task, previous, mergeCompletionPatch(previous, completion))
          const marked = withHandMark(task, completion, reconciled)
          const finalCompletion = completionWithGoalFlag(task, marked, {
            date: quarterStartDate(quarterStart),
            weeklyData: state.quarterlyHabitData,
          })
          bucket[taskId] = stampCompletion(withCellHistory(task, previous, finalCompletion, cellSource))
          quarterlyHabitData[seasonKey] = bucket
          sync = { task, previous, final: bucket[taskId], priorData: state.quarterlyHabitData }
          return { quarterlyHabitData, contentRev: nextContentRev(state.contentRev) }
        })
        quietHabitWrite = false
        if (sync && !quiet) {
          awardPointsIfNewlyMet(sync.task, sync.previous, sync.final, quarterStartDate(quarterStart), sync.priorData)
          syncHabitDoneLog(sync.task, quarterStartDate(quarterStart), sync.previous, sync.final, sync.priorData)
        }
      },

      setWeeklyData: (weeklyData) =>
        set((state) => ({ weeklyData, contentRev: nextContentRev(state.contentRev) })),
      importData: (data) => {
        const migrated = migrateIncrementalHabits(migrateTaskTypes(data.tasks), data.weeklyData)
        set((state) => ({
          contentRev: nextContentRev(state.contentRev),
          tasks: stampMissingTaskGems(migrated.tasks),
          weeklyData: migrated.weeklyData,
          weeklyHabitData: data.weeklyHabitData ?? {},
          monthlyHabitData: data.monthlyHabitData ?? {},
          quarterlyHabitData: data.quarterlyHabitData ?? {},
          categories: data.categories ?? getDefaultHabitCategories(),
        }))
      },
      resetData: () =>
        set((state) => ({
          tasks: [],
          weeklyData: {},
          weeklyHabitData: {},
          monthlyHabitData: {},
          quarterlyHabitData: {},
          categories: [],
          gradeTolerance: state.gradeTolerance,
          outputGradeTolerance: state.outputGradeTolerance,
          accomplishmentThreshold: state.accomplishmentThreshold,
          accomplishmentBonus: state.accomplishmentBonus,
          dayGradeLiftBonus: state.dayGradeLiftBonus,
          weeklyGradeLiftBonus: state.weeklyGradeLiftBonus,
          weeklyAverageBeatBonus: state.weeklyAverageBeatBonus,
          monthlyAverageBeatBonus: state.monthlyAverageBeatBonus,
          defaultHabitPoints: state.defaultHabitPoints,
          gradeUsePriority: state.gradeUsePriority,
          outputUsePriority: state.outputUsePriority,
          goodDaysUsePriority: state.goodDaysUsePriority,
          habitViewMode: state.habitViewMode,
          habitSortMode: state.habitSortMode,
          habitSortDirection: state.habitSortDirection,
          highlightHabitPriorities: state.highlightHabitPriorities,
          showStreakMarks: state.showStreakMarks,
          groupHabitsByKind: state.groupHabitsByKind,
          morningRitualPointMultiplier: state.morningRitualPointMultiplier,
          sortHabitsByPriorityFlag: state.sortHabitsByPriorityFlag,
          willpowerImage: state.willpowerImage,
          habitsControlPanelWidth: state.habitsControlPanelWidth,
          willpowerPhysicsHud: state.willpowerPhysicsHud,
          willpowerPhysics: state.willpowerPhysics,
          willpowerGemSpots: state.willpowerGemSpots ?? {},
          habitGems: state.habitGems,
          percentLedTint: state.percentLedTint,
          gradeTubeColor: state.gradeTubeColor,
          outputGradeTubeColor: state.outputGradeTubeColor,
          appearanceRev: state.appearanceRev,
          contentRev: 0,
          habitDayView: state.habitDayView,
          percentLoadingBar: state.percentLoadingBar,
          habitSmallLeds: state.habitSmallLeds,
          hideCompletedToday: state.hideCompletedToday,
          hideCompletedAndMissed: state.hideCompletedAndMissed,
          showPausedHabits: state.showPausedHabits,
          exemptionWand: state.exemptionWand,
          missedOpWand: state.missedOpWand,
          habitExemptions: emptyExemptionBooks(),
        })),
    }),
    {
      name: persistKey("habits-store"),
      version: HABITS_STORE_PERSIST_VERSION,
      storage: createCogsJSONStorage(),
      migrate: migrateHabitsState,
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<HabitsState>
        const liveRev = typeof current.appearanceRev === "number" ? current.appearanceRev : 0
        const persistedRev = typeof p.appearanceRev === "number" ? p.appearanceRev : 0
        const keepLive = liveRev > persistedRev
        const liveContentRev = typeof current.contentRev === "number" ? current.contentRev : 0
        const persistedContentRev = typeof p.contentRev === "number" ? p.contentRev : 0
        const keepLiveContent = liveContentRev > persistedContentRev
        const diskTasks = Array.isArray(p.tasks) ? (p.tasks as WeeklyTask[]) : null
        // Habits deleted on purpose after the disk copy was written: an empty or short list is not a hollow seed.
        const purgedSinceDisk = typeof current.purgedRev === "number" && current.purgedRev > persistedContentRev
        const healSeedTasks =
          keepLiveContent &&
          !purgedSinceDisk &&
          diskTasks != null &&
          ((looksLikeSeedHabits(current.tasks) && !looksLikeSeedHabits(diskTasks)) ||
            rowsMissingMass(diskTasks, current.tasks))
        const sessionLed = readSessionPercentLedTint()
        const ledPin = readStoredPercentLedTint()
        const gradePin = readStoredTubeColor(GRADE_TUBE_COLOR_STORAGE_KEY)
        const outputPin = readStoredTubeColor(OUTPUT_TUBE_COLOR_STORAGE_KEY)
        const pick = (
          live: string,
          disk: string | undefined,
          pin: string | null,
        ) => {
          if (keepLive) return live
          if (persistedRev > 0) return disk ?? live
          return pin ?? disk ?? live
        }
        return {
          ...current,
          ...p,
          ...(keepLiveContent
            ? {
                // Real renames stay; a hollow seed with a bumped stamp must not
                // replace the vault grades/completions read.
                tasks: healSeedTasks ? diskTasks : current.tasks,
                categories:
                  healSeedTasks && Array.isArray(p.categories) ? (p.categories as Category[]) : current.categories,
                weeklyData: mergeCompletionData(current.weeklyData, p.weeklyData),
                weeklyHabitData: mergeCompletionData(current.weeklyHabitData, p.weeklyHabitData),
                monthlyHabitData: mergeCompletionData(current.monthlyHabitData, p.monthlyHabitData),
                quarterlyHabitData: mergeCompletionData(current.quarterlyHabitData, p.quarterlyHabitData),
                habitExemptions: exemptionBooksEmpty(current.habitExemptions)
                  ? sanitizeExemptionBooks(p.habitExemptions)
                  : current.habitExemptions,
              }
            : {}),
          contentRev: Math.max(liveContentRev, persistedContentRev),
          appearanceRev: Math.max(liveRev, persistedRev),
          percentLedTint: sanitizePercentLedTint(sessionLed ?? pick(current.percentLedTint, p.percentLedTint, ledPin)),
          gradeTubeColor: pick(current.gradeTubeColor, p.gradeTubeColor, gradePin),
          outputGradeTubeColor: pick(current.outputGradeTubeColor, p.outputGradeTubeColor, outputPin),
        }
      },
      onRehydrateStorage: () => (state) => {
        if (!state) return
        try {
          const sessionLed = readSessionPercentLedTint()
          const rev = typeof state.appearanceRev === "number" ? state.appearanceRev : 0
          if (sessionLed) {
            if (state.percentLedTint !== sessionLed) {
              queueMicrotask(() => useHabitsStore.setState({ percentLedTint: sessionLed }))
            }
            writeStoredPercentLedTint(sessionLed, { session: false })
          } else if (rev > 0 || state.percentLedTint !== DEFAULT_PERCENT_LED_TINT) {
            writeStoredPercentLedTint(state.percentLedTint, { session: false })
          }
          if (rev > 0 || state.gradeTubeColor !== DEFAULT_GRADE_TUBE_COLOR) {
            writeStoredTubeColor(GRADE_TUBE_COLOR_STORAGE_KEY, state.gradeTubeColor, DEFAULT_GRADE_TUBE_COLOR)
          }
          if (rev > 0 || state.outputGradeTubeColor !== DEFAULT_OUTPUT_TUBE_COLOR) {
            writeStoredTubeColor(OUTPUT_TUBE_COLOR_STORAGE_KEY, state.outputGradeTubeColor, DEFAULT_OUTPUT_TUBE_COLOR)
          }
          if (state.tasks?.length) {
            queueMicrotask(() => {
              useHabitsStore.setState((live) => {
                const next = stampMissingTaskGems(live.tasks)
                // Gems are not titles/details/completions — do not bump contentRev
                // or a late hub merge will treat this hollow-looking stamp as newer
                // and can blank Week grade / Perfect output.
                if (next === live.tasks) return live
                return { tasks: next }
              })
            })
          }
          const syncAwards = () => {
            const live = useHabitsStore.getState()
            if (!live.tasks?.length) return
            syncGradeBonusesFromState(live, new Date())
            // The phone never writes points back (not a patch store), and the
            // Mac already walked the history. On the phone that walk froze
            // the screen after every load, since Safari has no idle callback.
            if (isPhoneWebStorage()) return
            scheduleIdle(() => syncGradeBonusesFromState(useHabitsStore.getState()))
          }
          if (usePointsStore.persist.hasHydrated()) queueMicrotask(syncAwards)
          else {
            const unsub = usePointsStore.persist.onFinishHydration(() => {
              unsub()
              queueMicrotask(syncAwards)
            })
          }
        } catch {
          // Keep rehydrated rows even if gem stamp / pin sync fails.
        }
      },
    },
  ),
)

bindHabitPointsRules({
  get: () => useHabitsStore.getState(),
  setAccomplishmentThreshold: (value) => useHabitsStore.getState().setAccomplishmentThreshold(value),
  setAccomplishmentBonus: (value) => useHabitsStore.getState().setAccomplishmentBonus(value),
  setDayGradeLiftBonus: (value) => useHabitsStore.getState().setDayGradeLiftBonus(value),
  setWeeklyGradeLiftBonus: (value) => useHabitsStore.getState().setWeeklyGradeLiftBonus(value),
  setWeeklyAverageBeatBonus: (value) => useHabitsStore.getState().setWeeklyAverageBeatBonus(value),
  setMonthlyAverageBeatBonus: (value) => useHabitsStore.getState().setMonthlyAverageBeatBonus(value),
  setMorningRitualPointMultiplier: (value) => useHabitsStore.getState().setMorningRitualPointMultiplier(value),
  setDefaultHabitPoints: (period, value) => useHabitsStore.getState().setDefaultHabitPoints(period, value),
})

registerPersistRehydrator(persistKey("habits-store"), () => useHabitsStore.persist.rehydrate())

onAllNighterLogged((morning) => {
  resyncAllNighterMornings([morning])
})

// One-time migration of legacy localStorage data into the store.
if (typeof window !== "undefined") {
  try {
    const alreadyMigrated = readAliasedLocal(persistKey("habits-migrated"))
    const hasStore = readAliasedLocal(persistKey("habits-store"))
    if (!alreadyMigrated && !hasStore) {
      const lt = localStorage.getItem("weekly-habits-tasks")
      const lw = localStorage.getItem("weekly-habits-weeklyData")
      const lc = localStorage.getItem("weekly-habits-categories")
      if (lt || lw || lc) {
        useHabitsStore.getState().importData({
          tasks: lt && lt !== "[]" ? JSON.parse(lt) : getDefaultHabits(),
          weeklyData: lw && lw !== "{}" ? JSON.parse(lw) : {},
          categories: lc && lc !== "[]" ? JSON.parse(lc) : getDefaultHabitCategories(),
        })
      }
    }
    writeAliasedLocal(persistKey("habits-migrated"), "1")
  } catch {
    // ignore migration errors; defaults remain in place
  }
}
