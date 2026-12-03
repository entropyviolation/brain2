import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { itemTitle } from "@/lib/item-utils"
import { useTaskStore } from "@/lib/task-store"
import { useBimChatStore } from "@/lib/ingest/bim-chat"
import type { List } from "@/lib/types"
import { readKitchen } from "./parse"

// The chat around a line: its name, and the last Kitchen reply, tell the Kitchen BIMBY a line is about food.
const lastBim = () => useBimChatStore.getState().lines.filter((l) => l.who === "bim").at(-1)!
const onGrocery = () => useTaskStore.getState().tasks.filter((t) => t.lists?.includes("groc")).map((t) => itemTitle(t))

function openChat(title: string) {
  resetAllStores()
  useTaskStore.setState({ lists: [{ id: "groc", name: "grocery list", color: "#999", createdAt: new Date(2026, 0, 1) } as List], tasks: [] } as never)
  useBimChatStore.setState({ lines: [], past: [], openId: `convo-${Math.random()}`, openStartedAt: "", openMeta: title ? { title, titleBy: "you" } : { title: "" }, busy: false, queued: 0 } as never)
}

describe("a chat named for groceries and cooking", () => {
  beforeEach(() => openChat("grocery and cooking"))

  it("files plain shopping lines on the grocery list", async () => {
    await useBimChatStore.getState().send("need eggs")
    expect(lastBim().route).toMatch(/^KITCHEN · grocery · 1 item/)
    await useBimChatStore.getState().send("out of olive oil")
    await useBimChatStore.getState().send("miso, garlic")
    expect(onGrocery()).toEqual(["Eggs", "Olive oil", "Miso", "Garlic"])
  })

  it("files get-from-a-store on that store's list, and leaves a command alone", async () => {
    await useBimChatStore.getState().send("get from amazon: heavy duty safety pins, wood glue (asapppp), extension cord")
    expect(lastBim().route).toMatch(/^KITCHEN · store · 3 items/)
    expect(onGrocery()).toEqual([])
    await useBimChatStore.getState().send("habits")
    expect(lastBim().text).toMatch(/habit/i)
    expect(lastBim().route ?? "").not.toMatch(/^KITCHEN/)
    expect(onGrocery()).toEqual([])
    expect(useTaskStore.getState().tasks.map((t) => itemTitle(t))).not.toContain("Habits")
  })

  it("reads a dish line as a cooking idea", async () => {
    await useBimChatStore.getState().send("want to make bao buns this week")
    expect(lastBim().route).toMatch(/^KITCHEN · cooking · 1 idea/)
  })
})

describe("a chat with no name", () => {
  beforeEach(() => openChat(""))

  it("leaves 'need eggs' to the rest of BIM", () => {
    // Through BIM chat this falls to the model ladder, so it is checked on the reader.
    expect(readKitchen("need eggs")).toBeNull()
  })

  it("after a Kitchen reply, the next plain thing goes on the grocery list too", async () => {
    await useBimChatStore.getState().send("add to grocery list: eggs")
    await useBimChatStore.getState().send("ponzu")
    expect(onGrocery()).toEqual(["Eggs", "Ponzu"])
  })
})
