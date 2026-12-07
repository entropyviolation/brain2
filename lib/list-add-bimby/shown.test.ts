/**
 * "add <thing>" right after a list card (lane `list-add-shown`). On 2026-12-06 a bare add a minute after a list was
 * shown was logged as a Tracking line. Made-up lists and people (Carl, Ada).
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useBimChatStore } from "@/lib/ingest/bim-chat"
import { useBimLlmMode } from "@/lib/ingest/bim-switchboard"
import { useTaskStore } from "@/lib/task-store"
import { itemTitle } from "@/lib/item-utils"
import { readShownAdd, readShownAddAsk } from "./shown"

describe("readShownAdd", () => {
  it("reads a bare add, quoted or not", () => {
    expect(readShownAdd('add "help Carl with pr boxes"')).toBe("help Carl with pr boxes")
    expect(readShownAdd("add help Carl with pr boxes")).toBe("help Carl with pr boxes")
    expect(readShownAdd("also add call the printer")).toBe("call the printer")
    expect(readShownAdd("put order more tape on it")).toBe("order more tape")
    expect(readShownAdd("add “mail the proofs to Ada” to this list")).toBe("mail the proofs to Ada")
  })

  it("leaves a line that names somewhere else, a button, or nothing", () => {
    expect(readShownAdd("add milk to the grocery list")).toBeNull()
    expect(readShownAdd("add milk to my groceries")).toBeNull()
    expect(readShownAdd("add a groc button")).toBeNull()
    expect(readShownAdd("add it")).toBeNull()
    expect(readShownAdd("i want to add more color to the poster")).toBeNull()
  })

  it("goes to the list shown, or that To Do day; never a pick of items", () => {
    const now = new Date(2026, 11, 6, 18, 20)
    expect(readShownAddAsk("add tape", { title: "studio stuff", listIds: ["l1"] }, now)!.targets).toEqual([{ kind: "list", ids: ["l1"], name: "studio stuff", said: "studio stuff" }])
    expect(readShownAddAsk("add tape", { title: "To Do · Sun Dec 6", period: { kind: "day", date: "2026-12-06", label: "today" } }, now)!.targets[0]).toMatchObject({ kind: "todo", offset: 0 })
    expect(readShownAddAsk("add tape", { title: "Picks", itemIds: ["a"] }, now)).toBeNull()
    expect(readShownAddAsk("add tape", null, now)).toBeNull()
  })
})

describe("BIM chat: show a list, then add to it", () => {
  const lastBim = () => useBimChatStore.getState().lines.filter((l) => l.who === "bim").at(-1)!
  beforeEach(() => {
    resetAllStores()
    useBimLlmMode.setState({ on: false } as never)
    useTaskStore.setState({ lists: [{ id: "studio", name: "studio stuff" }], folders: [], tasks: [] } as never)
    useBimChatStore.setState({ lines: [], past: [], openId: `convo-${Math.random()}`, openStartedAt: "", openMeta: { title: "" }, busy: false, queued: 0 } as never)
  })

  it("puts the bare add on the list just shown, not in Tracking", async () => {
    await useBimChatStore.getState().send("what do i have to do for studio")
    expect(lastBim().listShow).toMatchObject({ title: "studio stuff", listIds: ["studio"] })
    await useBimChatStore.getState().send('add "help Carl with pr boxes"')
    expect(lastBim().route).toBe("LIST ADD · shown · 1 place · code")
    expect(lastBim().text).toContain("• studio stuff")
    expect(lastBim().listShow).toMatchObject({ listIds: ["studio"] })
    const made = useTaskStore.getState().tasks.filter((t) => /pr boxes/i.test(itemTitle(t)))
    expect(made).toHaveLength(1)
    expect(made[0]!.lists).toEqual(["studio"])
  })

  it("with no list card shown, a bare add is not this lane's", async () => {
    await useBimChatStore.getState().send('add "help Carl with pr boxes"')
    expect(lastBim().route ?? "").not.toMatch(/^LIST ADD · shown/)
  })
})
