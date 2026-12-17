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

describe("wanting to cook, then aren't there more", () => {
  beforeEach(() => openChat(""))

  it("answers from every cooking list, and says when the card already held them", async () => {
    useTaskStore.setState({
      lists: [
        { id: "want", name: "want to cook", color: "#999", createdAt: new Date(2026, 0, 1) } as List,
        { id: "cook", name: "cooking", color: "#999", createdAt: new Date(2026, 0, 1) } as List,
      ],
      tasks: [
        { id: "w1", title: "beef panang curry", description: "beef panang curry", lists: ["want"], completed: false, createdAt: new Date() },
        { id: "c1", title: "something with a nut crust", description: "something with a nut crust", lists: ["cook"], completed: false, createdAt: new Date() },
      ],
    } as never)
    await useBimChatStore.getState().send("what are some things ive been wanting to cook?")
    const first = lastBim()
    expect(first.route).toMatch(/^KITCHEN · recall/)
    expect(first.text).toContain("beef panang curry")
    expect(first.text).toContain("something with a nut crust")
    expect(first.listShow?.listIds?.sort()).toEqual(["cook", "want"])
    await useBimChatStore.getState().send("arent there more?")
    const more = lastBim()
    expect(more.text).toMatch(/^No\./)
    expect(more.route).toBe("KITCHEN · recall · all · code")
    expect(more.text).not.toMatch(/log that/i)
  })

  it("when the card was only want to cook, the follow-up names the ideas it left out", async () => {
    useTaskStore.setState({
      lists: [
        { id: "want", name: "want to cook", color: "#999", createdAt: new Date(2026, 0, 1) } as List,
        { id: "cook", name: "cooking", color: "#999", createdAt: new Date(2026, 0, 1) } as List,
      ],
      tasks: [
        { id: "w1", title: "beef panang curry", description: "beef panang curry", lists: ["want"], completed: false, createdAt: new Date() },
        { id: "c1", title: "something with a nut crust", description: "something with a nut crust", lists: ["cook"], completed: false, createdAt: new Date() },
      ],
    } as never)
    const at = new Date().toISOString()
    useBimChatStore.setState({
      lines: [
        { id: "y1", at, who: "you", text: "what are some things ive been wanting to cook?" },
        { id: "b1", at, who: "bim", text: "want to cook: 1 item.", route: "LIST · title · code", kind: "tell", listShow: { title: "want to cook", listIds: ["want"] } },
      ],
    } as never)
    await useBimChatStore.getState().send("arent there more?")
    const more = lastBim()
    expect(more.text).toMatch(/^Yes\. want to cook was only part of it\./)
    expect(more.text).toContain("something with a nut crust")
    expect(more.text).toContain("beef panang curry")
    expect(more.route).toMatch(/^KITCHEN · recall · .+ · more · code$/)
    expect(more.text).not.toMatch(/Should I log/)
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
