import { beforeEach, describe, expect, it } from "vitest"
import { undoLastAction } from "@/lib/action-history"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { resetPhoneUndoForTests } from "@/lib/ingest/phone-undo"
import { operationTime } from "@/lib/operation-links"
import { OPERATION_ATTR, readOperationBrief } from "@/lib/operation-types"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { createOperation } from "@/components/Operations/operation-actions"
import { resetAllStores } from "@/tests/test-utils"
import { createListItem, itemTitle } from "@/lib/item-utils"
import { linkOperationLists } from "@/lib/operation-list-links"
import { workspacePanels } from "@/lib/operation-extra-panels"
import { readSnapshot, snapshotMinutes } from "./snapshot"
import { resetSnapshotPending } from "./snapshot-run"
import { planTaskStatuses } from "./task-status"
import { resetOpsForTests } from "./run"

const now = new Date(2026, 11, 14, 0, 40)

const DUMP = `Here’s a ~24h snapshot (from roughly Dec 13 ~12:30 PM through now, Dec 14 ~12:36 AM), based on git history. Times are Pacific.

State of the repo
main is 10 commits ahead of origin/main (last push was ~10:11 PM Dec 13).

Committed on main (chronological themes)
~Time	What
~4:15 PM
Batch: regret log on missed tasks; Rewards module desk.
~4:36 PM
BIM review fixes (cancel/errand, Cycle/Recap BIMBY).
~6:54 PM
Self-ask BIMBY for important todos.
~9:03 PM
Stream (streamOf / day spine) and Self-claim.
~9:12 PM
Open loops from Stream.
~10:11 PM
Correct BIMBY and the relay upload. This is what’s on origin/main.
~10:12–10:30 PM
Blind map, Calendar as a Stream source, and the Gardener.

Committed but not on main (local branches, ~10:44–10:45 PM)
claude/s7-charge: Charge (S7) — behavioral charge counts.
claude/s13-selves: Selves and Mirror.
claude/episodes: Episodes, off by default.

Uncommitted on main (wip, by mtime)
~10:41–10:45 PM
lib/threads and the memory graph.
~11:19–11:28 PM
Lists helper: hide and show view features.
~midnight–12:26 AM
Operations expansion: Deadlines, Library, People, Shop, and the setup flow.
~12:11 AM–now
Smaller touches: report BIMBY, relay drain, release scripts.

One-line takeaway
In the last day the repo got a Self-image and Stream stack on main, three milestones still on branches, and overnight work on Operations.`

const LINE = `use the following to update notes info status activity log and add timeblocks and notes for Brain2 operation:\n${DUMP}`

const SPANS = [
  "2026-12-13 975-996",
  "2026-12-13 996-1041",
  "2026-12-13 1134-1179",
  "2026-12-13 1263-1272",
  "2026-12-13 1272-1331",
  "2026-12-13 1331-1332",
  "2026-12-13 1332-1350",
  "2026-12-13 1361-1365",
  "2026-12-13 1399-1408",
  "2026-12-14 0-36",
]

beforeEach(() => {
  resetAllStores()
  resetOpsForTests()
  resetSnapshotPending()
  resetPhoneUndoForTests()
  useBimChatStore.setState({ lines: [], busy: false })
  useTaskStore.setState({ tasks: [] })
})

describe("reading a day snapshot", () => {
  it("reads the takeaway, the state, and every stamp", () => {
    const plan = readSnapshot(LINE, now)
    expect(plan?.name).toBe("Brain2")
    expect(plan?.status.startsWith("In the last day the repo got a Self-image")).toBe(true)
    expect(plan?.info).toContain("10 commits ahead")
    expect(plan?.info).toContain("24h snapshot")
    expect(plan?.sittings).toHaveLength(12)
    expect(plan?.sittings.some((s) => s.text.includes("Charge"))).toBe(true)
    expect(plan?.sittings.find((s) => s.text.includes("Batch"))?.endWhy).toBe("next")
    expect(plan?.sittings.find((s) => s.text.includes("Self-ask"))?.endWhy).toBe("estimated")
    expect(plan?.spans.map((s) => `${s.date} ${s.startMin}-${s.endMin}`)).toEqual(SPANS)
    expect(snapshotMinutes(plan!)).toBe(247)
  })

  it("leaves a question and a short line alone", () => {
    expect(readSnapshot("where am I with Brain2?", now)).toBeNull()
    expect(readSnapshot("use the following to update notes and status for Brain2 operation: still planning the glaze", now)).toBeNull()
  })
})

describe("matching to-dos and list folders", () => {
  it("writes a clear title and asks when two to-dos are as close", () => {
    const plan = planTaskStatuses(
      [
        { text: "Rewards module desk", where: "On main" },
        { text: "BIM chat review", where: "On main" },
      ],
      [
        { id: "a", title: "polish the rewards desk" },
        { id: "b", title: "BIM chat review proposals" },
        { id: "c", title: "BIM chat review shortcuts" },
      ],
    )
    expect(plan.sure.map((row) => row.taskId)).toEqual(["a"])
    expect(plan.sure[0]?.status).toBe("On main — Rewards module desk")
    expect(plan.ask.map((row) => row.text)).toEqual(["BIM chat review"])
    expect(plan.ask[0]?.options.map((row) => row.id).sort()).toEqual(["b", "c"])
  })

  it("keeps the larger folder when the other only repeats its lists", () => {
    const link = linkOperationLists(
      "Brain2",
      [
        { id: "big", name: "brain2", listIds: ["docs", "soon", "__all-items__big"] },
        { id: "small", name: "Brain 2", listIds: ["__all-items__small", "docs"] },
        { id: "plan", name: "Brain2 — Field plan Lists", listIds: ["template"] },
      ],
      [
        { id: "docs", name: "docs" },
        { id: "soon", name: "soon" },
        { id: "template", name: "template" },
        { id: "own", name: "Brain2" },
      ],
      ["own"],
    )
    expect(link.ask).toBeUndefined()
    expect(link.folderId).toBe("big")
    expect(link.listIds).toEqual(["docs", "soon"])
  })
})

describe("writing it onto the operation", () => {
  it("sets status, info, notes, the log, and blocks, and does not paint over a block already there", async () => {
    const created = createOperation("Brain2")
    useTaskStore.getState().addList({ id: "todo-1", name: "To do", color: "#888", createdAt: new Date() })
    useTaskStore.getState().addList({ id: "docs-1", name: "docs", color: "#888", createdAt: new Date() })
    useTaskStore.getState().addFolder({ id: "f-big", name: "brain2", createdAt: new Date(), listIds: ["docs-1", "__all-items__f-big"] })
    useTaskStore.getState().addFolder({ id: "f-small", name: "Brain 2", createdAt: new Date(), listIds: ["__all-items__f-small", "docs-1"] })
    useTaskStore.getState().addTask(createListItem("polish the rewards desk", ["todo-1"]))
    useTaskStore.getState().updateTask({
      ...created,
      attributes: { ...(created.attributes ?? {}), [OPERATION_ATTR.taskListId]: "todo-1", [OPERATION_ATTR.panels]: ["home", "phases", "log"] },
    })
    useTimeTrackingStore.getState().paintMinutes("2026-12-13", "activity", 16 * 60 + 15, 16 * 60 + 36, "act-work", undefined, undefined, undefined, { title: "Work" })
    const reply = await sendToBim(LINE, now, { llm: false })
    expect(reply.route).toBe("OPS · snapshot · code")
    expect(reply.text).not.toContain("Noted on today's Tracking")

    const op = useTaskStore.getState().tasks.find((t) => itemTitle(t) === "Brain2")!
    expect(readOperationBrief(op).startsWith("In the last day")).toBe(true)
    expect(op.notes).toContain("10 commits ahead")
    expect(op.attributes?.[OPERATION_ATTR.stage]).toBe("active")
    expect(op.noteLog?.some((n) => n.text.startsWith("Status:"))).toBe(true)
    expect(op.noteLog?.some((n) => n.text.includes("Batch:"))).toBe(true)
    expect(op.noteLog?.some((n) => n.text.includes("Charge"))).toBe(true)
    expect(op.noteLog?.some((n) => n.text.includes("24h snapshot"))).toBe(true)
    expect(op.timeLogs?.map((row) => `${row.date} ${row.startTime}-${row.endTime}`)).toEqual([
      "2026-12-13 16:15-16:36",
      "2026-12-13 16:36-17:21",
      "2026-12-13 18:54-19:39",
      "2026-12-13 21:03-21:12",
      "2026-12-13 21:12-22:11",
      "2026-12-13 22:11-22:12",
      "2026-12-13 22:12-22:30",
      "2026-12-13 22:41-22:45",
      "2026-12-13 23:19-23:28",
      "2026-12-14 00:00-00:36",
    ])

    const { entries, scopes } = useTimeTrackingStore.getState()
    const work = entries.find((e) => e.penId === "act-work" && e.date === "2026-12-13" && e.startMin <= 16 * 60 + 20 && e.endMin > 16 * 60 + 20)
    expect(work?.endMin).toBeGreaterThanOrEqual(16 * 60 + 36)
    const penId = String(op.attributes?.[OPERATION_ATTR.trackingPenId])
    const painted = entries.filter((e) => e.penId === penId)
    expect(painted.some((e) => e.date === "2026-12-13" && e.startMin <= 16 * 60 + 20 && e.endMin > 16 * 60 + 20)).toBe(false)
    const block = painted.find((e) => e.startMin === 16 * 60 + 36 && e.clockCertainty === "estimated")
    expect(block?.title).toBe("Brain2")
    expect(block?.notes).toContain("BIM review fixes")
    const reward = useTaskStore.getState().tasks.find((t) => itemTitle(t) === "polish the rewards desk")
    expect(reward?.attributes?.["item-status"]).toBe("On main — Rewards module desk")
    expect(reward?.noteLog?.some((n) => n.text.includes("Rewards module desk"))).toBe(true)
    expect(op.attributes?.[OPERATION_ATTR.listFolderId]).toBe("f-big")
    expect(op.attributes?.[OPERATION_ATTR.linkedListIds]).toEqual(["docs-1"])
    expect(workspacePanels(op)).toEqual(expect.arrayContaining(["tasks", "lists"]))
    expect(operationTime(op, useTaskStore.getState().tasks, scopes, entries).total).toBe(247)

    const again = await sendToBim(LINE, now, { llm: false })
    expect(again.text).toContain("Notes were already there.")
    const after = useTaskStore.getState().tasks.find((t) => t.id === op.id)!
    expect(after.timeLogs).toHaveLength(10)
    expect(after.noteLog).toHaveLength(op.noteLog!.length)
    expect(useTimeTrackingStore.getState().entries.filter((e) => e.penId === penId)).toHaveLength(painted.length)

    expect(undoLastAction()).toBe(true)
    expect(undoLastAction()).toBe(true)
    const undone = useTaskStore.getState().tasks.find((t) => t.id === op.id)!
    expect(readOperationBrief(undone)).toBe("")
    expect(undone.timeLogs ?? []).toHaveLength(0)
    expect(useTimeTrackingStore.getState().entries.some((e) => e.penId === penId)).toBe(false)
  })

  it("says when the operation is missing, and asks which when two fit", async () => {
    const missing = await sendToBim(LINE, now, { llm: false })
    expect(missing.text).toContain("I don't have an operation called Brain2.")
    createOperation("North Atlas")
    createOperation("South Atlas")
    const which = await sendToBim(`update notes, info, status, the activity log, and add timeblocks and notes for Atlas operation:\n${DUMP}`, now, { llm: false })
    expect(which.route).toBe("OPS · snapshot · which · code")
    expect(which.choices?.map((c) => c.label).sort()).toEqual(["North Atlas", "South Atlas"])
    expect(useTaskStore.getState().tasks.find((t) => itemTitle(t) === "North Atlas")?.timeLogs ?? []).toHaveLength(0)
  })
})
