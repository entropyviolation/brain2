import { beforeEach, describe, expect, it } from "vitest"
import { peekUndoLabel, undoLastAction } from "@/lib/action-history"
import { deadlineItems } from "@/lib/operation-deadlines"
import { partInstancesAttribute } from "@/lib/operation-parts"
import { OPERATION_ATTR } from "@/lib/operation-types"
import { getPhases } from "@/lib/operations"
import { workspacePanels } from "@/lib/operation-extra-panels"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { resetAllStores } from "@/tests/test-utils"
import { askOperationBimby } from "./run"
import { milestonesIn, phasesInBrief, planOptimalPanels, readOptimalPanelsAsk, type PanelFacts } from "./panels"

const now = new Date(2026, 11, 16, 12)
const noModel = { call: null, ladder: [] }
const BRIEF =
  "Launch the card press by Friday Dec 18, sell the films through Dec 24, then switch the film to New Year through Dec 31."

function facts(over: Partial<PanelFacts> = {}): PanelFacts {
  return {
    openTodos: 0,
    doneTodos: 0,
    phases: 0,
    parts: 0,
    deadlines: 0,
    shop: 0,
    people: 0,
    library: 0,
    resources: 0,
    sittings: 0,
    extraLists: 0,
    places: 0,
    brief: "",
    on: ["home", "docs", "bimby"],
    ...over,
  }
}

function op(extra: Partial<Task> = {}): Task {
  return {
    id: "op1",
    description: "Holiday film cards",
    type: "operation",
    stage: "clarified",
    createdAt: now,
    completed: false,
    lists: [],
    links: [{ id: "ph-link", relation: "has-phase", targetId: "ph1" }],
    attributes: {
      [OPERATION_ATTR.stage]: "planning",
      [OPERATION_ATTR.panels]: ["home", "docs", "bimby"],
      [OPERATION_ATTR.taskListId]: "op-list-op1",
      [OPERATION_ATTR.operationBrief]: "A paid film-card launch, already broken into the work.",
      ...partInstancesAttribute([
        { id: "part1", formulaId: "kind1", title: "Rush", parentInstanceId: null, ideas: [] },
      ]),
    },
    ...extra,
  }
}

beforeEach(() => resetAllStores())

describe("reading the ask", () => {
  it("hears the order and a question, and leaves a single panel retune alone", () => {
    expect(readOptimalPanelsAsk("create and populate all of the optimal panels for this operation")).toBe("do")
    expect(readOptimalPanelsAsk("populate the panels")).toBe("do")
    expect(readOptimalPanelsAsk("set up the right panels for this")).toBe("do")
    expect(readOptimalPanelsAsk("which panels should this operation have?")).toBe("ask")
    expect(readOptimalPanelsAsk("all drafts done, all mockups done")).toBeNull()
    expect(readOptimalPanelsAsk("add a demos panel that takes audio")).toBeNull()
    expect(readOptimalPanelsAsk("turn off phases")).toBeNull()
  })
})

describe("the plan", () => {
  it("turns on the panels the rows already live in", () => {
    const plan = planOptimalPanels(
      facts({ openTodos: 62, phases: 9, parts: 28, deadlines: 7, brief: BRIEF }),
      now,
    )
    expect(plan.turnOn).toEqual(["tasks", "phases", "parts", "queue", "deadlines"])
    expect(plan.deadlines).toEqual([])
    expect(plan.phases).toEqual([])
    expect(plan.wanted).not.toContain("people")
    expect(plan.wanted).not.toContain("shop")
  })

  it("reads deadlines and phases from a short brief when those instruments are empty", () => {
    expect(milestonesIn(BRIEF, now).map((row) => [row.name, row.date])).toEqual([
      ["Launch the card press", "2026-12-18"],
      ["Sell the films", "2026-12-24"],
      ["Switch the film to New Year", "2026-12-31"],
    ])
    expect(phasesInBrief(BRIEF)).toEqual([
      "Launch the card press",
      "Sell the films",
      "Switch the film to New Year",
    ])
    const plan = planOptimalPanels(facts({ brief: BRIEF }), now)
    expect(plan.turnOn).toEqual(["phases", "deadlines"])
    expect(plan.deadlines).toHaveLength(3)
    expect(plan.phases).toHaveLength(3)
  })

  it("leaves a bare operation alone", () => {
    expect(planOptimalPanels(facts(), now).turnOn).toEqual([])
  })
})

describe("writing", () => {
  it("turns the filled panels on, and undo takes them back", async () => {
    useTaskStore.setState({
      tasks: [
        op(),
        { id: "todo1", description: "Pick the name and domain", stage: "list", createdAt: now, completed: false, lists: ["op-list-op1"] },
        { id: "ph1", description: "Launch", stage: "clarified", createdAt: now, completed: false, lists: [] },
        {
          id: "dl1",
          title: "Go live",
          description: "Go live",
          type: "item",
          stage: "clarified",
          createdAt: now,
          completed: false,
          lists: [],
          attributes: { deadlineFor: "op1", deadlineOn: "2026-12-18" },
        },
      ],
      lists: [{ id: "op-list-op1", name: "Holiday film cards", createdAt: now } as never],
    })
    const line = await askOperationBimby({
      operationId: "op1",
      thread: [],
      said: "create and populate all of the optimal panels for this operation",
      model: noModel,
      now,
    })
    expect(line.by).toBe("code")
    expect(line.wrote?.[0]).toBe("Panels on: To do, Phases, Parts, Queue rail, Deadlines")
    expect(workspacePanels(useTaskStore.getState().tasks.find((task) => task.id === "op1"))).toEqual([
      "home",
      "tasks",
      "phases",
      "parts",
      "docs",
      "bimby",
      "queue",
      "deadlines",
    ])
    expect(deadlineItems(useTaskStore.getState().tasks, "op1")).toHaveLength(1)
    expect(peekUndoLabel()).toBe(line.undoLabel)
    undoLastAction()
    expect(workspacePanels(useTaskStore.getState().tasks.find((task) => task.id === "op1"))).toEqual(["home", "docs", "bimby"])

    const again = await askOperationBimby({
      operationId: "op1",
      thread: [],
      said: "populate the optimal panels",
      model: noModel,
      now,
    })
    expect(again.wrote?.[0]).toBe("Panels on: To do, Phases, Parts, Queue rail, Deadlines")
    const held = await askOperationBimby({
      operationId: "op1",
      thread: [],
      said: "which panels should this operation have?",
      model: noModel,
      now,
    })
    expect(held.wrote).toBeUndefined()
    expect(held.text).toMatch(/already match/)
  })

  it("files the brief into deadlines and phases when those rows are missing", async () => {
    useTaskStore.setState({
      tasks: [
        op({
          links: [],
          attributes: {
            [OPERATION_ATTR.panels]: ["home", "docs", "bimby"],
            [OPERATION_ATTR.operationBrief]: BRIEF,
          },
        }),
      ],
      lists: [],
    })
    const line = await askOperationBimby({
      operationId: "op1",
      thread: [],
      said: "create and populate all of the optimal panels for this operation",
      model: noModel,
      now,
    })
    expect(line.wrote).toEqual([
      "Panels on: Phases, Deadlines",
      "Phase: Launch the card press",
      "Phase: Sell the films",
      "Phase: Switch the film to New Year",
      "Deadline: Launch the card press (2026-12-18)",
      "Deadline: Sell the films (2026-12-24)",
      "Deadline: Switch the film to New Year (2026-12-31)",
    ])
    const tasks = useTaskStore.getState().tasks
    expect(getPhases("op1", tasks).map((phase) => phase.description)).toEqual([
      "Launch the card press",
      "Sell the films",
      "Switch the film to New Year",
    ])
    expect(deadlineItems(tasks, "op1").map((item) => item.title)).toEqual([
      "Launch the card press",
      "Sell the films",
      "Switch the film to New Year",
    ])
    const twice = await askOperationBimby({
      operationId: "op1",
      thread: [],
      said: "create and populate all of the optimal panels for this operation",
      model: noModel,
      now,
    })
    expect(twice.wrote).toBeUndefined()
    expect(deadlineItems(useTaskStore.getState().tasks, "op1")).toHaveLength(3)
    expect(getPhases("op1", useTaskStore.getState().tasks)).toHaveLength(3)
  })
})
