/**
 * Shared test helpers for component tests.
 */
import { render, type RenderOptions } from "@testing-library/react"
import type { ReactElement } from "react"
import { beforeEach } from "vitest"
import { useEventStore } from "@/lib/event-store"
import { usePlannedActionStore } from "@/lib/planned-action-store"
import { useGoalsStore } from "@/lib/goals-store"
import { useHabitsStore } from "@/lib/habits-store"
import { usePointsStore } from "@/lib/points-store"
import { useReviewsStore } from "@/lib/reviews-store"
import { useTaskStore } from "@/lib/task-store"
import { DEFAULT_CORNER_DRIFT, DEFAULT_THEME, DEFAULT_WARMTH_DRIFT, useThemeStore } from "@/lib/theme-store"
import { DEFAULT_PCB_MODE } from "@/lib/pcb-backdrop"
import { defaultScopes, defaultTags, useTimeTrackingStore } from "@/lib/time-tracking-store"
import { useSleepStore } from "@/lib/sleep-store"
import { useHealthImportStore } from "@/lib/phone-sync/health-store"
import { useCycleMarksStore } from "@/lib/cycle-marks"
import { useSunTimesStore } from "@/lib/sun-times-store"
import { useUserSettingsStore } from "@/lib/user-settings-store"
import { DEFAULT_GOAL_FOCUS_MULTIPLIER } from "@/lib/goal-focus"
import { DEFAULT_RITUAL_COMPLETION_BONUS, DEFAULT_RITUAL_SECTION_POINTS } from "@/lib/ritual-points"
import { useIngestStore } from "@/lib/ingest/ingest-store"
import { useTelegramFeedStore } from "@/lib/ingest/telegram-feed-store"
import { useBabyAnimalsStore } from "@/lib/baby-animals-store"
import { useWorkSessionStore } from "@/lib/work-session-store"
import { usePenColorSessionStore } from "@/lib/pen-color-session-store"
import { useUnfinishedObjectivesStore } from "@/lib/unfinished-objectives-store"
import { useSessionDebriefStore } from "@/lib/session-debrief-store"
import { useMetricsStore } from "@/lib/metrics-store"
import { useRegretStore } from "@/lib/regret-store"
import { useSessionPlanStore } from "@/lib/session-plan-store"
import { useHomeWidgetsStore } from "@/lib/home-widgets-store"
import {
  DEFAULT_HOME_DAYS_UNTIL_ITEM,
  useHomeDaysUntilStore,
} from "@/lib/home-days-until-store"
import { DEFAULT_SKY_MOTION, useSkyMotionStore } from "@/lib/sky-motion-store"
import { useHomeWeatherStore } from "@/lib/home-weather-store"
import { useUiNamesStore } from "@/lib/ui-names-store"
import { useLogKeywordsStore } from "@/lib/log-keywords-store"
import { useCountStatusesStore } from "@/lib/count-statuses"
import { useDayPhotosStore } from "@/lib/day-photos-store"
import { useWardrobeStore } from "@/lib/wardrobe"
import { resetPersistStatus } from "@/lib/persist-storage"
import { resetDayNotesPersist } from "@/lib/day-notes-persist"
import { resetActionHistory } from "@/lib/action-history"
import { resetInboxLogTransferQueue } from "@/lib/inbox-transfer-queue"
import { clearAllAttachments } from "@/lib/attachments"
import {
  DEFAULT_ACCOMPLISHMENT_BONUS,
  DEFAULT_ACCOMPLISHMENT_THRESHOLD,
} from "@/lib/habit-accomplishment"
import {
  DEFAULT_DAY_GRADE_LIFT_BONUS,
  DEFAULT_MONTHLY_AVERAGE_BEAT_BONUS,
  DEFAULT_WEEKLY_AVERAGE_BEAT_BONUS,
  DEFAULT_WEEKLY_GRADE_LIFT_BONUS,
} from "@/lib/habit-points"
import { useDashboardStore } from "@/lib/widgets/dashboard-store"
import { useDashboardEditMode } from "@/components/Home/widgets/edit-mode"
import { DEFAULT_GRADE_TOLERANCE } from "@/lib/calculations"
import { DEFAULT_PERCENT_LED_TINT } from "@/lib/habit-led"
import { DEFAULT_GRADE_TUBE_COLOR, DEFAULT_OUTPUT_TUBE_COLOR } from "@/lib/habit-tube"
import { DEFAULT_WILLPOWER_PHYSICS } from "@/lib/willpower-physics"

export function resetLocalStorage() {
  localStorage.clear()
  resetPersistStatus()
}

export function resetAllStores() {
  resetLocalStorage()
  resetDayNotesPersist()
  resetActionHistory()
  resetInboxLogTransferQueue()
  void clearAllAttachments()
  useHabitsStore.getState().resetData()
  useHabitsStore.setState({
    gradeTolerance: DEFAULT_GRADE_TOLERANCE,
    outputGradeTolerance: DEFAULT_GRADE_TOLERANCE,
    accomplishmentThreshold: DEFAULT_ACCOMPLISHMENT_THRESHOLD,
    accomplishmentBonus: DEFAULT_ACCOMPLISHMENT_BONUS,
    dayGradeLiftBonus: DEFAULT_DAY_GRADE_LIFT_BONUS,
    weeklyGradeLiftBonus: DEFAULT_WEEKLY_GRADE_LIFT_BONUS,
    weeklyAverageBeatBonus: DEFAULT_WEEKLY_AVERAGE_BEAT_BONUS,
    monthlyAverageBeatBonus: DEFAULT_MONTHLY_AVERAGE_BEAT_BONUS,
    willpowerImage: null,
    habitGems: {},
    percentLedTint: DEFAULT_PERCENT_LED_TINT,
    gradeTubeColor: DEFAULT_GRADE_TUBE_COLOR,
    outputGradeTubeColor: DEFAULT_OUTPUT_TUBE_COLOR,
    appearanceRev: 0,
    contentRev: 0,
    habitDayView: false,
    percentLoadingBar: true,
    habitSmallLeds: true,
    hideCompletedToday: false,
    hideCompletedAndMissed: false,
    exemptionWand: false,
    missedOpWand: false,
    habitExemptions: { daily: {}, weekly: {}, monthly: {}, quarterly: {} },
    habitViewMode: "grid",
    habitSortMode: "default",
    habitMonthWindow: "yearToDate",
    habitBirthday: { month: 5, day: 5 },
    habitWeekWindow: "sevenWeeks",
    habitWeekView: false,
    habitMonthView: false,
    habitSeasonView: false,
    sortHabitsByPriorityFlag: false,
    willpowerPhysicsHud: false,
    willpowerPhysics: DEFAULT_WILLPOWER_PHYSICS,
  })
  useTaskStore.getState().clearAllData()
  useEventStore.getState().setEvents([])
  usePlannedActionStore.getState().setActions([])
  usePointsStore.setState({ pointsHistory: [] })
  useRegretStore.setState({ regretHistory: [] })
  useSessionPlanStore.setState({ open: [], focusId: null, history: [], kept: [], templates: [] })
  useMetricsStore.setState({ datapoints: [] })
  useGoalsStore.setState({ goals: [] })
  useReviewsStore.setState({ reviews: [] })
  useThemeStore.setState({
    colors: DEFAULT_THEME,
    ...DEFAULT_WARMTH_DRIFT,
    ...DEFAULT_CORNER_DRIFT,
    pcbMode: DEFAULT_PCB_MODE,
    appearanceRev: 0,
  })
  useUserSettingsStore.getState().resetHomeLocation()
  useUserSettingsStore.setState({
    pointsRules: {},
    ritualSectionPoints: DEFAULT_RITUAL_SECTION_POINTS,
    ritualCompletionBonus: DEFAULT_RITUAL_COMPLETION_BONUS,
    goalFocusMultiplier: DEFAULT_GOAL_FOCUS_MULTIPLIER,
  })
  useTimeTrackingStore.setState({
    entries: [],
    removedEntryIds: [],
    dayNotes: {},
    untrackedNotes: {},
    hiddenPenIds: {},
    infiniteScroll: false,
    confirmedEventIds: [],
    enableCycleTracking: false,
    cycleDetailsOpen: false,
    gridSpan: "day",
    // Pens, variants, tags and links are state too: a test that adds "Hugh's
    // House" must not leave it behind for the next one.
    scopes: defaultScopes(),
    tags: defaultTags(),
    activeScopeId: "activity",
    selectedPenId: null,
    selectedVariantIds: [],
    penSort: "recent",
  })
  useSleepStore.setState({ nights: {} })
  useHealthImportStore.setState({ days: {}, nights: {} })
  useCycleMarksStore.setState({ marks: {} })
  useSunTimesStore.getState().resetSunTimes()
  useWorkSessionStore.setState({ session: null })
  usePenColorSessionStore.setState({ session: null })
  useUnfinishedObjectivesStore.setState({ rows: [] })
  useSessionDebriefStore.setState({ pending: null, handoffs: [], reviews: [] })
  useTelegramFeedStore.setState({ rows: [] })
  useIngestStore.setState({
    enabled: true,
    allowGroups: false,
    pairing: null,
    allowedChats: [],
    revokedChatIds: [],
    allowlistRev: 0,
    pendingByChat: {},
    events: [],
    lastPollAt: null,
    lastPollError: null,
    lastPollSource: null,
    shortcuts: {},
    phoneHubUrl: "",
    livePins: {},
  })
  useBabyAnimalsStore.getState().resetGallery()
  useHomeWidgetsStore.getState().resetWidgets()
  useHomeDaysUntilStore.setState({ items: [{ ...DEFAULT_HOME_DAYS_UNTIL_ITEM }] })
  // Existing tests read the Milled look; Dash tests switch style themselves.
  useDashboardStore.getState().resetDashboard("milled")
  useDashboardEditMode.setState({ editing: false })
  useSkyMotionStore.setState({ ...DEFAULT_SKY_MOTION })
  useHomeWeatherStore.getState().resetPlace()
  useUiNamesStore.setState({ mode: "off" })
  useLogKeywordsStore.setState({ keywords: [] })
  useCountStatusesStore.setState({
    counts: [{ id: "count-shower", name: "Shower", keyword: "shower", ticks: [] }],
    builtins: { shower: "on", showerBackfill: "done" },
  })
  useWardrobeStore.setState({ pieces: [], outfits: [] })
  useDayPhotosStore.setState({ byDay: {} })
}

export function renderWithProviders(ui: ReactElement, options?: RenderOptions) {
  return render(ui, options)
}

/** Call in describe blocks that touch persisted Zustand stores. */
export function useCleanLocalStorage() {
  beforeEach(() => {
    resetLocalStorage()
  })
}

/** Call in describe blocks that touch Zustand stores. */
export function useCleanStores() {
  beforeEach(() => {
    resetAllStores()
  })
}

/** The made-up home a sun test reads. Same pin the sun fixtures use (`lat`/`lng` in the tests). */
export const TEST_HOME = { name: "Test City", lat: 32.7157, lng: -117.1611 } as const

/**
 * Sun lines need a home city (Settings → You): the app ships with none. A test that
 * draws sunrise or sunset sets this made-up one first.
 */
export function setTestHomePlace() {
  useUserSettingsStore.getState().setHomeCity(TEST_HOME.name)
  useSunTimesStore.getState().rememberPlaceIfAbsent(TEST_HOME.name, { ...TEST_HOME })
}
