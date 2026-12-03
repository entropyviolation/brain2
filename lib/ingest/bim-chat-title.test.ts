import { describe, expect, it } from "vitest"
import { askConvoTitle, cleanTitle, titlePrompt } from "./bim-chat-title"

describe("Title BIMBY", () => {
  it("tidies a model's title", () => {
    expect(cleanTitle('"Store run tomorrow."')).toBe("Store run tomorrow")
    expect(cleanTitle("Title: Asking BIM my name")).toBe("Asking BIM my name")
    expect(cleanTitle("Groceries 🛒 list")).toBe("Groceries list")
    expect(cleanTitle("x".repeat(80))).toHaveLength(48)
    expect(cleanTitle(42)).toBe("")
  })

  it("reads finished lines only, secrets cut", () => {
    const p = titlePrompt([
      { who: "you", text: "hi bim \\secret my code \\secret what's my name?" },
      { who: "bim", text: "…", waiting: true },
    ])
    expect(p).toBe("YOU: hi bim what's my name?")
  })

  it("gives null for junk, so the store falls back to your first line", async () => {
    const lines = [{ who: "you" as const, text: "have to go to the store tomorrow" }]
    expect(await askConvoTitle(lines, { call: async () => ({ title: "New chat" }) })).toBeNull()
    expect(await askConvoTitle(lines, { call: async () => ({}) })).toBeNull()
    expect(await askConvoTitle(lines, { call: async () => Promise.reject(new Error("down")) })).toBeNull()
    expect(await askConvoTitle(lines, { call: async () => ({ title: "Store run tomorrow" }) })).toBe("Store run tomorrow")
  })
})
