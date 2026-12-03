import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { itemTitle } from "@/lib/item-utils"
import { useTaskStore } from "@/lib/task-store"
import { useBimChatStore } from "@/lib/ingest/bim-chat"
import { useBimLlmMode } from "@/lib/ingest/bim-switchboard"
import { readKitchen } from "@/lib/kitchen-bimby/parse"
import { cookShow } from "@/lib/kitchen-bimby/run"
import type { List, Task } from "@/lib/types"
import { asksAbout, recurringWords, titleSummary } from "./about"

const list = (id: string, name: string) => ({ id, name, color: "#999", createdAt: new Date(2026, 0, 1) }) as List
let n = 0
const item = (title: string, lists: string[], completed = false) =>
  ({ id: `i${++n}`, title, description: title, type: "item", completed, lists, createdAt: new Date(2026, 9, 1, 0, n) }) as unknown as Task

// The cooking lists as they were in the vault on 2026-12-01, and some of their ideas.
const LISTS = [list("cooking", "cooking"), list("want", "want to cook"), list("groc", "grocery list"), list("read", "Reading List")]
const COOKING = [
  "Make garlic confit",
  "steak, steak rice bowl and steak salad with extra",
  "chuck steak + sous vide = ribeeye tender",
  "when making chicken, brine it first",
  "make hummus",
  "confit egg yolks",
  "Brown butter scallops",
  "Pick cheaper cut of steak and slow cook michelin style",
]

describe("reading a summarize line", () => {
  const lists = LISTS.map((l) => ({ id: l.id, name: l.name }))
  const shown = { title: "Cooking ideas", listIds: ["cooking", "want"] }

  it("takes 'summarize my cooking ideas list' after the cooking card", () => {
    // "summar\b" never matched "summarize", so this line was kept as a cooking idea on 2026-12-01.
    expect(asksAbout("summarize my cooking ideas list", shown, lists)?.show).toEqual(shown)
    expect(asksAbout("summarize this list", shown, lists)?.show).toEqual(shown)
    expect(asksAbout("can you sum up that list?", shown, lists)?.show).toEqual(shown)
  })

  it("names the cooking lists with no card shown", () => {
    const hit = asksAbout("summarize my cooking ideas list", null, lists, new Set(), (bare) => cookShow(bare, lists))
    expect(hit).toEqual({ show: { title: "Cooking ideas", listIds: ["cooking", "want"] }, named: true })
  })

  it("names any list by its title", () => {
    expect(asksAbout("summarize my reading list", null, lists)?.show).toEqual({ title: "Reading List", listIds: ["read"] })
  })

  it("leaves summaries of other things alone", () => {
    expect(asksAbout("summarize my day", null, lists, new Set(), (bare) => cookShow(bare, lists))).toBeNull()
    expect(cookShow("the cooking chat with carl", lists)).toBeNull()
  })

  it("is never a cooking idea or a thing to buy", () => {
    expect(readKitchen("summarize my cooking ideas list")).toBeNull()
    expect(readKitchen("Summarize my grocery list")).toBeNull()
  })
})

describe("a summary from titles", () => {
  it("counts the words that come back", () => {
    expect(recurringWords(COOKING).slice(0, 2)).toEqual([
      { word: "steak", n: 3, titles: [COOKING[1], COOKING[2], COOKING[7]] },
      { word: "confit", n: 2, titles: [COOKING[0], COOKING[5]] },
    ])
  })

  it("says how many, what comes up, and the newest", () => {
    const said = titleSummary("Cooking ideas", [...COOKING].reverse(), 2)
    expect(said).toMatch(/^Cooking ideas has 8 open items \(2 done\)\. What comes up most: steak \(3\) and confit \(2\)\. Newest: Pick cheaper cut of steak and slow cook micheli…; Brown butter scallops;/)
  })
})

describe("in BIM chat", () => {
  const lastBim = () => useBimChatStore.getState().lines.filter((l) => l.who === "bim").at(-1)!
  const count = () => useTaskStore.getState().tasks.length

  beforeEach(() => {
    resetAllStores()
    n = 0
    // Code alone: the local model writes other sentences each run.
    useBimLlmMode.setState({ on: false } as never)
    useTaskStore.setState({ lists: LISTS, folders: [], tasks: [...COOKING.map((t) => item(t, ["cooking"])), item("beef panange curry", ["want"]), item("tiramisu", ["cooking"], true), item("Dune", ["read"]), item("Piranesi", ["read"])] } as never)
    useBimChatStore.setState({ lines: [], past: [], openId: `convo-${Math.random()}`, openStartedAt: "", openMeta: { title: "" }, busy: false, queued: 0 } as never)
  })

  it("summarizes the cooking card instead of filing the line", async () => {
    await useBimChatStore.getState().send("what all was i thinking of cooking?")
    expect(lastBim().route).toMatch(/^KITCHEN · recall/)
    const before = count()
    await useBimChatStore.getState().send("summarize my cooking ideas list")
    expect(lastBim().route).toMatch(/^LIST · summary · code/)
    expect(lastBim().text).toMatch(/^Cooking ideas has 9 open items \(1 done\)\. What comes up most: steak \(3\)/)
    expect(lastBim().listRef).toEqual({ title: "Cooking ideas", listIds: ["cooking", "want"] })
    expect(count()).toBe(before)
  })

  it("summarizes a list named in the line", async () => {
    await useBimChatStore.getState().send("summarize my cooking ideas")
    expect(lastBim().route).toMatch(/^LIST · summary · code/)
    await useBimChatStore.getState().send("summarize my reading list")
    expect(lastBim().text).toMatch(/^Reading List has 2 open items\. Newest: Piranesi; Dune\.$/)
    expect(useTaskStore.getState().tasks.map((t) => itemTitle(t))).not.toContain("Summarize my cooking ideas")
  })
})
