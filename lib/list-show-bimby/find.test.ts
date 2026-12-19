import { describe, expect, it } from "vitest"
import { asksToSee, findList, readPeriod } from "./find"
import { showItems, tryListShow } from "./run"
import type { Task } from "@/lib/types"

const lists = [
  { id: "b1", name: "Books I Own" },
  { id: "b2", name: "books i want to own" },
  { id: "b3", name: "Books" },
  { id: "s1", name: "shopping list" },
  { id: "s2", name: "Shopping List" },
  { id: "r1", name: "Reading List" },
  { id: "c1", name: "Cleaning" },
  { id: "e1", name: "Carl gifts " },
  { id: "p1", name: "Perfumes I want to try" },
  { id: "t1", name: "to do" },
  { id: "i1", name: "People I follow on Instagram" },
  { id: "te", name: "tell carl" },
]
const name = (text: string) => (asksToSee(text) ? findList(text, lists)?.name ?? null : null)

describe("findList", () => {
  it("finds the list a question names by title", () => {
    expect(name("what books do i own?")).toBe("Books I Own")
    expect(name("what books do I want to own")).toBe("books i want to own")
    expect(name("show me my books")).toBe("Books")
    expect(name("what's on my reading list")).toBe("Reading List")
    expect(name("what perfumes do i want to try?")).toBe("Perfumes I want to try")
    expect(name("shopping list")).toBe("shopping list")
    expect(name("what gifts for carl?")).toBe("Carl gifts")
  })
  it("a question about a person is never a list named for them", () => {
    expect(name("who is carl?")).toBeNull()
    expect(name("who's carl")).toBeNull()
    expect(name("tell me about carl")).toBeNull()
    expect(name("what about carl?")).toBeNull()
    expect(name("what do you know about carl?")).toBeNull()
    expect(name("carl?")).toBeNull()
    expect(name("what's the list of things i want to tell carl?")).toBe("tell carl")
    expect(name("what do i need to tell carl?")).toBe("tell carl")
    expect(name("show my tell carl list")).toBe("tell carl")
  })
  it("one name kept twice is one list", () => {
    expect(findList("show my shopping list", lists)?.ids).toEqual(["s1", "s2"])
  })
  it("leaves questions about other things and writes alone", () => {
    expect(name("what did carl say about books?")).toBeNull()
    expect(name("add dune to books i own")).toBeNull()
    expect(name("cleaning")).toBeNull()
    expect(name("when did i last clean?")).toBeNull()
    expect(name("what do i want?")).toBeNull()
  })
})

describe("readPeriod", () => {
  const now = new Date("2026-12-01T10:00:00")
  it("reads the window a to do ask names", () => {
    expect(readPeriod("to do list for next month", now)).toMatchObject({ kind: "month", date: "2027-01-01" })
    expect(readPeriod("what do i have to do this week?", now)).toMatchObject({ kind: "week", date: "2026-12-01" })
    expect(readPeriod("my to dos tomorrow", now)).toMatchObject({ kind: "day", date: "2026-12-02" })
    expect(readPeriod("to do in march", now)).toMatchObject({ kind: "month", date: "2027-03-01" })
    expect(readPeriod("what books do i own", now)).toBeNull()
    // No window named: today's To Do.
    expect(readPeriod("What is my to do list", now)).toMatchObject({ kind: "day", label: "today" })
    expect(readPeriod("show me my todos", now)).toMatchObject({ kind: "day", label: "today" })
    expect(readPeriod("i have to do laundry", now)).toBeNull()
  })
})

describe("tryListShow", () => {
  const now = new Date("2026-12-01T10:00:00")
  const task = (id: string, title: string, extra: Partial<Task> = {}) => ({ id, title, lists: [], createdAt: now, completed: false, ...extra }) as unknown as Task
  const tasks = [
    task("1", "Dune", { lists: ["b1"] }),
    task("2", "Piranesi", { lists: ["b1"], completed: true, status: "done" } as Partial<Task>),
    task("3", "Renew passport", { scheduledMonth: "2027-01" } as Partial<Task>),
  ]
  const deps = { lists: () => lists, tasks: () => tasks }
  it("shows a list by title, open first", () => {
    const r = tryListShow("what books do i own?", now, deps)!
    expect(r.show.listIds).toEqual(["b1"])
    expect(showItems(r.show, tasks).map((t) => t.title)).toEqual(["Dune", "Piranesi"])
    expect(r.text).toBe("Books I Own: 2 items, 1 done.")
  })
  it("shows next month's to dos by schedule", () => {
    const r = tryListShow("to do list for next month", now, deps)!
    expect(r.show.title).toBe("To Do · January 2027")
    expect(showItems(r.show, tasks).map((t) => t.title)).toEqual(["Renew passport"])
  })
  it("takes you to a folder's All Items (2026-12-18: kept as a cooking idea)", () => {
    const folders = [
      { id: "na", name: "Next Actions", listIds: ["__all-items__na", "w1"], createdAt: now },
      { id: "kt", name: "Kitchen", listIds: ["__all-items__kt"], createdAt: now },
    ]
    const withFolders = {
      lists: () => [...lists, { id: "w1", name: "Writing" }, { id: "__all-items__na", name: "All Items" }],
      tasks: () => [...tasks, task("4", "Draft chapter 1", { lists: ["w1"] }), task("5", "Call the bank", { lists: ["__all-items__na"] })],
      folders: () => folders,
    }
    for (const line of ["take me to all items list in next actions", "show next actions all items", "open the next actions folder", "take me to next actions"]) {
      const r = tryListShow(line, now, withFolders)
      expect(r?.route, line).toBe("LIST · folder · code")
      expect(r!.show.listIds![0]).toBe("__all-items__na")
    }
    const r = tryListShow("take me to all items list in next actions", now, withFolders)!
    expect(r.show.title).toBe("Next Actions · All Items")
    expect(showItems(r.show, withFolders.tasks()).map((t) => t.title).sort()).toEqual(["Call the bank", "Draft chapter 1"])
    // A list by its own name still wins when the line says no "all items".
    expect(tryListShow("take me to my writing list", now, withFolders)?.show.listIds).toEqual(["w1"])
    // No folder of that name: not a show.
    expect(tryListShow("take me to all items in someday", now, withFolders)).toBeNull()
  })
  it("passes on a line that is not a show", () => {
    expect(tryListShow("starting dishes", now, deps)).toBeNull()
    // A question about what to do before an event is the Before BIMBY's.
    expect(tryListShow("what do i have to do before Carl gets home", now, deps)).toBeNull()
  })
  it("leaves a clock question to the clock, even with a list named for it", () => {
    const timed = { lists: () => [...lists, { id: "tm", name: "Time" }, { id: "dy", name: "Day" }], tasks: () => tasks }
    expect(tryListShow("what time is it?", now, timed)).toBeNull()
    expect(tryListShow("what day is it?", now, timed)).toBeNull()
    expect(tryListShow("show my time list", now, timed)?.show.listIds).toEqual(["tm"])
  })
  it("leaves a cooking-ideas ask for the kitchen lane, even when a list is named cooking idea", () => {
    const cookDeps = { lists: () => [...lists, { id: "ck", name: "cooking idea" }], tasks: () => tasks }
    expect(tryListShow("what are my cooking ideas", now, cookDeps)).toBeNull()
    expect(tryListShow("cooking ideas", now, cookDeps)).toBeNull()
    expect(tryListShow("things i want to cook list", now, cookDeps)).toBeNull()
    expect(tryListShow("what are some things ive been wanting to cook?", now, { lists: () => [...lists, { id: "want", name: "want to cook" }], tasks: () => tasks })).toBeNull()
  })
  it("groc shows the live grocery list as a card, not a numbered dump", () => {
    const grocDeps = {
      lists: () => [
        { id: "groc", name: "grocery list" },
        { id: "shop", name: "shopping list" },
        { id: "own", name: "Books I Own" },
      ],
      tasks: () => [
        task("m", "Milk", { lists: ["groc"] }),
        task("e", "Eggs", { lists: ["groc"] }),
        task("s", "Sponge", { lists: ["shop"] }),
      ],
    }
    const r = tryListShow("groc", now, grocDeps)!
    expect(r.route).toBe("LIST · grocery · code")
    expect(r.show).toEqual({ title: "grocery list", listIds: ["groc"] })
    expect(r.text).toBe("grocery list: 2 items.\n\nOther open shopping lists: shopping list 1")
    expect(tryListShow("groc milk", now, grocDeps)).toBeNull()
  })
})

describe("tryListShow leaves writes to the filing lanes", () => {
  const now = new Date("2026-12-01T10:00:00")
  const deps = { lists: () => [{ id: "t1", name: "to do" }], tasks: () => [] }
  it("does not take a to-do command", () => {
    expect(tryListShow("todo today: do laundry", now, deps)).toBeNull()
    expect(tryListShow("to do tomorrow call mom", now, deps)).toBeNull()
    expect(tryListShow("add call mom to my to do list for next week", now, deps)).toBeNull()
    expect(tryListShow("todo next month", now, deps)?.show.period?.kind).toBe("month")
  })
})

describe("everyone I know (2026-12-05 loop)", () => {
  const now = new Date("2026-12-05T09:57:00")
  const person = (id: string, title: string) => ({ id, title, type: "person", lists: ["people-i-know"], createdAt: now, completed: false }) as unknown as Task
  const tasks = [person("p1", "Carl Jung"), person("p2", "Ada Lovelace"), { id: "x", title: "Dune", lists: [], createdAt: now, completed: false } as unknown as Task]
  const deps = { lists: () => [{ id: "people-i-know", name: "People I Know" }], tasks: () => tasks }
  it("shows People I Know, names in the text, sorted", () => {
    for (const line of ["list everyone I know", "who are all the people i know?", "show me everybody i know", "who do I know"]) {
      const r = tryListShow(line, now, deps)
      expect(r?.route, line).toBe("LIST · people · code")
      expect(r?.text).toBe("2 people in People I Know: Ada Lovelace, Carl Jung.")
    }
  })
  it("leaves other lines alone", () => {
    expect(tryListShow("everyone I know is busy", now, deps)?.route).not.toBe("LIST · people · code")
  })
})
