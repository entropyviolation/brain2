import type { HabitsState } from "@/lib/habits-store-parts/state"
import { getDefaultHabits } from "@/lib/habits-store-parts/defaults"
import { migrateHabitSortMode } from "@/lib/habit-sort"
import { clampMorningRitualPointMultiplier, DEFAULT_MORNING_RITUAL_POINT_MULTIPLIER } from "@/lib/habit-priority"
import { DEFAULT_HABIT_BIRTHDAY, parseHabitMonthWindowMode, sanitizeHabitBirthday } from "@/lib/habit-month-window"
import { parseHabitWeekWindowMode } from "@/lib/habit-week-window"
import { HABITS_CONTROL_PANEL_DEFAULT_WIDTH } from "@/lib/habits-control-panel"
import { DEFAULT_WILLPOWER_PHYSICS, sanitizeWillpowerPhysics } from "@/lib/willpower-physics"
import { type WeeklyTask, type WeeklyData } from "@/lib/types"
import { normalizeTaskType } from "@/lib/habit-utils"
import { deriveCompletionSources } from "@/lib/habit-completion-source"
import { migrateIncrementalHabits } from "@/lib/incremental-habits"
import { clampGradeTolerance, DEFAULT_GRADE_TOLERANCE } from "@/lib/calculations"
import { DEFAULT_DAY_GRADE_LIFT_BONUS, DEFAULT_WEEKLY_GRADE_LIFT_BONUS, DEFAULT_MONTHLY_AVERAGE_BEAT_BONUS, DEFAULT_WEEKLY_AVERAGE_BEAT_BONUS, sanitizeHabitPeriodPoints } from "@/lib/habit-points"
import { clampAccomplishmentBonus, clampAccomplishmentThreshold, DEFAULT_ACCOMPLISHMENT_BONUS, DEFAULT_ACCOMPLISHMENT_THRESHOLD } from "@/lib/habit-accomplishment"
import { sanitizeHabitGems, stampMissingTaskGems } from "@/lib/habit-gems"
import { sanitizeExemptionBooks } from "@/lib/habit-exemption"
import { DEFAULT_PERCENT_LED_TINT, sanitizePercentLedTint, readStoredPercentLedTint } from "@/lib/habit-led"
import { DEFAULT_GRADE_TUBE_COLOR, DEFAULT_OUTPUT_TUBE_COLOR, GRADE_TUBE_COLOR_STORAGE_KEY, OUTPUT_TUBE_COLOR_STORAGE_KEY, sanitizeTubeColor, readStoredTubeColor } from "@/lib/habit-tube"

export function migrateTaskTypes(tasks: WeeklyTask[]): WeeklyTask[] {
  return tasks.map((t) => ({
    ...t,
    type: normalizeTaskType(t.type),
    frequency: t.frequency || "daily",
  }))
}


export function migratePersistedHabits(state: HabitsState): HabitsState {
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


export function unwrapPersistedHabits(persisted: unknown): Record<string, unknown> {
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


export function asWeeklyData(value: unknown): WeeklyData {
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
