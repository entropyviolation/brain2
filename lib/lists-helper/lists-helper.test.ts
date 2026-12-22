import { describe, expect, it } from "vitest"
import { applyItemEditPatch } from "@/lib/commit-item-edit"
import { getBuiltinItemTypes, mergeTypeRegistry } from "@/lib/item-types"
import type { AttributeDefinition, Folder, ItemTypeDefinition, List, Task } from "@/lib/types"
import { newSession, step, type Reply, type Session } from "./session"
import { parsePaste } from "./paste"
import { bookListWords, looksLikeBookImport, parseBooks } from "./books"
import type { Port, World } from "./types"

const types = mergeTypeRegistry(getBuiltinItemTypes())
const list = (id: string, name: string, extra: Partial<List> = {}): List => ({ id, name, color: "#111", description: "", createdAt: new Date(), ...extra })
const task = (id: string, title: string, extra: Partial<Task> = {}): Task => ({
  id,
  description: title,
  title,
  lists: [],
  stage: "list",
  completed: false,
  createdAt: new Date(2026, 0, 1),
  ...extra,
})

function harness(tasks: Task[], lists: List[], folders: Folder[] = [], typeRows: ItemTypeDefinition[] = types) {
  const state = { tasks, lists, folders, types: typeRows, dismissed: new Set<string>(), tomb: [] as string[], writes: 0, affirmations: undefined as World["affirmations"] }
  const port: Port = {
    world: (): World => ({ tasks: state.tasks, lists: state.lists, types: state.types, folders: state.folders, ...(state.affirmations ? { affirmations: state.affirmations } : {}) }),
    now: () => new Date(2026, 10, 2, 12),
    commit: (id, patch) => {
      state.writes++
      state.tasks = state.tasks.map((t) => (t.id === id ? applyItemEditPatch(t, patch) : t))
    },
    commitMany: (changes) => {
      state.writes++
      const by = new Map(changes.map((c) => [c.id, c.patch]))
      let n = 0
      state.tasks = state.tasks.map((t) => {
        const patch = by.get(t.id)
        if (!patch) return t
        n++
        return applyItemEditPatch(t, patch)
      })
      return n
    },
    replaceTasks: (next, tomb) => {
      state.writes++
      state.tasks = next
      state.tomb.push(...tomb)
    },
    addItem: (t) => {
      state.writes++
      state.tasks = [...state.tasks, t]
    },
    removeItem: (id) => {
      state.tasks = state.tasks.filter((t) => t.id !== id)
    },
    addList: (l) => {
      state.lists = [...state.lists, l]
    },
    updateList: (l) => {
      state.lists = state.lists.map((x) => (x.id === l.id ? l : x))
    },
    removeList: (id) => {
      state.lists = state.lists.filter((l) => l.id !== id)
      state.folders = state.folders.map((f) => ({ ...f, listIds: f.listIds.filter((x) => x !== id) }))
    },
    addListLink: (a, b) => {
      state.lists = state.lists.map((l) => (l.id === a ? { ...l, linkedTargetListIds: [...new Set([...(l.linkedTargetListIds ?? []), b])] } : l))
    },
    removeListLink: (a, b) => {
      state.lists = state.lists.map((l) => (l.id === a ? { ...l, linkedTargetListIds: (l.linkedTargetListIds ?? []).filter((x) => x !== b) } : l))
    },
    addFolder: (f) => {
      state.folders = [...state.folders, f]
    },
    removeFolder: (id) => {
      state.folders = state.folders.filter((f) => f.id !== id)
    },
    fileList: (fid, lid) => {
      state.folders = state.folders.map((f) => (f.id === fid ? { ...f, listIds: [...f.listIds, lid] } : f))
    },
    addType: (t) => {
      state.types = [...state.types, t]
    },
    removeType: (id) => {
      state.types = state.types.filter((t) => t.id !== id)
    },
    untombstone: (ids) => {
      state.tomb = state.tomb.filter((x) => !ids.includes(x))
    },
    isDismissed: (k) => state.dismissed.has(k),
    dismiss: (k) => state.dismissed.add(k),
  }
  let session: Session = newSession()
  const say = (text: string) => {
    const out = step(session, text, port)
    session = out.session
    return out.replies.filter((r) => r.kind !== "trace")
  }
  /** Every reply, including the thought-process trace. */
  const sayAll = (text: string) => {
    const out = step(session, text, port)
    session = out.session
    return out.replies
  }
  return { state, port, say, sayAll, get session() { return session } }
}

describe("duplicates", () => {
  const base = () =>
    harness(
      [
        task("a", "Dune", { lists: ["books"], type: "book", attributes: { author: "Frank Herbert" } }),
        task("b", "dune!", { lists: ["books"], type: "book" }),
        task("c", "Emma", { lists: ["books"], type: "book" }),
      ],
      [list("books", "Books", { itemTypeId: "book" })],
    )
  it("suggests a group, then merges on a click and undoes", () => {
    const h = base()
    const r = h.say("help me find and merge duplicate items")
    expect(r.some((x) => x.kind === "dup")).toBe(true)
    h.say("merge")
    expect(h.state.tasks.map((t) => t.id).sort()).toEqual(["a", "c"])
    expect(h.state.tasks.find((t) => t.id === "a")!.attributes?.author).toBe("Frank Herbert")
    expect(h.say("undo")[0]).toMatchObject({ kind: "result" })
    expect(h.state.tasks.map((t) => t.id).sort()).toEqual(["a", "b", "c"])
  })
  it("remembers a dismissal", () => {
    const h = base()
    h.say("find duplicate items")
    h.say("dismiss")
    expect(h.say("find duplicate items")[0]).toMatchObject({ kind: "say", text: expect.stringContaining("No duplicates") })
  })
})

describe("exclusive type", () => {
  const taskList = list("na", "Chores", { itemTypeId: "task" })
  const books = list("books", "Books", { itemTypeId: "book" })
  const make = () =>
    harness(
      [
        task("b1", "Dune", { type: "task", lists: ["books", "chores"] }),
        task("b2", "Emma", { type: "book", lists: ["books"] }),
        task("b3", "Ulysses", { type: "task", lists: ["chores"] }), // book only by... nothing: not a book item
        task("b4", "Hamlet", { type: "task", lists: ["books"] }),
      ],
      [books, list("chores", "Chores", { itemTypeId: "task" }), taskList],
    )
  it("plans first, writes nothing, then applies after yes", () => {
    const h = make()
    const r = h.say('For all Book type items, if that item is also a "Task" type item, it shouldn\'t be. Remove the "Task" item type from all Book type items, and have Book be made the primary item type for all books.')
    expect(r.find((x) => x.kind === "plan")).toBeTruthy()
    h.say("cancel")
    expect(h.state.writes).toBe(0)
    expect(h.say('for all Book type items remove the Task item type')[0]).toMatchObject({ kind: "plan" })
    h.say("cancel")
    const r2 = h.say('remove the Task item type from all Book type items')
    const plan = r2.find((x) => x.kind === "plan")
    expect(plan).toBeTruthy()
    expect(h.state.writes).toBe(0)
    h.say("yes")
    const byId = Object.fromEntries(h.state.tasks.map((t) => [t.id, t]))
    expect(byId.b1!.type).toBe("book")
    expect(byId.b1!.lists).toEqual(["books"])
    expect(byId.b1!.listMembershipExclusions).toEqual(["chores"])
    expect(byId.b4!.type).toBe("book")
    expect(byId.b3!.type).toBe("task")
    h.say("undo")
    expect(h.state.tasks.find((t) => t.id === "b1")!.type).toBe("task")
    expect(h.state.tasks.find((t) => t.id === "b1")!.lists).toEqual(["books", "chores"])
  })
  it("refuses to apply when the data moved after the plan", () => {
    const h = make()
    h.say("remove the Task item type from all Book type items")
    h.state.tasks = h.state.tasks.map((t) => (t.id === "b4" ? { ...t, type: "book" } : t))
    const r = h.say("yes")
    expect(r[0]).toMatchObject({ kind: "say", text: expect.stringContaining("Things changed") })
    expect(h.state.tasks.find((t) => t.id === "b1")!.type).toBe("task")
  })
  it("never orphans an item whose only list is a Task list", () => {
    const h = harness([task("x", "Solo", { type: "book", lists: ["chores"] })], [list("chores", "Chores", { itemTypeId: "task" })])
    const r = h.say("remove the Task item type from all Book type items")
    expect(r[0]).toMatchObject({ kind: "answer" })
  })
})

describe("copy attributes", () => {
  const author: AttributeDefinition = { id: "shelf", name: "Shelf", type: "string" }
  const mood: AttributeDefinition = { id: "mood", name: "Mood", type: "string" }
  const make = () =>
    harness(
      [
        task("17818603962663tgx5", "Model", { type: "book", itemAttributeDefinitions: [mood], attributes: { mood: "calm" } }),
        task("t1", "Dune", { type: "book" }),
        task("t2", "Emma", { type: "book", itemAttributeDefinitions: [mood], attributes: { mood: "wry" } }),
      ],
      [],
    )
  it("adds only the missing fields, never touching a value", () => {
    const h = make()
    h.state.tasks[0] = { ...h.state.tasks[0]!, itemAttributeDefinitions: [mood, author] }
    const r = h.say("make it so that all Book items have at least the attributes that item id 17818603962663tgx5 has")
    const plan = r.find((x) => x.kind === "plan")
    expect(plan).toBeTruthy()
    h.say("yes")
    const dune = h.state.tasks.find((t) => t.id === "t1")!
    expect(dune.itemAttributeDefinitions?.map((d) => d.id).sort()).toEqual(["mood", "shelf"])
    expect(dune.attributes).toBeUndefined()
    const emma = h.state.tasks.find((t) => t.id === "t2")!
    expect(emma.attributes?.mood).toBe("wry")
    expect(emma.itemAttributeDefinitions?.map((d) => d.id).sort()).toEqual(["mood", "shelf"])
  })
  it("says so when the id is unknown", () => {
    const h = make()
    const r = h.say("all Book items should have the attributes item 99999999999zzzz has")
    expect(r[0]).toMatchObject({ kind: "say", text: expect.stringContaining("can't find") })
  })
})

describe("add items", () => {
  const books = list("L1", "Reading", { itemTypeId: "book" })
  it("adds with typed values, skips existing, and undoes", () => {
    const h = harness([task("e", "Emma", { lists: ["L1"] })], [books])
    const r = h.say("add Dune, Emma, Ulysses to list L1 with attributes author: Frank Herbert; pageCount: 412")
    const plan = r.find((x) => x.kind === "plan") as Extract<(typeof r)[number], { kind: "plan" }>
    expect(plan.plan.creates).toHaveLength(2)
    expect(h.state.writes).toBe(0)
    h.say("yes")
    const dune = h.state.tasks.find((t) => t.title === "Dune")!
    expect(dune.lists).toEqual(["L1"])
    expect(dune.attributes?.author).toBe("Frank Herbert")
    expect(dune.attributes?.pageCount).toBe(412)
    h.say("undo")
    expect(h.state.tasks).toHaveLength(1)
  })
  it("uses the focused list", () => {
    const h = harness([], [books])
    h.say("focus on list Reading")
    expect(h.say("add Dune")[0]).toMatchObject({ kind: "plan" })
  })
  it("asks for the count back on a big change", () => {
    const many = Array.from({ length: 30 }, (_, i) => task(`n${i}`, `Item ${i}`, { type: "item" }))
    const h = harness(many, [])
    h.say("change all item items to book")
    expect(h.say("yes")[0]).toMatchObject({ kind: "say", text: expect.stringContaining("yes 30") })
    h.say("yes 30")
    expect(h.state.tasks.every((t) => t.type === "book")).toBe(true)
  })
})

describe("big plans and loose wording", () => {
  const books = list("books", "Books", { itemTypeId: "book" })
  const many = () =>
    harness(
      Array.from({ length: 1200 }, (_, i) => task(`t${i}`, `Book ${i}`, { type: "task", lists: ["books"] })),
      [books],
    )
  it("writes a 1200-item plan in one write and undoes it in one write", () => {
    const h = many()
    h.say("remove the Task item type from all Book type items")
    h.say("yes 1200")
    expect(h.state.writes).toBe(1)
    expect(h.state.tasks.every((t) => t.type === "book")).toBe(true)
    expect(h.state.tasks).toHaveLength(1200)
    h.say("undo")
    expect(h.state.writes).toBe(2)
    expect(h.state.tasks.every((t) => t.type === "task")).toBe(true)
  })
  it("offers the working sentence, both ways round, for a loose line", () => {
    const h = many()
    const r = h.say("Book items that are also Task items should not be Task items anymore")[0]!
    expect(r.kind).toBe("say")
    const texts = (r as Extract<typeof r, { kind: "say" }>).choices?.map((c) => c.text)
    expect(texts).toEqual(["Remove the Task item type from all Book type items", "Remove the Book item type from all Task type items", "cancel"])
    expect(h.say(texts![0]!)[0]).toMatchObject({ kind: "plan" })
  })
})

describe("guardrails", () => {
  const books = list("books", "Books", { itemTypeId: "book" })
  const rows = () => Array.from({ length: 40 }, (_, i) => task(`g${i}`, `Book ${i}`, { type: "task", lists: ["books"] }))
  it("puts everything back when the write loses an item", () => {
    const h = harness(rows(), [books])
    const real = h.port.commitMany
    let ate = false
    h.port.commitMany = (c) => {
      const n = real(c)
      if (!ate) h.state.tasks = h.state.tasks.slice(1) // the first write eats a row
      ate = true
      return n
    }
    h.say("remove the Task item type from all Book type items")
    const r = h.say("yes 40")
    expect(JSON.stringify(r)).toContain("put everything back")
    expect(h.state.tasks.every((t) => t.type === "task")).toBe(true) // the rollback put the old values back
  })
  it("refuses a plan that writes a field the tool may not touch", async () => {
    const { refusal } = await import("./guard")
    const plan = { tool: "retype-items", title: "x", changes: [{ id: "a", title: "A", patch: { completed: true }, before: {}, note: "" }], total: 1 } as never
    expect(refusal(plan)).toMatch(/not allowed to touch/)
    expect(refusal({ tool: "retype-items", title: "x", changes: [{ id: "a", title: "A", patch: { type: "" }, before: {}, note: "" }], total: 1 } as never)).toMatch(/blank/)
    expect(refusal({ tool: "exclusive-type", title: "x", changes: [{ id: "a", title: "A", patch: { lists: [] }, before: {}, note: "" }], total: 1 } as never)).toMatch(/every list/)
  })
  it("offers a key per candidate when a name fits two things", () => {
    const h = harness([task("a", "x")], [])
    const r = h.say('remove the "Lo" item type from all Book type items')[0] as { text: string; choices?: { text: string }[] }
    expect(r.choices?.map((c) => c.text)).toEqual(expect.arrayContaining(['remove the "Location" item type from all Book type items']))
  })
})

describe("duplicates, scoped", () => {
  const rows = () => [
    task("a", "Dune", { lists: ["books"], type: "book" }),
    task("b", "dune!", { lists: ["books"], type: "book" }),
    task("c", "Walk dog", { lists: ["chores"], type: "task" }),
    task("d", "walk dog.", { lists: ["chores"], type: "task" }),
  ]
  const lists = [list("books", "Books", { itemTypeId: "book" }), list("chores", "Chores")]
  it("finds duplicates in a list by name, no 'list' word needed", () => {
    const h = harness(rows(), lists)
    const r = h.say("help me find duplicates in Chores")
    expect(JSON.stringify(r)).toContain("Walk dog")
    expect(JSON.stringify(r)).not.toContain("Dune")
  })
  it("finds duplicates of an item type", () => {
    const h = harness(rows(), lists)
    const r = h.say("find duplicates of item type Book")
    expect(JSON.stringify(r)).toContain("Dune")
    expect(JSON.stringify(r)).not.toContain("Walk dog")
  })
  it("says so when the list is unknown instead of searching everything", () => {
    const h = harness(rows(), lists)
    expect(JSON.stringify(h.say("find duplicates in Nonesuch"))).toContain("don't know a list")
  })
})

describe("collect-items", () => {
  const now = new Date(2026, 10, 2, 12)
  const d = (m: number, day: number) => new Date(2026, m - 1, day)
  const rows = () => [
    task("t1", "Pay rent", { type: "task", lists: ["inbox"], deadline: d(11, 5) }),
    task("t2", "File taxes", { type: "task", lists: ["inbox"], deadline: d(12, 20) }),
    task("t3", "Too late", { type: "task", lists: ["inbox"], deadline: d(12, 30) }),
    task("t4", "Call mom", { type: "note", lists: ["inbox"], deadline: d(11, 6) }),
    task("t5", "Done already", { type: "task", lists: ["inbox"], deadline: d(11, 7), completed: true }),
    task("t6", "No date", { type: "task", lists: ["inbox"] }),
    task("b1", "Dune", { type: "book", lists: ["want"] }),
    task("b2", "Emma", { type: "book", lists: ["want", "own"] }),
    task("b3", "Ulysses", { type: "book", lists: ["want"] }),
  ]
  const lists = () => [list("inbox", "Inbox"), list("want", "Books I want to own"), list("own", "Books I own"), list("plan", "Plan")]
  const folders = (): Folder[] => [{ id: "f1", name: "Home", createdAt: new Date(), listIds: [] }]
  const textOf = (r: unknown) => JSON.stringify(r)

  it("adds task items due from now until a date to an existing list", () => {
    const h = harness(rows(), lists(), folders())
    const r = h.say("add all task type items due from now until Dec 25 to list Plan")
    expect(r[0]).toMatchObject({ kind: "plan" })
    const plan = (r[0] as Extract<(typeof r)[number], { kind: "plan" }>).plan
    expect(plan.changes.map((c) => c.id).sort()).toEqual(["t1", "t2"]) // not t3 (late), t4 (note), t5 (done), t6 (undated)
    expect(textOf(plan.warnings)).toMatch(/finished/)
    h.say("yes")
    expect(h.state.tasks.find((t) => t.id === "t1")!.lists).toEqual(["inbox", "plan"])
    expect(h.state.tasks.find((t) => t.id === "t3")!.lists).toEqual(["inbox"])
    h.say("undo")
    expect(h.state.tasks.find((t) => t.id === "t1")!.lists).toEqual(["inbox"])
  })

  it("makes a new list in a folder for due items of any type", () => {
    const h = harness(rows(), lists(), folders())
    const r = h.say('add all items that are due from now until Dec 25 to new list called "Soon" in Home folder')
    expect(r[0]).toMatchObject({ kind: "plan" })
    h.say("yes")
    const made = h.state.lists.find((l) => l.name === "Soon")!
    expect(made).toBeTruthy()
    expect(h.state.folders[0]!.listIds).toContain(made.id)
    expect(h.state.tasks.filter((t) => t.lists?.includes(made.id)).map((t) => t.id).sort()).toEqual(["t1", "t2", "t4"])
    h.say("undo")
    expect(h.state.lists.some((l) => l.name === "Soon")).toBe(false)
    expect(h.state.folders[0]!.listIds).toEqual([])
  })

  it("collects items on one list that are not on another, into a new list with a new item type", () => {
    const h = harness(rows(), lists(), folders())
    const r = h.say('add all items in list "Books I want to own" that aren\'t in like "Books I own" to new list called "christmas list" with items of new item type "Wishlist Item"')
    expect(r[0]).toMatchObject({ kind: "plan" })
    const plan = (r[0] as Extract<(typeof r)[number], { kind: "plan" }>).plan
    expect(plan.changes.map((c) => c.id).sort()).toEqual(["b1", "b3"]) // Emma is already owned
    expect(plan.setup?.type?.name).toBe("Wishlist Item")
    h.say("yes")
    const made = h.state.lists.find((l) => l.name === "christmas list")!
    const type = h.state.types.find((t) => t.name === "Wishlist Item")!
    expect(made.itemTypeId).toBe(type.id)
    expect(h.state.tasks.find((t) => t.id === "b1")!.type).toBe("book") // primary type untouched
    expect(h.state.tasks.find((t) => t.id === "b1")!.lists).toEqual(["want", made.id])
    h.say("undo")
    expect(h.state.types.some((t) => t.name === "Wishlist Item")).toBe(false)
    expect(h.state.lists.some((l) => l.name === "christmas list")).toBe(false)
    expect(h.state.tasks.find((t) => t.id === "b1")!.lists).toEqual(["want"])
  })

  it("refuses to gather everything, a list name that exists, and an unknown folder", () => {
    const h = harness(rows(), lists(), folders())
    expect(textOf(h.say("add all items to list Plan"))).toMatch(/won't gather everything/)
    expect(textOf(h.say('add all Book items to new list called "Plan"'))).toMatch(/already exists/)
    expect(textOf(h.say('add all Book items to new list called "X" in Nowhere folder'))).toMatch(/don't know a folder/)
  })

  it("says which words it could not read as a date", () => {
    const h = harness(rows(), lists(), folders())
    expect(textOf(h.say("add all items due from now until blorp to list Plan"))).toMatch(/couldn't read/)
  })
})

describe("thought process", () => {
  it("shows the pick, the stages, and the outcome before the answer", () => {
    const h = harness(
      [task("b1", "Dune", { lists: ["want"] })],
      [list("want", "Want")],
    )
    const r = h.sayAll("find duplicate items")
    expect(r[0]).toMatchObject({ kind: "trace" })
    const lines = (r[0] as Extract<(typeof r)[number], { kind: "trace" }>).lines
    expect(lines[0].step).toBe("heard")
    expect(lines.some((l) => l.step === "pick" && /find-duplicates/.test(l.text))).toBe(true)
    expect(lines[lines.length - 1].step).toBe("out")
  })
})

describe("lookup-id", () => {
  const world = () =>
    harness(
      [task("100", "Doors of Perception", { type: "book" }), task("101", "Doors of Perception (notes)"), task("102", "Dune")],
      [list("la", "All Items"), list("lb", "All Items"), list("lc", "Reading")],
      [
        { id: "fa", name: "Next actions", createdAt: new Date(), listIds: ["la"] },
        { id: "fb", name: "Someday", createdAt: new Date(), listIds: ["lb", "lc"] },
      ],
    )
  type Ans = Extract<ReturnType<ReturnType<typeof world>["say"]>[number], { kind: "answer" }>

  it("finds a list by name inside a folder", () => {
    const r = world().say("what is the list id for the All Items list of Next actions folder?")
    expect(r[0]).toMatchObject({ kind: "answer", text: expect.stringContaining("la") })
    expect((r[0] as Ans).candidates).toHaveLength(1)
  })
  it("offers clickable candidates when a name fits several lists", () => {
    const h = world()
    const a = h.say("what is the list id for All Items")[0] as Ans
    expect(a.candidates?.filter((c) => !c.other).map((c) => c.id).sort()).toEqual(["la", "lb"])
    expect(a.candidates?.some((c) => c.other)).toBe(true)
    const picked = h.say(a.candidates![1]!.text)[0] as Ans
    expect(picked.candidates).toHaveLength(1)
    expect(picked.text).toContain(a.candidates![1]!.id)
  })
  it("finds an item by title, with or without its type", () => {
    const h = world()
    const withoutType = h.say("what is the item id for Doors of Perception")[0] as Ans
    expect(withoutType.candidates?.map((c) => c.id)).toEqual(["100"])
    const typed = h.say("what is the item id for Book Doors of Perception?")[0] as Ans
    expect(typed.candidates?.map((c) => c.id)).toEqual(["100"])
    const loose = h.say("item id for Doors")[0] as Ans
    expect(loose.candidates?.filter((c) => !c.other).map((c) => c.id).sort()).toEqual(["100", "101"])
  })
  it("says so when nothing fits", () => {
    expect(world().say("what is the item id for Zzzz")[0]).toMatchObject({ kind: "answer", text: expect.stringContaining("No item") })
  })
})

describe("apply a type to a list's items; pick when unsure", () => {
  const lists = [
    list("mut", "Instagram Mutuals"),
    list("nfb", "I follow (not following back)"),
    list("nfb2", "I follow, they don't follow back"),
    list("misc", "Groceries"),
  ]
  const rows = () => [task("a", "alice", { lists: ["mut"], type: "task" }), task("b", "bob", { lists: ["mut"], type: "task" }), task("c", "milk", { lists: ["misc"], type: "task" })]
  const typeOf = (h: ReturnType<typeof harness>, id: string) => h.state.tasks.find((t) => t.id === id)?.type

  // "Instagram Account" is a built-in type now, which the tool reuses; a new type needs a name nothing has.
  it("makes a new item type and applies it to every item in the list, undoable", () => {
    const h = harness(rows(), lists)
    const r = h.say('apply new item type "Mutual Account" to all items in instagram mutuals list')
    expect(JSON.stringify(r)).toContain("new item type")
    h.say("yes")
    expect(typeOf(h, "a")).toBe("mutual-account")
    expect(typeOf(h, "b")).toBe("mutual-account")
    expect(typeOf(h, "c")).toBe("task")
    expect(h.state.types.some((t) => t.name === "Mutual Account")).toBe(true)
    h.say("undo")
    expect(typeOf(h, "a")).toBe("task")
    expect(h.state.types.some((t) => t.name === "Mutual Account")).toBe(false)
  })

  it("offers the closest lists plus Other when the id lookup finds no exact name", () => {
    const h = harness(rows(), lists)
    const a = h.say("what is the list id for i follow no follow back?")[0] as { candidates?: { id: string; label: string; other?: boolean }[] }
    expect(a.candidates?.filter((c) => !c.other).map((c) => c.id)).toEqual(expect.arrayContaining(["nfb", "nfb2"]))
    expect(JSON.stringify(a)).toContain("Is it one of these")
    expect(a.candidates?.some((c) => c.other)).toBe(true)
  })

  it("Other searches all lists by new words and finishes the request with the pick", () => {
    const h = harness(rows(), lists)
    const first = h.say("apply new item type Account to all items in Zzmutual list")
    expect(JSON.stringify(first)).toContain("Other")
    const ask = h.say("search lists")
    expect(JSON.stringify(ask)).toContain("Type a few words")
    const found = h.say("mutuals")
    const choice = (found[0] as { choices?: { label: string; text: string }[] }).choices!.find((c) => c.label.includes("Instagram Mutuals"))!
    expect(choice.text).toContain('"Instagram Mutuals"')
    expect(JSON.stringify(h.say(choice.text))).toContain('"kind":"plan"')
  })

  describe("three lists with one name", () => {
    const mut = [list("m1", "Instagram mutuals"), list("m2", "Instagram mutuals"), list("m3", "Instagram mutuals")]
    const folders: Folder[] = [{ id: "f1", name: "Social", createdAt: new Date(), listIds: ["m1", "m2"] }]
    const items = () => [
      task("a", "alice", { lists: ["m1"] }),
      task("b", "bob", { lists: ["m1", "m2"] }),
      task("c", "cara", { lists: ["m2"] }),
      task("d", "dee", { lists: ["m3"], type: "book" }),
    ]

    it("offers every fit as its own key (told apart by folder and count), with Details and Cancel", () => {
      const h = harness(items(), mut, folders)
      const r = h.say('apply new item type "Instagram Account" to all items in instagram mutuals list')[0] as { choices: { label: string; text: string; peek?: string }[] }
      const picks = r.choices.filter((c) => c.peek)
      expect(picks).toHaveLength(3)
      expect(new Set(picks.map((c) => c.label)).size).toBe(3)
      expect(picks[0]!.label).toContain("Social")
      expect(picks.map((c) => c.text).join()).toContain("m3")
      expect(r.choices.at(-1)!.text).toBe("cancel")
    })

    it("Details shows the list's items, then Pick this one finishes the request; Back returns to the choices", () => {
      const h = harness(items(), mut, folders)
      const r = h.say('apply new item type "Instagram Account" to all items in instagram mutuals list')[0] as { choices: { text: string; peek?: string }[] }
      const first = r.choices.find((c) => c.peek?.endsWith("m1"))!
      const look = h.say(first.peek!)[0] as { text: string; rows: string[]; choices: { label: string; text: string }[] }
      expect(look.text).toContain("2 items")
      expect(look.rows.join()).toContain("alice")
      expect(h.session.pending).toBeUndefined()
      const back = h.say(look.choices.find((c) => c.label === "Back to the choices")!.text)[0] as { choices: unknown[] }
      expect(back.choices.length).toBeGreaterThan(3)
      const again = h.say(first.peek!)[0] as { choices: { label: string; text: string }[] }
      const plan = h.say(again.choices.find((c) => c.label === "Pick this one")!.text)[0]
      expect(plan.kind).toBe("plan")
    })

    it("Cancel always works and writes nothing", () => {
      const h = harness(items(), mut, folders)
      h.say('apply new item type "Instagram Account" to all items in instagram mutuals list')
      const out = h.say("cancel")[0] as { text: string }
      expect(out.text).toContain("cancelled")
      expect(h.state.writes).toBe(0)
    })

    it("merges all three into one list, keeps every item, and makes the new item type; undo restores", () => {
      const h = harness(items(), mut, folders)
      const plan = h.say('Merge all 3 instagram mutuals lists into 1 list (keep all items) and make the item type new item type "Mutual Account"')[0] as { kind: string; plan: { title: string; changes: unknown[]; dropLists: unknown[] } }
      expect(plan.kind).toBe("plan")
      expect(plan.plan.dropLists).toHaveLength(2)
      h.say("yes")
      expect(h.state.lists.map((l) => l.id)).toEqual(["m1"])
      expect(h.state.tasks).toHaveLength(4)
      expect(h.state.tasks.every((t) => t.lists?.length === 1 && t.lists[0] === "m1")).toBe(true)
      const made = h.state.types.find((t) => t.name === "Mutual Account")!
      expect(h.state.tasks.every((t) => t.type === String(made.id))).toBe(true)
      h.say("undo")
      expect(h.state.lists.map((l) => l.id).sort()).toEqual(["m1", "m2", "m3"])
      expect(h.state.folders[0]!.listIds).toEqual(expect.arrayContaining(["m1", "m2"]))
      expect(h.state.tasks.find((t) => t.id === "b")!.lists).toEqual(["m1", "m2"])
      expect(h.state.tasks.find((t) => t.id === "d")!.type).toBe("book")
      expect(h.state.types.some((t) => t.name === "Mutual Account")).toBe(false)
    })

    it("says so when the stated count is not the count found", () => {
      const h = harness(items(), mut, folders)
      const r = h.say("merge all 2 instagram mutuals lists into one list")[0] as { text: string; choices: { text: string }[] }
      expect(r.text).toContain("found 3")
      expect(r.choices[0]!.text).toContain("3 instagram mutuals")
    })
  })
})

describe("find items that lack an attribute", () => {
  const make = () =>
    harness(
      [
        task("a", "Dune", { type: "book", attributes: { author: "Frank Herbert" } }),
        task("b", "Emma", { type: "book" }),
        task("c", "Ulysses", { type: "book" }),
        task("d", "Dish soap", { type: "task" }),
      ],
      [],
    )
  const text = (rs: ReturnType<ReturnType<typeof make>["say"]>) => JSON.stringify(rs)
  it("keeps the type when question words come before it", () => {
    const out = text(make().say("how many Book items lack an author?"))
    expect(out).toContain("2 matches")
    expect(out).toContain("Emma")
    expect(out).not.toContain("Dish soap")
  })
  it("reads a plural type with no word 'items'", () => {
    const out = text(make().say("which books are missing an author"))
    expect(out).toContain("2 matches")
    expect(out).not.toContain("Dish soap")
  })
  it("says so when no item in scope has that attribute", () => {
    expect(text(make().say("how many Book items lack a flavour?"))).toContain("attribute called")
  })
})

describe("a count and the list in focus", () => {
  const make = () =>
    harness(
      [
        task("a", "Dune", { type: "book", lists: ["read"] }),
        task("b", "Emma", { type: "book", lists: ["gifts"] }),
        task("c", "Mug", { type: "task", lists: ["gifts"] }),
      ],
      [list("read", "Reading"), list("gifts", "Gifts")],
    )
  const text = (rs: unknown) => JSON.stringify(rs)
  it("counts in the focused list when the question names no scope", () => {
    const h = make()
    h.say("focus on list Gifts")
    expect(text(h.say("how many items"))).toContain("2 matches")
  })
  it("counts a named type everywhere and drops the old focus", () => {
    const h = make()
    h.say("focus on list Reading")
    const out = text(h.say("how many Book items"))
    expect(out).toContain("2 matches")
    expect(out).toContain("No list in focus")
    expect(text(h.say("how many items"))).toContain("3 matches")
  })
  it("reads all / total as everything", () => {
    const h = make()
    h.say("focus on list Reading")
    expect(text(h.say("how many items in total"))).toContain("3 matches")
  })
  it("a count in another named list moves off the focus", () => {
    const h = make()
    h.say("focus on list Reading")
    expect(text(h.say("how many items in Gifts"))).toContain("2 matches")
    expect(text(h.say("how many items"))).toContain("3 matches")
  })
})

describe("shopping-list", () => {
  const rows = () => [
    task("s1", "fine sandpaper", { lists: ["needed"] }),
    task("s2", "omnichord cord", { lists: ["shop", "amazon"] }),
    task("s3", "Omnichord cord", { lists: ["temu"] }),
    task("s4", "paint brush cleaner", { lists: ["temu"] }),
    task("s5", "Silver polish", { lists: ["shop", "bought"] }),
    task("s6", "Old thing", { lists: ["shop"], completed: true }),
    task("s7", "Richard", { lists: ["texts"] }),
    task("s8", "sand the frame", { type: "task", lists: ["inbox"] }),
  ]
  const lists = () => [
    list("needed", "needed"),
    list("shop", "shopping list"),
    list("amazon", "Amazon"),
    list("temu", "misc"),
    list("bought", "purchased"),
    list("texts", "texts I need to send"),
    list("inbox", "Inbox"),
  ]
  const folders = (): Folder[] => [{ id: "f1", name: "online shopping", createdAt: new Date(), listIds: ["temu"] }]
  const LINE = "Help me find all the things that I need to get or that i want or that i need to buy (create a consolidated nov 8th shopping list so i can place online orders). it must have at least modafinil, sandpaper, primer "

  it("reads the free-form request: name from the date, three must-haves", () => {
    const h = harness(rows(), lists(), folders())
    const all = h.sayAll(LINE)
    expect(JSON.stringify(all.find((r) => r.kind === "trace"))).toMatch(/shopping-list/)
    const plan = (all.find((r) => r.kind === "plan") as { plan: import("./types").Plan }).plan
    expect(plan.tool).toBe("shopping-list")
    expect(plan.setup?.list?.name).toBe("Nov 8 shopping list")
    // s3 folds into s2 (same name), s5 is bought, s6 done, s7 not a buy list, s8 not on one.
    expect(plan.changes.map((c) => c.id).sort()).toEqual(["s1", "s2", "s4"])
    expect((plan.creates ?? []).map((t) => t.title)).toEqual(["modafinil", "primer"])
    expect(plan.warnings.join(" ")).toMatch(/sandpaper → "fine sandpaper"/)
  })

  it("writes on yes, then undo takes the list and the made items away", () => {
    const h = harness(rows(), lists(), folders())
    h.say(LINE)
    h.say("yes")
    const made = h.state.lists.find((l) => l.name === "Nov 8 shopping list")!
    expect(made).toBeTruthy()
    const on = h.state.tasks.filter((t) => t.lists?.includes(made.id)).map((t) => t.title).sort()
    expect(on).toEqual(["fine sandpaper", "modafinil", "omnichord cord", "paint brush cleaner", "primer"])
    h.say("undo")
    expect(h.state.lists.some((l) => l.name === "Nov 8 shopping list")).toBe(false)
    expect(h.state.tasks.some((t) => t.title === "modafinil")).toBe(false)
    expect(h.state.tasks.find((t) => t.id === "s1")!.lists).toEqual(["needed"])
  })

  it("skips a named list, and asking again adds only what is new", () => {
    const h = harness(rows(), lists(), folders())
    const r = h.say('create a shopping list called "Orders" skip "misc"')
    const plan = (r[0] as { plan: import("./types").Plan }).plan
    expect(plan.changes.map((c) => c.id).sort()).toEqual(["s1", "s2"])
    h.say("yes")
    const again = h.say('create a shopping list called "Orders" skip "misc". it must have at least sandpaper')
    expect(JSON.stringify(again)).toMatch(/Nothing to add/)
  })
})

describe("an Affirmation item type for a list's items", () => {
  const LINE =
    'all the Affirmations on this list should have item type "Affirmation" and NOT be item type task! affirmations have built in attributes of number of times repeated (based on how many times it has randomly come up on a day and times the user actually said it) and the dates.'
  const make = () => {
    const h = harness(
      [
        task("a", "I am calm.", { lists: ["aff"], type: "task", noteLog: [{ id: "n1", date: "2026-11-01", text: "felt true" }], attributes: { mine: "kept" } }),
        task("b", "I keep my word", { lists: ["aff", "todo"], type: "task", completed: true }),
        task("c", "buy milk", { lists: ["todo"], type: "task" }),
      ],
      [list("aff", "Affirmations", { itemTypeId: "task" }), list("todo", "To do", { itemTypeId: "task" })],
    )
    h.state.affirmations = {
      said: [
        { key: "i am calm", date: "2026-11-20" },
        { key: "i am calm", date: "2026-11-20" },
        { key: "i am calm", date: "2026-11-22" },
      ],
      shown: [
        { date: "2026-11-19", lines: ["I am calm", "Other"] },
        { date: "2026-11-22", lines: ["I AM CALM!", "I keep my word"] },
      ],
    }
    return h
  }
  const row = (h: ReturnType<typeof harness>, id: string) => h.state.tasks.find((t) => t.id === id)!

  it("makes the type with its counts, applies it to the open list only, moves the list's Task pin, and undoes", () => {
    const h = make()
    h.say("focus on list Affirmations")
    const before = JSON.stringify(h.state.tasks.map((t) => ({ ...t, type: undefined, attributes: undefined })))
    const plan = JSON.stringify(h.say(LINE))
    expect(plan).toContain('"kind":"plan"')
    expect(plan).toContain('new item type \\"Affirmation\\"')
    h.say("yes")
    const type = h.state.types.find((t) => t.name === "Affirmation")!
    expect(type.attributes!.map((a) => a.name)).toEqual(["Times came up", "Times said", "Days came up", "Days said", "Last said"])
    expect(row(h, "a").type).toBe(type.id)
    expect(row(h, "b").type).toBe(type.id)
    expect(row(h, "c").type).toBe("task")
    expect(row(h, "a").attributes).toMatchObject({
      mine: "kept",
      "affirmation-times-shown": 2,
      "affirmation-times-said": 3,
      "affirmation-days-said": ["2026-11-20", "2026-11-22"],
      "affirmation-last-said": "2026-11-22",
    })
    expect(row(h, "b").attributes?.["affirmation-times-shown"]).toBe(1)
    // Nothing else on any item moved: notes, lists, done state.
    expect(JSON.stringify(h.state.tasks.map((t) => ({ ...t, type: undefined, attributes: undefined })))).toBe(before)
    expect(h.state.lists.find((l) => l.id === "aff")!.itemTypeIds).toEqual([type.id])
    expect(h.state.lists.find((l) => l.id === "todo")!.itemTypeId).toBe("task")
    h.say("undo")
    expect(row(h, "a").type).toBe("task")
    expect(row(h, "a").attributes).toMatchObject({ mine: "kept" })
    expect(row(h, "a").attributes?.["affirmation-times-said"] ?? null).toBeNull()
    expect(h.state.lists.find((l) => l.id === "aff")!.itemTypeId).toBe("task")
    expect(h.state.lists.find((l) => l.id === "aff")!.itemTypeIds).toBeUndefined()
    expect(h.state.types.some((t) => t.name === "Affirmation")).toBe(false)
  })

  it("finds the list from the items' name when no list is open, and reuses an Affirmation type that exists", () => {
    const h = make()
    h.say(LINE)
    h.say("yes")
    const id = h.state.types.find((t) => t.name === "Affirmation")!.id
    expect(row(h, "a").type).toBe(id)
    // Asking again only refreshes counts that changed.
    h.state.affirmations!.said.push({ key: "i am calm", date: "2026-11-23" })
    const again = JSON.stringify(h.say(LINE))
    expect(again).toContain("counts and days filled")
    expect(again).not.toContain("new item type")
    h.say("yes")
    expect(row(h, "a").attributes?.["affirmation-times-said"]).toBe(4)
    expect(h.state.types.filter((t) => t.name === "Affirmation")).toHaveLength(1)
  })
})

describe("view feature: semantic search on a list's Default view", () => {
  const dewey: AttributeDefinition = { id: "attr_dewey_subjects", name: "Dewey subjects", type: "multistring" }
  const year: AttributeDefinition = { id: "attr_date", name: "Date", type: "number" }
  const ddc: AttributeDefinition = { id: "attr_dewey_number", name: "Dewey number", type: "string" }
  const make = () =>
    harness(
      [
        task("a", "Consciousness Explained", { lists: ["own"], type: "book", attributes: { attr_dewey_subjects: ["Philosophy & psychology", "The self"] } }),
        task("b", "A Mathematician's Apology", { lists: ["own"], type: "book", attributes: { attr_dewey_subjects: ["Mathematics"] } }),
        task("c", "Untagged", { lists: ["own"], type: "book" }),
      ],
      [list("own", "Books I Own", { itemTypeId: "book", itemAttributes: [dewey, year, ddc] }), list("other", "Films")],
    )
  const LINE = 'i want to add a search labeled "Semantic Subject Search" that semantically searches books in this list by "Dewey subjects" attribute'

  it("fills the prebuilt kind's slots from the open list, plans, writes only the Default view, and undoes", () => {
    const h = make()
    h.say("focus on list Books I Own")
    const before = JSON.stringify(h.state.tasks)
    const plan = h.say(LINE).find((r) => r.kind === "plan")
    expect(plan && plan.kind === "plan" && plan.plan.title).toBe('Add "Semantic Subject Search" to "Books I Own"')
    expect(JSON.stringify(plan)).toContain("items with Dewey subjects to rank")
    expect(h.state.lists.find((l) => l.id === "own")!.defaultView).toBeUndefined()
    h.say("yes")
    expect(h.state.lists.find((l) => l.id === "own")!.defaultView?.features).toEqual([
      { id: "semantic-subject-search", kind: "semantic-search", label: "Semantic Subject Search", attributeId: "attr_dewey_subjects" },
    ])
    expect(JSON.stringify(h.state.tasks)).toBe(before)
    // Asking again changes nothing.
    expect(JSON.stringify(h.say(LINE))).toContain("already has")
    h.say("undo")
    expect(h.state.lists.find((l) => l.id === "own")!.defaultView).toBeUndefined()
  })

  it("reads a named list, unquoted attribute words, and builds a label when none is said", () => {
    const h = make()
    const out = JSON.stringify(h.sayAll('add a semantic search on list "Books I Own" by the dewey subject attribute'))
    expect(out).toContain('Add \\"Semantic Dewey subjects Search\\" to \\"Books I Own\\"')
    expect(out).toContain("Picked tool view-feature")
  })

  it("offers close attribute names as keys, refuses a number attribute, and asks for a list when none is open", () => {
    const h = make()
    h.say("focus on list Books I Own")
    expect(JSON.stringify(h.say('add a semantic search by "subjects" attribute'))).toContain("Semantic Dewey subjects Search")
    h.say("cancel")
    const asked = JSON.stringify(h.say('add a semantic search by "dewey" attribute'))
    expect(asked).toContain('by \\"Dewey subjects\\" attribute')
    expect(asked).toContain('by \\"Dewey number\\" attribute')
    expect(JSON.stringify(h.say('add a semantic search by "Date" attribute'))).toContain("no words to search by meaning")
    const fresh = make()
    expect(JSON.stringify(fresh.say('add a semantic search by "Dewey subjects" attribute'))).toContain("Which list?")
  })

  it("removes a feature by its label", () => {
    const h = make()
    h.say("focus on list Books I Own")
    h.say(LINE)
    h.say("yes")
    const plan = h.say("remove the Semantic Subject Search").find((r) => r.kind === "plan")
    expect(plan && plan.kind === "plan" && plan.plan.title).toBe('Remove "Semantic Subject Search" from "Books I Own"')
    h.say("yes")
    expect(h.state.lists.find((l) => l.id === "own")!.defaultView?.features).toBeUndefined()
  })
})

describe("view feature: a hide button on a list's Default view", () => {
  const status: AttributeDefinition = { id: "attr_status", name: "Status", type: "selection", options: ["Built", "Partial", "Planned", "Missing", "Shifted", "Ops", "In progress"] }
  const owner: AttributeDefinition = { id: "attr_owner", name: "Owner", type: "string" }
  const LINE = 'add a button to default view "hide built" which hides items with status = built (toggle hide built/show built)'
  const make = () =>
    harness(
      [
        task("a", "Login", { lists: ["all"], attributes: { attr_status: "Built", attr_owner: "Ada Lovelace" } }),
        task("b", "Search", { lists: ["all"], attributes: { attr_status: "Partial", attr_owner: "Ada Lovelace" } }),
        task("c", "Dock", { lists: ["all"], attributes: { attr_status: "Built", attr_owner: "Alan Turing" } }),
      ],
      [list("all", "Roadmap", { itemAttributes: [status, owner] }), list("other", "Films")],
    )

  it("plans a hide button for the open list instead of adding an item, writes only the Default view, and undoes", () => {
    const h = make()
    h.say("focus on list Roadmap")
    const before = JSON.stringify(h.state.tasks)
    const replies = h.sayAll(LINE)
    const text = JSON.stringify(replies)
    expect(text).toContain("Picked tool view-feature")
    expect(text).toContain("hide-toggle")
    expect(text).toContain('Status = \\"built\\"')
    expect(text).not.toContain("add-items")
    const plan = replies.find((r) => r.kind === "plan")
    expect(plan && plan.kind === "plan" && plan.plan.title).toBe('Add "hide built" to "Roadmap"')
    expect(plan && plan.kind === "plan" && plan.plan.oneTime).toBe(false)
    expect(plan && plan.kind === "plan" && plan.plan.impacts.some((i) => i.count === 2 && /would hide/.test(i.label))).toBe(true)
    expect(h.state.lists.find((l) => l.id === "all")!.defaultView).toBeUndefined()
    h.say("yes")
    expect(h.state.tasks).toHaveLength(3)
    expect(JSON.stringify(h.state.tasks)).toBe(before)
    expect(h.state.lists.find((l) => l.id === "all")!.defaultView?.features).toEqual([
      {
        id: "hide-built",
        kind: "hide-toggle",
        label: "hide built",
        showLabel: "show built",
        attributeId: "attr_status",
        matches: [{ attributeId: "attr_status", value: "Built" }],
      },
    ])
    expect(JSON.stringify(h.say(LINE))).toContain("already has")
    h.say("undo")
    expect(h.state.lists.find((l) => l.id === "all")!.defaultView).toBeUndefined()
  })

  it("hides on every named attribute, on a list named in the line", () => {
    const h = make()
    const out = JSON.stringify(h.say('add a button on list "Roadmap" called "hide ada" which hides items with status = built and owner = Ada Lovelace'))
    expect(out).toContain('Add \\"hide ada\\" to \\"Roadmap\\"')
    expect(out).toContain("Status is Built and Owner is Ada Lovelace")
    expect(out).toContain("item it would hide")
    expect(out).toContain('"count":1')
    h.say("yes")
    expect(h.state.lists.find((l) => l.id === "all")!.defaultView?.features?.[0]).toMatchObject({
      label: "hide ada",
      showLabel: "show ada",
      matches: [
        { attributeId: "attr_status", value: "Built" },
        { attributeId: "attr_owner", value: "Ada Lovelace" },
      ],
    })
  })

  it("asks which list, which attribute, and still plans a value that is not a selection option", () => {
    const h = make()
    expect(JSON.stringify(h.say(LINE))).toContain("Which list?")
    h.say("focus on list Roadmap")
    const asked = JSON.stringify(h.say('add a button "hide cooked" which hides items with cooked = yes'))
    expect(asked).toContain("no attribute called")
    expect(asked).toContain("Status")
    const odd = JSON.stringify(h.say('add a button "hide mystery" which hides items with status = mystery'))
    expect(odd).toContain("not one of")
    expect(odd).toContain('Add \\"hide mystery\\"')
    expect(odd).not.toContain("add-items")
  })

  it("puts the button on the open All Items list", () => {
    const h = harness(
      [task("a", "Login", { lists: ["__all-items__root"], attributes: { attr_status: "Built" } })],
      [list("__all-items__root", "All Items", { itemAttributes: [status] })],
    )
    h.say("focus on list all items")
    expect(h.session.listId).toBe("__all-items__root")
    h.say(LINE)
    h.say("yes")
    expect(h.state.tasks).toHaveLength(1)
    expect(h.state.lists[0]!.defaultView?.features?.[0]).toMatchObject({ kind: "hide-toggle", label: "hide built", showLabel: "show built" })
  })

  it("removes the button by its label", () => {
    const h = make()
    h.say("focus on list Roadmap")
    h.say(LINE)
    h.say("yes")
    const plan = h.say("remove the hide built button").find((r) => r.kind === "plan")
    expect(plan && plan.kind === "plan" && plan.plan.title).toBe('Remove "hide built" from "Roadmap"')
    h.say("yes")
    expect(h.state.lists.find((l) => l.id === "all")!.defaultView?.features).toBeUndefined()
  })
})

describe("All Items lists work like any other list", () => {
  const folder: Folder = { id: "f-books", name: "Books", createdAt: new Date(), listIds: ["own", "want", "__all-items__f-books"] }
  const base = () =>
    harness(
      [
        task("a", "Dune", { lists: ["own"], type: "book", attributes: { author: "Frank Herbert" } }),
        task("b", "dune", { lists: ["want"], type: "book" }),
        task("c", "Emma", { lists: ["__all-items__f-books"], type: "book" }),
        task("d", "Emma.", { lists: ["want"], type: "book" }),
        task("x", "Dune", { lists: ["elsewhere"], type: "book" }),
      ],
      [list("own", "Books I Own"), list("want", "Books I Want"), list("elsewhere", "Other"), list("__all-items__f-books", "All Items"), list("__all-items__root", "All Items")],
      [folder],
    )

  it("finds duplicates across the folder's lists and pool, and a merge keeps every list", () => {
    const h = base()
    h.say("focus on list all items in Books")
    expect(h.session.listId).toBe("__all-items__f-books")
    const r = h.say("help me find and merge duplicate items")
    expect(r.some((x) => x.kind === "say" && /2 possible duplicates/.test(x.text))).toBe(true)
    h.say("merge")
    const dune = h.state.tasks.find((t) => t.id === "a" || t.id === "b")!
    expect([...(dune.lists ?? [])].sort()).toEqual(["own", "want"])
    h.say("merge")
    const emma = h.state.tasks.find((t) => t.id === "c" || t.id === "d")!
    expect([...(emma.lists ?? [])].sort()).toEqual(["__all-items__f-books", "want"])
    expect(h.state.tasks.some((t) => t.id === "x")).toBe(true)
  })

  it("counts a folder's All Items by name and labels it with the folder", () => {
    const h = base()
    const r = h.say("how many items in Books: all")
    expect(r[0]).toMatchObject({ kind: "answer", text: expect.stringContaining("Books · All Items") })
    expect((r[0] as { text: string }).text).toMatch(/^4 matches/)
  })

  it("adds new items into the folder's pool", () => {
    const h = base()
    h.say("focus on list all items in Books")
    h.say("add Middlemarch")
    h.say("yes")
    expect(h.state.tasks.find((t) => t.title === "Middlemarch")?.lists).toEqual(["__all-items__f-books"])
  })

  it("Home's All Items holds every item", () => {
    const h = base()
    h.say("focus on list all items")
    expect(h.session.listId).toBe("__all-items__root")
    const r = h.say("help me find and merge duplicate items")
    expect(r.some((x) => x.kind === "say" && /possible duplicates/.test(x.text))).toBe(true)
  })
})

describe("paste items: a pasted block of items and section headers", () => {
  const brain2 = list("L1", "brain2")
  const PASTE = [
    "please add all these items to the list with the appropriate tags and sublists and stuff and then merge all existing items with new items if they're identical. ITEMS:",
    "Today / blocking:",
    "- Fix Marilyn's brain2 login",
    "- Finish the foxtide stuff: CDs + merch",
    "Bugs and breakage:",
    "- [ ] Grocery auto-pins itself for no reason",
    "- Post-completion is broken",
    "- Keyboard collapsing on reload, and it's very annoying",
    "AI:",
    "- Semantic search over notes and journals; knowledge-graph Q&A",
    "A trailing line that names nothing:",
    "and this line is not a bullet, so it is not an item.",
  ].join("\n")
  const existed = () => task("x", "post-completion is broken", { lists: ["L1"] })
  const planOf = (replies: { kind: string }[]) => {
    const r = replies.find((x) => x.kind === "plan") as unknown as Extract<Reply, { kind: "plan" }> | undefined
    if (!r) throw new Error(`no plan: ${JSON.stringify(replies)}`)
    return r.plan
  }

  it("reads the block into the open list, one tag per section, and merges a name already there", () => {
    const h = harness([existed()], [brain2])
    h.say("focus on list brain2")
    const replies = h.say(PASTE)
    // "semantic search" in a pasted block is an item, not a request for a view feature.
    expect(replies.some((x) => x.kind === "say" && /Which attribute/.test(x.text))).toBe(false)
    const plan = planOf(replies)
    expect(plan.tool).toBe("paste-items")
    expect(plan.creates?.map((c) => c.tags)).toEqual([["Today / blocking"], ["Today / blocking"], ["Bugs and breakage"], ["Bugs and breakage"], ["AI"]])
    expect(plan.creates?.map((c) => c.title)).toContain("Grocery auto-pins itself for no reason")
    expect(plan.changes.map((c) => c.title)).toEqual(["post-completion is broken"])
    expect(plan.total).toBe(6)
    expect(plan.title).toContain('"brain2"')
    expect(h.state.writes).toBe(0)
  })

  it("writes on yes and undo puts every tag and item back", () => {
    const h = harness([existed()], [brain2])
    h.say("focus on list brain2")
    h.say(PASTE)
    h.say("yes")
    expect(h.state.tasks).toHaveLength(6)
    expect(h.state.tasks.filter((t) => t.lists?.includes("L1"))).toHaveLength(6)
    expect(h.state.tasks.find((t) => t.title === "post-completion is broken")!.tags).toEqual(["Bugs and breakage"])
    expect(h.state.tasks.find((t) => t.title === "Keyboard collapsing on reload, and it's very annoying")!.tags).toEqual(["Bugs and breakage"])
    h.say("undo")
    expect(h.state.tasks).toHaveLength(1)
    expect(h.state.tasks[0]!.tags ?? []).toEqual([])
  })

  it("adds nothing twice: the same paste again is a no-op", () => {
    const h = harness([existed()], [brain2])
    h.say("focus on list brain2")
    h.say(PASTE)
    h.say("yes")
    const again = h.say(PASTE)
    expect(again[0]).toMatchObject({ kind: "answer", text: expect.stringContaining("Nothing to add") })
    expect(h.state.tasks).toHaveLength(6)
  })

  it("asks which list when none is open", () => {
    const h = harness([], [brain2])
    expect(h.say(PASTE)[0]).toMatchObject({ kind: "say", text: expect.stringContaining("Which list") })
  })
})

describe("paste items: the shape the chat box actually sends (no '-' marks)", () => {
  const brain2 = list("L1", "brain2")
  // Copied out of a rendered list, the bullets arrive as plain indented lines and headings keep their numbers.
  const PLAIN = [
    "please add all these items to the list with the appropriate tags and sublists and stuff and then merge all existing items with new items if they're identical. ITEMS:",
    "Today / blocking:",
    " Fix Marilyn's brain2 login",
    " Finish the foxtide stuff: CDs + merch",
    "Bugs and breakage:",
    " Grocery auto-pins itself for no reason",
    " Post-completion is broken",
    "9. Lists",
    " List/spreadsheet view needs real work",
    " Photo gallery / board view for lists",
    '10. Data → "metacognition"',
    " Redo data on desktop generally",
    "18. Loose ends to clarify",
    ' "dh skincare"',
    "Two notes on the shape of this. The same items appear twice in the dump, so I merged each into one line, and you can file this wherever you like it best in the app.",
  ].join("\n")

  it("reads every plain line as an item and every numbered heading as a section", () => {
    const block = parsePaste(PLAIN)
    expect(block.plain).toBe(true)
    expect(block.sections.map((s) => s.name)).toEqual(["Today / blocking", "Bugs and breakage", "Lists", 'Data → "metacognition"', "Loose ends to clarify"])
    expect(block.sections.flatMap((s) => s.titles)).toHaveLength(8)
    expect(block.sections.some((s) => s.titles.includes(s.name))).toBe(false)
    expect(block.sections.flatMap((s) => s.titles)).not.toContain("Lists")
  })

  it("stops at a pasted reply, so the chat itself is never read as items", () => {
    const withReply = `${PLAIN}\nBIMBY 09:55 PM\nPLAN · nothing written yet\n13 new items go on "brain2", read from 2 sections of the paste.\nYes, do it\n`
    const block = parsePaste(withReply)
    expect(block.sections.flatMap((s) => s.titles)).toHaveLength(8)
  })

  it("plans the block with a tag per section, no heading among the items", () => {
    const h = harness([], [brain2])
    h.say("focus on list brain2")
    const found = h.say(PLAIN).find((x) => x.kind === "plan") as Extract<Reply, { kind: "plan" }> | undefined
    expect(found).toBeTruthy()
    const plan = found!.plan
    expect(plan.tool).toBe("paste-items")
    expect(plan.creates?.map((c) => c.tags)).toEqual([["Today / blocking"], ["Today / blocking"], ["Bugs and breakage"], ["Bugs and breakage"], ["Lists"], ["Lists"], ['Data → "metacognition"'], ["Loose ends to clarify"]])
    expect(plan.creates?.map((c) => c.title)).not.toContain("Lists")
    expect(plan.total).toBe(8)
  })
})

describe("paste reading (pure)", () => {
  it("groups bullets under headers, strips checkboxes, and reads a repeat once", () => {
    const block = parsePaste(
      ['ITEMS:', '9. Lists', '- a thing', '- b thing', '- B thing', '10. Data - "meta"', '- [x] c thing', 'A heading with nothing under it:'].join("\n"),
    )
    expect(block.sections.map((s) => [s.name, s.titles])).toEqual([
      ["Lists", ["a thing", "b thing"]],
      ['Data - "meta"', ["c thing"]],
    ])
    expect(block.repeated).toBe(1)
  })
})

describe("doc update: a pasted audit updates the list's items", () => {
  const ideas = list("L9", "ideas")
  const DOC = [
    "use the following information to update this to do / ideas list:",
    "How to read this",
    "Status\tMeaning",
    "Built",
    "In the product",
    "Partial",
    "Started; gaps remain",
    "Missing",
    "Nothing found",
    "Writing and docs",
    "Idea\tStatus\tExtent & notes",
    "Export PDF perfect",
    "Partial",
    "Print window and Save as PDF; no dedicated engine.",
    "Better sorting for docs",
    "Partial",
    "Folders A to Z only.",
    "Speed reader on phone",
    "Built",
    "Wraps the reader view on mobile.",
    "BIM and chat",
    "Idea\tStatus\tExtent & notes",
    "BIM and BIMBIES great at clarifying questions",
    "Partial → strong base",
    "One question per turn; many lanes still file or pass.",
    "Printable scannable booklets",
    "Missing",
    "No generator found.",
    "Rough scorecard (headline bullets)",
    "Headline\tVerdict",
    "PDF export perfect",
    "Partial (print only)",
    "The doc said nothing else about this sentence.",
  ].join("\n")
  const items = () => [
    task("a", "make sure export pdf works perfectly too", { lists: ["L9"] }),
    task("b", "better sorting for docs", { lists: ["L9"] }),
    task("b2", "Better sorting for docs!", { lists: ["L9"], tags: ["eventually"] }),
    task("c", "something i want to develop is getting the bim and all bimbies really good at coming up with clarifying questions", { lists: ["L9"] }),
    task("d", "speed reader on phone", { lists: ["L9"], noteLog: [{ id: "old", date: "2026-11-01", text: "my own note" }] }),
    task("e", "unrelated idea about gardening", { lists: ["L9"] }),
  ]
  const planOf = (replies: { kind: string }[]) => {
    const r = replies.find((x) => x.kind === "plan") as unknown as Extract<Reply, { kind: "plan" }> | undefined
    if (!r) throw new Error(`no plan: ${JSON.stringify(replies)}`)
    return r.plan
  }

  it("matches rows to items, merges the duplicate, sets status, notes, tags, renames a long title, and adds what fits nothing", () => {
    const h = harness(items(), [ideas])
    h.say("focus on list ideas")
    const plan = planOf(h.say(DOC))
    expect(plan.tool).toBe("doc-update")
    expect(plan.merges?.map((m) => [m.survivorId, m.discardedIds])).toEqual([["b", ["b2"]]])
    const by = new Map(plan.changes.map((c) => [c.id, c]))
    expect((by.get("a")!.patch.attributes as Record<string, string>)["item-status"]).toBe("Partial")
    // The scorecard line folds into the same item's note instead of becoming a new item.
    const aNote = (by.get("a")!.patch.noteLog as { text: string }[]).at(-1)!.text
    expect(aNote).toContain("Print window and Save as PDF")
    expect(aNote).toContain("PDF export perfect: Partial (print only)")
    expect(by.get("a")!.patch.tags).toEqual(["Writing and docs"])
    expect(by.get("c")!.patch.title).toBe("BIM and BIMBIES great at clarifying questions")
    expect((by.get("c")!.patch.noteLog as { text: string }[]).at(-1)!.text).toContain("Was titled: something i want")
    expect((by.get("c")!.patch.noteLog as { text: string }[]).at(-1)!.text).toContain("Partial (→ strong base)")
    // An old note is kept beside the new one.
    expect((by.get("d")!.patch.noteLog as { id: string }[]).map((n) => n.id)[0]).toBe("old")
    expect(by.has("e")).toBe(false)
    expect(plan.creates?.map((c) => c.title)).toEqual(["Printable scannable booklets"])
    expect(plan.creates![0]!.attributes).toEqual({ "item-status": "Missing" })
    expect(h.state.writes).toBe(0)
  })

  it("writes on yes, undo puts it all back, and the same doc twice adds nothing", () => {
    const h = harness(items(), [ideas])
    h.say("focus on list ideas")
    h.say(DOC)
    h.say("yes")
    expect(h.state.tasks.some((t) => t.id === "b2")).toBe(false)
    const b = h.state.tasks.find((t) => t.id === "b")!
    expect(b.tags).toEqual(expect.arrayContaining(["eventually", "Writing and docs"]))
    expect(b.attributes?.["item-status"]).toBe("Partial")
    // Status is a column on the list, with the legend's words as options.
    expect(h.state.lists.find((l) => l.id === "L9")!.itemAttributes).toEqual([{ id: "item-status", name: "Status", type: "selection", options: ["Built", "Partial", "Missing"] }])
    expect(h.state.tasks.find((t) => t.id === "c")!.title).toBe("BIM and BIMBIES great at clarifying questions")
    expect(h.state.tasks.find((t) => t.title === "Printable scannable booklets")).toBeTruthy()
    const again = h.say(DOC)
    expect(again.find((x) => x.kind === "answer")).toMatchObject({ text: expect.stringContaining("Nothing to change") })
    h.say("undo")
    const back = new Map(h.state.tasks.map((t) => [t.id, t]))
    expect([...back.keys()].sort()).toEqual(["a", "b", "b2", "c", "d", "e"])
    expect(back.get("c")!.title).toContain("something i want")
    expect(back.get("b")!.attributes?.["item-status"]).toBeUndefined()
    expect(back.get("d")!.noteLog).toEqual([{ id: "old", date: "2026-11-01", text: "my own note" }])
    expect(h.state.lists.find((l) => l.id === "L9")!.itemAttributes ?? []).toEqual([])
  })

  it("a plain paste of items is still a paste, not a doc update", () => {
    const h = harness([], [ideas])
    h.say("focus on list ideas")
    const r = h.say("please add these items: ITEMS:\n- one\n- two\n- three\n- four\n- five\n- six")
    expect(planOf(r).tool).toBe("paste-items")
  })
})

describe("add books: a pasted recommendation text into the reading list", () => {
  const TEXT = [
    'add any new books (and all their details) from the following text into my reading list:',
    "",
    "The obvious missing link",
    "",
    "Gregory Bateson, Steps to an Ecology of Mind. You own Wiener, Korzybski, Varela and Capra, and Bateson connects them.",
    "Robert Anton Wilson, Cosmic Trigger. You have Principia Discordia and nothing by Wilson.",
    "",
    "Foundations you've skipped",
    "",
    "Plato, Republic, or Marcus Aurelius, Meditations. There's no ancient Western philosophy at all.",
    "",
    "Media, information and life",
    "",
    "Nick Lane, The Vital Question. You own What Is Life? twice but nothing on evolution.",
    "David Graeber & David Wengrow, The Dawn of Everything. Almost no history on the shelf.",
  ].join("\n")
  const planOf = (replies: { kind: string }[]) => {
    const r = replies.find((x) => x.kind === "plan") as unknown as Extract<Reply, { kind: "plan" }> | undefined
    if (!r) throw new Error(`no plan: ${JSON.stringify(replies)}`)
    return r.plan
  }
  const reading = () => list("rd", "Reading list", { itemTypeId: "book" })

  it("reads books, an either/or line as two, and headers as tags", () => {
    const { books } = parseBooks(TEXT)
    expect(books.map((b) => [b.author, b.title, b.section])).toEqual([
      ["Gregory Bateson", "Steps to an Ecology of Mind", "The obvious missing link"],
      ["Robert Anton Wilson", "Cosmic Trigger", "The obvious missing link"],
      ["Plato", "Republic", "Foundations you've skipped"],
      ["Marcus Aurelius", "Meditations", "Foundations you've skipped"],
      ["Nick Lane", "The Vital Question", "Media, information and life"],
      ["David Graeber & David Wengrow", "The Dawn of Everything", "Media, information and life"],
    ])
    expect(books[0]!.note).toMatch(/^You own Wiener/)
  })

  it("plans new books with author, status, tag and a dated note; a book already there only gets a note", () => {
    const h = harness([task("x", "Cosmic Trigger", { lists: ["rd"], type: "book" })], [reading()])
    const plan = planOf(h.say(TEXT))
    expect(plan.tool).toBe("add-books")
    expect(plan.creates).toHaveLength(5)
    const bateson = plan.creates!.find((c) => c.title === "Steps to an Ecology of Mind")!
    expect(bateson.type).toBe("book")
    expect(bateson.attributes).toMatchObject({ author: "Gregory Bateson", status: "to-read" })
    expect(bateson.tags).toEqual(["The obvious missing link"])
    expect(bateson.noteLog?.[0]?.text).toMatch(/You own Wiener/)
    expect(plan.creates!.find((c) => c.title === "Republic")!.noteLog?.[0]?.text).toMatch(/either\/or with Meditations by Marcus Aurelius/)
    expect(plan.changes.map((c) => c.title)).toEqual(["Cosmic Trigger"])
    expect(plan.changes[0]!.patch).toMatchObject({ attributes: { author: "Robert Anton Wilson" } })
    expect(h.state.tasks).toHaveLength(1)
  })

  it("writes on yes, adds nothing twice when said again, and undoes", () => {
    const h = harness([task("x", "Cosmic Trigger", { lists: ["rd"], type: "book" })], [reading()])
    h.say(TEXT)
    h.say("yes")
    expect(h.state.tasks).toHaveLength(6)
    expect(h.state.tasks.find((t) => t.id === "x")!.noteLog?.[0]?.text).toMatch(/From the text, again/)
    const again = h.say(TEXT)
    expect(again.some((r) => r.kind === "plan")).toBe(false)
    expect(h.state.tasks).toHaveLength(6)
    h.say("undo")
    expect(h.state.tasks.map((t) => t.id)).toEqual(["x"])
    expect(h.state.tasks[0]!.noteLog ?? []).toHaveLength(0)
  })

  it("finds the list by the words 'my reading list' and asks when none fits", () => {
    expect(looksLikeBookImport(TEXT)).toBe(true)
    expect(looksLikeBookImport("add this book: Dune")).toBe(false)
    const h = harness([], [list("l2", "Garden")])
    expect(h.say(TEXT)[0]).toMatchObject({ kind: "say" })
    expect(h.state.tasks).toHaveLength(0)
  })

  it("a watch list gets a director, and a film that lives elsewhere joins it", () => {
    const film: ItemTypeDefinition = { id: "picture", name: "Picture", attributes: [{ id: "director", name: "Director", type: "string" }] }
    const text = ["add any new films (and all their details) from the following text into my watch list:", "", "Andrei Tarkovsky, Stalker. You already love Solaris.", "Agnès Varda, Cléo from 5 to 7. A day in the city."].join("\n")
    const h = harness([task("s", "Stalker", { lists: ["seen"], type: "picture" })], [list("w", "Watch list", { itemTypeId: "picture" }), list("seen", "Seen")], [], [...types, film])
    const plan = planOf(h.say(text))
    const cleo = plan.creates!.find((c) => c.title.startsWith("Cléo"))!
    expect(cleo.type).toBe("picture")
    expect(cleo.attributes).toMatchObject({ director: "Agnès Varda" })
    expect(cleo.attributes?.author).toBeUndefined()
    expect(cleo.attributes?.status).toBeUndefined()
    expect(plan.changes[0]!.patch.lists).toEqual(["seen", "w"])
    h.say("yes")
    expect(h.state.tasks.find((t) => t.id === "s")!.lists).toEqual(["seen", "w"])
    expect(h.state.tasks.find((t) => t.title.startsWith("Cléo"))!.type).toBe("picture")
  })

  it("a list with no maker field keeps the name in the note", () => {
    const h = harness([], [list("p", "Places")])
    const plan = planOf(h.say("add any new places (and all their details) from the following text into my places list:\n\nAda Lovelace, Analytical Engine. The first program."))
    const made = plan.creates![0]!
    expect(made.type).not.toBe("book")
    expect(made.attributes?.author).toBeUndefined()
    expect(made.noteLog?.[0]?.text).toMatch(/Ada Lovelace/)
    expect(made.noteLog?.[0]?.text).toMatch(/The first program/)
  })

  it("ranks a follow-up against the list and leaves the add plan waiting", () => {
    const h = harness([task("w", "Cybernetics", { lists: ["rd"], type: "book", attributes: { author: "Norbert Wiener" } })], [reading()])
    h.say(TEXT)
    const q = h.say("based on my reading list, which of these would I most enjoy reading right now?")
    expect(q.some((r) => r.kind === "plan")).toBe(false)
    const answer = q.find((r) => r.kind === "answer") as Extract<Reply, { kind: "answer" }>
    expect(answer.text).toMatch(/Steps to an Ecology of Mind/)
    expect(answer.text).toMatch(/Cybernetics/)
    expect(answer.text).toMatch(/still waiting/)
    h.say("yes")
    expect(h.state.tasks.length).toBeGreaterThan(1)
    expect(h.state.tasks.find((t) => t.id === "w")!.lists).toEqual(["rd"])
  })

  it("says the list shows no favorite when nothing on it is named", () => {
    const h = harness([task("z", "Emma", { lists: ["rd"], type: "book", attributes: { author: "Jane Austen" } })], [reading()])
    const body = TEXT.split("\n").slice(1).join("\n")
    const q = h.say(`based on my reading list, which of these would I most enjoy reading right now?\n${body}`)
    const answer = q.find((r) => r.kind === "answer") as Extract<Reply, { kind: "answer" }>
    expect(answer.text).toMatch(/doesn't show a favorite/)
  })

  // What a chat answers with: "Title by Name", and why on the line under it.
  const ASK = "add all of the following to my reading list that aren't already on it, and add notes as to the reason why:"
  const ANSWER = `Here are the books that mirror your garden project.
1. Soil & Water, Roots, and the Slow Work of Ground

* Tending the Ground: Water, Root, and Season by Ada Lovelace
   * Why it fits: Lovelace says a bed is a memory. It keeps, and it forgets.
* The Long Border or Hedgerows (specifically Carl Jung's The Society of Weeds)
   * Why it fits: Carl Jung's The Society of Weeds is the blueprint.

2. Knowing & Naming

* The Order of Seeds or Naming and the Habits of Plants by Marilyn M. Monroe
   * Why it fits: Your rules keep "I saw it" apart from "someone said it".
* How to Take Good Cuttings by Sönke Curie (grounded in an older slip-box method)
   * Why it fits: Practical, but it links old notes to new ones.

If you'd like, I can turn this into a planting order.`
  const flat = (s: string) => s.replace(/^\s*\* /gm, "").replace(/^\d\. /gm, "")

  it("reads Title by Name with the why under it, bulleted or with the marks stripped", () => {
    for (const text of [`${ASK}\n\n${ANSWER}`, `${ASK}\n\n${flat(ANSWER)}`, `${ANSWER}\n\n${ASK.replace("following", "above")}`]) {
      expect(looksLikeBookImport(text)).toBe(true)
      expect(bookListWords(text)).toBe("reading")
      const read = parseBooks(text)
      expect(read.books.map((b) => [b.title, b.author])).toEqual([
        ["Tending the Ground: Water, Root, and Season", "Ada Lovelace"],
        ["The Society of Weeds", "Carl Jung"],
        ["The Order of Seeds", ""],
        ["Naming and the Habits of Plants", "Marilyn M. Monroe"],
        ["How to Take Good Cuttings", "Sönke Curie"],
      ])
      expect(read.books[0]).toMatchObject({ note: "Lovelace says a bed is a memory. It keeps, and it forgets.", section: "Soil & Water, Roots, and the Slow Work of Ground" })
      expect(read.books[4]!.note).toMatch(/^Practical.*\(grounded in an older slip-box method\)$/)
      expect(read.asides).toHaveLength(2)
    }
  })

  it("adds only what is missing to the open list, though another list has the same name", () => {
    const own = reading()
    own.itemAttributes = [{ id: "attr_author", name: "Author", type: "string" }]
    const weeds = task("w", "The Society of Weeds", { lists: ["rd"], type: "book", attributes: { attr_author: "Carl Jung" } })
    const todo = task("t", "How to take good cuttings", { type: "action" })
    const h = harness([weeds, todo], [list("old", "Reading list", { itemTypeId: "book" }), own])
    h.say("focus on rd")
    const plan = planOf(h.say(`${ASK}\n\n${ANSWER}`))
    expect(plan.creates!.map((c) => c.title)).toEqual(["Tending the Ground: Water, Root, and Season", "The Order of Seeds", "Naming and the Habits of Plants", "How to Take Good Cuttings"])
    expect(plan.creates![0]).toMatchObject({ type: "book", lists: ["rd"], tags: ["Soil & Water, Roots, and the Slow Work"], attributes: { attr_author: "Ada Lovelace", status: "to-read" } })
    expect(plan.creates![0]!.noteLog?.[0]?.text).toMatch(/a bed is a memory/)
    expect(plan.changes).toHaveLength(0)
    expect(plan.warnings.join(" ")).toMatch(/Already on .*left alone: "The Society of Weeds"/)
    h.say("yes")
    expect(h.state.tasks).toHaveLength(6)
    expect(h.state.tasks.find((t) => t.id === "w")).toEqual(weeds)
    expect(h.say(`${ASK}\n\n${ANSWER}`).some((r) => r.kind === "plan")).toBe(false)
  })

  it("does not take a deadline, a heading or prose for a maker, and keeps a nameless bullet", () => {
    const of = (body: string) => parseBooks(`add the following to my list:\n${body}`).books.map((b) => [b.title, b.author])
    expect(of("- Call the bank by Friday Morning\n- Send the form by New Year")).toEqual([])
    expect(of("Small by Design\nThese notes were written by Ada Lovelace.")).toEqual([])
    expect(of("- Stand by Me by Stephen King\n- Persuasion\n- Emma by Jane Austen — the funny one")).toEqual([["Stand by Me", "Stephen King"], ["Persuasion", ""], ["Emma", "Jane Austen"]])
  })
})
