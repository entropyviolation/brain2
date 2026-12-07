import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { sendToBim } from "@/lib/ingest/bim-chat"
import { useTaskStore } from "@/lib/task-store"
import { COMPUTER_PROJECT_TYPE_ID } from "@/lib/computer-project-types"
import type { Task } from "@/lib/types"
import { readItemAsk } from "./read"
import { tryItemShow } from "./run"

const now = new Date("2026-12-06T17:16:00")
const task = (id: string, title: string, extra: Partial<Task> = {}) =>
  ({ id, title, lists: [], createdAt: now.toISOString(), completed: false, ...extra }) as unknown as Task

// 2026-12-06: this line matched two long notes holding "brain2" and "page" and offered them on an item card.
const LINE = "open up the brain2 operations page"

describe("operation page asks", () => {
  const op = task("op-b2", "Brain2", { type: "operation" })
  const notes = [
    task("n1", "actually package brain2 into a desktop app, and a page for the common book"),
    task("n2", "thought process: brain2 page ideas"),
  ]
  const deps = { tasks: () => [op, ...notes, task("ada", "Ada Lovelace")], types: () => [] }

  it("reads the page word apart from the name", () => {
    const ask = readItemAsk(LINE)!
    expect(ask.page).toBe(true)
    expect(ask.typeId).toBe("operation")
    expect(ask.names[0]!.toLowerCase()).toBe("brain2")
  })

  it("answers with one key to that operation's page", () => {
    const r = tryItemShow(LINE, deps)!
    expect(r.route).toBe("ITEM · ops page · code")
    expect(r.go).toEqual([{ page: "operations", opsId: "op-b2", label: "Brain2 · Operations ⇱" }])
    expect(r.show).toBeUndefined()
    expect(r.openItemId).toBeUndefined()
  })

  it("finds a computer project too, since Operations shows them", () => {
    const cp = task("cp", "Cybernetics", { type: COMPUTER_PROJECT_TYPE_ID })
    const r = tryItemShow("show me the cybernetics operation view", { tasks: () => [cp], types: () => [] })!
    expect(r.go?.[0]?.opsId).toBe("cp")
  })

  it("says so when no operation has the name, with a key to Operations", () => {
    const r = tryItemShow("open the carl jung operations page", deps)!
    expect(r.route).toBe("ITEM · ops page · miss · code")
    expect(r.go).toEqual([{ page: "operations" }])
  })

  it("leaves an item card ask alone", () => {
    const r = tryItemShow("pull up the item card for Brain2", deps)!
    expect(r.openItemId).toBe("op-b2")
    expect(r.go).toBeUndefined()
  })
})

describe("in BIM chat", () => {
  beforeEach(() => {
    resetAllStores()
    useTaskStore.setState({
      tasks: [
        task("op-b2", "Brain2", { type: "operation" }),
        task("n1", "actually package brain2 into a desktop app, and a page for the common book"),
        task("n2", "thought process: brain2 page ideas"),
      ],
    })
  })

  it("puts an Operations key for Brain2 under the line, LLM off", async () => {
    const line = await sendToBim(LINE, now, { llm: false })
    expect(line.route).toBe("ITEM · ops page · code")
    expect(line.go).toEqual([{ page: "operations", opsId: "op-b2", label: "Brain2 · Operations ⇱" }])
    expect(line.listShow).toBeUndefined()
  })
})
