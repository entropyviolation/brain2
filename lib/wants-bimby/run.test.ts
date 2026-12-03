import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { showItems } from "@/lib/list-show-bimby/run"
import { itemTitle } from "@/lib/item-utils"
import type { List, Task } from "@/lib/types"
import { bigKind, readWantsAsk } from "./parse"
import { clearGuessedPrices, tryWants, wantLists } from "./run"

const list = (id: string, name: string) => ({ id, name, color: "#999", createdAt: new Date(2026, 0, 1) }) as List
let n = 0
const item = (title: string, lists: string[], done = false) =>
  ({ id: `t${++n}`, title, description: title, type: "item", completed: done, lists, createdAt: new Date(2026, 9, 1, 0, n) }) as unknown as Task

// List names as they were in the vault on 2026-12-01.
const LISTS = [
  list("wanted", "wanted"),
  list("needed", "needed"),
  list("allneeded", "all needed"),
  list("house", "needed for the house"),
  list("tidy", "Needed"),
  list("shop", "shopping list"),
  list("shop2", "Shopping List"),
  list("gifts-me", "things other people can get me as gifts "),
  list("online", "get online rn "),
  list("groc", "GROCERY SHOPPING"),
  list("cook", "want to cook"),
  list("texts", "texts I need to send"),
  list("money", "need money"),
  list("eli", "need carl"),
  list("eli-gifts", "Gift ideas for Carl Jung"),
  list("purchased", "purchased"),
  list("eps", "want more eps"),
]

// Titles as they were on those lists.
const TASKS = () => [
  item("Essential oils", ["needed", "allneeded", "house", "shop", "shop2"]),
  item("omnichord cord", ["shop", "shop2", "house"]),
  item("big cool floor lamp and more lamps for living room", ["shop"]),
  item("sticker printer", ["shop2"]),
  item("cricut extra joy 150", ["shop2"]),
  item("More cool printed socks", ["needed", "allneeded"]),
  item("vacuum", ["tidy"]),
  item("bookshelf with more space/more book storage", ["tidy"]),
  item("stuff to mount circle mirror from ceiling", ["tidy"]),
  item("japanese circle mirror", ["tidy"]),
  item("dehumidafier", ["tidy"]),
  item("new york tickets", ["wanted"]),
  item("Get daft punk equipment", ["wanted"]),
  item("need new wallet", ["wanted"]),
  item("new wallet", ["tidy"]),
  item("Jasmine essential oil (jasmine sambac)", ["gifts-me"]),
  item("Need jewelry glue to repair hoops", ["needed"]),
  item("glass table", ["online"]),
  item("Eggs", ["groc"]),
  item("Carrots over whipped feta with hot honey and cashews", ["cook"]),
  item("text Eva back", ["texts"]),
  item("kitchen rug", ["wanted"], true),
]

const titles = (ids: string[] | undefined, tasks: readonly Task[]) => showItems({ title: "", itemIds: ids }, tasks).map((t) => itemTitle(t))

describe("readWantsAsk", () => {
  it("reads questions about things to get", () => {
    expect(readWantsAsk("what are big expensive things i want?")).toEqual({ size: "big" })
    expect(readWantsAsk("what do I want to buy?")).toEqual({ size: null })
    expect(readWantsAsk("show me my wishlist")).toEqual({ size: null })
    expect(readWantsAsk("what cheap stuff do I need?")).toEqual({ size: "small" })
    expect(readWantsAsk("what are the biggest purchases I'm saving up for?")).toEqual({ size: "big" })
    expect(readWantsAsk("what do i want on amazon?")).toEqual({ size: null, store: "Amazon" })
    expect(readWantsAsk("what should i be looking for on amazon")).toEqual({ size: null, store: "Amazon" })
    expect(readWantsAsk("what should I get at target?")).toEqual({ size: null, store: "Target" })
    expect(readWantsAsk("what big things do I want from ikea?")).toEqual({ size: "big", store: "IKEA" })
    expect(readWantsAsk("what else do i need for the bathroom?")).toEqual({ size: null, room: "bathroom" })
    expect(readWantsAsk("what do I need for the house?")).toEqual({ size: null, room: "house" })
    expect(readWantsAsk("what expensive stuff do i want for my living room")).toEqual({ size: "big", room: "living room" })
  })

  it("leaves cooking, the store, to-dos, gifts out, and logs to their lanes", () => {
    for (const q of [
      "what did I want to cook?",
      "recipes I want to make",
      "if I were to go to the store right now, what should I get?",
      "what did I want from the japanese grocery store?",
      "what things do I need to do today?",
      "what do I want to tell Carl?",
      "what books do I own?",
      "what books do I want to own?",
      "what books do I want to buy?",
      "what films do I want to watch?",
      "what's on my amazon list",
      "what things did I get done?",
      "what gifts for carl do I want?",
      "add to wanted: vacuum",
      "I want a vacuum",
    ]) expect(readWantsAsk(q), q).toBeNull()
  })
})

describe("bigKind", () => {
  it("reads big buys from the names, not their small parts", () => {
    expect(bigKind("big cool floor lamp and more lamps for living room")).toBe("Furniture and home")
    expect(bigKind("new york tickets")).toBe("Trips and tickets")
    expect(bigKind("dehumidafier")).toBe("Appliances")
    expect(bigKind("sticker printer")).toBe("Tech and gear")
    expect(bigKind("omnichord cord")).toBeNull()
    expect(bigKind("stuff to mount circle mirror from ceiling")).toBeNull()
    expect(bigKind("More cool printed socks")).toBeNull()
  })
})

describe("the Wants BIMBY", () => {
  beforeEach(() => {
    n = 0
    clearGuessedPrices()
    useTaskStore.setState({ lists: LISTS, tasks: TASKS(), folders: [] } as never)
  })

  it("reads only want, need, wish and shopping lists", () => {
    expect(wantLists(LISTS).map((l) => l.id)).toEqual(["wanted", "needed", "allneeded", "house", "tidy", "shop", "shop2", "gifts-me", "online"])
  })

  it("answers the 2026-12-01 line with big buys, grouped, from every list", async () => {
    const r = (await tryWants("what are big expensive things i want?"))!
    expect(r.route).toBe("WANTS · big · 10 · code")
    expect(r.text).toContain("Trips and tickets: New york tickets.")
    expect(r.text).toContain("Appliances: Dehumidafier; Vacuum.")
    expect(r.text).toMatch(/Furniture and home: Glass table; Japanese circle mirror; Bookshelf/)
    expect(r.text).toContain("Daft punk equipment")
    expect(r.text).not.toMatch(/socks|cord|mount|Eggs|feta|Kitchen rug/i)
    expect(r.text).toContain("No prices are kept")
    expect(titles(r.show.itemIds, useTaskStore.getState().tasks)).toHaveLength(10)
  })

  it("pools everything once, newest first, when no size is said", async () => {
    const r = (await tryWants("what do I want to buy?"))!
    // Essential oils on five lists is one row; "need new wallet" and "new wallet" are one; done, grocery and cooking left out.
    const got = titles(r.show.itemIds, useTaskStore.getState().tasks)
    expect(got.filter((t) => /essential oils$/i.test(t))).toHaveLength(1)
    expect(got.filter((t) => /wallet/i.test(t))).toEqual(["new wallet"])
    expect(got).not.toContain("Eggs")
    expect(got).not.toContain("kitchen rug")
    expect(got[0]).toBe("glass table")
    expect(r.route).toBe(`WANTS · all · ${got.length} · code`)
  })

  it("keeps the small things for a cheap ask", async () => {
    const r = (await tryWants("what cheap stuff do I need?"))!
    const got = titles(r.show.itemIds, useTaskStore.getState().tasks)
    expect(got).toContain("More cool printed socks")
    expect(got).toContain("omnichord cord")
    expect(got).not.toContain("vacuum")
  })
})

describe("by store, by room, by price", () => {
  beforeEach(() => {
    n = 0
    clearGuessedPrices()
    useTaskStore.setState({
      lists: [...LISTS, list("amazon", "Amazon")],
      tasks: [
        ...TASKS(),
        item("heavy duty safety pins", ["amazon"]),
        item("spoon holder thing maybe amazon too", ["tidy"]),
        { ...item("standing desk", ["wanted"]), attributes: { price: 450, store: "IKEA" } },
        item("bath mat, the $30 one", ["needed"]),
        item("Need shower curtain that wont mold", ["needed"]),
      ],
      folders: [],
    } as never)
  })
  const got = (ids?: string[]) => titles(ids, useTaskStore.getState().tasks)

  it("on amazon: kept for it first, then what could be had there", async () => {
    const r = (await tryWants("what should i be looking for on amazon"))!
    expect(r.route).toMatch(/^WANTS · all · store Amazon · \d+ · code$/)
    expect(r.text).toMatch(/Kept for Amazon: Spoon holder thing maybe amazon too; Heavy duty safety pins\./)
    expect(r.text).toContain("Could get there too:")
    expect(got(r.show.itemIds)).not.toContain("new york tickets")
  })

  it("at target: only kinds Target sells", async () => {
    const r = (await tryWants("what should I get at target?"))!
    const rows = got(r.show.itemIds)
    expect(rows).toContain("More cool printed socks")
    expect(rows).toContain("vacuum")
    expect(rows).not.toContain("new york tickets")
    expect(rows).not.toContain("Get daft punk equipment")
  })

  it("a store kept on the item counts", async () => {
    const r = (await tryWants("what do i want from ikea?"))!
    expect(r.text).toMatch(/Kept for IKEA: Standing desk \$450/)
  })

  it("for the bathroom: things for it by name", async () => {
    const r = (await tryWants("what else do i need for the bathroom?"))!
    expect(got(r.show.itemIds).sort()).toEqual(["Need shower curtain that wont mold", "bath mat, the $30 one"])
  })

  it("a kept price beats the name, and the model guesses the rest", async () => {
    const asked: string[] = []
    const call = async ({ user }: { user: string }) => {
      asked.push(user)
      const rows = user.split("\n").map((line) => {
        const [n, title] = [Number(line.split(".")[0]), line.slice(line.indexOf(" ") + 1)]
        return { n, usd: /tickets/.test(title) ? 600 : /vacuum/.test(title) ? 250 : /socks/.test(title) ? 12 : /printer/.test(title) ? 80 : 40 }
      })
      return { prices: rows }
    }
    const r = (await tryWants("what are big expensive things i want?", { lists: () => useTaskStore.getState().lists, tasks: () => useTaskStore.getState().tasks, model: { call: call as never, model: "m" }, waitForGuesses: true }))!
    expect(r.route).toBe("WANTS · big · 3 · model")
    expect(r.text).toMatch(/New york tickets ~\$600/)
    expect(r.text).toMatch(/Standing desk \$450/)
    expect(r.text).toMatch(/Vacuum ~\$250/)
    expect(r.text).not.toMatch(/printer/i)
    expect(r.text).toContain("about $1,300 all told")
    // A kept price is never sent to the model.
    expect(asked.join("\n")).not.toContain("standing desk")
    // Asked once: the second ask uses the guesses kept.
    await tryWants("what cheap stuff do I need?", { lists: () => useTaskStore.getState().lists, tasks: () => useTaskStore.getState().tasks, model: { call: call as never, model: "m" }, waitForGuesses: true })
    expect(asked).toHaveLength(1)
  })
})

describe("price guesses in the background", () => {
  beforeEach(() => {
    n = 0
    clearGuessedPrices()
    useTaskStore.setState({ lists: LISTS, tasks: TASKS(), folders: [] } as never)
  })

  it("answers at once by name, then uses the guesses on the next ask", async () => {
    let release = () => {}
    const gate = new Promise<void>((r) => (release = r))
    const call = async ({ user }: { user: string }) => {
      await gate
      return { prices: user.split("\n").map((line) => ({ n: Number(line.split(".")[0]), usd: /printer/.test(line) ? 300 : 20 })) }
    }
    const deps = { lists: () => useTaskStore.getState().lists, tasks: () => useTaskStore.getState().tasks, model: { call: call as never, model: "m" } }
    const first = (await tryWants("what are big expensive things i want?", deps))!
    expect(first.route).toBe("WANTS · big · 10 · code")
    expect(first.text).toMatch(/Guessing prices for \d+ things in the background/)
    release()
    await new Promise((r) => setTimeout(r, 0))
    const second = (await tryWants("what are big expensive things i want?", deps))!
    expect(second.route).toBe("WANTS · big · 1 · model")
    expect(second.text).toContain("Sticker printer ~$300")
    expect(second.text).not.toContain("Guessing prices")
  })
})

describe("through BIM chat", () => {
  beforeEach(() => {
    resetAllStores()
    n = 0
    clearGuessedPrices()
    useTaskStore.setState({ lists: LISTS, tasks: TASKS(), folders: [] } as never)
    useBimChatStore.setState({ lines: [], past: [], openId: `convo-${Math.random()}`, openStartedAt: "", openMeta: { title: "" }, busy: false, queued: 0 } as never)
  })

  it("is no longer a cooking recall", async () => {
    // LLM off: the lane reads sizes from the names and asks no model.
    const last = await sendToBim("what are big expensive things i want?", new Date(), { llm: false })
    expect(last.route).toBe("WANTS · big · 10 · code")
    expect(last.listShow?.itemIds?.length).toBe(10)
  })
})
