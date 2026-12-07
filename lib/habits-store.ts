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

// The parts live in `lib/habits-store-parts/`. These re-exports keep this file the one public door.
export { HABITS_STORE_PERSIST_VERSION, migrateHabitsState, ensurePeriodLinkHabits } from "@/lib/habits-store-parts/migrate"
export { getDefaultHabits, getDefaultHabitCategories } from "@/lib/habits-store-parts/defaults"
export type { HabitsState } from "@/lib/habits-store-parts/state"

import { migrateTaskTypes, HABITS_STORE_PERSIST_VERSION, asWeeklyData, migrateHabitsState } from "@/lib/habits-store-parts/migrate"

import type { HabitsState } from "@/lib/habits-store-parts/state"

import { getDefaultHabits, getDefaultHabitCategories } from "@/lib/habits-store-parts/defaults"

import { rowsMissingMass } from "@/lib/vault-guard.js"
import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage, registerPersistRehydrator } from "@/lib/persist-storage"
import { isPhoneWebStorage } from "@/lib/phone-device"
import { persistKey, readAliasedLocal, writeAliasedLocal } from "@/lib/storage-keys"
import { applyHabitOrder } from "@/lib/habit-order"
import { clampMorningRitualPointMultiplier, DEFAULT_MORNING_RITUAL_POINT_MULTIPLIER } from "@/lib/habit-priority"
import { DEFAULT_HABIT_BIRTHDAY, DEFAULT_HABIT_MONTH_WINDOW, parseHabitMonthWindowMode, sanitizeHabitBirthday } from "@/lib/habit-month-window"
import { DEFAULT_HABIT_WEEK_WINDOW, parseHabitWeekWindowMode } from "@/lib/habit-week-window"
import { clampHabitsControlPanelWidth, HABITS_CONTROL_PANEL_DEFAULT_WIDTH } from "@/lib/habits-control-panel"
import { DEFAULT_WILLPOWER_PHYSICS, sanitizeWillpowerPhysics } from "@/lib/willpower-physics"
import { rememberWorld } from "@/lib/action-history"
import { type WeeklyTask, TaskType, type TaskCompletion, type WeeklyData, type Category, type HabitFrequency } from "@/lib/types"
import { resolveCellSource, withCellHistory, withExemptionChange } from "@/lib/habit-cell-history"
import { addCalendarDays, formatLocalDateKey, formatLocalMonthKey, getWeekString, getWeekStartDate, getWeekDates, parseLocalDate } from "@/lib/date-utils"
import { quarterKey, quarterStartDate } from "@/lib/seasons"
import { usePointsStore } from "@/lib/points-store"
import { isHabitGoalMet, completionWithGoalFlag, normalizeTaskType, isGoalType } from "@/lib/habit-utils"
import { patchIsHandEdit, textEditNeedsHeavySync } from "@/lib/habit-completion-trust"
import { activeTrackingLink, applyTrackedToCompletion, clearTrackedFromCompletion, reconcileManualEntry } from "@/lib/habit-tracking"
import { migrateIncrementalHabits, migrateIncrementalTask } from "@/lib/incremental-habits"
import { syncHabitDoneLog } from "@/lib/habit-done-log"
import { calculateWeekToDateGrade, calculateWeekToDateOutputGrade, clampGradeTolerance, DEFAULT_GRADE_TOLERANCE, weekToDateDays } from "@/lib/calculations"
import { dailyHabitDayPoints, dayGradeLiftTaskId, DEFAULT_DAY_GRADE_LIFT_BONUS, DEFAULT_WEEKLY_GRADE_LIFT_BONUS, gradeBonusDescription, gradeBonusPoints, gradeBonusTaskId, gradesBeatPrior, habitCompletionReason, habitDayPointTaskId, isDailyHabit, monthlyAverageBeatTaskId, rawDayBeatsAverage, rawDayBeatsPrior, rawDayBonusDescription, rawDayBonusPoints, rawDayBonusTaskId, weeklyAverageBeatTaskId, weeklyGradeLiftTaskId, DEFAULT_MONTHLY_AVERAGE_BEAT_BONUS, DEFAULT_WEEKLY_AVERAGE_BEAT_BONUS, habitPeriodPointsKey, sanitizeHabitPeriodPoints } from "@/lib/habit-points"
import { bindHabitPointsRules } from "@/lib/points-rules-live"
import { clampAccomplishmentBonus, clampAccomplishmentThreshold, DEFAULT_ACCOMPLISHMENT_BONUS, DEFAULT_ACCOMPLISHMENT_THRESHOLD, GOOD_DAYS_LOOKBACK, PRIOR_WEEK_DAYS, priorCalendarDays, priorRawAverage, rawDayCompletionPercent } from "@/lib/habit-accomplishment"
import { blendPriorityScore, prioritizedHabits } from "@/lib/habit-priority"
import { ensureTaskGem, stampMissingTaskGems } from "@/lib/habit-gems"
import { nextAppearanceRev, nextContentRev } from "@/lib/appearance-rev"
import { emptyExemptionBooks, exemptionBooksEmpty, currentExemptionContext, isHabitPeriodExempt, onAllNighterLogged, sanitizeExemptionBooks, stripTaskExemptions, withExemptionOverride } from "@/lib/habit-exemption"
import { applyAutoFlag } from "@/lib/habit-connections"
import { DEFAULT_PERCENT_LED_TINT, sanitizePercentLedTint, readSessionPercentLedTint, readStoredPercentLedTint, writeStoredPercentLedTint } from "@/lib/habit-led"
import { DEFAULT_GRADE_TUBE_COLOR, DEFAULT_OUTPUT_TUBE_COLOR, GRADE_TUBE_COLOR_STORAGE_KEY, OUTPUT_TUBE_COLOR_STORAGE_KEY, readStoredTubeColor, writeStoredTubeColor } from "@/lib/habit-tube"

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
