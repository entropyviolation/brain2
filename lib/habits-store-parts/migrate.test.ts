/**
 * lib/habits-store-parts/migrate.test.ts — habits persist migration helpers (node)
 *
 * `lib/habits-store.migrate.test.ts` covers settings defaults through the store.
 * This file covers the task-level steps: legacy types, the v<3 path, the
 * v20–22 period-link seeds, v25 completion sources, and malformed blobs.
 */
import { describe, expect, it } from "vitest"
import { TaskType, type WeeklyTask } from "@/lib/types"
import {
  asWeeklyData,
  ensurePeriodLinkHabits,
  HABITS_STORE_PERSIST_VERSION,
  migrateHabitsState,
  migratePersistedHabits,
  migrateTaskTypes,
  unwrapPersistedHabits,
} from "./migrate"
import type { HabitsState } from "./state"

const habit = (id: string, over: Partial<WeeklyTask> = {}): WeeklyTask =>
  ({ id, name: id, type: TaskType.BOOLEAN, rewardValue: 1, ...over }) as WeeklyTask
const PERIOD_SEEDS = ["task-w-coverage", "task-w-daily-floor", "task-m-coverage", "task-d-coverage", "task-q-coverage"]

describe("migrateTaskTypes", () => {
  it("legacy TIME and COUNT become GOAL; frequency defaults to daily", () => {
    const out = migrateTaskTypes([
      habit("a", { type: TaskType.TIME }),
      habit("b", { type: TaskType.COUNT, frequency: "weekly" }),
      habit("c", { type: TaskType.TEXT }),
    ])
    expect(out.map((t) => [t.type, t.frequency])).toEqual([
      [TaskType.GOAL, "daily"],
      [TaskType.GOAL, "weekly"],
      [TaskType.TEXT, "daily"],
    ])
  })

  it("does not mutate the input", () => {
    const input = [habit("a", { type: TaskType.TIME })]
    migrateTaskTypes(input)
    expect(input[0]!.type).toBe(TaskType.TIME)
  })
})

describe("asWeeklyData", () => {
  it("keeps objects and replaces anything else with {}", () => {
    const data = { "2026-10-14": {} }
    expect(asWeeklyData(data)).toBe(data)
    for (const bad of [null, undefined, [], "x", 3]) expect(asWeeklyData(bad)).toEqual({})
  })
})

describe("unwrapPersistedHabits", () => {
  it("unwraps a { state, version } wrapper", () => {
    expect(unwrapPersistedHabits({ state: { tasks: [] }, version: 9 })).toEqual({ tasks: [] })
  })

  it("keeps a bare blob, copied", () => {
    const blob = { tasks: [], state: "not a wrapper" }
    const out = unwrapPersistedHabits(blob)
    expect(out).toEqual(blob)
    expect(out).not.toBe(blob)
  })

  it("a wrapper with no numeric version or an array state is not unwrapped", () => {
    expect(unwrapPersistedHabits({ state: { tasks: [] } })).toEqual({ state: { tasks: [] } })
    expect(unwrapPersistedHabits({ state: [], version: 1 })).toEqual({ state: [], version: 1 })
  })

  it("non-objects are empty", () => {
    for (const bad of [null, undefined, "x", 4]) expect(unwrapPersistedHabits(bad)).toEqual({})
  })
})

describe("migratePersistedHabits", () => {
  it("no tasks array returns the state as is", () => {
    const s = { tasks: "broken" } as unknown as HabitsState
    expect(migratePersistedHabits(s)).toBe(s)
  })

  it("normalizes types and fills the period data maps", () => {
    const out = migratePersistedHabits({ tasks: [habit("a", { type: TaskType.COUNT })], weeklyData: null } as unknown as HabitsState)
    expect(out.tasks[0]!.type).toBe(TaskType.GOAL)
    expect(out.weeklyData).toEqual({})
    expect(out.weeklyHabitData).toEqual({})
    expect(out.monthlyHabitData).toEqual({})
    expect(out.quarterlyHabitData).toEqual({})
  })
})

describe("ensurePeriodLinkHabits", () => {
  it("an empty vault gains every coverage and daily-floor seed", () => {
    expect(ensurePeriodLinkHabits([]).map((t) => t.id).sort()).toEqual([...PERIOD_SEEDS].sort())
  })

  it("adds nothing when each is already there, by id", () => {
    const have = ensurePeriodLinkHabits([])
    expect(ensurePeriodLinkHabits(have)).toBe(have)
  })

  it("a habit named like a coverage habit stands in for the seed of its frequency", () => {
    const out = ensurePeriodLinkHabits([habit("mine", { name: "Log 80% of the week", frequency: "weekly" })])
    const ids = out.map((t) => t.id)
    expect(ids).not.toContain("task-w-coverage")
    expect(ids).toContain("task-m-coverage")
  })

  it("a weekly 0% daily habit stands in for the floor seed", () => {
    const out = ensurePeriodLinkHabits([habit("mine", { name: "No daily habit at 0%", frequency: "weekly" })])
    expect(out.map((t) => t.id)).not.toContain("task-w-daily-floor")
  })

  it("a daily coverage habit (no frequency) blocks the daily seed only", () => {
    const out = ensurePeriodLinkHabits([habit("mine", { coverageLink: { threshold: 50, enabled: true } as never })])
    const ids = out.map((t) => t.id)
    expect(ids).not.toContain("task-d-coverage")
    expect(ids).toContain("task-w-coverage")
  })
})

describe("migrateHabitsState task paths", () => {
  it("the current version is 27", () => {
    expect(HABITS_STORE_PERSIST_VERSION).toBe(27)
  })

  it("v1 tasks get legacy types fixed and gems stamped", () => {
    const out = migrateHabitsState({ tasks: [habit("a", { type: TaskType.TIME })], weeklyData: { "2026-10-14": { a: { value: 3 } } } }, 1)
    expect(out.tasks[0]!.type).toBe(TaskType.GOAL)
    expect(out.tasks[0]!.frequency).toBe("daily")
    expect(out.weeklyData["2026-10-14"]?.a).toMatchObject({ value: 3 })
  })

  it("v21 vaults gain the period-link seeds once; v23 does not", () => {
    const v21 = migrateHabitsState({ tasks: [habit("a")] }, 21)
    expect(v21.tasks.map((t) => t.id)).toEqual(expect.arrayContaining(["a", ...PERIOD_SEEDS]))
    const v23 = migrateHabitsState({ tasks: [habit("a")] }, 23)
    expect(v23.tasks.map((t) => t.id)).toEqual(["a"])
    const v19 = migrateHabitsState({ tasks: [habit("a")] }, 19)
    expect(v19.tasks.map((t) => t.id)).toEqual(["a"])
  })

  it("before v25 every task gets completion sources; a task that has them keeps them", () => {
    const out = migrateHabitsState({ tasks: [habit("a"), habit("b", { completionSources: ["manual"] as never })] }, 24)
    expect(Array.isArray(out.tasks[0]!.completionSources)).toBe(true)
    expect(out.tasks[1]!.completionSources).toEqual(["manual"])
  })

  it("never invents tasks when the blob has none or a non-array", () => {
    expect("tasks" in migrateHabitsState({}, 1)).toBe(false)
    expect("tasks" in migrateHabitsState({ tasks: "broken" }, 21)).toBe(false)
    expect("tasks" in migrateHabitsState(null, 0)).toBe(false)
  })

  it("malformed data maps become empty objects", () => {
    const out = migrateHabitsState({ tasks: [], weeklyData: [], weeklyHabitData: "x", monthlyHabitData: null }, HABITS_STORE_PERSIST_VERSION)
    expect(out.weeklyData).toEqual({})
    expect(out.weeklyHabitData).toEqual({})
    expect(out.monthlyHabitData).toEqual({})
    expect(out.quarterlyHabitData).toEqual({})
  })

  it("view mode and sort direction fall back on unknown values", () => {
    const out = migrateHabitsState({ habitViewMode: "cube", habitSortDirection: "sideways" }, HABITS_STORE_PERSIST_VERSION)
    expect(out.habitViewMode).toBe("grid")
    expect(out.habitSortDirection).toBeNull()
    expect(migrateHabitsState({ habitViewMode: "heatmap", habitSortDirection: "asc" }, HABITS_STORE_PERSIST_VERSION)).toMatchObject({
      habitViewMode: "heatmap",
      habitSortDirection: "asc",
    })
  })

  it("revision counters: non-finite or non-positive become 0", () => {
    const out = migrateHabitsState({ contentRev: Number.NaN, appearanceRev: -3 }, HABITS_STORE_PERSIST_VERSION)
    expect(out.contentRev).toBe(0)
    expect(out.appearanceRev).toBe(0)
    expect(migrateHabitsState({ contentRev: 7, appearanceRev: 2 }, HABITS_STORE_PERSIST_VERSION)).toMatchObject({ contentRev: 7, appearanceRev: 2 })
  })

  it("a blob with a non-default color counts as an appearance pick", () => {
    const out = migrateHabitsState({ gradeTubeColor: "#123456" }, HABITS_STORE_PERSIST_VERSION)
    expect(out.appearanceRev).toBe(1)
    expect(out.gradeTubeColor).toBe("#123456")
  })

  it("a willpower image must be a non-empty string", () => {
    expect(migrateHabitsState({ willpowerImage: "" }, 27).willpowerImage).toBeNull()
    expect(migrateHabitsState({ willpowerImage: 5 }, 27).willpowerImage).toBeNull()
    expect(migrateHabitsState({ willpowerImage: "data:x" }, 27).willpowerImage).toBe("data:x")
  })

  it("is stable when run again at the current version", () => {
    const once = migrateHabitsState({ tasks: [habit("a")] }, 1)
    const twice = migrateHabitsState(once, HABITS_STORE_PERSIST_VERSION)
    expect(twice.tasks.map((t) => t.id)).toEqual(once.tasks.map((t) => t.id))
    expect(twice.habitViewMode).toBe(once.habitViewMode)
  })
})
