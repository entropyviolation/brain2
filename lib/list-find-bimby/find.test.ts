import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import type { List, Task } from "@/lib/types"
import { findKindLists, readListFindAsk, shoppingGroup } from "./find"
import { tryListFind } from "./run"

const list = (id: string, name: string, extra: Partial<List> = {}) => ({ id, name, color: "#999", createdAt: new Date(2026, 0, 1), ...extra }) as List
let n = 0
const item = (title: string, lists: string[], extra: Record<string, unknown> = {}) =>
  ({ id: `t${++n}`, title, description: title, type: "item", completed: false, lists, createdAt: new Date(2026, 9, 1, 0, n), ...extra }) as unknown as Task

const THE_LINE =
  "find and list all the of my lists that appear to be shopping lists/wanted lists/ lists of things i need or want/lists of things to get a specific store/grocery lists, amazon list, thrift lookout lists, etc."

describe("readListFindAsk", () => {
  it("takes the line that asks for the lists themselves", () => {
    expect(readListFindAsk(THE_LINE)).toEqual({ kind: "shopping" })
    expect(readListFindAsk("show me my shopping lists")).toEqual({ kind: "shopping" })
    expect(readListFindAsk("which of my lists are want or need lists?")).toEqual({ kind: "shopping" })
    expect(readListFindAsk("what lists do I have for things to get?")).toEqual({ kind: "shopping" })
    expect(readListFindAsk("pull up all my grocery and thrift lists")).toEqual({ kind: "shopping" })
  })

  it("leaves one list, writes, items and to-dos to other lanes", () => {
    expect(readListFindAsk("what's on my shopping list?")).toBeNull()
    expect(readListFindAsk("what do I want on amazon?")).toBeNull()
    expect(readListFindAsk("add milk to my shopping lists")).toBeNull()
    expect(readListFindAsk("merge my shopping lists")).toBeNull()
    expect(readListFindAsk("list: shopping lists")).toBeNull()
    expect(readListFindAsk("which lists have things I need to do today?")).toBeNull()
    expect(readListFindAsk("what lists do I have?")).toBeNull()
  })

  it("leaves a plan or brain dump that says lists and amazon (2026-12-18)", () => {
    expect(
      readListFindAsk(
        "in the meantime (before 6:20 I intend to close window, make a lists of texts to reply to at least, do christmas present, finish amazon order (add tights and order) cleaning house helps u realize what things u need to. Only 1 hour so let's hop to it!",
      ),
    ).toBeNull()
    expect(readListFindAsk("I need to make a list of things to get at target and check my lists")).toBeNull()
    expect(readListFindAsk("lists of stuff, what do I even need from amazon")).toBeNull()
  })
})

describe("shoppingGroup", () => {
  it("groups names of lists of things to get", () => {
    expect(shoppingGroup("groc")).toBe("Groceries and food")
    expect(shoppingGroup("GROCERY SHOPPING")).toBe("Groceries and food")
    expect(shoppingGroup("stuff to get at japanese grocery store")).toBe("Groceries and food")
    expect(shoppingGroup("Thrift Iso")).toBe("Secondhand lookout")
    expect(shoppingGroup("things to look for at thrift stores/estate sales")).toBe("Secondhand lookout")
    expect(shoppingGroup("facebook marketplace")).toBe("Secondhand lookout")
    expect(shoppingGroup("Amazon")).toBe("Stores and online")
    expect(shoppingGroup("WANTED MAINLY AT STAPLES")).toBe("Stores and online")
    expect(shoppingGroup("things to get on temu")).toBe("Stores and online")
    expect(shoppingGroup("Online Orders")).toBe("Stores and online")
    expect(shoppingGroup("need from ada's")).toBe("Stores and online")
    expect(shoppingGroup("wanted")).toBe("Wants and needs")
    expect(shoppingGroup("needed for the house")).toBe("Wants and needs")
    expect(shoppingGroup("furniture to get")).toBe("Wants and needs")
    expect(shoppingGroup("Perfumes I want to try")).toBe("Wants and needs")
    expect(shoppingGroup("books i want to own")).toBe("Wants and needs")
    expect(shoppingGroup("things other people can get me as gifts ")).toBe("Wants and needs")
    expect(shoppingGroup("shopping list")).toBe("Wants and needs")
    expect(shoppingGroup("get")).toBe("Wants and needs")
  })

  it("leaves lists that say need or want but hold something else", () => {
    for (const name of [
      "want to cook",
      "want more eps",
      "texts I need to send",
      "need money",
      "healthcare needed?",
      "To do before Ada gets home",
      "Condensed milk budget",
      "tv shows im looking forward to more of",
      "thrifting sources",
      "Target the Pz Node",
      "purchased",
      "Books",
    ]) {
      expect(shoppingGroup(name), name).toBeNull()
    }
    expect(shoppingGroup("need ada", new Set(["ada"]))).toBeNull()
  })
})

describe("findKindLists", () => {
  it("picks by name, by item type and by what the items hold; most open first in a group", () => {
    const lists = [
      list("a", "Amazon"),
      list("o", "to order"),
      list("g", "groc"),
      list("p", "Projects"),
      list("s", "Picks", { itemTypeId: "shopping" } as Partial<List>),
      list("h", "for the lamp"),
      list("c", "want to cook"),
    ]
    const tasks = [
      item("phone stand", ["a"]),
      item("cables", ["o"]),
      item("bulbs", ["o"]),
      item("milk", ["g"]),
      item("brain2", ["p"]),
      item("shade", ["h"], { attributes: { price: 20 } }),
      item("cord", ["h"], { attributes: { store: "Target" } }),
      item("bulb", ["h"], { type: "shopping" }),
    ]
    const rows = findKindLists("shopping", lists, tasks)
    expect(rows.map((r) => r.name)).toEqual(["groc", "to order", "Amazon", "for the lamp", "Picks"])
    expect(rows.find((r) => r.name === "for the lamp")).toMatchObject({ why: "items", open: 3 })
    expect(rows.find((r) => r.name === "Picks")).toMatchObject({ why: "items", open: 0 })
  })
})

describe("through BIM chat", () => {
  beforeEach(() => {
    resetAllStores()
    n = 0
    useTaskStore.setState({
      lists: [
        list("groc", "grocery list"),
        list("amz", "get from amazon"),
        list("thrift", "Thrift Iso"),
        list("want", "wanted"),
        list("cook", "want to cook"),
        list("ig", "Instagram follows to get"),
      ],
      tasks: [
        item("eggs", ["groc"]),
        item("oat milk", ["groc"]),
        item("desk lamp", ["amz"]),
        item("brass candlesticks", ["thrift"]),
        item("record player", ["want"]),
        item("steak", ["cook"]),
        item("ada lovelace", ["person-x"], { type: "person" }),
      ],
      folders: [],
    } as never)
    useBimChatStore.setState({ lines: [], past: [], openId: `convo-${Math.random()}`, openStartedAt: "", openMeta: { title: "" }, busy: false, queued: 0 } as never)
  })

  it("answers the line with every shopping list as a card, LLM off", async () => {
    const last = await sendToBim(THE_LINE, new Date(), { llm: false })
    expect(last.route).toBe("LIST · find · shopping · code")
    expect(last.listsFound?.rows.map((r) => r.listId)).toEqual(["groc", "amz", "thrift", "want"])
    expect(last.text).toContain("4 lists look like shopping, want or need lists, 5 open things on them.")
    expect(last.text).toContain("Groceries and food: grocery list (2).")
    expect(last.text).not.toContain("want to cook")
    expect(last.text).not.toContain("Instagram")
  })

  it("says so when there are none", () => {
    const r = tryListFind("show me my shopping lists", { lists: () => [], tasks: () => [] })
    expect(r?.text).toBe("I found no lists that look like shopping, want or need lists.")
    expect(r?.found.rows).toEqual([])
  })
})
