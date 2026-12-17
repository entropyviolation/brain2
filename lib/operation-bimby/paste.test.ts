import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { peekUndoLabel, undoLastAction } from "@/lib/action-history"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { resetAllStores } from "@/tests/test-utils"
import type { Task } from "@/lib/types"
import { askOperationBimby } from "./run"
import { classifyPaste, readWorkLog } from "./paste"

const now = new Date(2026, 11, 16, 20, 30)

const LOG = `Evening (your work)
18:10–18:11 · Stage, commit, push. This made the speech fix.
18:14–19:49 · Adderall line. Steps left open for days now go to a new tidy key.
18:24–18:27 · Knowledge-graph integrity. Be loose about capture and strict about facts.
18:29–18:43 · UI critique. It signed in as testpilot and went through the rooms.
19:45 · iPhone crash on launch. The crash is fixed and you confirmed it works.
Ongoing since yesterday 18:51 · Could this apply here? The shadow check is still running.
20:16–now · Stage and commit. It is committing the current changes.`

const PLAN = `Lighthouse Film premiere: launch plan
Summary
Premiere the short by Friday Mar 12 and sell tickets through the week.
Guardrails
1. Credit every crew member before the doors open on Thursday.
2. Describe the music plainly for the program.
3. Keep the stills in one folder.
Rollout
Send the poster to the printer.
Build the ticket page by noon.
Ship the trailer.
Book the room.`

const NOTE = `Notes from the print shop

${"The keeper talked about the storm and the lamp for a long while, and nothing in it was a task. ".repeat(8)}
The lamp stays on the bench.
The storm is just the story.
No list, no deadline, no clock.
That is the whole note.
Leave it as notes.`

const RESOURCE = `Reading
https://example.com/a lamp notes
https://example.com/b storm notes
https://example.com/c keeper notes
A page of links to come back to, not a plan.
More lines so this is a paste.
And one more line under those.`

function todo(id: string, description: string): Task {
  return { id, description, stage: "list", createdAt: now, completed: false, lists: ["op-list-op1"] }
}

afterEach(() => {
  vi.unstubAllEnvs()
})

beforeEach(() => {
  resetAllStores()
  const op: Task = {
    id: "op1",
    description: "Lighthouse Record CDs",
    type: "operation",
    stage: "clarified",
    createdAt: now,
    completed: false,
    lists: [],
    attributes: { stage: "active", taskListId: "op-list-op1" },
  }
  useTaskStore.setState({
    tasks: [op, todo("t-speech", "Speech fix"), todo("t-crash", "Fix the iPhone crash"), todo("t-commit", "Commit the current changes"), todo("t-wrap", "Order shrink wrap")],
    lists: [{ id: "op-list-op1", name: "Lighthouse Record CDs", createdAt: now } as never],
  })
})

const task = (id: string) => useTaskStore.getState().tasks.find((row) => row.id === id)!

describe("classifying a paste", () => {
  it("tells a log, a plan, notes, a resource, an update, and a short line apart", () => {
    expect(classifyPaste(LOG)).toBe("log")
    expect(classifyPaste(PLAN)).toBe("plan")
    expect(classifyPaste(NOTE)).toBe("note")
    expect(classifyPaste(RESOURCE)).toBe("resource")
    expect(classifyPaste("Status update\nThe glaze tests are done. The kiln is still waiting on a shelf, and the rest of this note is only where things stand today.")).toBe("update")
    expect(classifyPaste("all drafts done, all mockups done (unknown times)")).toBe("line")
  })

  it("reads the clocked sittings, including one that started yesterday and one that runs until now", () => {
    const { sittings } = readWorkLog(LOG, now)
    const speech = sittings.find((sitting) => sitting.text.includes("speech fix"))
    expect(speech).toMatchObject({ date: "2026-12-16", startMin: 18 * 60 + 10, endMin: 18 * 60 + 11, endWhy: "range" })
    const ongoing = sittings.find((sitting) => sitting.text.startsWith("Ongoing."))
    expect(ongoing).toMatchObject({ date: "2026-12-15", startMin: 18 * 60 + 51, endMin: 19 * 60 + 36, endWhy: "estimated" })
    const open = sittings.find((sitting) => sitting.text.includes("committing"))
    expect(open?.endWhy).toBe("now")
    expect(open?.endMin).toBe(20 * 60 + 30)
  })
})

describe("filing a work log", () => {
  it("paints time blocks, keeps the notes, marks the matching to-dos done, and does not file it twice", async () => {
    const reply = await askOperationBimby({ operationId: "op1", thread: [], said: LOG, now, model: { call: null, ladder: [] } })
    expect(reply.plan).toBeUndefined()
    expect(reply.text).toContain("work log")
    expect(reply.undoLabel).toBe("Operation BIMBY: work log on Lighthouse Record CDs")

    const speech = task("t-speech")
    expect(speech.completed).toBe(true)
    expect(speech.completedCertainty).toBe("exact")
    expect(speech.completedDate).toEqual(new Date(2026, 11, 16, 18, 11))

    const crash = task("t-crash")
    expect(crash.completed).toBe(true)
    expect(crash.completedDate).toEqual(new Date(2026, 11, 16, 20, 16))

    expect(task("t-commit").completed).toBe(false)
    expect(task("t-wrap").completed).toBe(false)

    const op = task("op1")
    expect(op.timeLogs?.some((row) => row.activityLabel === "Stage, commit, push" && row.notes?.includes("speech fix"))).toBe(true)
    expect(op.timeLogs?.some((row) => row.date === "2026-12-15" && row.startTime === "18:51")).toBe(true)
    expect(op.noteLog?.some((row) => row.text.includes("speech fix"))).toBe(true)

    const blocks = useTimeTrackingStore.getState().entries.filter((entry) => entry.taskId === "op1")
    expect(blocks.length).toBeGreaterThan(0)
    expect(blocks.some((entry) => entry.startMin === 18 * 60 + 10 && entry.endMin === 18 * 60 + 11 && (entry.notes ?? "").includes("speech fix"))).toBe(true)
    expect(blocks.some((entry) => (entry.notes ?? "").includes("Knowledge-graph") || entry.title?.includes("Knowledge-graph"))).toBe(true)

    const again = await askOperationBimby({ operationId: "op1", thread: [], said: LOG, now, model: { call: null, ladder: [] } })
    expect(again.undoLabel).toBeUndefined()
    expect(again.text).toContain("already filed")
    expect(task("op1").timeLogs?.filter((row) => row.id.startsWith("op-worklog-")).length).toBe(op.timeLogs?.filter((row) => row.id.startsWith("op-worklog-")).length)

    expect(peekUndoLabel()).toBe(reply.undoLabel)
    undoLastAction()
    expect(task("t-speech").completed).toBe(false)
    expect(task("op1").timeLogs?.some((row) => row.id.startsWith("op-worklog-")) ?? false).toBe(false)
    expect(useTimeTrackingStore.getState().entries.filter((entry) => entry.taskId === "op1")).toHaveLength(0)
  })

  it("undo still removes the sittings when the pre-image task was mutated after the write", async () => {
    const before = task("op1")
    const reply = await askOperationBimby({ operationId: "op1", thread: [], said: LOG, now, model: { call: null, ladder: [] } })
    expect(reply.undoLabel).toBeTruthy()
    const filed = task("op1")
    before.noteLog = filed.noteLog
    before.timeLogs = filed.timeLogs
    before.attributes = filed.attributes
    undoLastAction()
    expect(task("op1").timeLogs?.some((row) => row.id.startsWith("op-worklog-")) ?? false).toBe(false)
    expect(task("op1").noteLog?.some((row) => row.text.includes("speech fix")) ?? false).toBe(false)
    expect(useTimeTrackingStore.getState().entries.filter((entry) => entry.taskId === "op1")).toHaveLength(0)
  })

  it("undo removes the sittings and notes on the next turn, the way the browser restores tasks", async () => {
    vi.stubEnv("NODE_ENV", "development")
    const reply = await askOperationBimby({ operationId: "op1", thread: [], said: LOG, now, model: { call: null, ladder: [] } })
    expect(task("op1").timeLogs?.some((row) => row.id.startsWith("op-worklog-"))).toBe(true)
    expect(reply.undoLabel).toBeTruthy()
    undoLastAction()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(task("op1").timeLogs?.some((row) => row.id.startsWith("op-worklog-")) ?? false).toBe(false)
    expect(task("op1").noteLog?.some((row) => row.text.includes("speech fix")) ?? false).toBe(false)
    expect(task("t-speech").completed).toBe(false)
    expect(useTimeTrackingStore.getState().entries.filter((entry) => entry.taskId === "op1")).toHaveLength(0)
  })

  it("keeps notes and a resource off the to-do list, and an update can mark one done", async () => {
    const notes = await askOperationBimby({ operationId: "op1", thread: [], said: NOTE, now, model: { call: null, ladder: [] } })
    expect(notes.plan).toBeUndefined()
    expect(notes.text).toContain("notes")
    expect(task("op1").noteLog?.some((row) => row.text.includes("print shop"))).toBe(true)
    expect(task("t-wrap").completed).toBe(false)

    const links = await askOperationBimby({ operationId: "op1", thread: [], said: RESOURCE, now, model: { call: null, ladder: [] } })
    expect(links.text).toContain("resource")
    expect(task("op1").noteLog?.some((row) => row.text.startsWith("Resource:"))).toBe(true)

    const update = await askOperationBimby({
      operationId: "op1",
      thread: [],
      said: "Status update\nOrder shrink wrap is done. The rest of the run is still on the bench and this note is only to say where things stand.",
      now,
      model: { call: null, ladder: [] },
    })
    expect(update.text).toContain("update")
    expect(task("t-wrap").completed).toBe(true)
    expect(task("t-speech").completed).toBe(false)
  })
})
