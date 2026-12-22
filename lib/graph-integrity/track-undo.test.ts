// @vitest-environment jsdom
/**
 * lib/graph-integrity/track-undo.test.ts — G5 track record and tripwire, G6 undo a run, G7 trace forward.
 * Through the real stores and the write door. Demo fiction.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { loadReversals, recordReversals } from "@/lib/bim-scorecard/reversals"
import { commitItemEdit } from "@/lib/commit-item-edit"
import { useGardenerStore } from "@/lib/gardener/store"
import { allItemActivity, flushCorrectedRecheck, listItemActivity, resetItemActivity } from "@/lib/item-activity"
import { withItemWriteSource, type ItemWriteAttribution } from "@/lib/item-write-source"
import { CLAIM_ATTR } from "@/lib/modas/claim-type"
import { useTaskStore } from "@/lib/task-store"
import type { List, Task } from "@/lib/types"
import type { ReversalRow } from "./reversal"
import { autoApplyAllowed, pausedLines, useGraphIntegrityStore, DEFAULT_TRIPWIRE } from "./settings"
import { keptRate, trackRecord, tripwires, weekOf, type WriterWeek } from "./track-record"
import { checkTripwires, trackRecordJoined } from "./tripwire"
import { previewUndo, undoRun } from "./undo-apply"
import { planUndo, runsOf } from "./undo-run"

const HAND: ItemWriteAttribution = { surface: "item-detail" }
const LISTS = (runId: string): ItemWriteAttribution => ({ surface: "agent", name: "Lists BIMBY", runId })
const task = (over: Partial<Task> & Pick<Task, "id">): Task => ({ description: over.id, stage: "list", createdAt: new Date(), completed: false, lists: [], ...over }) as Task
const lists = [
  { id: "reading", name: "Reading" },
  { id: "favorites", name: "Favorites" },
] as unknown as List[]

let clock = Date.parse("2026-12-14T10:00:00Z")
const tick = (ms = 60_000) => vi.setSystemTime((clock += ms))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  clock = Date.parse("2026-12-14T10:00:00Z")
  vi.setSystemTime(clock)
  resetAllStores()
  resetItemActivity()
  localStorage.clear()
  useTaskStore.setState({ lists })
  useGraphIntegrityStore.setState({ paused: {}, tripwire: DEFAULT_TRIPWIRE })
})
afterEach(() => vi.useRealTimers())

const week = (writer: string, w: string, over: Partial<WriterWeek> = {}): WriterWeek => ({ writer, week: w, written: 10, accepted: 0, no: 0, reverted: 0, kept: 10, ...over })

describe("G5 track record and tripwire (pure)", () => {
  const now = new Date("2026-12-16T04:00:00")
  const thisWeek = weekOf(now.toISOString())

  it("a revert spike trips; a usual week does not", () => {
    const table = [week("Gardener", "2026-11-23", { reverted: 1 }), week("Gardener", "2026-11-30", { reverted: 1 }), week("Gardener", "2026-12-07", { reverted: 1 }), week("Gardener", thisWeek, { reverted: 6, kept: 4 })]
    const trips = tripwires(table, new Map(), new Set(["Gardener"]), DEFAULT_TRIPWIRE, now)
    expect(trips).toEqual([expect.objectContaining({ writer: "Gardener", why: "spike" })])
    expect(trips[0]!.line).toContain("undid 6")
    expect(tripwires(table.slice(0, 3), new Map(), new Set(["Gardener"]), DEFAULT_TRIPWIRE, now)).toEqual([])
  })

  it("the floor and the night cap trip; a writer that only proposes never does", () => {
    const low = [week("Gardener", thisWeek, { written: 8, no: 6, reverted: 2, kept: 6 })]
    expect(keptRate(low)).toBeCloseTo(6 / 14)
    expect(tripwires(low, new Map(), new Set(["Gardener"]), DEFAULT_TRIPWIRE, now)[0]?.why).toBe("floor")
    expect(tripwires([], new Map([["Gardener", 41]]), new Set(["Gardener"]), DEFAULT_TRIPWIRE, now)[0]?.why).toBe("cap")
    expect(tripwires([], new Map([["Gardener", 41]]), new Set(["Gardener"]), { ...DEFAULT_TRIPWIRE, caps: { Gardener: 100 } }, now)).toEqual([])
    expect(tripwires(low, new Map([["Gardener", 99]]), new Set(), DEFAULT_TRIPWIRE, now)).toEqual([])
  })

  it("the table counts writes, Accepts, Nos and reverts per writer per week", () => {
    useTaskStore.getState().addTask(task({ id: "dune" }), HAND)
    commitItemEdit("dune", { lists: ["reading"] }, LISTS("run-a"), "inferred")
    const rev: ReversalRow = { id: "r1", at: new Date().toISOString(), verdict: "reverted", itemId: "dune", writer: "Lists BIMBY", surface: "agent", kind: "list", target: "reading", how: "moved", placedAt: "", placedRowId: "" }
    const table = trackRecord({ dune: listItemActivity("dune") }, [rev], [{ at: new Date().toISOString(), job: "file", tidyUpId: "file:x", verdict: "dismiss" }])
    expect(table).toEqual([
      expect.objectContaining({ writer: "Gardener", no: 1 }),
      expect.objectContaining({ writer: "Lists BIMBY", written: 1, reverted: 1, kept: 0 }),
    ])
  })
})

describe("G5 through the stores", () => {
  it("a simulated revert spike turns the Gardener's auto-apply off and leaves a morning line", () => {
    useGardenerStore.setState({ enabled: true, auto: { merge: false, date: false, project: false, file: true, link: false, retire: false } })
    const at = new Date().toISOString()
    recordReversals(
      Array.from({ length: 5 }, (_, i): ReversalRow => ({ id: `rev:${i}`, at, verdict: "reverted", itemId: `x${i}`, writer: "Gardener", surface: "agent", kind: "list", target: "reading", how: "removed", placedAt: at, placedRowId: `p${i}` })),
    )
    expect(autoApplyAllowed("Gardener")).toBe(true)
    const trips = checkTripwires(new Date())
    expect(trips.map((t) => t.why)).toEqual(["spike"])
    expect(autoApplyAllowed("Gardener")).toBe(false)
    expect(pausedLines()[0]?.line).toMatch(/^Auto-apply is off for Gardener\. Gardener: you undid 5/)
    useGraphIntegrityStore.getState().resume("Gardener")
    expect(autoApplyAllowed("Gardener")).toBe(true)
  })

  it("nothing trips while no job applies by itself", () => {
    useGardenerStore.setState({ enabled: true, auto: { merge: false, date: false, project: false, file: false, link: false, retire: false } })
    expect(checkTripwires(new Date(), { Gardener: 500 })).toEqual([])
  })

  it("the weekly table counts a reversal this device's cache no longer holds", () => {
    const rev: ReversalRow = { id: "old", at: "2026-11-02T12:00:00Z", verdict: "reverted", itemId: "x", writer: "Lists BIMBY", surface: "agent", kind: "list", target: "reading", how: "removed", placedAt: "2026-11-01T12:00:00Z", placedRowId: "p" }
    expect(trackRecordJoined({ reversals: [rev] })).toEqual([expect.objectContaining({ writer: "Lists BIMBY", reverted: 1, written: 0, kept: 0 })])
  })
})

describe("G6 undo a run, G7 trace forward", () => {
  function twoDayRun() {
    useTaskStore.getState().addTask(task({ id: "dune", description: "Dune" }), HAND)
    useTaskStore.getState().addTask(task({ id: "emma", description: "Emma" }), HAND)
    tick()
    commitItemEdit("dune", { lists: ["reading"] }, LISTS("run-x"), "inferred")
    tick(86_400_000)
    commitItemEdit("emma", { lists: ["reading"] }, LISTS("run-x"), "inferred")
    withItemWriteSource(LISTS("run-x"), () => useTaskStore.getState().addTask(task({ id: "stub", description: "Reading stub", lists: ["reading"] }), LISTS("run-x")))
    tick()
  }

  it("a two-day run undoes in one step, and a later person edit survives", () => {
    twoDayRun()
    commitItemEdit("emma", { lists: ["reading", "favorites"] }, HAND)
    tick()
    expect(runsOf(useTaskStoreLedger())[0]).toEqual(expect.objectContaining({ runId: "run-x", writer: "Lists BIMBY", items: 3 }))
    const preview = previewUndo({ runId: "run-x" })
    expect(preview.plan.steps.map((s) => `${s.kind}:${s.itemId}`).sort()).toEqual(["delete:stub", "unlist:dune"])
    expect(preview.plan.kept).toEqual([expect.objectContaining({ itemId: "emma", why: "you changed it after" })])
    expect(preview.line).toBe("Undo 1 filing, 1 made item; 1 kept because you changed it after.")

    const done = undoRun({ runId: "run-x" })
    const byId = (id: string) => useTaskStore.getState().tasks.find((t) => t.id === id)
    expect(byId("dune")?.lists).toEqual([])
    expect(byId("emma")?.lists).toEqual(["reading", "favorites"])
    expect(byId("stub")).toBeUndefined()
    // The undo is the person's: each reversal inside the window is the Lists BIMBY's No.
    expect(loadReversals().map((r) => `${r.writer}:${r.how}`).sort()).toEqual(["Lists BIMBY:deleted", "Lists BIMBY:removed"])
    const undoRow = listItemActivity("dune").find((r) => r.attribution?.surface === "undo-run")
    expect(undoRow?.attribution).toEqual(expect.objectContaining({ name: "Undo run", actor: "person", runId: done.runId }))
    // Nothing left to undo the second time.
    expect(planUndo(useTaskStoreLedger(), useTaskStore.getState().tasks, { runId: "run-x" }).steps).toEqual([])
  })

  it("undoing a filing sends the two links a later BIMBY built on it back to recheck", () => {
    twoDayRun()
    useTaskStore.getState().addTask(task({ id: "ada", description: "Ada Lovelace" }), HAND)
    useTaskStore.getState().addTask(task({ id: "jung", description: "Carl Jung" }), HAND)
    tick()
    const graph: ItemWriteAttribution = { surface: "agent", name: "Graph BIMBY", runId: "run-g", from: ["run-x"] }
    commitItemEdit("ada", { links: [{ id: "l1", relation: "related", targetId: "dune" }] }, graph, "derived", ["run-x"])
    commitItemEdit("jung", { links: [{ id: "l2", relation: "related", targetId: "dune" }] }, graph, "derived", ["run-x"])
    tick()
    const done = undoRun({ runId: "run-x" })
    expect(done.recheck.map((c) => c.id).sort()).toEqual(["ada", "jung"])
    const ada = useTaskStore.getState().tasks.find((t) => t.id === "ada")!
    expect(String(ada.attributes?.[CLAIM_ATTR.recheck])).toMatch(/^built on a machine run undone/)
    // The links stay: the person decides.
    expect(ada.links?.map((l) => l.targetId)).toEqual(["dune"])
  })

  it("correcting a machine filing that is not a claim sends what was built on that write back to recheck", async () => {
    useTaskStore.getState().addTask(task({ id: "dune", description: "Dune" }), HAND)
    tick()
    commitItemEdit("dune", { lists: ["reading"] }, LISTS("run-x"), "inferred")
    const filing = listItemActivity("dune").find((r) => r.changes.some((c) => c.field === "lists"))!
    useTaskStore.getState().addTask(task({ id: "ada", description: "Ada Lovelace" }), HAND)
    tick()
    const graph: ItemWriteAttribution = { surface: "agent", name: "Graph BIMBY", runId: "run-g", from: [filing.id] }
    commitItemEdit("ada", { links: [{ id: "l1", relation: "related", targetId: "dune" }] }, graph, "derived", [filing.id])
    tick()
    commitItemEdit("dune", { lists: [] }, HAND)
    await flushCorrectedRecheck()
    const ada = useTaskStore.getState().tasks.find((t) => t.id === "ada")!
    expect(String(ada.attributes?.[CLAIM_ATTR.recheck])).toMatch(/^built on a Lists BIMBY write corrected/)
    expect(ada.links?.map((l) => l.targetId)).toEqual(["dune"])
  })
})

function useTaskStoreLedger() {
  return allItemActivity()
}
