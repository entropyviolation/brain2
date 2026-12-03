import { describe, expect, it } from "vitest"
import { TaskType, type WeeklyData, type WeeklyTask } from "@/lib/types"
import { starterFlow } from "./flow"
import { isPurgeNo, isPurgeYes, pickPurge, readPurge, type PurgeData } from "./purge"
import { runHabitsBimby } from "./run"
import { TEST_NOW, fixtureCtx } from "./tests"

const tasks: WeeklyTask[] = [
  { id: "task-4", name: "Drink water", type: TaskType.BOOLEAN, rewardValue: 10 },
  { id: "task-5", name: "Practice language", type: TaskType.BOOLEAN, rewardValue: 20 },
  { id: "h-own-1", name: "Skincare", type: TaskType.BOOLEAN, rewardValue: 10 },
  { id: "h-own-2", name: "Call Ada Lovelace", type: TaskType.BOOLEAN, rewardValue: 10, frequency: "weekly" },
] as WeeklyTask[]
const daily: WeeklyData = { "2026-11-20": { "task-4": { completed: true }, "h-own-1": { completed: false } } }
const weekly: WeeklyData = { "2026-W47": { "h-own-2": { completed: true } } }
const data: PurgeData = { tasks, buckets: [daily, weekly], builtInIds: new Set(["task-1", "task-4", "task-5"]) }
const names = (ask: NonNullable<ReturnType<typeof readPurge>>) => pickPurge(ask, data).map((t) => t.id)

describe("readPurge", () => {
  it("reads the three asks, and both filters together", () => {
    expect(readPurge("delete all existing habits")).toEqual({ builtIn: false, neverDone: false })
    expect(readPurge("Delete all built in habits")).toEqual({ builtIn: true, neverDone: false })
    expect(readPurge("delete all habits i have never completed")).toEqual({ builtIn: false, neverDone: true })
    expect(readPurge("remove every built-in habit I never did")).toEqual({ builtIn: true, neverDone: true })
    expect(readPurge("please wipe my habits")).toEqual({ builtIn: false, neverDone: false })
    expect(readPurge("“delete all the default habits”")).toEqual({ builtIn: true, neverDone: false })
  })
  it("leaves a single habit, cells, and past tense alone", () => {
    expect(readPurge("delete the drink water habit")).toBeNull()
    expect(readPurge("clear all habits for today")).toBeNull()
    expect(readPurge("remove the checks on all habits yesterday")).toBeNull()
    expect(readPurge("I deleted all my habits")).toBeNull()
    expect(readPurge("did skincare, stretched")).toBeNull()
  })
})

describe("pickPurge", () => {
  it("all, built-in, never completed (any frequency), and both", () => {
    expect(names({ builtIn: false, neverDone: false })).toEqual(["task-4", "task-5", "h-own-1", "h-own-2"])
    expect(names({ builtIn: true, neverDone: false })).toEqual(["task-4", "task-5"])
    expect(names({ builtIn: false, neverDone: true })).toEqual(["task-5", "h-own-1"])
    expect(names({ builtIn: true, neverDone: true })).toEqual(["task-5"])
  })
})

describe("yes and no", () => {
  it("only a plain yes", () => {
    for (const y of ["yes", "yes, delete them", "Yes delete them", "yep", "i'm sure", "do it", "delete them", "confirm"]) expect(isPurgeYes(y)).toBe(true)
    for (const n of ["no", "yes but keep skincare", "wait", "ok", "hmm", "don't", "yes, wait"]) expect(isPurgeYes(n)).toBe(false)
    expect(isPurgeNo("no")).toBe(true)
    expect(isPurgeNo("keep them")).toBe(true)
    expect(isPurgeNo("yes")).toBe(false)
  })
})

describe("the run", () => {
  const ctx = fixtureCtx(TEST_NOW)
  const base = { flow: starterFlow(), ctx, call: null, ladder: [], purge: data }
  it("asks are you sure, with the names, and deletes nothing itself", async () => {
    const r = await runHabitsBimby({ ...base, text: "delete all built in habits" })
    expect(r.route).toBe("purge")
    expect(r.purgeAsked?.ids).toEqual(["task-4", "task-5"])
    expect(r.reply).toContain("Are you sure?")
    expect(r.reply).toContain("Drink water")
    expect(r.purgeConfirmed).toBeUndefined()
  })
  it("a yes confirms; a no keeps; anything else drops it and runs as usual", async () => {
    const asked = (await runHabitsBimby({ ...base, text: "delete all existing habits" })).purgeAsked!
    const yes = await runHabitsBimby({ ...base, text: "yes, delete them", pendingPurge: asked })
    expect(yes.purgeConfirmed?.ids).toEqual(asked.ids)
    const no = await runHabitsBimby({ ...base, text: "no", pendingPurge: asked })
    expect(no.purgeConfirmed).toBeUndefined()
    expect(no.purgeDropped).toBe(true)
    const other = await runHabitsBimby({ ...base, text: "what's left today?", pendingPurge: asked })
    expect(other.route).toBe("nudge")
    expect(other.purgeDropped).toBe(true)
  })
  it("a yes after 15 minutes deletes nothing", async () => {
    const asked = (await runHabitsBimby({ ...base, text: "delete all existing habits" })).purgeAsked!
    const late = { ...asked, at: new Date(new Date(TEST_NOW).getTime() - 16 * 60 * 1000).toISOString() }
    const r = await runHabitsBimby({ ...base, text: "yes", pendingPurge: late })
    expect(r.purgeConfirmed).toBeUndefined()
  })
  it("without the habit list, refuses", async () => {
    const r = await runHabitsBimby({ ...base, purge: undefined, text: "delete all existing habits" })
    expect(r.purgeAsked).toBeUndefined()
  })
})

describe("applyPurge", () => {
  it("deletes the named habits and their cells in one write, and marks the wipe", async () => {
    const { useHabitsStore } = await import("@/lib/habits-store")
    const { applyPurge } = await import("./accept")
    useHabitsStore.setState({ tasks, weeklyData: daily, weeklyHabitData: weekly })
    const before = useHabitsStore.getState().contentRev
    expect(applyPurge(["task-4", "h-own-2", "gone"])).toEqual(["Drink water", "Call Ada Lovelace"])
    const s = useHabitsStore.getState()
    expect(s.tasks.map((t) => t.id)).toEqual(["task-5", "h-own-1"])
    expect(s.weeklyData["2026-11-20"]).toEqual({ "h-own-1": { completed: false } })
    expect(s.weeklyHabitData["2026-W47"]).toEqual({})
    expect(s.purgedRev).toBe(s.contentRev)
    expect(s.contentRev).toBeGreaterThan(before)
  })
})
