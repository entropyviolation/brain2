// @vitest-environment jsdom
/**
 * lib/graph-integrity/stores.test.ts — G3, G4 and G8 through the real stores and the write door. Demo fiction.
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { gardenerRates, loadGardenerVerdicts, recordGardenerVerdicts } from "@/lib/bim-scorecard/gardener"
import { loadReversals } from "@/lib/bim-scorecard/reversals"
import { commitItemEdit } from "@/lib/commit-item-edit"
import { GARDENER_WRITE } from "@/lib/gardener/apply"
import { listItemActivity, resetItemActivity } from "@/lib/item-activity"
import { withItemWriteSource, type ItemWriteAttribution } from "@/lib/item-write-source"
import { useGardenerStore } from "@/lib/gardener/store"
import { runSleep } from "@/lib/sleep/run"
import { STAGE_JOBS } from "@/lib/sleep/stages"
import { useSleepStore } from "@/lib/sleep/store"
import { SLEEP_STAGES, type StageJob } from "@/lib/sleep/types"
import { useTaskStore } from "@/lib/task-store"
import type { List, Task } from "@/lib/types"
import { morningSleepLine } from "@/lib/sleep/run"
import { snapshotFromPersistItems } from "@/lib/bim-flow/store-snapshot"
import { unconfirmedListsNow } from "./read"

const LISTS_BIMBY: ItemWriteAttribution = { surface: "agent", name: "Lists BIMBY" }
const HAND: ItemWriteAttribution = { surface: "item-detail" }

const task = (over: Partial<Task> & Pick<Task, "id">): Task => ({ description: over.id, stage: "list", createdAt: new Date(), completed: false, lists: [], ...over }) as Task
const lists = [
  { id: "reading", name: "Reading" },
  { id: "favorites", name: "Favorites" },
] as unknown as List[]

beforeEach(() => {
  resetAllStores()
  resetItemActivity()
  localStorage.clear()
  useTaskStore.setState({ lists })
})

describe("probation and reversal through the write door", () => {
  it("a BIMBY filing reads unconfirmed; the person moving it is that BIMBY's No", () => {
    useTaskStore.getState().addTask(task({ id: "dune", description: "Dune" }), HAND)
    commitItemEdit("dune", { lists: ["reading"] }, LISTS_BIMBY, "inferred")
    expect(unconfirmedListsNow(useTaskStore.getState().tasks).get("dune")).toEqual(["reading"])
    expect(loadReversals()).toEqual([])

    commitItemEdit("dune", { lists: ["favorites"] }, HAND)
    expect(loadReversals()).toEqual([expect.objectContaining({ writer: "Lists BIMBY", kind: "list", target: "reading", how: "moved" })])
    // The person placed Favorites: nothing left on probation.
    expect(unconfirmedListsNow(useTaskStore.getState().tasks).get("dune")).toBeUndefined()
  })

  it("an item never opened records nothing", () => {
    useTaskStore.getState().addTask(task({ id: "dune", description: "Dune", lists: ["reading"] }), LISTS_BIMBY)
    commitItemEdit("dune", { notes: "a note" } as Partial<Task>, HAND)
    expect(loadReversals()).toEqual([])
    expect(listItemActivity("dune")[0]?.changes.some((c) => c.field === "notes")).toBe(true)
  })

  it("undoing an accepted Gardener filing lowers the File job's rate", () => {
    useTaskStore.getState().addTask(task({ id: "dune", description: "Dune" }), HAND)
    recordGardenerVerdicts([{ at: new Date().toISOString(), job: "file", tidyUpId: "file:dune:reading", verdict: "accept" }])
    commitItemEdit("dune", { lists: ["reading"] }, GARDENER_WRITE, "recorded", ["gardener:file:dune:reading"])
    // Accepted, so not on probation.
    expect(unconfirmedListsNow(useTaskStore.getState().tasks).get("dune")).toBeUndefined()
    expect(gardenerRates(loadGardenerVerdicts()).find((r) => r.job === "file")!.rate).toBe(1)
    commitItemEdit("dune", { lists: [] }, HAND)
    expect(gardenerRates(loadGardenerVerdicts()).find((r) => r.job === "file")).toMatchObject({ reverted: 1, rate: 0 })
  })

  it("deleting a BIMBY-made item counts; the BIMBY's own delete does not", () => {
    useTaskStore.getState().addTask(task({ id: "a", description: "A" }), LISTS_BIMBY)
    useTaskStore.getState().addTask(task({ id: "b", description: "B" }), LISTS_BIMBY)
    withItemWriteSource(LISTS_BIMBY, () => useTaskStore.getState().deleteTask("a"))
    expect(loadReversals()).toEqual([])
    withItemWriteSource(HAND, () => useTaskStore.getState().deleteTask("b"))
    expect(loadReversals()).toEqual([expect.objectContaining({ kind: "item", target: "b", how: "deleted" })])
  })
})

describe("the nightly integrity check", () => {
  it("a seeded link to a missing item and a parent loop both show on the next morning line", async () => {
    useGardenerStore.setState({ enabled: false })
    useTaskStore.setState({
      tasks: [
        task({ id: "x", description: "Ada notes", links: [{ id: "l1", relation: "about", targetId: "gone" }] }),
        task({ id: "p", description: "Parent", parentTaskId: "q" }),
        task({ id: "q", description: "Child", parentTaskId: "p" }),
      ],
    })
    const ok: StageJob = () => ({ jobs: [] })
    const jobs = Object.fromEntries(SLEEP_STAGES.map((s) => [s, s === "clean" ? STAGE_JOBS.clean : ok])) as Record<(typeof SLEEP_STAGES)[number], StageJob>
    const run = await runSleep("2026-12-15", "nightly-loop", new Date("2026-12-16T04:00:00"), { jobs })
    const clean = run.stages.find((s) => s.stage === "clean")!
    expect(clean.status).toBe("ran")
    expect(clean.counts).toMatchObject({ brokenLinks: 1, parentLoops: 1 })
    const line = morningSleepLine(useSleepStore.getState().runs)
    expect(line).toContain("1 link to a missing item (was 0)")
    expect(line).toContain("1 parent loop (was 0)")
    // It wrote nothing.
    expect(useTaskStore.getState().tasks.find((t) => t.id === "x")!.links).toHaveLength(1)
  })
})

describe("G3b phone hub snapshot", () => {
  it("labels a machine-made list, link and type from the persist dump", () => {
    const made = {
      id: "r1",
      itemId: "dune",
      at: "2026-12-16T10:00:00",
      summary: "",
      changes: [],
      create: true,
      attribution: { surface: "agent", name: "Lists BIMBY", actor: "machine" as const },
      structure: { lists: ["reading"], links: ["ada"], type: "book" },
    }
    const dune = { id: "dune", description: "Dune", lists: ["reading"], type: "book", links: [{ id: "l", relation: "related", targetId: "ada" }] }
    const dump = {
      "brain2-task-storage": JSON.stringify({ state: { tasks: [dune], lists: [{ id: "reading", name: "Reading" }] } }),
      "brain2-item-activity": JSON.stringify({ dune: [made] }),
    }
    const item = snapshotFromPersistItems(dump, new Date("2026-12-16T18:00:00")).snap.items.find((i) => i.id === "dune")
    expect(item).toMatchObject({ unconfirmedListIds: ["reading"], unconfirmedLinkIds: ["ada"], unconfirmedType: true })
  })
})
