import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { COMPUTER_PROJECT_TYPE_ID } from "@/lib/computer-project-types"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { readItemAsk } from "./read"
import { tryItemShow } from "./run"

const LINE =
  'can you pull up the item card for Brain2? the concept of brain2? Brain2 a "computer project" among many other things'

const now = new Date("2026-12-01T17:42:00")
const task = (id: string, title: string, extra: Partial<Task> = {}) =>
  ({ id, title, lists: [], createdAt: now.toISOString(), completed: false, ...extra }) as unknown as Task

describe("readItemAsk", () => {
  it("reads the Brain2 computer-project card request", () => {
    const ask = readItemAsk(LINE)!
    expect(ask.must).toBe(true)
    expect(ask.typeId).toBe(COMPUTER_PROJECT_TYPE_ID)
    expect(ask.names.map((n) => n.toLowerCase())).toContain("brain2")
  })
  it("leaves a list show and a capability question", () => {
    expect(readItemAsk("pull up my shopping list")).toBeNull()
    expect(readItemAsk("can you search the web?")).toBeNull()
    expect(readItemAsk("can you answer random questions that require web search?")).toBeNull()
  })
  it("leaves the concept of X inside an idea sentence (2026-12-21)", () => {
    expect(readItemAsk("I love the concept of a slow morning, idea for a ritual where tea comes first")).toBeNull()
    expect(readItemAsk("new idea: play with the concept of time in the baby game")).toBeNull()
    expect(readItemAsk("the concept of brain2?")?.must).toBe(true)
  })
})

describe("tryItemShow", () => {
  const brain2 = task("b2", "Brain2", { type: COMPUTER_PROJECT_TYPE_ID })
  const other = task("op", "Brain2 site", { type: "operation" })
  const deps = { tasks: () => [brain2, other, task("ada", "Ada Lovelace")], types: () => [] }

  it("opens the computer project when the line names it that way", () => {
    const r = tryItemShow(LINE, deps)!
    expect(r.openItemId).toBe("b2")
    expect(r.show?.itemIds).toEqual(["b2"])
    expect(r.route).toBe("ITEM · open · code")
    expect(r.text).toMatch(/Brain2/)
  })
  it("says so when the named item is not there", () => {
    const r = tryItemShow("pull up the item card for Brain2", { tasks: () => [task("ada", "Ada Lovelace")], types: () => [] })!
    expect(r.openItemId).toBeUndefined()
    expect(r.route).toBe("ITEM · miss · code")
    // 2026-12-02: a miss drew an empty card with Done and "Open in To Do". No card now.
    expect(r.show).toBeUndefined()
  })
  it("finds an item by its words in any order: 'the cybernetics demo item'", () => {
    const demo = task("demo-1", "Cybernetics (attribute demo)", { type: "book" })
    const r = tryItemShow("pull up the cybernetics demo item", { tasks: () => [demo, task("ada", "Ada Lovelace")], types: () => [] })!
    expect(r.openItemId).toBe("demo-1")
    expect(r.route).toBe("ITEM · open · code")
  })
  it("says no kind for a plain item and 'an' before a vowel (2026-12-02: 'a item')", () => {
    const plain = task("p1", "Cybernetics (attribute demo)")
    expect(tryItemShow("pull up the cybernetics demo item", { tasks: () => [plain], types: () => [] })!.text).toBe("Opening Cybernetics (attribute demo).")
    const op = task("o1", "Kiln run", { type: "operation" })
    expect(tryItemShow("pull up the kiln run item", { tasks: () => [op], types: () => [] })!.text).toBe("Opening Kiln run, an operation.")
  })
  it("does not take a loose open that names no item", () => {
    expect(tryItemShow("open the fridge", deps)).toBeNull()
  })
})

describe("in BIM chat", () => {
  beforeEach(() => {
    resetAllStores()
    useBimChatStore.setState({ lines: [], busy: false })
    useTaskStore.setState({
      tasks: [task("b2", "Brain2", { type: COMPUTER_PROJECT_TYPE_ID })],
    } as never)
  })

  it("opens Brain2 instead of answering as a capability question, LLM off", async () => {
    const line = await sendToBim(LINE, now, { llm: false })
    expect(line.route).toBe("ITEM · open · code")
    expect(line.openItemId).toBe("b2")
    expect(line.listShow?.itemIds).toEqual(["b2"])
  })
})
