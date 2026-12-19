import { describe, expect, it } from "vitest"
import type { Task } from "@/lib/types"
import { matchListName, readColonAdd, readListAdd, readSteps, readTodoTarget, titleFrom } from "./parse"
import { fileableLists, tryListAdd, type ListAddDeps } from "./run"

/** Names from the real vault on 2026-12-01, the near twins and the app's To Do windows included. */
const LISTS = [
  { id: "1783561754106", name: "Carl Asked That I Do It" },
  { id: "list-1792490194864-g8hav", name: "Carl asked I do it" },
  { id: "1782004750852fsf8l", name: "tell carl" },
  { id: "1787690021593", name: "need carl" },
  { id: "1788845725056", name: "Carl gifts " },
  { id: "1784527531875", name: "stuff to do while carl is on tour" },
  { id: "list-1795560378859-jpyag", name: "stuff to do with carl or anyone" },
  { id: "list-1792108712021-yzdwd", name: "to do today" },
  { id: "1781214482554", name: "to do" },
  { id: "na-smart-daily", name: "To Do - Dec 1, 2026" },
  { id: "na-todo-d-2026-12-01", name: "To do 12/1" },
  { id: "groc", name: "Groceries" },
]

const THE_LINE =
  'I need to help Carl with some paperwork for his lease ASAP. Need to help with 3 documents. so far almost done with 1 :/ add this to to do today list as well as "Carl asked that i do it" list or whatever it\'s called.'

const now = new Date(2026, 11, 1, 14, 5)

function fakeDeps(tasks: Task[] = []): ListAddDeps & { tasks: () => Task[] } {
  const store = [...tasks]
  return {
    lists: () => LISTS,
    tasks: () => store,
    add: (t) => store.push(t),
    update: (t) => store.splice(store.findIndex((x) => x.id === t.id), 1, t),
  }
}

describe("List Add BIMBY: the lease line", () => {
  it("reads the thing, ASAP, its steps and both places", () => {
    const ask = readListAdd(THE_LINE, fileableLists(LISTS))!
    expect(ask.title).toBe("Help Carl with paperwork for his lease")
    expect(ask.urgent).toBe(true)
    expect(ask.hedged).toBe(true)
    expect(ask.detail).toBe("Need to help with 3 documents. so far almost done with 1 :/")
    expect(ask.steps).toEqual([
      { label: "Document 1", done: false, almost: true },
      { label: "Document 2", done: false },
      { label: "Document 3", done: false },
    ])
    expect(ask.targets).toEqual([
      { kind: "todo", offset: 0, label: "today", said: "to do today" },
      { kind: "list", ids: ["1783561754106"], name: "Carl Asked That I Do It", said: "Carl asked that i do it" },
    ])
  })

  it("files one task on To Do today (required) and on Carl Asked That I Do It, never the twin list", () => {
    const deps = fakeDeps()
    const r = tryListAdd(THE_LINE, now, deps)!
    const [task] = deps.tasks()
    expect(deps.tasks()).toHaveLength(1)
    expect(task!.title).toBe("Help Carl with paperwork for his lease")
    expect(task!.lists).toEqual(["1783561754106"])
    expect(task!.lists).not.toContain("list-1792490194864-g8hav")
    expect(task!.lists).not.toContain("list-1792108712021-yzdwd")
    expect(new Date(task!.scheduledDate!).getDate()).toBe(1)
    expect(task!.todoMarks).toEqual([expect.objectContaining({ period: "day", periodKey: "2026-12-01", required: true })])
    expect(task!.urgency).toBe(5)
    expect(task!.subtasks!.map((s) => [s.description, s.completed])).toEqual([
      ["Document 1", false],
      ["Document 2", false],
      ["Document 3", false],
    ])
    expect(task!.noteLog![0]!.text).toBe(THE_LINE)
    expect(r.text).toBe(
      [
        "Added “Help Carl with paperwork for his lease”, marked ASAP, to:",
        "• To Do today (ASAP, required)",
        "• Carl Asked That I Do It",
        "",
        "Steps: Document 1 (almost done), Document 2, Document 3.",
        "Nearly through the first one; two more after it.",
        "",
        "Your words are kept as a note on it. Send undo to reverse it.",
      ].join("\n"),
    )
    expect(r.route).toBe("LIST ADD · 2 places · code")
  })

  it("finds the list as typed on the phone: curly apostrophe and a stray closing quote", () => {
    const typed =
      "I need to help Carl with some paperwork for his lease ASAP. Need to help with 3 documents. so far almost done with 1 :/ add this to to do today list as well as \"Carl asked that i do it\" list or whatever it’s called.\""
    const ask = readListAdd(typed, fileableLists(LISTS))!
    expect(ask.hedged).toBe(true)
    expect(ask.targets.map((t) => (t.kind === "list" ? t.name : t.kind))).toEqual(["todo", "Carl Asked That I Do It"])
    // Without the hedge read, the quoted name alone still finds it.
    const bare = readListAdd('Call the county office. add this to my "Carl asked that i do it" list i think, thanks', fileableLists(LISTS))!
    expect(bare.targets.map((t) => (t.kind === "list" ? t.name : t.kind))).toEqual(["Carl Asked That I Do It"])
  })

  it("falls back to a fuzzy match: typos, and names said loosely", () => {
    const lists = fileableLists(LISTS)
    const sizes = new Map([["1783561754106", 6], ["list-1792490194864-g8hav", 1]])
    expect(matchListName("karl askd me to do it", lists, { sizes })?.name).toBe("Carl Asked That I Do It")
    expect(matchListName("grocerys", lists)?.name).toBe("Groceries")
    expect(matchListName("things carl asked", lists, { hedged: true, sizes })?.name).toBe("Carl Asked That I Do It")
    expect(matchListName("tour stuff with carl", lists, { hedged: true })?.name).toBe("stuff to do while carl is on tour")
    // Nothing near: still none, and no list is made.
    expect(matchListName("zebra stripes", lists, { hedged: true })).toBeNull()
  })

  it("amends an open task with the same words instead of making a twin", () => {
    const old = { id: "t1", title: "help carl with lease paperwork", description: "help carl with lease paperwork", type: "task", completed: false, lists: [] } as unknown as Task
    const deps = fakeDeps([old])
    const r = tryListAdd(THE_LINE, now, deps)!
    expect(deps.tasks()).toHaveLength(1)
    expect(deps.tasks()[0]!.lists).toEqual(["1783561754106"])
    expect(r.text.startsWith("“help carl with lease paperwork” was already open")).toBe(true)
  })
})

describe("List Add BIMBY: the reads", () => {
  it("finds a list from a loose name, and says so", () => {
    const lists = fileableLists(LISTS)
    // The real list holds 6 items, its twin 1.
    const sizes = new Map([["1783561754106", 6], ["list-1792490194864-g8hav", 1]])
    expect(matchListName("carl asked me to do", lists, { hedged: true, sizes })?.name).toBe("Carl Asked That I Do It")
    expect(matchListName("groceries", lists)?.name).toBe("Groceries")
    expect(matchListName("do it", lists, { hedged: true })).toBeNull()
    const onIt = (id: string) => ({ id, title: id, type: "task", completed: false, lists: ["1783561754106"] }) as unknown as Task
    const r = tryListAdd("add buy stamps to the carl asked me list or something", now, fakeDeps([onIt("a"), onIt("b")]))!
    expect(r.text).toContain("• Carl Asked That I Do It (closest to “carl asked me”)")
  })

  it("reads To Do days", () => {
    expect(readTodoTarget("to do today")).toEqual({ offset: 0, label: "today" })
    expect(readTodoTarget("todays to do")).toEqual({ offset: 0, label: "today" })
    expect(readTodoTarget("tomorrow's to do")).toEqual({ offset: 1, label: "tomorrow" })
    expect(readTodoTarget("to do")).toEqual({ offset: 0, label: "today" })
    expect(readTodoTarget("carl asked that i do it")).toBeNull()
  })

  it("titles and steps", () => {
    expect(titleFrom("gotta call the dmv asap").title).toBe("Call the dmv")
    expect(readSteps("3 forms to fill out, finished 2")).toEqual([
      { label: "Form 1", done: true },
      { label: "Form 2", done: true },
      { label: "Form 3", done: false },
    ])
    expect(readSteps("one thing")).toEqual([])
  })

  it("says when a name matches no list, and makes none", () => {
    const deps = fakeDeps()
    const r = tryListAdd("add call mom to my to do list and my zebra stripes list", now, deps)!
    expect(deps.tasks()[0]!.lists).toEqual([])
    expect(r.text).toContain("No list matches “zebra stripes”")
  })

  it("leaves lines that are not a filing to the other lanes", () => {
    const deps = fakeDeps()
    expect(tryListAdd("def add those to the phone", now, deps)).toBeNull()
    expect(tryListAdd("what's on my to do list today?", now, deps)).toBeNull()
    expect(tryListAdd("add it to a list with a name", now, deps)).toBeNull()
    expect(deps.tasks()).toHaveLength(0)
  })
})

describe("List Add BIMBY: past lines the fuzzy match must leave alone", () => {
  const lists = [...fileableLists(LISTS), { id: "gift", name: "Gift ideas for Oey James" }, { id: "diy", name: "diy household goods" }]
  it("takes none of them", () => {
    expect(readListAdd("Link identifier in the links tab of inbox: add it to a list with a name, describe what it is and what it does", lists)).toBeNull()
    expect(readListAdd("“Add to existing item” like pottery class i know ive added that to my to do list before", lists)).toBeNull()
    expect(readListAdd("Need a lotttt of frames put that for sure on goodwill list", lists)).toBeNull()
  })
})

describe("List Add BIMBY: the list first, then the things (2026-12-18)", () => {
  it("splits the things after the colon", () => {
    expect(readColonAdd("add to christmas list: hummingbird feeder, external harddrive")).toEqual({ listPart: "christmas list", items: ["hummingbird feeder", "external harddrive"] })
    expect(readColonAdd("put on my grocery: eggs; oat milk and honey.")).toEqual({ listPart: "grocery list", items: ["eggs", "oat milk and honey"] })
    expect(readColonAdd("add to to do: call Ada Lovelace")).toEqual({ listPart: "to do", items: ["call Ada Lovelace"] })
  })
  it("leaves other shapes", () => {
    expect(readColonAdd("add milk to my grocery list")).toBeNull()
    expect(readColonAdd("groc: eggs")).toBeNull()
  })
})
