import { describe, expect, it } from "vitest"
import { getBuiltinItemTypes } from "@/lib/item-types"
import type { World } from "@/lib/lists-helper/types"
import type { List, Task } from "@/lib/types"
import { applyInboxCommand, commandFromModel, planInboxCommand, readInboxCommand, resolveTypeLoose } from "./command"

const at = new Date("2026-11-01T12:00:00Z")
const task = (id: string, extra: Partial<Task>): Task =>
  ({ id, description: "", stage: "list", createdAt: at, completed: false, lists: [], ...extra }) as Task
const list = (id: string, name: string, extra: Partial<List> = {}): List => ({ id, name, color: "", createdAt: at, ...extra }) as List

const lists = [list("heroes", "Heroes"), list("L-81f2", "Books to read"), list("L-c09a", "Book club"), list("tasks", "Errands", { itemTypeId: "task" })]
const tasks = [
  task("ada", { title: "Ada Lovelace", stage: "inbox", lists: ["heroes"] }),
  task("jung", { title: "Carl Jung", stage: "inbox", lists: ["heroes"], monkeyBrain: true }),
  task("mm", { title: "Marilyn Monroe", stage: "clarified", lists: ["heroes"], type: "task" }),
  task("done", { title: "Nikola Tesla", stage: "clarified", lists: ["heroes"], type: "person" }),
  task("err", { title: "Albert Einstein", stage: "inbox", lists: ["heroes", "tasks"] }),
  task("other", { title: "Milk", stage: "inbox", lists: ["tasks"] }),
]
const world: World = { tasks, lists, types: getBuiltinItemTypes(), folders: [] }

const read = (s: string) => {
  const r = readInboxCommand(s, world)
  if (!r.ok) throw new Error(r.text)
  return r.command
}

describe("Inbox Helper command: read", () => {
  it("reads the sentence as it was said", () => {
    const c = read(`set that all the people on the list of "Heroes" are "People" items and clarify them`)
    expect(c).toMatchObject({ listId: "heroes", typeId: "person", clarify: true, inboxOnly: false })
  })

  it.each([
    `everything on Heroes is a Person, clarify them`,
    `make everyone on the Heroes list People and clarify`,
    `Heroes list → type Person, remove them from the inbox`,
    `items in "Heroes" should be type "person" and out of the inbox`,
    `make all of them on list Heroes into People items, then clarify`,
    `“Heroes” are “People” items — clarify them`,
    `'People' items: everyone on 'Heroes'. Clarify.`,
  ])("reads %s", (line) => {
    expect(read(line)).toMatchObject({ listId: "heroes", typeId: "person", clarify: true })
  })

  it("type alone, clarify alone", () => {
    expect(read(`everything on Heroes is a Person`)).toMatchObject({ typeId: "person", clarify: false })
    const c = read(`clarify everything on the Heroes list`)
    expect(c.typeId).toBeUndefined()
    expect(c.clarify).toBe(true)
  })

  it("inbox only when said", () => {
    expect(read(`the Heroes inbox items are People, clarify them`).inboxOnly).toBe(true)
    expect(read(`only the ones in the inbox on Heroes are People`).inboxOnly).toBe(true)
  })

  it("a type matches its plural and its label", () => {
    expect(resolveTypeLoose(world, "People")).toMatchObject({ ok: true, id: "person" })
    expect(resolveTypeLoose(world, "persons")).toMatchObject({ ok: true, id: "person" })
  })

  it("never guesses a list that fits two, and offers both as keys", () => {
    const r = readInboxCommand(`everything on "Book" is People`, world)
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.choices?.map((c) => c.text)).toEqual(expect.arrayContaining([`everything on "Books to read" is People`, `everything on "Book club" is People`]))
  })

  it("an unknown type offers the closest", () => {
    const r = readInboxCommand(`everything on Heroes is "Peeple" items`, world)
    expect(r.ok).toBe(false)
  })

  it("a line with no list asks for one", () => {
    const r = readInboxCommand(`tidy things up`, world)
    expect(r).toMatchObject({ ok: false, unread: true })
  })

  it("model slots go through the same resolvers", () => {
    expect(commandFromModel({ list: "Heroes", type: "Person (People)", clarify: true, inboxOnly: false }, "x", world)).toMatchObject({ ok: true, command: { listId: "heroes", typeId: "person" } })
    expect(commandFromModel({ list: "Villains", type: "Person", clarify: true, inboxOnly: false }, "x", world).ok).toBe(false)
  })
})

describe("Inbox Helper command: names that collide", () => {
  const w2: World = {
    ...world,
    lists: [...lists, list("L-pik", "People I Know"), list("L-ppl", "People"), list("L-bc", "Book club picks")],
  }
  const r = (s: string) => readInboxCommand(s, w2)

  it("the built-in People I Know list does not steal the sentence", () => {
    expect(r(`set that all the people on the list of "Heroes" are "People" items and clarify them`)).toMatchObject({ ok: true, command: { listId: "heroes", typeId: "person" } })
  })

  it("a list named like a type is the list when cued as one", () => {
    expect(r(`everything on the People list is a Book`)).toMatchObject({ ok: true, command: { listId: "L-ppl", typeId: "book" } })
    expect(r(`Heroes are People items`)).toMatchObject({ ok: true, command: { listId: "heroes", typeId: "person" } })
  })

  it("the longest name wins: Book club picks is a list, not the Book type", () => {
    expect(r(`clarify everything on Book club picks`)).toMatchObject({ ok: true, command: { listId: "L-bc" } })
    const c = r(`clarify everything on Book club picks`)
    expect(c.ok && c.command.typeId).toBeFalsy()
  })

  it("two lists that differ only in case: the exact spelling wins, and every key reads back", () => {
    const w3: World = { ...world, lists: [...lists, list("L-td1", "to do"), list("L-td2", "To do")] }
    expect(readInboxCommand(`clarify all on to do list`, w3)).toMatchObject({ ok: true, command: { listId: "L-td1", clarify: true } })
    expect(readInboxCommand(`clarify all on To do list`, w3)).toMatchObject({ ok: true, command: { listId: "L-td2" } })
    const tie = readInboxCommand(`clarify all on TO DO list`, w3)
    expect(tie.ok).toBe(false)
    if (tie.ok) return
    expect(tie.choices).toHaveLength(2)
    for (const k of tie.choices!) expect(readInboxCommand(k.text, w3)).toMatchObject({ ok: true, command: { listName: k.label } })
  })
})

describe("Inbox Helper command: plan and apply", () => {
  const cmd = read(`all the people on the list of "Heroes" are "People" items and clarify them`)
  const plan = planInboxCommand(cmd, world)

  it("touches exactly the list's items, Inbox first", () => {
    expect(plan.rows.map((r) => r.id)).toEqual(["ada", "err", "jung", "mm"])
    expect(plan.retypeCount).toBe(4)
    expect(plan.clarifyCount).toBe(3)
    expect(plan.unchanged).toHaveLength(1)
    expect(plan.warnings.join(" ")).toContain("Errands")
  })

  it("sets the type and takes them out of the Inbox, keeping their lists", () => {
    const next = applyInboxCommand(tasks, plan)
    const by = new Map(next.map((t) => [t.id, t]))
    for (const id of ["ada", "jung", "err"]) {
      expect(by.get(id)!.type).toBe("person")
      expect(by.get(id)!.stage).not.toBe("inbox")
      expect(by.get(id)!.lists).toContain("heroes")
    }
    expect(by.get("jung")!.monkeyBrain).toBeUndefined()
    expect(by.get("mm")).toMatchObject({ type: "person", stage: "clarified" })
    expect(by.get("other")).toBe(tasks[5])
  })

  it("inbox only leaves filed items alone", () => {
    const p = planInboxCommand({ ...cmd, inboxOnly: true }, world)
    expect(p.rows.map((r) => r.id)).not.toContain("mm")
  })

  it("the signature changes when the world does", () => {
    const moved = planInboxCommand(cmd, { ...world, tasks: tasks.filter((t) => t.id !== "ada") })
    expect(moved.signature).not.toBe(plan.signature)
  })
})
