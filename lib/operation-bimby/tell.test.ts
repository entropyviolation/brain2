import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { peekUndoLabel, undoLastAction } from "@/lib/action-history"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { askOperationBimby } from "./run"
import { BUDGET_ATTR, budgetListId } from "./status-update-apply"
import { readBudgetTell, readTodoTell } from "./tell"
import type { OpWorld } from "./world"

const now = new Date(2026, 11, 18, 21, 0)

function world(overrides: Partial<OpWorld> = {}): OpWorld {
  return {
    id: "op1",
    title: "Holiday Reels",
    stage: "active",
    mission: "",
    target: "",
    categories: [],
    todos: [],
    phases: [],
    parts: [],
    work: [],
    notes: [],
    budget: [],
    brief: "",
    today: "2026-12-18",
    ...overrides,
  }
}

describe("reading a conversational to-do tell", () => {
  it("adds the thing named and the thing after 'and also', with the pronoun resolved", () => {
    const t = readTodoTell("now its saying i have to add anthropic key so add that to to-do and also testing what the anthropic step is even doing", world(), now)
    expect(t?.todos).toEqual(["Anthropic key", "Testing what the anthropic step is even doing"])
    expect(t?.target).toBeUndefined()
  })

  it("splits a 'next -' run on verb conjunctions, drops filler, and lifts out the deadline", () => {
    const said = "next - gotta set up new meta account and then get those ad campaigns running asappppp and also generate some good cute funny cool perfect mockups to post on tiktok hella and create a good watermark for video end. Definitely want it UP and available for sale by bedtime tonight!"
    const t = readTodoTell(said, world(), now)
    expect(t?.todos).toEqual([
      "Set up new meta account",
      "Get those ad campaigns running",
      "Generate some good cute funny cool perfect mockups to post on tiktok",
      "Create a good watermark for video end",
    ])
    expect(t?.target).toMatchObject({ name: "UP and available for sale", date: "2026-12-18" })
  })

  it("reads a long marketing intention dump into steps without losing any", () => {
    const said = "next for holiday reels: get good stills and turn those into cute good videos using midjourney. Add a watermark at the end and turn into ads and post on tiktok account (implied step make tiktok account and instagram lol). Post a lot, ideally like 50 total posts. maybe 100 including ig reels and youtube shorts. Free advertising. Do it with famous people and viral stuff like the h3 stuff or other such things"
    const t = readTodoTell(said, world(), now)
    expect(t).not.toBeNull()
    expect(t!.todos[0]).toBe("Get good stills")
    for (const want of [
      "Turn those into cute good videos using midjourney",
      "Add a watermark at the end",
      "Turn into ads",
      "Post on tiktok account (implied step make tiktok account and instagram lol)",
      "Post a lot, ideally like 50 total posts",
    ]) expect(t!.todos).toContain(want)
  })

  it("leaves questions, completions, and plain statements alone", () => {
    expect(readTodoTell("how much have I spent on this?", world(), now)).toBeNull()
    expect(readTodoTell("finish the mockups", world(), now)).toBeNull()
    expect(readTodoTell("all mockups done", world(), now)).toBeNull()
    expect(readTodoTell("looks great today", world(), now)).toBeNull()
  })
})

describe("reading a conversational budget correction", () => {
  const budget = [
    { ref: "B1", name: "Domain myholidayreel.com", amount: "check", cadence: "year", kind: "spent", status: "check" },
    { ref: "B2", name: "fal.ai test spend", amount: "check", cadence: "", kind: "spent", status: "check" },
  ]

  it("corrects the domain and files the ai token spend on its own row", () => {
    const u = readBudgetTell("no i already got the domain and it was like $12. And ive spent some money on fal already and lets say $20 ai token spend on this", world({ budget }))
    expect(u).toHaveLength(2)
    expect(u![0]).toMatchObject({ name: "Domain myholidayreel.com", amount: "$12", low: 12, high: 12, status: "paid" })
    expect(u![1]).toMatchObject({ name: "Ai token", amount: "$20", low: 20, high: 20, status: "paid" })
  })

  it("is not triggered by a question or by revenue talk", () => {
    expect(readBudgetTell("how much have I spent total?", world({ budget }))).toBeNull()
    expect(readBudgetTell("I plan to make $30 a sale", world())).toBeNull()
  })
})

// ---------------------------------------------------------------- the writes

function seed() {
  const op: Task = {
    id: "op1",
    description: "Holiday Reels",
    type: "operation",
    stage: "clarified",
    createdAt: now,
    completed: false,
    lists: [],
    attributes: { stage: "active", taskListId: "op-list-op1", operationBrief: "Holiday reels for sale." },
  }
  useTaskStore.setState({
    tasks: [op, { id: "t-exist", description: "Set up new meta account", stage: "list", createdAt: now, completed: false, lists: ["op-list-op1"] }],
    lists: [{ id: "op-list-op1", name: "Holiday Reels", createdAt: now } as never],
  })
}

const task = (id: string) => useTaskStore.getState().tasks.find((t) => t.id === id)!
const byTitle = (title: string) => useTaskStore.getState().tasks.find((t) => t.description === title)
const noModel = { call: null, ladder: [] }

beforeEach(() => {
  resetAllStores()
  seed()
})

describe("filing a conversational tell in the BIMBY tab", () => {
  it("adds the to-dos, skips one already there, files the deadline, and keeps the line as a note", async () => {
    const said = "next - gotta set up new meta account and then get those ad campaigns running asappppp and also generate some good cute funny cool perfect mockups to post on tiktok hella and create a good watermark for video end. Definitely want it UP and available for sale by bedtime tonight!"
    const reply = await askOperationBimby({ operationId: "op1", thread: [], said, model: noModel, now })
    expect(reply.by).toBe("code")
    expect(reply.text).not.toMatch(/cannot|not in your data/i)
    expect(reply.text).toMatch(/Added 3 to-dos/)
    expect(reply.text).toMatch(/already on To do/i)
    expect(reply.text).toMatch(/Deadline: UP and available for sale/)

    expect(byTitle("Get those ad campaigns running")).toBeTruthy()
    expect(byTitle("Generate some good cute funny cool perfect mockups to post on tiktok")).toBeTruthy()
    expect(byTitle("Create a good watermark for video end")).toBeTruthy()
    // "Set up new meta account" was already there: no twin.
    expect(useTaskStore.getState().tasks.filter((t) => t.description === "Set up new meta account")).toHaveLength(1)

    const deadline = useTaskStore.getState().tasks.find((t) => t.title === "UP and available for sale")!
    expect(deadline.attributes?.deadlineOn).toBe("2026-12-18")
    expect(task("op1").noteLog?.some((n) => n.text === said)).toBe(true)

    undoLastAction()
    expect(byTitle("Create a good watermark for video end")).toBeUndefined()
    expect(useTaskStore.getState().tasks.find((t) => t.title === "UP and available for sale")).toBeUndefined()
  })

  it("adds the anthropic to-dos with no model and no refusal", async () => {
    const said = "now its saying i have to add anthropic key so add that to to-do and also testing what the anthropic step is even doing"
    const reply = await askOperationBimby({ operationId: "op1", thread: [], said, model: noModel, now })
    expect(reply.by).toBe("code")
    expect(reply.text).toMatch(/Added 2 to-dos: Anthropic key; Testing what the anthropic step is even doing/)
    expect(byTitle("Anthropic key")).toBeTruthy()
    expect(byTitle("Testing what the anthropic step is even doing")).toBeTruthy()
  })

  it("files a budget correction and the money question then counts it", async () => {
    const said = "no i already got the domain and it was like $12. And ive spent some money on fal already and lets say $20 ai token spend on this"
    const reply = await askOperationBimby({ operationId: "op1", thread: [], said, model: noModel, now })
    expect(reply.by).toBe("code")
    expect(reply.text).toMatch(/Budget updated/)

    const rows = useTaskStore.getState().tasks.filter((t) => (t.lists ?? []).includes(budgetListId("op1")))
    expect(rows.map((t) => t.description)).toEqual(["Domain", "Ai token"])
    expect(rows.find((t) => t.description === "Domain")!.attributes?.[BUDGET_ATTR.amount]).toBe("$12")
    expect(rows.find((t) => t.description === "Ai token")!.attributes?.[BUDGET_ATTR.amount]).toBe("$20")
    expect(task("op1").attributes?.linkedListIds).toContain(budgetListId("op1"))

    const spent = await askOperationBimby({ operationId: "op1", thread: [], said: "how much have I spent so far?", model: noModel, now })
    expect(spent.by).toBe("code")
    expect(spent.text).toMatch(/\$12/)
    expect(spent.text).toMatch(/\$20/)

    expect(peekUndoLabel()).toBe("Operation BIMBY: budget on Holiday Reels")
    undoLastAction()
    expect(useTaskStore.getState().tasks.filter((t) => (t.lists ?? []).includes(budgetListId("op1")))).toHaveLength(0)
  })
})
