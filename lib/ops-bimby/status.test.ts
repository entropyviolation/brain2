import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { resetPhoneUndoForTests } from "@/lib/ingest/phone-undo"
import { useTaskStore } from "@/lib/task-store"
import { itemTitle } from "@/lib/item-utils"
import { getPhases } from "@/lib/operations"
import { OPERATION_ATTR, getOperationCategories, resolveOperationPanels } from "@/lib/operation-types"
import type { Task } from "@/lib/types"
import { doingNow, phaseTitle, readMany, readStatus, readTodoItems } from "./status"
import { collectOperationTodoTasks } from "@/lib/operation-parts"
import { resetOpsForTests } from "./run"

const LINE =
  "create 2 new operations, 1 for lighthousefilm and 1 for ferrymap. lighthousefilm status is finished designing and coding (ready for private beta), refining and launching now, ferrymap status mostly works but still needs refinement and redesign before launch. "
const now = new Date(2026, 11, 6, 14)

function item(id: string, title: string, extra: Partial<Task> = {}): Task {
  return { id, description: title, stage: "clarified", createdAt: new Date(2026, 10, 1), completed: false, lists: [], links: [], ...extra }
}

beforeEach(() => {
  resetAllStores()
  resetOpsForTests()
  resetPhoneUndoForTests()
  useBimChatStore.setState({ lines: [], busy: false })
  useTaskStore.setState({ tasks: [] })
})

describe("reading several operations in one line", () => {
  it("reads the names and each one's status", () => {
    expect(readMany(LINE)).toEqual({
      kind: "create-many",
      count: 2,
      ops: [
        { name: "lighthousefilm", status: "finished designing and coding (ready for private beta), refining and launching now" },
        { name: "ferrymap", status: "mostly works but still needs refinement and redesign before launch" },
      ],
    })
  })

  it("reads other ways of naming them", () => {
    expect(readMany("make new projects for Ada Notes, Ferry Map and Storm Log")?.ops.map((o) => o.name)).toEqual(["Ada Notes", "Ferry Map", "Storm Log"])
    expect(readMany("create two operations: one called Ferry Map, another called Storm Log")?.ops.map((o) => o.name)).toEqual(["Ferry Map", "Storm Log"])
    expect(readMany("create a new operation for ferrymap. status is paused")?.ops).toEqual([{ name: "ferrymap", status: "paused" }])
  })

  it("leaves a single thought, and the single create with a name, alone", () => {
    expect(readMany("start a project for my sister")).toBeNull()
    expect(readMany("i need to make 2 projects for school")).toBeNull()
  })
})

describe("a status in words", () => {
  it("is the stage and the phases, done ones first", () => {
    expect(readStatus("finished designing and coding (ready for private beta), refining and launching now")).toEqual({
      stage: "active",
      phases: [
        { title: "Design", done: true },
        { title: "Code", done: true },
        { title: "Private beta", done: false },
        { title: "Refine", done: false },
        { title: "Launch", done: false },
      ],
    })
    expect(readStatus("mostly works but still needs refinement and redesign before launch")).toEqual({
      stage: "active",
      phases: [
        { title: "Build", done: true },
        { title: "Refine", done: false },
        { title: "Redesign", done: false },
        { title: "Launch", done: false },
      ],
    })
  })

  it("reads whole-operation stages", () => {
    expect(readStatus("on hold until spring").stage).toBe("paused")
    expect(readStatus("launched").stage).toBe("done")
    expect(readStatus("just an idea").stage).toBe("planning")
    expect(readStatus("scrapped it").stage).toBe("abandoned")
    expect(readStatus("doesn't work yet, needs debugging").phases).toEqual([{ title: "Debug", done: false }])
  })

  it("names a phase by its verb", () => {
    expect(["designing", "coding", "refinement", "launching", "writing", "shipping", "marketing", "private beta"].map(phaseTitle)).toEqual([
      "Design", "Code", "Refine", "Launch", "Write", "Ship", "Marketing", "Private beta",
    ])
  })
})

describe("in BIM chat", () => {
  it("makes both operations, staged, with their phases and status", async () => {
    // The vault already spells one of them: "LighthouseFilm" on two items, "Lighthouse film" on one.
    useTaskStore.setState({ tasks: [item("i1", "LighthouseFilm"), item("i2", "LighthouseFilm"), item("i3", "Lighthouse film")] })
    const r = await sendToBim(LINE, now, { llm: false })
    expect(r.route).toBe("OPS · create many · code")
    const tasks = useTaskStore.getState().tasks
    const film = tasks.find((t) => t.type === "operation" && itemTitle(t) === "LighthouseFilm")!
    const ferry = tasks.find((t) => t.type === "operation" && itemTitle(t) === "Ferrymap")!
    expect(film && ferry).toBeTruthy()
    for (const op of [film, ferry]) {
      expect(op.attributes?.[OPERATION_ATTR.stage]).toBe("active")
      expect(resolveOperationPanels(op)).toContain("phases")
      expect(getOperationCategories(op)).toEqual(["computer work"])
    }
    const phases = (op: Task) => getPhases(op.id, tasks).map((p) => `${p.completed ? "x" : " "} ${itemTitle(p)}`)
    expect(phases(film)).toEqual(["x Design", "x Code", "  Private beta", "  Refine", "  Launch"])
    expect(phases(ferry)).toEqual(["x Build", "  Refine", "  Redesign", "  Launch"])
    expect(film.noteLog?.at(-1)?.text).toBe("Status: finished designing and coding (ready for private beta), refining and launching now.")
    expect(ferry.noteLog?.at(-1)?.text).toBe("Status: mostly works but still needs refinement and redesign before launch.")
    expect(r.text).toContain("LighthouseFilm: Stage active. Done: Design, Code. Next: Private beta → Refine → Launch.")

    // Undo takes both back in one step.
    const undone = await sendToBim("undo", new Date(now.getTime() + 60_000), { llm: false })
    expect(undone.text).toMatch(/^Undone/)
    expect(useTaskStore.getState().tasks.some((t) => t.type === "operation")).toBe(false)
  })

  it("updates an operation you have instead of making a second", async () => {
    await sendToBim(LINE, now, { llm: false })
    const r = await sendToBim("create 2 new operations, 1 for lighthouse film and 1 for ferrymap. lighthouse film status is finished refining, launching now", new Date(now.getTime() + 60_000), { llm: false })
    expect(r.route).toBe("OPS · create many · had some · code")
    const tasks = useTaskStore.getState().tasks
    expect(tasks.filter((t) => t.type === "operation")).toHaveLength(2)
    // "lighthouse film" found the "Lighthousefilm" made from "lighthousefilm" a minute ago.
    const film = tasks.find((t) => t.type === "operation" && itemTitle(t) === "Lighthousefilm")!
    expect(getPhases(film.id, tasks).map((p) => `${p.completed ? "x" : " "} ${itemTitle(p)}`)).toEqual(["x Design", "x Code", "  Private beta", "x Refine", "  Launch"])
  })
})

// 2026-12-07: one create line with "if it doesn't already exist", a status of things being done, and a quoted
// to-do list (the last quote left open). It had no "called", so no lane read it.
const MERCH =
  `create operation Lighthouse Merch if it doesn't already exist. Current status is making the merch menu website and finishing a ton of design mockups and variations while still also brainstorming more of different types (both proliferating and pruning). Put on to do list for operation "upload and sort new image likes" "add new mockups to the image board" "create design files in photoshop for best designs" "find more photos of the crew (silhouette shots, baby photos)`

describe("create one operation with its status and a to-do list", () => {
  it("reads the name, the status, and each to-do", () => {
    expect(readMany(MERCH)).toEqual({
      kind: "create-many",
      ops: [{
        name: "Lighthouse Merch",
        status: "making the merch menu website and finishing a ton of design mockups and variations while still also brainstorming more of different types (both proliferating and pruning)",
        todos: [
          "Upload and sort new image likes",
          "Add new mockups to the image board",
          "Create design files in photoshop for best designs",
          "Find more photos of the crew (silhouette shots, baby photos)",
        ],
      }],
    })
  })

  it("reads what is being done as open phases, brackets whole", () => {
    expect(doingNow("making the menu site and finishing the mockups while still also brainstorming more (both adding and pruning)")).toEqual([
      "Make the menu site", "Finish the mockups", "Brainstorm more (both adding and pruning)",
    ])
    // A status with phase words keeps the old reading.
    expect(readStatus("mostly works but still needs refinement").phases.map((p) => p.title)).toEqual(["Build", "Refine"])
  })

  it("reads other to-do list shapes", () => {
    expect(readTodoItems("write the pilot, cast it (two leads, one cameo); book a room")).toEqual(["Write the pilot", "Cast it (two leads, one cameo)", "Book a room"])
    expect(readMany("create operation Ferry Map. to do: draw the routes, price the tickets")?.ops).toEqual([{ name: "Ferry Map", todos: ["Draw the routes", "Price the tickets"] }])
    expect(readMany("create new operation Ferry Map unless it's already there")?.ops).toEqual([{ name: "Ferry Map" }])
  })

  it("makes it once in BIM chat, with phases, status and to-dos, and a second send doubles nothing", async () => {
    const r = await sendToBim(MERCH, now, { llm: false })
    expect(r.route).toBe("OPS · create many · code")
    const read = () => {
      const tasks = useTaskStore.getState().tasks
      const ops = tasks.filter((t) => t.type === "operation")
      const op = ops[0]!
      return {
        ops: ops.map(itemTitle),
        stage: op.attributes?.[OPERATION_ATTR.stage],
        phases: getPhases(op.id, tasks).map((p) => `${p.completed ? "x" : " "} ${itemTitle(p)}`),
        todos: collectOperationTodoTasks(op.id, tasks, null).filter((t) => !t.completed).map(itemTitle),
        notes: (op.noteLog ?? []).map((n) => n.text),
      }
    }
    const first = read()
    expect(first.ops).toEqual(["Lighthouse Merch"])
    expect(first.stage).toBe("active")
    expect(first.phases).toEqual([
      "  Make the merch menu website",
      "  Finish a ton of design mockups and variations",
      "  Brainstorm more of different types (both proliferating and pruning)",
    ])
    expect(first.todos).toEqual([
      "Upload and sort new image likes",
      "Add new mockups to the image board",
      "Create design files in photoshop for best designs",
      "Find more photos of the crew (silhouette shots, baby photos)",
    ])
    expect(first.notes).toEqual([`Status: ${readMany(MERCH)!.ops[0]!.status}.`])
    expect(r.text).toContain("On Lighthouse Merch's To do (4):")

    const again = await sendToBim(MERCH, new Date(now.getTime() + 60_000), { llm: false })
    expect(again.route).toBe("OPS · create many · had some · code")
    const second = read()
    expect(second.ops).toEqual(["Lighthouse Merch"])
    expect(second.phases).toEqual(first.phases)
    expect(second.todos).toEqual(first.todos)
    expect(again.text).toContain("Already on its To do, kept:")

    // Each send is one undo step.
    await sendToBim("undo", new Date(now.getTime() + 120_000), { llm: false })
    await sendToBim("undo", new Date(now.getTime() + 180_000), { llm: false })
    expect(useTaskStore.getState().tasks.some((t) => t.type === "operation")).toBe(false)
  })
})
