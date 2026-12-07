/**
 * lib/list-actions-bimby/infer.test.ts — what a list button does, from the words for it
 */
import { describe, expect, it } from "vitest"
import { NA_SMART_DAILY, NA_SMART_WEEKLY } from "@/lib/na-smart-ids"
import type { AttributeDefinition } from "@/lib/types"
import { inferButton, splitEffects, WISH, type InferCtx } from "./infer"

const LISTS = [
  { id: "want", name: "Books I want to own" },
  { id: "own", name: "Books I Own" },
  { id: "xmas", name: "Christmas list" },
  { id: "toread", name: "Books to read" },
  { id: "movies", name: "Movies" },
  { id: "seen", name: "Movies seen" },
]
const DEFS = [
  { id: "st", name: "Book Status", type: "selection", options: ["Unread", "Read"] },
  { id: "fav", name: "Favorite", type: "boolean" },
  { id: "pg", name: "Pages", type: "number" },
  { id: "note", name: "Where to buy", type: "string" },
] as unknown as AttributeDefinition[]

function ctx(homeId = "want", over: Partial<InferCtx> = {}): InferCtx & { minted: string[] } {
  const minted: string[] = []
  const home = LISTS.find((l) => l.id === homeId) ?? { id: homeId, name: "To Do" }
  return { home, lists: LISTS, defs: DEFS, mint: (n) => (minted.push(n), `new-${minted.length}`), minted, ...over }
}

const ok = (r: ReturnType<typeof inferButton>) => {
  if (!r.ok) throw new Error(r.why)
  return r
}

describe("WISH", () => {
  it.each(["Books I want to own", "Books to read", "Wishlist", "ISO", "Someday maybe", "Gift ideas"])("%s is a wish list", (name) =>
    expect(WISH.test(name)).toBe(true),
  )
  it.each(["Books I Own", "Movies seen", "Christmas list"])("%s is not", (name) => expect(WISH.test(name)).toBe(false))
})

describe("splitEffects", () => {
  it("cuts at commas, and, then, also, plus, ampersand", () => {
    expect(splitEffects("a, and then b + c & d also e and f then g")).toEqual(["a", "b", "c", "d", "e", "f", "g"])
  })

  it("one phrase stays whole; empty parts drop", () => {
    expect(splitEffects("add to christmas list")).toEqual(["add to christmas list"])
    expect(splitEffects(" , ")).toEqual([])
  })
})

describe("done / reopen / leave", () => {
  it.each(["mark as done", "done", "complete", "check off", "mark finished", "tick off", "Mark as done."])("%s completes", (p) => {
    expect(ok(inferButton(p, ctx()))).toEqual({ ok: true, effects: [{ kind: "complete" }], label: "Done", notes: [] })
  })

  it.each(["reopen", "mark as not done", "uncheck", "undone"])("%s reopens", (p) => {
    expect(ok(inferButton(p, ctx())).effects).toEqual([{ kind: "reopen" }])
  })

  it.each(["remove from this list", "take it off this list", "remove from list", "delete from my list"])("%s leaves the list", (p) => {
    expect(ok(inferButton(p, ctx())).effects).toEqual([{ kind: "leave-list" }])
  })

  it("filler words for the selection are dropped", () => {
    expect(ok(inferButton("mark selected items as done", ctx())).effects).toEqual([{ kind: "complete" }])
    expect(ok(inferButton("mark it done. this button should be green", ctx())).effects).toEqual([{ kind: "complete" }])
  })
})

describe("push", () => {
  it("pushes by day, week, or month", () => {
    expect(ok(inferButton("push to tomorrow", ctx())).effects).toEqual([{ kind: "push-period", period: "day" }])
    expect(ok(inferButton("snoozed until next week", ctx())).effects).toEqual([{ kind: "push-period", period: "week" }])
    expect(ok(inferButton("defer to the next month", ctx())).effects).toEqual([{ kind: "push-period", period: "month" }])
  })

  it("a bare push needs a To Do home", () => {
    expect(inferButton("push", ctx()).ok).toBe(false)
    const r = ok(inferButton("push", ctx(NA_SMART_DAILY)))
    expect(r.effects).toEqual([{ kind: "push-period", period: "day" }])
    expect(r.notes).toEqual(["It stays on every day's To Do."])
    expect(ok(inferButton("push to next week", ctx(NA_SMART_WEEKLY))).notes).toEqual([])
  })
})

describe("lists", () => {
  it("adds to a named list", () => {
    expect(ok(inferButton("add to christmas list", ctx()))).toMatchObject({ effects: [{ kind: "add-to-list", listId: "xmas" }], label: "Add to Christmas list" })
  })

  it("moves to a named list", () => {
    expect(ok(inferButton("move to books i own", ctx())).effects).toEqual([{ kind: "add-to-list", listId: "own" }, { kind: "leave-list" }])
  })

  it("a missing list is minted once, only for the kept reading", () => {
    const c = ctx()
    const r = ok(inferButton("add to stocking stuffers", c))
    expect(c.minted).toEqual(["Stocking stuffers"])
    expect(r.effects).toEqual([{ kind: "add-to-list", listId: "new-1" }])
    expect(r.notes).toEqual(['There was no list called "Stocking stuffers", so I made it.'])
  })

  it("never mints a name that is more than one thing, or this list", () => {
    const c = ctx()
    expect(inferButton("add to gifts and mark everything else", c).ok).toBe(false)
    expect(inferButton("add to this list", c).ok).toBe(false)
    expect(inferButton("add to one two three four five six", c).ok).toBe(false)
    expect(c.minted).toEqual([])
  })

  it("removes from another list, or leaves when it is home", () => {
    expect(ok(inferButton("remove from christmas list", ctx()))).toMatchObject({
      effects: [{ kind: "remove-from-list", listId: "xmas" }],
      label: "Off Christmas list",
    })
    expect(ok(inferButton("take off books i want to own", ctx())).effects).toEqual([{ kind: "leave-list" }])
    expect(inferButton("remove from narnia", ctx()).ok).toBe(false)
  })
})

describe("tags and fields", () => {
  it("tags", () => {
    expect(ok(inferButton("tag gift", ctx()))).toMatchObject({ effects: [{ kind: "add-tag", tag: "gift" }], label: "Tag gift" })
    expect(ok(inferButton("label as #to-wrap", ctx())).effects).toEqual([{ kind: "add-tag", tag: "to-wrap" }])
  })

  it("sets a choice, a yes/no, a number, and text", () => {
    expect(ok(inferButton("set book status to read", ctx()))).toMatchObject({
      effects: [{ kind: "set-attribute", attributeId: "st", value: "Read", name: "Book Status" }],
      label: "Book Status: Read",
    })
    expect(ok(inferButton("set favorite to yes", ctx())).effects[0]).toMatchObject({ value: true })
    expect(ok(inferButton("change favorite to off", ctx())).effects[0]).toMatchObject({ value: false })
    expect(ok(inferButton("set pages to 300", ctx())).effects[0]).toMatchObject({ value: 300 })
  })

  it("sets a field whose name contains `to`", () => {
    expect(ok(inferButton("set where to buy to the corner shop", ctx())).effects[0]).toMatchObject({ attributeId: "note" })
  })

  it("an unknown field or an unreadable value is not understood", () => {
    expect(inferButton("set colour to red", ctx()).ok).toBe(false)
    expect(inferButton("set favorite to maybe", ctx()).ok).toBe(false)
    expect(inferButton("set pages to many", ctx()).ok).toBe(false)
    expect(inferButton("set book status to lost", ctx()).ok).toBe(false)
  })
})

describe("state words", () => {
  it("from a wish list, a state list moves the item there", () => {
    for (const p of ["mark as owned", "owned", "got"]) {
      expect(ok(inferButton(p, ctx())).effects).toEqual([{ kind: "add-to-list", listId: "own" }, { kind: "leave-list" }])
    }
  })

  it("from a wish list, a field holding the state is set and the item done", () => {
    expect(ok(inferButton("read", ctx("toread"))).effects).toEqual([
      { kind: "set-attribute", attributeId: "st", value: "Read", name: "Book Status" },
      { kind: "complete" },
    ])
  })

  it("from a plain list, a state list is added to", () => {
    expect(ok(inferButton("watched", ctx("movies"))).effects).toEqual([{ kind: "add-to-list", listId: "seen" }])
  })

  it("a boolean field named for the state is set true", () => {
    const defs = [{ id: "w", name: "Watched", type: "boolean" }] as unknown as AttributeDefinition[]
    expect(ok(inferButton("watched", ctx("movies", { lists: [{ id: "movies", name: "Movies" }], defs }))).effects).toEqual([
      { kind: "set-attribute", attributeId: "w", value: true, name: "Watched" },
    ])
  })

  it("nothing holding the state marks done and says so", () => {
    const r = ok(inferButton("mark as zany", ctx()))
    expect(r.effects).toEqual([{ kind: "complete" }])
    expect(r.label).toBe("Mark zany")
    expect(r.notes).toEqual(['No list or field holds "zany" for Books I want to own, so it marks them done.'])
  })

  it("a bare word that is not a state is not understood", () => {
    expect(inferButton("banana", ctx()).ok).toBe(false)
  })

  it("skipped lists are never the state list", () => {
    const r = ok(inferButton("owned", ctx("want", { skip: new Set(["own"]) })))
    expect(r.effects).toEqual([{ kind: "complete" }])
  })
})

describe("inferButton combinations and labels", () => {
  it("joins effects when the whole phrase is not one", () => {
    const r = ok(inferButton("add to christmas list, mark owned and tag gift", ctx()))
    expect(r.effects).toEqual([
      { kind: "add-to-list", listId: "xmas" },
      { kind: "add-to-list", listId: "own" },
      { kind: "leave-list" },
      { kind: "add-tag", tag: "gift" },
    ])
    expect(r.label).toBe("Add to Christmas list")
  })

  it("one part not understood fails the whole", () => {
    expect(inferButton("add to christmas list and blah blah", ctx())).toEqual({
      ok: false,
      why: 'I could not tell what "add to christmas list and blah blah" should do.',
    })
  })

  it("a tag takes the rest of the words whole", () => {
    expect(ok(inferButton("tag gift and wrap", ctx())).effects).toEqual([{ kind: "add-tag", tag: "gift and wrap" }])
  })

  it("a given label wins, capitalized and cut to 40", () => {
    expect(ok(inferButton("mark as done", ctx(), "  got it  ")).label).toBe("Got it")
    expect(ok(inferButton("mark as done", ctx(), "x".repeat(60))).label).toHaveLength(40)
  })

  it("empty words are not understood", () => {
    expect(inferButton("", ctx()).ok).toBe(false)
    expect(inferButton("it", ctx()).ok).toBe(false)
  })
})
