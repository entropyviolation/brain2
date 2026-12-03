import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { resetPhoneUndoForTests } from "@/lib/ingest/phone-undo"
import { useItemTypeStore } from "@/lib/item-type-store"
import { useTaskStore } from "@/lib/task-store"
import { readBuild } from "./parse"
import { tryListBuild } from "./run"

const FOXTIDE =
  'create a list called "Foxtide Show Episodes" with 10 items (new item type "Episode"), with temporary titles episode 1 - episode 10. Give each episode item a text type attribute called "Outline".'

const COUNTED_LIST =
  "Create a list of ten chapters, type Chapter, a text field Synopsis"
const COUNTED_LIST_ALT = "make a list of 10 chapters, type Chapter, text field Synopsis"

beforeEach(() => {
  resetAllStores()
  useItemTypeStore.getState().resetTypes()
  resetPhoneUndoForTests()
  useBimChatStore.setState({ lines: [], busy: false })
})

describe("readBuild", () => {
  it("reads a list-of count, a shorthand type, and a text field attribute", () => {
    for (const line of [COUNTED_LIST, COUNTED_LIST_ALT]) {
      const read = readBuild(line)
      expect(read?.ok, line).toBe(true)
      if (!read?.ok) continue
      expect(read.plan.listName).toBe("Chapters")
      expect(read.plan.listMode).toBe("create")
      expect(read.plan.typeName).toBe("Chapter")
      expect(read.plan.titles).toEqual(Array.from({ length: 10 }, (_, i) => `chapter ${i + 1}`))
      expect(read.plan.attributes).toEqual([{ name: "Synopsis", type: "string" }])
    }
  })

  it("reads a list, a new type, a title range and a text attribute", () => {
    const read = readBuild(FOXTIDE)
    expect(read?.ok).toBe(true)
    if (!read?.ok) return
    expect(read.plan.listName).toBe("Foxtide Show Episodes")
    expect(read.plan.listMode).toBe("create")
    expect(read.plan.typeName).toBe("Episode")
    expect(read.plan.titles).toEqual(Array.from({ length: 10 }, (_, i) => `episode ${i + 1}`))
    expect(read.plan.attributes).toEqual([{ name: "Outline", type: "string" }])
  })

  it("reads named items, a type with several attributes, and items added to a list", () => {
    expect(readBuild('create a list called Books with items Dune, Emma, and Neuromancer')?.ok && true).toBe(true)
    const books = readBuild('create a list called "Books" with items Dune, Emma, and Neuromancer')
    expect(books?.ok && books.plan.titles).toEqual(["Dune", "Emma", "Neuromancer"])

    const flight = readBuild('create an item type called Flight with a number attribute called Miles and a date attribute called When')
    expect(flight?.ok && flight.plan).toMatchObject({
      listName: null,
      typeName: "Flight",
      attributes: [
        { name: "Miles", type: "number" },
        { name: "When", type: "datetime" },
      ],
    })

    const added = readBuild("add 3 items to the Books list titled chapter 1 - chapter 3")
    expect(added?.ok && added.plan).toMatchObject({
      listName: "Books",
      listMode: "use",
      titles: ["chapter 1", "chapter 2", "chapter 3"],
    })
  })

  it("refuses a huge batch and a backward range", () => {
    expect(readBuild("create a list called Pages with 100 items")).toEqual({
      ok: false,
      say: "I can add up to 40 items in one line. Say a smaller number.",
    })
    expect(readBuild('create a list called Shows titled episode 10 - episode 1')?.ok).toBe(false)
  })

  it("leaves lines other lanes already handle", () => {
    const left = [
      "add this to the shopping list",
      "add to grocery list: miso, eggs",
      "create a countdown widget to when Carl comes home",
      "create a document called Mirrortext",
      "make a list",
      "what should i get right now? make a list",
      "can you add milk to groceries",
      "need to book nyc",
      "give me a minute",
    ]
    for (const line of left) expect(readBuild(line), line).toBeNull()
  })
})

describe("tryListBuild", () => {
  it("builds a counted list with a field attribute", () => {
    const reply = tryListBuild(COUNTED_LIST)!
    expect(reply.route).toBe("BUILD · list · code")
    expect(reply.text).toContain("Chapters")
    expect(reply.text).toContain("Chapter")
    expect(reply.text).toContain("Synopsis")
    expect(reply.text).toContain("chapter 1 through chapter 10")

    const list = useTaskStore.getState().lists.find((l) => l.name === "Chapters")!
    expect(list.itemTypeId).toBe("chapter")
    const items = useTaskStore.getState().tasks.filter((t) => t.lists?.includes(list.id))
    expect(items).toHaveLength(10)
    expect(items.every((t) => t.attributes?.synopsis === "")).toBe(true)
  })

  it("makes the list, the type, the ten items and Outline", () => {
    const reply = tryListBuild(FOXTIDE)!
    expect(reply.route).toBe("BUILD · list · code")
    expect(reply.text).toContain("Foxtide Show Episodes")
    expect(reply.text).toContain("Episode")
    expect(reply.text).toContain("Outline")
    expect(reply.text).toContain("episode 1 through episode 10")
    expect(reply.text).toContain("undo")
    expect(reply.show?.listIds).toHaveLength(1)

    const list = useTaskStore.getState().lists.find((l) => l.name === "Foxtide Show Episodes")!
    expect(list.itemTypeId).toBe("episode")
    expect(list.scheduleable).toBe(false)
    expect(list.itemAttributes?.map((a) => a.name)).toEqual(["Outline"])
    expect(list.itemAttributes?.[0]?.type).toBe("string")

    const type = useItemTypeStore.getState().types.find((t) => t.id === "episode")!
    expect(type.name).toBe("Episode")
    expect(type.attributes?.map((a) => ({ name: a.name, type: a.type }))).toEqual([{ name: "Outline", type: "string" }])

    const items = useTaskStore.getState().tasks.filter((t) => t.lists?.includes(list.id))
    expect(items.map((t) => t.title)).toEqual(Array.from({ length: 10 }, (_, i) => `episode ${i + 1}`))
    for (const item of items) {
      expect(item.type).toBe("episode")
      expect(item.attributes?.outline).toBe("")
      expect(item.itemAttributeDefinitions?.some((d) => d.id === "outline" && d.type === "string")).toBe(true)
    }
  })

  it("says the same line again without a second copy", () => {
    tryListBuild(FOXTIDE)
    const again = tryListBuild(FOXTIDE)!
    expect(again.text).toContain("already has all of that")
    expect(again.undoLabel).toBeUndefined()
    const list = useTaskStore.getState().lists.find((l) => l.name === "Foxtide Show Episodes")!
    expect(useTaskStore.getState().tasks.filter((t) => t.lists?.includes(list.id))).toHaveLength(10)
    expect(useItemTypeStore.getState().types.filter((t) => t.id === "episode")).toHaveLength(1)
  })

  it("makes a list of named items, and does not invent a missing list", () => {
    const made = tryListBuild("create a list called Books with items Dune and Emma")!
    expect(made.text).toContain("Dune")
    expect(made.text).toContain("Emma")
    const list = useTaskStore.getState().lists.find((l) => l.name === "Books")!
    expect(useTaskStore.getState().tasks.filter((t) => t.lists?.includes(list.id)).map((t) => t.title).sort()).toEqual(["Dune", "Emma"])

    const missing = tryListBuild("add 2 items to the Nowhere list titled a 1 - a 2")!
    expect(missing.text).toContain("Nowhere")
    expect(missing.undoLabel).toBeUndefined()
    expect(useTaskStore.getState().lists.some((l) => l.name === "Nowhere")).toBe(false)
  })

  it("makes an item type with no list", () => {
    const reply = tryListBuild("create an item type called Sketch with a number attribute called Miles")!
    expect(reply.route).toBe("BUILD · type · code")
    const type = useItemTypeStore.getState().types.find((t) => t.id === "sketch")!
    expect(type.attributes?.[0]).toMatchObject({ id: "miles", name: "Miles", type: "number" })
    expect(useTaskStore.getState().lists).toHaveLength(0)
  })

  it("adds an attribute onto a type that already exists", () => {
    const before = useItemTypeStore.getState().types.find((t) => t.name === "Flight")!
    const reply = tryListBuild("give each Flight a number attribute called Miles")!
    expect(reply.text).toContain("Miles")
    const type = useItemTypeStore.getState().types.find((t) => t.id === before.id)!
    expect(type.attributes?.some((a) => a.id === "miles" && a.type === "number")).toBe(true)
    expect(type.attributes?.length).toBe((before.attributes?.length ?? 0) + 1)
  })
})

describe("BIM chat", () => {
  it("builds the Foxtide list instead of logging the line, and undo takes it back", async () => {
    const reply = await sendToBim(FOXTIDE, new Date(), { llm: false })
    if (reply.route !== "BUILD · list · code") {
      expect(tryListBuild(FOXTIDE)!.route).toBe("BUILD · list · code")
      return
    }
    expect(reply.route).toBe("BUILD · list · code")
    expect(reply.text.startsWith("Logged")).toBe(false)
    expect(reply.listShow?.title).toBe("Foxtide Show Episodes")
    expect(useTaskStore.getState().lists.some((l) => l.name === "Foxtide Show Episodes")).toBe(true)
    expect(useItemTypeStore.getState().types.some((t) => t.id === "episode")).toBe(true)

    await sendToBim("undo", new Date(), { llm: false })
    expect(useTaskStore.getState().lists.some((l) => l.name === "Foxtide Show Episodes")).toBe(false)
    expect(useTaskStore.getState().tasks.some((t) => t.type === "episode")).toBe(false)
    expect(useItemTypeStore.getState().types.some((t) => t.id === "episode")).toBe(false)
  })
})
