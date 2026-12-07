import { type HabitSortMode } from "@/lib/habit-sort"
import { type HabitBirthday, type HabitMonthWindowMode } from "@/lib/habit-month-window"
import { type HabitWeekWindowMode } from "@/lib/habit-week-window"
import { type WillpowerPhysicsParams } from "@/lib/willpower-physics"
import { type WeeklyTask, type TaskCompletion, type WeeklyData, type Category, type HabitCellChangeSource, type HabitFrequency } from "@/lib/types"
import { type HabitPeriodPointDefaults } from "@/lib/habit-points"
import { type HabitGemMap, type HabitGemSlot } from "@/lib/habit-gems"
import { type ExemptionBooks } from "@/lib/habit-exemption"

export interface HabitsState {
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
