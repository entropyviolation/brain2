// @vitest-environment jsdom
/**
 * lib/sleep/sleep.test.ts — Sleep runs the night jobs as stages and leaves one report (M7). Demo fiction.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { renderHook } from "@testing-library/react"
import { resetLocalStorage } from "@/tests/test-utils"
import { emptyReview, useReviewsStore } from "@/lib/reviews-store"
import { settleCounts, pruneCounts } from "./stages"
import { lastNightSlept, sleepOwnsTheNight, useSleepStore } from "./store"
import { morningSleepLine, runSleep, runStage, runTotals, sleepDue, sleepLine, stageLine, watchSleepRitual } from "./run"
import { SLEEP_STAGES, type SleepRun, type StageJob } from "./types"

const NIGHT = "2026-12-13"
const NOW = new Date("2026-12-14T04:00:00")
const ok: StageJob = () => ({ jobs: ["a job"], counts: {} })

/** Every stage replaced, so no real night job runs. */
const fakes = (over: Partial<Record<(typeof SLEEP_STAGES)[number], StageJob>> = {}) =>
  Object.fromEntries(SLEEP_STAGES.map((s) => [s, over[s] ?? ok])) as Record<(typeof SLEEP_STAGES)[number], StageJob>

beforeEach(() => {
  resetLocalStorage()
  useSleepStore.setState({ enabled: false, runs: [], costPerModelCall: 0 })
  useSleepStore.getState().setCostPerModelCall(0)
  for (const s of SLEEP_STAGES) useSleepStore.getState().setStage(s, true)
})

describe("runSleep", () => {
  it("runs the seven stages in order and writes one report", async () => {
    const order: string[] = []
    const jobs = fakes(Object.fromEntries(SLEEP_STAGES.map((s) => [s, () => (order.push(s), { jobs: [s] })])))
    const run = await runSleep(NIGHT, "nightly-loop", NOW, { jobs })
    expect(order).toEqual([...SLEEP_STAGES])
    expect(run.stages.map((s) => s.stage)).toEqual([...SLEEP_STAGES])
    expect(run.stages.every((s) => s.status === "ran")).toBe(true)
    expect(useSleepStore.getState().runs).toHaveLength(1)
  })

  it("counts model calls and prices them per stage", async () => {
    const jobs = fakes({ dream: () => ({ jobs: ["running self"], modelCalls: 3 }), clean: () => ({ jobs: ["g"], modelCalls: 1 }) })
    const run = await runSleep(NIGHT, "night-ritual", NOW, { jobs, costPerModelCall: 0.5 })
    expect(run.stages.find((s) => s.stage === "dream")).toMatchObject({ modelCalls: 3, costEstimate: 1.5 })
    expect(run.stages.find((s) => s.stage === "settle")).toMatchObject({ modelCalls: 0, costEstimate: 0 })
    expect(runTotals(run)).toMatchObject({ modelCalls: 4, costEstimate: 2 })
  })

  it("a failing stage is recorded and the rest still run", async () => {
    const jobs = fakes({
      prune: () => {
        throw new Error("boom")
      },
    })
    vi.spyOn(console, "warn").mockImplementation(() => {})
    const run = await runSleep(NIGHT, "nightly-loop", NOW, { jobs })
    expect(run.stages.find((s) => s.stage === "prune")).toMatchObject({ status: "failed", error: "boom" })
    expect(run.stages.filter((s) => s.status === "ran")).toHaveLength(6)
  })

  it("a switched-off stage is skipped, and a job that has nothing to run says why", async () => {
    useSleepStore.getState().setStage("dream", false)
    const jobs = fakes({ replay: () => ({ jobs: [], skippedWhy: "Not built yet." }) })
    const run = await runSleep(NIGHT, "nightly-loop", NOW, { jobs })
    expect(run.stages.find((s) => s.stage === "dream")).toMatchObject({ status: "skipped", skippedWhy: "Switched off." })
    expect(run.stages.find((s) => s.stage === "replay")).toMatchObject({ status: "skipped", skippedWhy: "Not built yet." })
  })

  it("writes one line for the morning card, and Run now does not stand in for the night", async () => {
    const jobs = fakes({ clean: () => ({ jobs: ["g"], counts: { tidyUps: 3 } }), prune: () => ({ jobs: ["p"], counts: { claims: 9, faded: 1 } }) })
    const run = await runSleep(NIGHT, "nightly-loop", NOW, { jobs })
    expect(sleepLine(run)).toBe("Slept 6 stages: 3 tidy-ups, 1 claim faded")
    expect(stageLine(run.stages.find((s) => s.stage === "clean")!)).toBe("Clean: 3 tidyUps")
    useSleepStore.setState({ enabled: true })
    await runSleep("2026-12-01", "run-now", NOW, { jobs })
    expect(useSleepStore.getState().runs.at(-1)).toMatchObject({ night: "2026-12-01", by: "run-now" })
    expect(lastNightSlept()!.by).toBe("nightly-loop")
    expect(morningSleepLine()).toContain("Slept")
  })
})

describe("runStage", () => {
  it("never throws", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    const r = await runStage("settle", { night: NIGHT, now: NOW, by: "run-now" }, () => Promise.reject(new Error("x")), true, 0)
    expect(r.status).toBe("failed")
  })
})

describe("sleepDue", () => {
  const slept = (by: SleepRun["by"], night: string): SleepRun => ({ night, by, startedAt: "", endedAt: "", stages: [] })
  it("is off by default, and due after 3 once per night", () => {
    expect(sleepDue(NOW, [])).toBe(false)
    useSleepStore.setState({ enabled: true })
    expect(sleepDue(NOW, [])).toBe(true)
    expect(sleepDue(new Date("2026-12-14T02:00:00"), [])).toBe(false)
    expect(sleepDue(NOW, [slept("night-ritual", NIGHT)])).toBe(false)
    expect(sleepDue(NOW, [slept("run-now", NIGHT)])).toBe(true)
  })
})

describe("the pure stage counts", () => {
  it("settle counts the night's sources by state", () => {
    const beats = [
      { source: "chat", day: NIGHT, state: "on" },
      { source: "text", day: NIGHT, state: "quiet" },
      { source: "place", day: NIGHT, state: "off" },
      { source: "chat", day: "2026-12-12", state: "on" },
    ] as never
    expect(settleCounts(beats, NIGHT)).toEqual({ live: 1, quiet: 1, dark: 1 })
  })
  it("prune counts nothing for no claims", () => {
    expect(pruneCounts([], NOW)).toEqual({ claims: 0, faded: 0 })
  })
})

describe("the daytime guard", () => {
  it("while sleep is off, nothing runs from sleep; the Night ritual starts nothing", async () => {
    vi.useFakeTimers()
    const stop = watchSleepRitual()
    useReviewsStore.getState().saveReview({ ...emptyReview("day", NIGHT), summary: "A good day.", endCompleted: true })
    await vi.advanceTimersByTimeAsync(10)
    expect(useSleepStore.getState().runs).toHaveLength(0)
    stop()
    vi.useRealTimers()
  })

  it("while sleep is on, the old night hooks stand down", async () => {
    vi.resetModules()
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    const gardener = vi.fn()
    const episodes = vi.fn()
    const running = vi.fn()
    vi.doMock("@/lib/gardener/ritual", () => ({ runGardenerNight: gardener, watchNightRitual: () => () => {} }))
    vi.doMock("@/lib/episodes/store", () => ({ runEpisodesIfDue: episodes }))
    vi.doMock("@/lib/running-self/run", () => ({ runRunningSelfNight: running }))
    const { useSleepStore: store } = await import("./store")
    const { useGardenerNight } = await import("@/hooks/use-gardener-night")
    const { useEpisodesNight } = await import("@/hooks/use-episodes-night")
    const { useRunningSelfNight } = await import("@/hooks/use-running-self-night")
    const mount = () => {
      renderHook(() => {
        useGardenerNight()
        useEpisodesNight()
        useRunningSelfNight()
      })
    }
    store.setState({ enabled: true })
    expect(sleepOwnsTheNight).toBeTypeOf("function")
    mount()
    await vi.advanceTimersByTimeAsync(31 * 60_000)
    expect(gardener).not.toHaveBeenCalled()
    expect(episodes).not.toHaveBeenCalled()
    expect(running).not.toHaveBeenCalled()
    // Off: they run as before.
    store.setState({ enabled: false })
    await vi.advanceTimersByTimeAsync(31 * 60_000)
    expect(gardener).toHaveBeenCalled()
    expect(episodes).toHaveBeenCalled()
    expect(running).toHaveBeenCalled()
    vi.doUnmock("@/lib/gardener/ritual")
    vi.doUnmock("@/lib/episodes/store")
    vi.doUnmock("@/lib/running-self/run")
    vi.useRealTimers()
  })
})
