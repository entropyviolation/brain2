import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { readMissFix, retryItemMiss, tryItemShow } from "./run"

// Made-up operations. 2026-12-09: "Pull up the <Name-With-Dash> merch operation." missed the item, and the
// next line "*<name> merch" was asked where to file.
const now = new Date("2026-12-09T14:43:00")
const task = (id: string, title: string, extra: Partial<Task> = {}) =>
  ({ id, title, lists: [], createdAt: now.toISOString(), completed: false, ...extra }) as unknown as Task

const merch = task("sg", "Seaglass Merch", { type: "operation" })
const cds = task("cd", "Seaglass CDs", { type: "operation" })
const deps = { tasks: () => [merch, cds, task("ada", "Ada Lovelace")], types: () => [] }

describe("near misses", () => {
  it("dashes, case and the closing stop do not matter", () => {
    const r = tryItemShow("Pull up the Sea-Glass merch operation.", deps)!
    expect(r.openItemId).toBe("sg")
    expect(r.route).toBe("ITEM · open · code")
  })
  it("a letter slip opens the closest and says so", () => {
    const r = tryItemShow("pull up the seaglas merch operation", deps)!
    expect(r.openItemId).toBe("sg")
    expect(r.route).toBe("ITEM · open · near · code")
    expect(r.text).toMatch(/closest, Seaglass Merch/)
  })
  it("a short name never guesses", () => {
    expect(tryItemShow("pull up the kln operation", deps)!.route).toBe("ITEM · miss · code")
  })
  it("says 'an operation' on a miss, not 'a operation'", () => {
    expect(tryItemShow("pull up the Brine Works operation", deps)!.text).toMatch(/^I don't have an operation called Brine Works\. /)
  })
})

describe("readMissFix", () => {
  it("reads star, trailing star, I meant, sorry and a bare name", () => {
    expect(readMissFix("*seaglass merch")).toEqual({ name: "seaglass merch", marked: true })
    expect(readMissFix("seaglass merch*")).toEqual({ name: "seaglass merch", marked: true })
    expect(readMissFix("I meant Seaglass Merch")).toEqual({ name: "Seaglass Merch", marked: true })
    expect(readMissFix("sorry, it's called seaglass merch")).toEqual({ name: "seaglass merch", marked: true })
    expect(readMissFix("seaglass merch")).toEqual({ name: "seaglass merch", marked: false })
  })
  it("leaves a sentence alone", () => {
    expect(readMissFix("what time is it?")).toBeNull()
    expect(readMissFix("I went to the shop and then I walked home along the river")).toBeNull()
  })
})

describe("retryItemMiss", () => {
  it("retries the missed lookup with the fixed name, keeping its type", () => {
    const miss = tryItemShow("pull up the Brine Works operation", deps)!
    const r = retryItemMiss("*seaglass merch", miss.route, deps)!
    expect(r.openItemId).toBe("sg")
    expect(r.route).toBe("ITEM · fix · open · code")
  })
  it("a bare name that finds nothing is left for the other lanes", () => {
    const miss = tryItemShow("pull up the Brine Works operation", deps)!
    expect(retryItemMiss("bought milk", miss.route, deps)).toBeNull()
    expect(retryItemMiss("*brine wurks", miss.route, deps)!.route).toBe("ITEM · fix · miss · code")
  })
  it("does nothing when the last turn was not a miss", () => {
    tryItemShow("pull up the Brine Works operation", deps)
    expect(retryItemMiss("*seaglass merch", "LOG · code", deps)).toBeNull()
  })
})

describe("in BIM chat", () => {
  beforeEach(() => {
    resetAllStores()
    useBimChatStore.setState({ lines: [], busy: false })
    useTaskStore.setState({ tasks: [merch, cds] } as never)
  })

  it("a star fix right after a miss opens the item, LLM off", async () => {
    const miss = await sendToBim("Pull up the Brine Works operation.", now, { llm: false })
    expect(miss.route).toBe("ITEM · miss · code")
    const line = await sendToBim("*seaglass merch", new Date(now.getTime() + 30_000), { llm: false })
    expect(line.route).toBe("ITEM · fix · open · code")
    expect(line.openItemId).toBe("sg")
  })
  it("a second slip after a fixed miss is still a fix", async () => {
    await sendToBim("pull up the Brine Works operation", now, { llm: false })
    const again = await sendToBim("*brine wurks", new Date(now.getTime() + 20_000), { llm: false })
    expect(again.route).toBe("ITEM · fix · miss · code")
    const line = await sendToBim("I meant Seaglass Merch", new Date(now.getTime() + 40_000), { llm: false })
    expect(line.openItemId).toBe("sg")
  })
})
