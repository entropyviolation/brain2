// @vitest-environment jsdom
/**
 * lib/gardener/apply.test.ts — Accepting the morning card: the write door, reasons, one Undo, the switch. Demo fiction.
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetLocalStorage } from "@/tests/test-utils"
import { resetActionHistory, undoLastAction } from "@/lib/action-history"
import { allItemActivity } from "@/lib/item-activity"
import { loadGardenerVerdicts } from "@/lib/bim-scorecard/gardener"
import { useEventStore } from "@/lib/event-store"
import { useTaskStore } from "@/lib/task-store"
import type { List, Task } from "@/lib/types"
import { runGardenerNight } from "./ritual"
import { acceptTidyUps, dismissTidyUps, runGardenerNow, useGardenerStore } from "./store"

const NOW = new Date("2026-12-13T09:00:00")
const OLD = new Date("2026-05-01T09:00:00")
const WEEK_AGO = new Date("2026-12-06T09:00:00")

const item = (id: string, title: string, extra: Partial<Task> = {}): Task =>
  ({ id, title, description: title, stage: "list", createdAt: WEEK_AGO, completed: false, lists: [], ...extra }) as Task
const list = (id: string, name: string): List => ({ id, name, color: "#666", createdAt: OLD }) as List

function seed() {
  useTaskStore.setState({
    lists: [list("reading", "Reading"), list("films", "Films"), list("quiet", "Old ideas")],
    tasks: [
      item("a", "Ada Lovelace notes", { lists: ["reading"] }),
      item("b", "Ada Lovelace letters", { lists: ["reading"] }),
      item("c", "Ada Lovelace biography"),
      item("d", "Carl Jung Red Book"),
      item("e", "carl jung red book."),
      item("q", "A quiet idea", { lists: ["quiet"], createdAt: OLD }),
    ],
  })
}

const task = (id: string) => useTaskStore.getState().tasks.find((t) => t.id === id)

describe("Gardener accept", () => {
  beforeEach(() => {
    resetLocalStorage()
    resetActionHistory()
    useEventStore.setState({ events: [] })
    useGardenerStore.setState({ enabled: true, card: null, dismissed: [], accepted: [], lastRunDay: null, jobs: { merge: true, date: true, project: true, file: true, link: true, retire: true }, auto: { merge: false, date: false, project: false, file: false, link: false, retire: false } })
    seed()
  })

  it("leaves one card and writes nothing until accepted", () => {
    const card = runGardenerNow(NOW)
    expect(card.counts).toMatchObject({ merge: 1, file: 1, retire: 1 })
    expect(card.headline).toMatch(/^\d+ tidy-ups: 1 merge, 1 filing/)
    expect(task("c")?.lists).toEqual([])
    expect(task("e")).toBeDefined()
  })

  it("Accept all writes through the door with its reasons, as one Undo step", () => {
    const card = runGardenerNow(NOW)
    const done = acceptTidyUps(card.tidyUps.map((t) => t.id), NOW)
    expect(done.skipped).toEqual([])
    expect(task("c")?.lists).toContain("reading")
    expect([task("d"), task("e")].filter(Boolean)).toHaveLength(1)
    expect(useTaskStore.getState().lists.find((l) => l.id === "quiet")?.archived).toBe(true)
    const filed = (allItemActivity().c ?? []).find((l) => l.derivedFrom?.some((r) => r.startsWith("gardener:file:c:")))
    expect(filed).toBeDefined()
    expect(useGardenerStore.getState().card?.tidyUps).toEqual([])
    expect(loadGardenerVerdicts().filter((r) => r.verdict === "accept")).toHaveLength(card.tidyUps.length)

    expect(undoLastAction()).toBe(true)
    expect(task("c")?.lists).toEqual([])
    expect(task("d")).toBeDefined()
    expect(task("e")).toBeDefined()
    expect(useTaskStore.getState().lists.find((l) => l.id === "quiet")?.archived).toBeFalsy()
  })

  it("No is a tombstone: never proposed again, counted on the scorecard", () => {
    const card = runGardenerNow(NOW)
    const file = card.tidyUps.find((t) => t.job === "file")!
    dismissTidyUps([file.id], NOW)
    expect(loadGardenerVerdicts()).toMatchObject([{ job: "file", verdict: "dismiss" }])
    useGardenerStore.setState({ lastRunDay: null })
    expect(runGardenerNow(NOW).tidyUps.map((t) => t.id)).not.toContain(file.id)
  })

  it("a job set to apply by itself writes at night and leaves the rest on the card", () => {
    useGardenerStore.setState((s) => ({ auto: { ...s.auto, file: true } }))
    const card = runGardenerNight(NOW)!
    expect(card.counts.file).toBe(0)
    expect(task("c")?.lists).toContain("reading")
    expect(loadGardenerVerdicts()).toMatchObject([{ job: "file", verdict: "auto" }])
    expect(runGardenerNight(NOW)).toBeNull()
  })

  it("Accept takes a link to a missing item off the item, and a later pass does not ask again", () => {
    useTaskStore.setState({
      lists: [],
      tasks: [
        item("a", "Ada Lovelace notes", {
          links: [
            { id: "l1", relation: "supported-by", targetId: "gone" },
            { id: "l2", relation: "supported-by", targetId: "gone" },
          ],
        }),
      ],
    })
    const card = runGardenerNow(NOW)
    const one = card.tidyUps.find((t) => t.kind === "unlink")!
    const done = acceptTidyUps([one.id], NOW)
    expect(done.applied.length).toBeGreaterThan(0)
    expect(done.skipped).toEqual([])
    expect(task("a")?.links ?? []).toEqual([])
    expect(useGardenerStore.getState().card?.tidyUps.filter((t) => t.kind === "unlink")).toEqual([])
    expect(useGardenerStore.getState().accepted).toEqual(expect.arrayContaining(["unlink:a:l1", "unlink:a:l2"]))

    useTaskStore.setState({
      tasks: [item("a", "Ada Lovelace notes", { links: [{ id: "l1", relation: "supported-by", targetId: "gone" }] })],
    })
    expect(runGardenerNow(NOW).tidyUps.map((t) => t.id)).not.toContain("unlink:a:l1")
  })

  it("a tidy-up that cannot be written stays on the card", () => {
    useTaskStore.setState({
      lists: [],
      tasks: [item("a", "Ada Lovelace notes", { links: [{ id: "l1", relation: "supported-by", targetId: "gone" }] })],
    })
    const card = runGardenerNow(NOW)
    useTaskStore.setState({ tasks: [] })
    const done = acceptTidyUps(card.tidyUps.map((t) => t.id), NOW)
    expect(done.applied).toEqual([])
    expect(useGardenerStore.getState().card?.tidyUps.map((t) => t.id)).toEqual(card.tidyUps.map((t) => t.id))
  })

  it("a merge keeps both wordings, notes, lists, dates and attributes, and Undo splits them again", () => {
    useTaskStore.setState({
      lists: [list("reading", "Reading"), list("films", "Films")],
      tasks: [
        item("p1", "Help Ada with her passport", { type: "task", lists: ["reading"], notes: "form is on the desk", attributes: { place: "town hall" } }),
        item("p2", "Ada passport stuff", { type: "task", lists: ["films"], notes: "needs two photos", deadline: new Date(2027, 0, 4), attributes: { fee: 40 } }),
      ],
    })
    const card = runGardenerNow(NOW)
    const done = acceptTidyUps(card.tidyUps.filter((t) => t.job === "merge").map((t) => t.id), NOW)
    expect(done.applied).toHaveLength(1)
    const [kept, ...rest] = useTaskStore.getState().tasks
    expect(rest).toEqual([])
    expect(kept!.lists).toEqual(["reading", "films"])
    expect(kept!.attributes).toMatchObject({ place: "town hall", fee: 40 })
    expect(new Date(kept!.deadline!).getFullYear()).toBe(2027)
    for (const said of ["form is on the desk", "needs two photos"]) expect(kept!.notes).toContain(said)
    expect(`${kept!.title}\n${kept!.notes}`).toContain("Help Ada with her passport")
    expect(`${kept!.title}\n${kept!.notes}`).toContain("Ada passport stuff")
    expect(undoLastAction()).toBe(true)
    expect(useTaskStore.getState().tasks).toHaveLength(2)
  })

  it("dates, events, event notes and project gathering are written, and Undo takes them back", () => {
    const day = (d: number) => new Date(2026, 11, d)
    const talk = { id: "e1", title: "Lovelace talk", startTime: "18:00", endTime: "19:00", date: day(20), type: "event" as const, isScheduled: true, description: "bring a pen" }
    useEventStore.setState({ events: [talk] })
    useTaskStore.setState({
      lists: [list("op-list-op1", "PaperMoon")],
      tasks: [
        item("op1", "PaperMoon", { type: "operation" }),
        item("t1", "For paper moon: pick a printer", { type: "task" }),
        item("t2", "renew the lease by jan 4", { type: "task" }),
        item("t3", "iron a shirt for the lovelace talk", { type: "task" }),
        item("t4", "lovelace talk is in room 4", { type: "note" }),
        item("t5", "party at Marilyn's dec 28 7pm", { type: "task" }),
      ],
    })
    const card = runGardenerNow(NOW)
    const mine = card.tidyUps.filter((t) => t.job === "date" || t.job === "project")
    expect(mine.map((t) => t.kind).sort()).toEqual(["event-note", "make-event", "set-date", "to-event", "to-project"])
    expect(acceptTidyUps(mine.map((t) => t.id), NOW).skipped).toEqual([])
    expect(task("t1")?.lists).toEqual(["op-list-op1"])
    expect(new Date(task("t2")!.deadline!).getMonth()).toBe(0)
    expect(task("t3")?.links?.[0]).toMatchObject({ relation: "checklist-of", targetId: "e1" })
    const events = useEventStore.getState().events
    expect(events.find((e) => e.id === "e1")?.description).toBe("bring a pen\n\nlovelace talk is in room 4")
    expect(events.find((e) => e.taskId === "t5")).toMatchObject({ startTime: "19:00", isAllDay: false })
    expect(undoLastAction()).toBe(true)
    expect(useEventStore.getState().events).toEqual([talk])
    expect(task("t1")?.lists).toEqual([])
    expect(task("t2")?.deadline).toBeUndefined()
  })

  it("does nothing while switched off", () => {
    useGardenerStore.setState({ enabled: false })
    expect(runGardenerNight(NOW)).toBeNull()
    expect(useGardenerStore.getState().card).toBeNull()
  })
})
