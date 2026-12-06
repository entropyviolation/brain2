import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import type { List } from "@/lib/types"
import { sendToBim, setBimTurnDelayForTests, useBimChatStore } from "./bim-chat"
import { mem } from "./bim-chat-memory"
import { bareThing, likelyLists, loadWhere, readWhere } from "./bim-where"

const list = (id: string, name: string): List => ({ id, name, color: "#78716c", createdAt: new Date(2026, 10, 1), scheduleable: false }) as List
const onList = (id: string) => useTaskStore.getState().tasks.filter((t) => t.lists?.includes(id))

describe("Where BIMBY: a bare thing with no home", () => {
  beforeEach(() => {
    resetAllStores()
    localStorage.clear()
    mem.ask = null
    useBimChatStore.setState({ lines: [], busy: false })
    useTaskStore.setState({ lists: [list("wants", "Wants"), list("gifts", "Gift ideas"), list("books", "Books to read")] })
  })
  afterEach(() => setBimTurnDelayForTests(0))

  it("reads a short noun phrase as a bare thing, and leaves logs, moments and questions alone", () => {
    for (const t of ["2 color tights", "Ada birthday gift necklace", "Portable scanner", "Birth of tragedy", "Supersonic jewelry cleaner"]) expect(bareThing(t), t).toBe(true)
    for (const t of ["coffee", "took my meds", "feeling tired today", "walking since 4:40", "what is the plan", "log: seaside air", "home from walk", "I want new tights", "the garlic confit smells amazing", "showered after the walk", "scrap that", "Also bleeding", "Cooking squash blossoms", "2nd energy drink of the day"])
      expect(bareThing(t), t).toBe(false)
  })

  it("asks where “2 color tights” goes, files nothing, and files it on the list the key names", async () => {
    const asked = await sendToBim("2 color tights", new Date(), { llm: false })
    expect(asked.text).toMatch(/^Where should “2 color tights” go\?/)
    expect(asked.status).toBe("needs_clarify")
    expect(asked.choices?.map((c) => c.label)).toEqual(["Wants", "to do", "log it", "never mind"])
    expect(useTaskStore.getState().tasks).toHaveLength(0)

    const filed = await sendToBim("Wants", new Date(), { llm: false })
    expect(filed.text).toContain("Added “2 color tights”")
    expect(filed.text).toContain("Wants")
    expect(onList("wants").map((t) => t.title)).toEqual(["2 color tights"])
    expect(loadWhere()[0]!.where).toMatchObject({ to: "shop", listName: "Wants" })
  })

  it("remembers the answer: the same words again are filed there with no question", async () => {
    await sendToBim("2 color tights", new Date(), { llm: false })
    await sendToBim("shopping", new Date(), { llm: false })
    useTaskStore.setState({ tasks: [] })
    const again = await sendToBim("2 color tights", new Date(), { llm: false })
    expect(again.text).toContain("where you put it last time")
    expect(onList("wants")).toHaveLength(1)
  })

  it("puts the list that shares a word first, and takes a typed list name as the answer", async () => {
    const asked = await sendToBim("Ada birthday gift necklace", new Date(), { llm: false })
    expect(asked.choices?.[0]).toEqual({ label: "Gift ideas", text: "Gift ideas" })
    const filed = await sendToBim("the gift ideas one", new Date(), { llm: false })
    expect(filed.route).toBe("WHERE · list · code")
    expect(onList("gifts").map((t) => t.title)).toEqual(["Ada birthday gift necklace"])
  })

  it("log it files a plain log; never mind files nothing", async () => {
    await sendToBim("Seaside air", new Date(), { llm: false })
    const logged = await sendToBim("log it", new Date(), { llm: false })
    expect(logged.text).toMatch(/Logged/i)
    expect(logged.route).toBe("WHERE · log · code")

    const before = useTaskStore.getState().tasks.length
    await sendToBim("Portable scanner", new Date(), { llm: false })
    const dropped = await sendToBim("never mind", new Date(), { llm: false })
    expect(dropped.text).toBe("OK. Nothing filed.")
    expect(useTaskStore.getState().tasks).toHaveLength(before)
  })

  it("asks again when the answer names no list, and a new sentence drops the question", async () => {
    await sendToBim("Cold porcelain clay", new Date(), { llm: false })
    const again = await sendToBim("crafts", new Date(), { llm: false })
    expect(again.text).toMatch(/^No list is called “crafts”/)
    expect(mem.ask?.kind).toBe("where")
    const next = await sendToBim("Portable scanner", new Date(), { llm: false })
    expect(next.text).toMatch(/^Where should “Cold porcelain clay” and “Portable scanner” go\?/)
    const other = await sendToBim("what is on my wants list?", new Date(), { llm: false })
    expect(other.route ?? "").not.toMatch(/^WHERE/)
  })

  it("keeps a run of bare things under one question, and one answer files them all", async () => {
    await sendToBim("2 color tights", new Date(), { llm: false })
    const both = await sendToBim("Portable scanner", new Date(), { llm: false })
    expect(both.text).toMatch(/^Where should “2 color tights” and “Portable scanner” go\? One answer files both\./)
    const three = await sendToBim("Hair texturizer spray", new Date(), { llm: false })
    expect(three.text).toContain("“2 color tights”, “Portable scanner” and “Hair texturizer spray”")
    expect(useTaskStore.getState().tasks).toHaveLength(0)
    const filed = await sendToBim("Wants", new Date(), { llm: false })
    expect(onList("wants").map((t) => t.title).sort()).toEqual(["2 color tights", "Hair texturizer spray", "Portable scanner"])
    expect(filed.text).toContain("undo takes back the last one")
    expect(loadWhere().map((v) => v.text).sort()).toEqual(["2 color tights", "Hair texturizer spray", "Portable scanner"])
  })

  it("undo after a list add takes that add back", async () => {
    await sendToBim("2 color tights", new Date(), { llm: false })
    await sendToBim("Wants", new Date(), { llm: false })
    expect(onList("wants")).toHaveLength(1)
    const undone = await sendToBim("undo", new Date(), { llm: false })
    expect(undone.route).toBe("CORRECT · code")
    expect(onList("wants")).toHaveLength(0)
  })

  it("takes only a shopping list's own name as the shopping key", async () => {
    useTaskStore.setState({ lists: [list("own", "Books I want to own"), list("gifts", "Gift ideas")] })
    const asked = await sendToBim("Portable scanner", new Date(), { llm: false })
    expect(asked.choices?.map((c) => c.label)).toEqual(["shopping", "to do", "log it", "never mind"])
  })

  it("learns which lists you pick", () => {
    const lists = useTaskStore.getState().lists
    const picked = [{ text: "Fritz the cat", where: { to: "list" as const, listId: "books", listName: "Books to read" }, at: "" }]
    expect(likelyLists("Age of reason", lists, picked, new Map()).map((l) => l.name)).toEqual(["Books to read"])
    expect(readWhere("just log it", lists, new Map())).toEqual({ to: "log" })
    expect(readWhere("to do", lists, new Map())).toEqual({ to: "todo" })
  })
})
