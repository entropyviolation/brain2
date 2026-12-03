import { describe, expect, it } from "vitest"
import { NA_SMART_DAILY } from "@/lib/na-smart-ids"
import type { ItemTypeDefinition, List, Task } from "@/lib/types"
import { completionOf, describeAction, isExpired, liveActions, nextTask } from "./actions"
import { readButtons, readTodoGrain } from "./read"
import { tryListButtons, type ButtonDeps } from "./run"
import { untilDay } from "./until"

const NOW = new Date(2026, 11, 1, 12) // Dec 1 2026

/** Names from the real vault. */
function world(extra: Partial<List>[] = []) {
  let lists: List[] = [
    { id: "want", name: "books i want to own" },
    { id: "own", name: "Books I Own" },
    { id: "books", name: "Books" },
    { id: "reading", name: "Books I Am Reading" },
    { id: "xmas", name: "Christmas list" },
    { id: "films", name: "Films" },
    { id: "groc", name: "Grocery list" },
    { id: NA_SMART_DAILY, name: "To Do - Dec 1, 2026" },
    ...extra,
  ].map((l) => ({ color: "#000", createdAt: NOW, ...l }) as List)
  const tasks = [
    { id: "s", title: "Siddhartha", lists: ["want"], type: "book" },
    { id: "r", title: "Middlemarch", lists: ["reading"], type: "book" },
  ] as unknown as Task[]
  const types = [{ id: "book", name: "Book", attributes: [{ id: "status", name: "Status", type: "selection", options: ["to-read", "reading", "read", "abandoned"] }] }] as unknown as ItemTypeDefinition[]
  let n = 0
  const deps: ButtonDeps = {
    lists: () => lists,
    tasks: () => tasks,
    types: () => types,
    addList: (l) => void (lists = [...lists, l]),
    updateList: (l) => void (lists = lists.map((x) => (x.id === l.id ? l : x))),
    newId: () => `id${++n}`,
  }
  return { deps, get: (id: string) => lists.find((l) => l.id === id)!, all: () => lists, tasks, types }
}

const WANT = { title: "books i want to own", listIds: ["want"] }

describe("readButtons", () => {
  it("reads only lines that say button", () => {
    expect(readButtons("add siddhartha to christmas list", NOW)).toBeNull()
    expect(readButtons("what books do i own?", NOW)).toBeNull()
  })
  it("pulls the season off the line", () => {
    const a = readButtons("add an add to christmas list button to this list until christmas", NOW)
    expect(a).toMatchObject({ op: "add", until: { day: "2026-12-25" } })
    expect(readButtons("add a temporary add to christmas list button", NOW)).toMatchObject({ until: { seasonal: true } })
  })
  it("reads remove, rename, keep and show", () => {
    expect(readButtons("remove the christmas button", NOW)).toMatchObject({ op: "remove", which: "christmas", list: null })
    expect(readButtons("get rid of the old buttons", NOW)).toMatchObject({ op: "remove", expired: true })
    expect(readButtons("delete all buttons from books i own", NOW)).toMatchObject({ op: "remove", all: true, list: "books i own" })
    expect(readButtons("rename the owned button to Got it", NOW)).toMatchObject({ op: "rename", which: "owned", to: "Got it" })
    expect(readButtons("make the christmas button permanent", NOW)).toMatchObject({ op: "until", which: "christmas", until: { permanent: true } })
    expect(readButtons("what buttons does this list have?", NOW)).toMatchObject({ op: "show", list: null })
  })

  it("reads a quoted push on that to do list without eating the name as _Q_", () => {
    const a = readButtons(
      "Add a button to that to do list 'push' that pushes that to do item to tomorrow. This button should be on the to do list for every day going forward too.",
      NOW,
    )
    expect(a).toMatchObject({ op: "add", label: "push" })
    if (a?.op !== "add") throw new Error("expected add")
    expect(a.readings.some((r) => r.list && readTodoGrain(r.list) === "day" && /push/i.test(r.action))).toBe(true)
    expect(JSON.stringify(a.readings)).not.toMatch(/__Q__|_Q_/)
  })
})

describe("readTodoGrain", () => {
  it("names the standing To Do, not a list title", () => {
    expect(readTodoGrain("that to do list")).toBe("day")
    expect(readTodoGrain("the to do list")).toBe("day")
    expect(readTodoGrain("my to do")).toBe("day")
    expect(readTodoGrain("this week's to do")).toBe("week")
    expect(readTodoGrain("books i want to own")).toBeNull()
  })
})

describe("untilDay", () => {
  it("names the last day shown", () => {
    expect(untilDay("christmas", NOW)).toBe("2026-12-25")
    expect(untilDay("dec 31st", NOW)).toBe("2026-12-31")
    expect(untilDay("january", NOW)).toBe("2026-12-31")
    expect(untilDay("halloween", NOW)).toBe("2027-10-31")
    expect(untilDay("the end of the month", NOW)).toBe("2026-12-31")
  })
})

describe("tryListButtons: add", () => {
  it("“mark as owned” on books i want to own moves to Books I Own", () => {
    const w = world()
    const r = tryListButtons("add a mark as owned button to books i want to own", NOW, null, w.deps)!
    const [a] = w.get("want").selectionActions!
    expect(a).toMatchObject({ label: "Mark owned", effects: [{ kind: "add-to-list", listId: "own" }, { kind: "leave-list" }] })
    expect(r.show).toEqual(WANT)
    expect(r.text).toContain("moves it to Books I Own")
  })

  it("“this list” is the list just shown; a Christmas button made in December ends after Christmas", () => {
    const w = world()
    const r = tryListButtons("add an add to christmas list button to this list", NOW, WANT, w.deps)!
    const [a] = w.get("want").selectionActions!
    expect(a).toMatchObject({ label: "Add to Christmas list", effects: [{ kind: "add-to-list", listId: "xmas" }], until: "2026-12-25" })
    expect(r.text).toContain("permanent")
  })

  it("“mark as read” sets Book Status and marks done on a reading list", () => {
    const w = world()
    tryListButtons("give books i am reading a mark as read button", NOW, null, w.deps)
    expect(w.get("reading").selectionActions![0]!.effects).toEqual([{ kind: "set-attribute", attributeId: "status", value: "read", name: "Status" }, { kind: "complete" }])
  })

  it("a state nothing holds marks done, and says so", () => {
    const w = world()
    const r = tryListButtons("add a mark watched button to films", NOW, null, w.deps)!
    expect(w.get("films").selectionActions![0]!.effects).toEqual([{ kind: "complete" }])
    expect(r.text).toContain("marks them done")
  })

  it("a quoted name wins; the action can come after the list", () => {
    const w = world()
    tryListButtons(`add a button called "Got it" to books i want to own that moves them to books i own`, NOW, null, w.deps)
    expect(w.get("want").selectionActions![0]).toMatchObject({ label: "Got it", effects: [{ kind: "add-to-list", listId: "own" }, { kind: "leave-list" }] })
  })

  it("plural buttons are one each; a list that is not there is made", () => {
    const w = world()
    const r = tryListButtons("add done and add to stocking stuffers buttons to this list", NOW, WANT, w.deps)!
    const acts = w.get("want").selectionActions!
    expect(acts.map((a) => a.label)).toEqual(["Done", "Add to Stocking stuffers"])
    expect(w.all().some((l) => l.name === "Stocking stuffers")).toBe(true)
    expect(acts[1]!.until).toBe("2026-12-25")
    expect(r.text).toContain("made it")
  })

  it("one button can do two things", () => {
    const w = world()
    tryListButtons("add a button to this list that marks done and tags gift", NOW, WANT, w.deps)
    expect(w.get("want").selectionActions![0]!.effects).toEqual([{ kind: "complete" }, { kind: "add-tag", tag: "gift" }])
  })

  it("the same name again replaces it", () => {
    const w = world()
    tryListButtons("add a mark owned button to this list", NOW, WANT, w.deps)
    tryListButtons(`add a button called "Mark owned" to this list that marks done`, NOW, WANT, w.deps)
    expect(w.get("want").selectionActions).toHaveLength(1)
    expect(w.get("want").selectionActions![0]!.effects).toEqual([{ kind: "complete" }])
  })

  it("no list named and none shown asks which list, when the line says list", () => {
    const w = world()
    expect(tryListButtons("add a done button to my list", NOW, null, w.deps)!.text).toMatch(/^Which list\?/)
  })

  it("a button that is not a list's goes on to the next lane", () => {
    const w = world()
    expect(tryListButtons("need a new button for my coat", NOW, null, w.deps)).toBeNull()
    expect(tryListButtons("need a new button for my coat", NOW, WANT, w.deps)).toBeNull()
    expect(tryListButtons("remove the button from my shirt", NOW, null, w.deps)).toBeNull()
    expect(tryListButtons("I pressed the button on the dryer", NOW, WANT, w.deps)).toBeNull()
    expect(w.get("want").selectionActions).toBeUndefined()
  })
})

describe("tryListButtons: change", () => {
  it("renames, keeps for good, lists and removes", () => {
    const w = world()
    tryListButtons("add an add to christmas list button and a mark owned button to this list", NOW, WANT, w.deps)
    expect(w.get("want").selectionActions!.map((a) => a.label)).toEqual(["Add to Christmas list", "Mark owned"])
    tryListButtons("rename the owned button to Got it", NOW, WANT, w.deps)
    expect(w.get("want").selectionActions![1]!.label).toBe("Got it")
    tryListButtons("make the christmas button permanent", NOW, WANT, w.deps)
    expect(w.get("want").selectionActions![0]!.until).toBeUndefined()
    expect(tryListButtons("what buttons does this list have?", NOW, WANT, w.deps)!.text).toContain("Got it: moves it to Books I Own")
    const r = tryListButtons("remove the christmas button", NOW, null, w.deps)!
    expect(r.text).toBe("Removed “Add to Christmas list” from books i want to own.")
    expect(w.get("want").selectionActions!.map((a) => a.label)).toEqual(["Got it"])
  })

  it("“remove the old buttons” takes only the ended ones", () => {
    const w = world()
    tryListButtons("add a done button to this list until nov 30", new Date(2026, 10, 1), WANT, w.deps)
    tryListButtons("add a mark owned button to this list", NOW, WANT, w.deps)
    expect(liveActions([w.get("want")], NOW).map((a) => a.label)).toEqual(["Mark owned"])
    tryListButtons("remove the old buttons", NOW, WANT, w.deps)
    expect(w.get("want").selectionActions!.map((a) => a.label)).toEqual(["Mark owned"])
  })
})

describe("tryListButtons: to do push", () => {
  const SAID =
    "Add a button to that to do list 'push' that pushes that to do item to tomorrow. This button should be on the to do list for every day going forward too."

  it("puts Push on every day's To Do and shows today's card", () => {
    const w = world()
    const r = tryListButtons(SAID, NOW, null, w.deps)!
    const [a] = w.get(NA_SMART_DAILY).selectionActions!
    expect(a).toMatchObject({ label: "Push", effects: [{ kind: "push-period", period: "day" }] })
    expect(r.text).toMatch(/every day's To Do/)
    expect(r.text).toMatch(/pushes it to tomorrow/)
    expect(r.show?.period).toMatchObject({ kind: "day", date: "2026-12-01" })
    expect(w.get("want").selectionActions).toBeUndefined()
  })

  it("“this list” after a period To Do card is the same standing list", () => {
    const w = world()
    const shown = { title: "To Do · Tue Dec 1", period: { kind: "day" as const, date: "2026-12-01", label: "today" } }
    tryListButtons("add a push button to this list that pushes to tomorrow", NOW, shown, w.deps)
    expect(w.get(NA_SMART_DAILY).selectionActions![0]!.effects).toEqual([{ kind: "push-period", period: "day" }])
  })
})

describe("nextTask", () => {
  it("moves, tags and sets, and reads the press back", () => {
    const w = world()
    const t = { id: "s", title: "Siddhartha", lists: ["want"] } as unknown as Task
    const next = nextTask(t, [{ kind: "add-to-list", listId: "own" }, { kind: "leave-list" }, { kind: "add-tag", tag: "gift" }], ["want"], w.all())
    expect(next.lists).toEqual(["own"])
    expect(next.tags).toEqual(["gift"])
    expect(completionOf([{ kind: "complete" }])).toBe(true)
    expect(describeAction({ effects: [{ kind: "add-to-list", listId: "own" }, { kind: "leave-list" }] }, w.all(), "books i want to own")).toBe("moves it to Books I Own (off books i want to own)")
    expect(isExpired({ until: "2026-11-30" }, NOW)).toBe(true)
  })

  it("push-period walks the scheduled day forward", () => {
    const t = { id: "x", title: "Finish CDs", scheduledDate: new Date(2026, 11, 1), daysPushed: 0 } as unknown as Task
    const next = nextTask(t, [{ kind: "push-period", period: "day" }], [], [], [], NOW)
    expect(next.daysPushed).toBe(1)
    expect((next.scheduledDate as Date).getDate()).toBe(2)
  })
})
