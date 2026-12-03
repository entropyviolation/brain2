import { beforeEach, describe, expect, it } from "vitest"
import { BIM_CHAT_SOURCE, useBimChatStore } from "@/lib/ingest/bim-chat"
import { useIngestStore } from "@/lib/ingest/ingest-store"
import { useKitchenStore } from "@/lib/kitchen-store"
import { useTaskStore } from "@/lib/task-store"
import type { List, Task } from "@/lib/types"
import { resetAllStores } from "@/tests/test-utils"
import { recipeComplete } from "./run"

const lastBim = () => useBimChatStore.getState().lines.filter((l) => l.who === "bim").at(-1)!

beforeEach(() => {
  resetAllStores()
  useKitchenStore.setState({ foods: [], plates: [], stock: [], plan: [], grocery: [], recipes: [] })
  const save = useKitchenStore.getState().saveRecipe
  save({ name: "Corn chowder", servings: 4, lines: [{ foodId: "x1", grams: 400 }, { foodId: "x2", grams: 200 }] })
  save({ name: "Carpaccio", servings: 2, lines: [], roughText: "Slice the beef thin, lemon, capers, olive oil, parmesan, salt. Serve cold." })
  save({ name: "Bao buns", servings: 1, lines: [], sourceUrl: "https://example.com/bao" })
  useTaskStore.setState({
    lists: [{ id: "rec", name: "Recipes", color: "#999", createdAt: new Date(2026, 0, 1) } as List],
    tasks: [{ id: "r1", title: "Garlic confit", description: "Garlic confit", type: "item", completed: false, lists: ["rec"], createdAt: new Date(2026, 10, 1), noteLog: [{ id: "n", date: "2026-11-01", time: "09:00", text: "2 heads garlic, 1 cup olive oil, low oven 2 hours" }] } as unknown as Task],
    folders: [],
  } as never)
  useBimChatStore.setState({ lines: [], past: [], openId: `convo-${Math.random()}`, openStartedAt: "", openMeta: { title: "" }, busy: false, queued: 0 } as never)
})

describe("“list all the complete recipes I have saved in brain2”", () => {
  it("is answered from the Food book, not logged", async () => {
    await useBimChatStore.getState().send("list all the complete recipes I have saved in brain2")
    const r = lastBim()
    expect(r.route).toBe("KITCHEN · recipes · 2 complete · 1 not · code")
    expect(r.text).toContain("2 complete recipes on your Food book:\n• Carpaccio (serves 2)\n• Corn chowder (2 ingredients, serves 4)")
    expect(r.text).toContain("Left out, 1: Bao buns.")
    expect(r.text).toContain("Written out on Recipes: Garlic confit.")
    expect(r.text).not.toMatch(/^Logged/)
  })

  it("answers how the muffin tin monkey bread was made instead of logging the question", async () => {
    await useBimChatStore.getState().send("how did i make that muffin tin monkey bread like a while ago? check my google search history")
    const r = lastBim()
    expect(r.route).toMatch(/^KITCHEN · recipe ·/)
    expect(r.text).not.toMatch(/^Logged/)
  })

  it("still answers while a photo is waiting, which used to log the question", async () => {
    useIngestStore.getState().setPending(BIM_CHAT_SOURCE.channel, BIM_CHAT_SOURCE.chatId, {
      kind: "media",
      query: "periods of history europe",
      candidates: [],
      createdAt: "2026-12-02T02:35:31.836Z",
      mediaHold: { attachmentIds: ["idb:hold_x"], sentAt: "2026-12-02T02:35:31.836Z", caption: "periods of history europe" },
    })
    await useBimChatStore.getState().send("how did i make that muffin tin monkey bread like a while ago? check my google search history")
    const r = lastBim()
    expect(r.route).toMatch(/^KITCHEN · recipe ·/)
    expect(r.text).not.toMatch(/^Logged/)
    expect(useIngestStore.getState().getPending(BIM_CHAT_SOURCE.channel, BIM_CHAT_SOURCE.chatId)?.kind).toBe("media")
  })

  it("a card is complete with ingredient lines or written steps, never as a draft", () => {
    expect(recipeComplete({ name: "a", lines: [{}] })).toBe(true)
    expect(recipeComplete({ name: "a", roughText: "short" })).toBe(false)
    expect(recipeComplete({ name: "a", lines: [{}], draft: true })).toBe(false)
  })
})
