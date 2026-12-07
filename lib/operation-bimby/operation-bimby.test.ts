import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { peekUndoLabel, undoLastAction } from "@/lib/action-history"
import { useTaskStore } from "@/lib/task-store"
import { OP_REL } from "@/lib/operations"
import { PART_TASK_ATTR, partFormulasAttribute, partInstancesAttribute, readPartInstances } from "@/lib/operation-parts"
import type { Task } from "@/lib/types"
import { phaseAnswer, leftAnswer } from "./answer"
import { checkReply } from "./ask"
import { readDuration, readTell, readWhen, stagesNamed, tokens } from "./read"
import { askOperationBimby, liveWorld } from "./run"
import { operationWorld } from "./world"

// Saturday 2026-12-05, 15:00 local.
const now = new Date(2026, 11, 5, 15, 0)
const STAGES = ["drafted", "mockup", "clean", "package and export", "upload", "uploaded"]
const PARTS = [
  { id: "p-insert", title: "Insert" },
  { id: "p-back", title: "Back and Spine and Behind CD" },
  { id: "p-disc", title: "Disc" },
]

function mirror(part: { id: string; title: string }, stage: string, legacy = false): Task {
  return {
    id: `t-${part.id}-${stage.replace(/ /g, "-")}`,
    description: `${part.title} — ${stage}`,
    stage: "list",
    createdAt: new Date(2026, 10, 1),
    completed: false,
    lists: ["op-list-op1"],
    attributes: legacy ? {} : { [PART_TASK_ATTR.instanceId]: part.id, [PART_TASK_ATTR.role]: "stage", [PART_TASK_ATTR.label]: stage, [PART_TASK_ATTR.operationId]: "op1" },
  }
}

function seed(opts: { phases?: boolean } = {}) {
  const op: Task = {
    id: "op1",
    description: "Lighthouse Record CDs",
    type: "operation",
    stage: "clarified",
    createdAt: new Date(2026, 10, 1),
    completed: false,
    lists: [],
    links: opts.phases
      ? [
          { id: "l1", relation: OP_REL.hasPhase, targetId: "ph1" },
          { id: "l2", relation: OP_REL.hasPhase, targetId: "ph2" },
          { id: "l3", relation: OP_REL.hasPhase, targetId: "ph3" },
        ]
      : [],
    attributes: {
      stage: "active",
      taskListId: "op-list-op1",
      ...partFormulasAttribute([{ id: "k1", name: "Piece", parentFormulaId: null, stages: STAGES, finishSteps: [] }]),
      ...partInstancesAttribute(PARTS.map((p) => ({ id: p.id, formulaId: "k1", title: p.title, parentInstanceId: null, ideas: [], currentStage: "" }))),
    },
  }
  const todos = PARTS.flatMap((p) => STAGES.map((s) => mirror(p, s, p.id === "p-disc")))
  todos.push({ id: "t-wrap", description: "Order shrink wrap", stage: "list", createdAt: now, completed: false, lists: ["op-list-op1"] })
  const phases: Task[] = opts.phases
    ? [
        { id: "ph1", description: "Design", stage: "clarified", createdAt: now, completed: true, lists: [] },
        { id: "ph2", description: "Print files", stage: "clarified", createdAt: now, completed: false, lists: [], links: [{ id: "s1", relation: OP_REL.hasPart, targetId: "st1" }] },
        { id: "ph3", description: "Ship", stage: "clarified", createdAt: now, completed: false, lists: [] },
        { id: "st1", description: "Send to the plant", stage: "list", createdAt: now, completed: false, lists: [] },
      ]
    : []
  useTaskStore.setState({
    tasks: [op, ...todos, ...phases],
    lists: [{ id: "op-list-op1", name: "Lighthouse Record CDs", createdAt: now } as never],
  })
}

const task = (id: string) => useTaskStore.getState().tasks.find((t) => t.id === id)!
const noModel = { call: null, ladder: [] }

beforeEach(() => {
  resetAllStores()
  seed()
})

describe("reading words", () => {
  it("matches stage words loosely but keeps upload apart from uploaded", () => {
    expect(stagesNamed(tokens("all drafts done"), STAGES)).toEqual(["drafted"])
    expect(stagesNamed(tokens("all mockups and drafts"), STAGES).sort()).toEqual(["drafted", "mockup"])
    expect(stagesNamed(tokens("uploads done"), STAGES)).toEqual(["upload"])
    expect(stagesNamed(tokens("everything uploaded"), STAGES)).toEqual(["uploaded"])
    expect(stagesNamed(tokens("packaging and export done"), STAGES)).toEqual(["package and export"])
  })

  it("reads when", () => {
    expect(readWhen("all drafts done (unknown times)", now)).toMatchObject({ date: null, certainty: "unknown" })
    expect(readWhen("finished yesterday", now)).toMatchObject({ date: "2026-12-04", certainty: "estimated" })
    expect(readWhen("just finished the disc", now)).toMatchObject({ date: "2026-12-05", certainty: "exact" })
    expect(readWhen("did it on thursday", now)).toMatchObject({ date: "2026-12-03" })
    expect(readWhen("all mockups done", now)).toMatchObject({ certainty: "unknown" })
  })

  it("reads how long", () => {
    expect(readDuration("worked on this for a few hours")).toMatchObject({ minutes: 180, rough: true })
    expect(readDuration("spent 90 min")).toMatchObject({ minutes: 90, rough: false })
    expect(readDuration("an hour and a half")).toMatchObject({ minutes: 90 })
    expect(readDuration("half an hour")).toMatchObject({ minutes: 30 })
    expect(readDuration("all afternoon")).toMatchObject({ minutes: 180, rough: true })
  })

  it("reads a bulk tell, a part with no stage, and a work sitting", () => {
    const w = liveWorld("op1", now)!
    const bulk = readTell("all drafts done, all mockups done (unknown times)", w, now)
    expect(bulk.done).toHaveLength(6)
    expect(bulk.when.certainty).toBe("unknown")
    const session = readTell("worked on this for a few hours yesterday, finished up the back and it looks great", w, now)
    expect(session.work).toMatchObject({ date: "2026-12-04", minutes: 180, rough: true })
    expect(session.done).toHaveLength(0)
    expect(session.asks.map((a) => a.part)).toEqual(["Back and Spine and Behind CD"])
    const named = readTell("disc clean done", w, now)
    expect(named.done.map((d) => d.id).sort()).toEqual(["t-p-disc-clean", "t-p-disc-drafted", "t-p-disc-mockup"])
    expect(readTell("the disc is not done yet", w, now).done).toHaveLength(0)
    // A plain to-do by its words; the rest of the clause goes on to the model.
    const both = readTell("oiled the shrink wrap order and finished the press check", w, now)
    expect(both.done.map((d) => d.id)).toEqual(["t-wrap"])
    expect(both.loose).toEqual(["oiled the shrink wrap order and finished the press check"])
    expect(readTell("still need to finish the mockups", w, now).done).toHaveLength(0)
  })
})

describe("the world and code answers", () => {
  it("reads older mirrors by their title", () => {
    const w = liveWorld("op1", now)!
    const disc = w.todos.find((t) => t.id === "t-p-disc-clean")!
    expect(disc).toMatchObject({ part: "Disc", partId: "p-disc", stage: "clean" })
  })

  it("answers the phase question by part stages when there are no phases", () => {
    const a = phaseAnswer(liveWorld("op1", now)!)
    expect(a.text).toContain("You are at drafted")
    expect(a.text).toContain("Disc: reached nothing yet, next drafted.")
  })

  it("answers the phase question from phases", () => {
    seed({ phases: true })
    const a = phaseAnswer(liveWorld("op1", now)!)
    expect(a.text).toContain("You are on phase 2 of 3: Print files")
    expect(a.text).toContain("Up next: 3. Ship.")
    expect(a.text).toContain("Done: Design.")
  })

  it("lists what is left by part", () => {
    expect(leftAnswer(liveWorld("op1", now)!).text).toContain("Insert: drafted, mockup, clean, package and export, upload, uploaded.")
  })
})

describe("a turn", () => {
  it("marks every draft and mockup done at an unknown time, moves the parts up, and undoes in one step", async () => {
    const line = await askOperationBimby({ operationId: "op1", thread: [], said: "all drafts done, all mockups done (unknown times)", model: noModel, now })
    expect(line.text).toContain("Marked 6 to-dos done, time unknown.")
    expect(line.by).toBe("code")
    expect(task("t-p-insert-mockup")).toMatchObject({ completed: true, completedCertainty: "unknown" })
    expect(task("t-p-disc-drafted").completed).toBe(true)
    expect(task("t-p-disc-clean").completed).toBe(false)
    const parts = readPartInstances(task("op1").attributes!.partInstances)
    expect(parts.find((p) => p.id === "p-insert")!.currentStage).toBe("mockup")
    expect(line.wrote!.some((l) => l.includes("Insert reached mockup"))).toBe(true)
    expect(peekUndoLabel()).toBe(line.undoLabel)
    undoLastAction()
    expect(task("t-p-insert-mockup").completed).toBe(false)
    expect(readPartInstances(task("op1").attributes!.partInstances).find((p) => p.id === "p-insert")!.currentStage).toBe("")
  })

  it("logs a work sitting with the words as its note and asks how far the back got", async () => {
    const said = "worked on this for a few hours yesterday, finished up the back. the spine type is too small, fix later"
    const line = await askOperationBimby({ operationId: "op1", thread: [], said, model: noModel, now })
    const log = task("op1").timeLogs![0]!
    expect(log).toMatchObject({ date: "2026-12-04", durationMinutes: 180 })
    expect(log.notes).toContain("spine type is too small")
    expect(line.text).toContain("Logged about 3 h on 2026-12-04")
    expect(line.text).toContain("How far did you get on Back and Spine and Behind CD?")
    expect(line.choices![0]).toEqual({ label: "Through drafted", text: "Back and Spine and Behind CD drafted done yesterday" })
    // The tap answer: through clean, on the day said.
    await askOperationBimby({ operationId: "op1", thread: [], said: "Back and Spine and Behind CD clean done yesterday", model: noModel, now })
    expect(task("t-p-back-clean")).toMatchObject({ completed: true, completedCertainty: "estimated" })
    expect(task("t-p-back-clean").completedDate!.getDate()).toBe(4)
    expect(task("t-p-back-package-and-export").completed).toBe(false)
  })

  it("answers the phase question without writing", async () => {
    const line = await askOperationBimby({ operationId: "op1", thread: [], said: "what phase am i on and what are the upcoming phases?", model: noModel, now })
    expect(line.text).toContain("You are at drafted")
    expect(line.wrote).toBeUndefined()
  })

  it("takes a model's done refs only when the words name them", async () => {
    const calls: string[] = []
    const model = {
      ladder: ["fake"],
      call: async (req: { user: string }) => {
        calls.push(req.user)
        return { thought: "t", answer: "Shrink wrap is sorted.", cites: ["T19"], done: ["T19", "T13"] }
      },
    }
    const line = await askOperationBimby({ operationId: "op1", thread: [], said: "sorted the shrinkwrap order with the plant", model: model as never, now })
    expect(calls).toHaveLength(1)
    // T19 is Order shrink wrap (shares "order"); T13 is Disc — drafted (shares nothing) and is dropped.
    expect(task("t-wrap").completed).toBe(true)
    expect(task("t-p-disc-drafted").completed).toBe(false)
    expect(line.wrote).toEqual(["Done (time unknown), from your words: Order shrink wrap"])
    expect(line.by).toBe("model")
  })

  it("checkReply drops unknown refs and refs code already took", () => {
    const w = operationWorld(task("op1"), useTaskStore.getState().tasks, useTaskStore.getState().lists, now)
    const c = checkReply({ answer: "ok", thought: "", cites: ["T1", "Z9"], done: ["T1", "T2"] }, w, "insert drafted and mockup", new Set(["t-p-insert-drafted"]))
    expect(c.ok && c.value.cites).toEqual(["T1"])
    expect(c.ok && c.value.done).toEqual(["t-p-insert-mockup"])
  })
})

describe("to-dos named Part — stage with no part behind them", () => {
  it("reads each name before the dash as a part, stages in list order", async () => {
    const op = { ...task("op1"), attributes: { stage: "active", taskListId: "op-list-op1" } }
    const rows = useTaskStore.getState().tasks.filter((t) => t.id.startsWith("t-p-")).map((t) => ({ ...t, attributes: {} }))
    rows[0] = { ...rows[0]!, completed: true }
    useTaskStore.setState({ tasks: [op, ...rows] })
    const w = liveWorld("op1", now)!
    expect(w.parts.map((p) => [p.title, p.current])).toEqual([
      ["Insert", "drafted"],
      ["Back and Spine and Behind CD", ""],
      ["Disc", ""],
    ])
    expect(phaseAnswer(w).text).toContain("You are at drafted")
    const line = await askOperationBimby({ operationId: "op1", thread: [], said: "all drafts done, all mockups done (unknown times)", model: noModel, now })
    expect(line.text).toContain("Marked 5 to-dos done, time unknown.")
    expect(task("t-p-back-mockup")).toMatchObject({ completed: true, completedCertainty: "unknown" })
  })
})

describe("time counted as the board counts it", () => {
  it("leads with the tracked total and its sources when pens or items add to the sittings", async () => {
    const { timeAnswer } = await import("./answer")
    const w = {
      id: "op", title: "Ferry Map", stage: "active", mission: "", target: "", categories: [], todos: [], phases: [], parts: [], notes: [], today: "2026-12-06",
      work: [{ ref: "W1", date: "2026-12-01", minutes: 3, on: "" }],
      tracked: { total: 125, days: 3, sources: [{ label: "Ferry Map design (pen)", minutes: 122 }, { label: "its own clock and logs", minutes: 3 }] },
    }
    expect(timeAnswer(w as never).text).toBe(
      "2 h 5 min in all on 3 days, counted as the Operations board counts it:\nFerry Map design (pen): 2 h 2 min\nits own clock and logs: 3 min\nSittings logged on it: 3 min, the last on 2026-12-01.",
    )
  })
})
