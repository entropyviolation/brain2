import { beforeEach, describe, expect, it, vi } from "vitest"
import { useTaskStore } from "@/lib/task-store"
import type { List, Task } from "@/lib/types"
import { applyProposals } from "./apply"
import { coreWords, findPlaces, placeFacts, placesAnswer, readCommands, type PlaceWorld } from "./places"
import { askItemExpert, livePlaces } from "./run"

// Fiction only: a library that belongs to nobody.
const list = (id: string, name: string, count = 5, sameType = count) => ({ id, name, count, sameType })
const world = (over: Partial<PlaceWorld> = {}): PlaceWorld => ({
  title: "Cybernetics",
  nouns: ["Book", "Books"],
  lists: [
    list("want", "books i want to own", 80),
    list("own", "Books I Own", 18),
    list("reading", "Reading List", 500),
    list("perfume", "Perfumes I want to own", 9, 0),
    list("cook", "want to cook", 9, 0),
    list("xmas", "Christmas list", 4, 1),
    list("gifts", "Birthday gift ideas", 4, 1),
  ],
  onLists: ["reading"],
  defs: [
    { id: "status", name: "Status", type: "selection", options: ["to-read", "reading", "read"] },
    { id: "own_it", name: "i own it?", type: "string" },
  ],
  attributes: {},
  marks: { own_it: "X" },
  tags: ["signal"],
  itemTags: [],
  operations: [{ id: "op", title: "Operation Lighthouse" }],
  linked: [],
  copies: [],
  ...over,
})
const see = (said: string, over: Partial<PlaceWorld> = {}) => {
  const f = findPlaces(said, world(over))
  return f && f.offers.map((o) => `${o.unsure ? "?" : ""}${o.kind}:${o.kind === "attribute" ? `${o.label}=` : ""}${o.text}`)
}

describe("reading a command", () => {
  it("reads the verb and the place", () => {
    const one = (s: string) => readCommands(s, world())[0]?.[0]
    expect(one("mark this as want to own!!")).toEqual({ verb: "mark", target: "want to own" })
    expect(one("can you please add this book to my christmas list please?")).toEqual({ verb: "add", target: "my christmas list" })
    expect(one("take Cybernetics off the reading list")).toEqual({ verb: "remove", target: "the reading list" })
    expect(one("move this from reading list to books i own")).toEqual({ verb: "move", target: "books i own", from: "reading list" })
    expect(one("I own this now")).toEqual({ verb: "mark", target: "own" })
  })
  it("leaves questions, steps and news alone", () => {
    for (const s of ["what lists is this on?", "who is the author?", "add a step to email Ada Lovelace", "I read the chapter on feedback"]) expect(readCommands(s, world()), s).toEqual([])
  })
  it("wanting is part of the name", () => {
    expect([...coreWords("Books I want to own", ["book"])].sort()).toEqual(["own", "want"])
    expect([...coreWords("Books I Own", ["book"])]).toEqual(["own"])
  })
})

describe("finding the place", () => {
  it("matches the want list, not the own list, its column, or another kind of thing", () => {
    expect(see("mark this as want to own!!")).toEqual(["list_add:books i want to own"])
  })
  it("offers every place that fits: list, flag and tag", () => {
    const over = { defs: [{ id: "f", name: "Want to own", type: "boolean" as const }], tags: ["to-own"] }
    const all = ["list_add:books i want to own", "attribute:Want to own=yes", "tag_add:to-own"]
    expect(see("mark this as want to own", over)).toEqual(all)
    expect(see("add this to books i want to own", over)).toEqual(all)
  })
  it("owning it adds the list and the tick, and takes it off the want list", () => {
    expect(see("mark as owned", { onLists: ["reading", "want"] })).toEqual(["list_add:Books I Own", "attribute:i own it?=X", "list_remove:books i want to own"])
  })
  it("a state can be a field, not a list with a like name", () => {
    expect(see("mark this as reading", { onLists: [] })).toEqual(["attribute:Status=reading"])
    expect(see("add this to reading list", { onLists: [] })).toEqual(["list_add:Reading List"])
    const both = [list("reading", "Reading List"), list("now", "Books I Am Reading")]
    expect(see("add this to my reading list", { onLists: [], lists: both })).toEqual(["list_add:Reading List"])
    expect(see("mark as reading", { onLists: [], lists: both })).toEqual(["list_add:Books I Am Reading", "attribute:Status=reading"])
  })
  it("adds to an operation", () => {
    expect(see("add this to operation lighthouse")).toEqual(["link:Operation Lighthouse"])
  })
  it("two places in one line", () => {
    expect(see("add to christmas list and books i want to own")).toEqual(["list_add:Christmas list", "list_add:books i want to own"])
  })
  it("a tag is made only when asked for as a tag", () => {
    expect(see("tag this systems")).toEqual(["tag_add:systems"])
    expect(see("mark this as systems")).toEqual([])
  })
  it("removes only from where it is", () => {
    expect(see("remove this from the reading list")).toEqual(["list_remove:Reading List"])
    expect(see("remove this from books i own")).toEqual([])
    expect(see("take this off the list", { onLists: ["reading", "xmas"] })).toEqual(["?list_remove:Reading List", "?list_remove:Christmas list"])
  })
  it("a partial name is unticked and asked about", () => {
    expect(see("add this to gift ideas")).toEqual(["?list_add:Birthday gift ideas"])
    expect(placesAnswer(findPlaces("add this to gift ideas", world())!)).toContain("not sure which")
  })
  it("says when it is already there, and when a copy is", () => {
    expect(placesAnswer(findPlaces("add this to reading list", world())!)).toBe("It is already on Reading List.")
    const f = findPlaces("mark as want to own", world({ copies: [{ title: "Cybernetics\tNorbert Wiener", lists: ["want"] }] }))!
    expect(placesAnswer(f)).toContain('Another copy of this is already on that list: "Cybernetics Norbert Wiener".')
  })
  it("names the nearest lists for the model", () => {
    expect(placeFacts("which list should this go on for a gift?", world()).map((f) => f.ref)).toEqual(["gifts", "want", "own"])
  })
})

describe("a turn, through the stores", () => {
  const now = new Date("2026-12-01T12:00:00")
  const task = (id: string, title: string, lists: string[]) => ({ id, title, description: title, type: "book", stage: "list", completed: false, createdAt: now, lists, subtasks: [] }) as unknown as Task
  beforeEach(() => {
    useTaskStore.setState({
      tasks: [task("b1", "Cybernetics", ["reading"]), task("b2", "The Human Use of Human Beings", ["want"])],
      lists: [{ id: "reading", name: "Reading List" }, { id: "want", name: "books i want to own", itemTypeId: "book" }] as unknown as List[],
    })
  })
  const item = () => useTaskStore.getState().tasks.find((t) => t.id === "b1")!

  it("offers in code, writes only on Apply, and asks no model", async () => {
    const call = vi.fn()
    const line = await askItemExpert({ item: item(), thread: [], said: "mark this as want to own!!", model: { call, ladder: ["small"] } })
    expect(call).not.toHaveBeenCalled()
    expect(line.proposals?.map((p) => p.kind)).toEqual(["list_add"])
    expect(line.text).toContain("Nothing is saved until you press Apply.")
    expect(item().lists).toEqual(["reading"])
    expect(applyProposals("b1", line.proposals!).ok).toBe(true)
    expect(item().lists).toEqual(["reading", "want"])
    const off = await askItemExpert({ item: item(), thread: [], said: "remove this from books i want to own", model: { call, ladder: ["small"] } })
    expect(item().lists).toEqual(["reading", "want"])
    applyProposals("b1", off.proposals!)
    expect(item().lists).toEqual(["reading"])
  })

  it("asks when nothing fits, and takes a bare name as the answer", async () => {
    const call = vi.fn(async () => ({ thought: "", answer: "You cannot change the item directly.", cites: [], proposals: [{ kind: "list_add", text: "made up", ref: "G99" }] }))
    const first = await askItemExpert({ item: item(), thread: [], said: "add this to the zeppelin shelf", facts: [], model: { call, ladder: ["small"] } })
    expect(first.text).toContain('matches "the zeppelin shelf". Which one do you mean?')
    expect(first.proposals).toBeUndefined()
    const next = await askItemExpert({ item: item(), thread: [first], said: "books i want to own", facts: [], model: { call, ladder: ["small"] } })
    expect(next.proposals?.map((p) => p.ref)).toEqual(["want"])
  })

  it("the model may offer a list it was shown", async () => {
    const world = livePlaces(item())
    expect(world.lists.find((l) => l.id === "want")).toMatchObject({ count: 1, sameType: 1 })
    const call = vi.fn(async () => ({ thought: "", answer: "It could go on your want list.", cites: ["G1"], proposals: [{ kind: "list_add", text: "", ref: "G1" }] }))
    const line = await askItemExpert({
      item: item(),
      thread: [],
      said: "which list should this go on?",
      facts: [],
      places: { ...world, lists: world.lists.map((l) => ({ ...l, count: 4, sameType: 4 })) },
      model: { call, ladder: ["small"] },
    })
    expect(line.proposals).toMatchObject([{ kind: "list_add", ref: "want", text: "books i want to own" }])
    expect(item().lists).toEqual(["reading"])
  })
})
