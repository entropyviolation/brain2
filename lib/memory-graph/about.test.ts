import { describe, expect, it } from "vitest"
import type { ItemRecord } from "@/lib/types"
import { aboutAnswer, itemNamed, readAboutWords } from "./about"

const item = (id: string, title: string, extra: Record<string, unknown> = {}) => ({ id, title, stage: "inbox", ...extra }) as unknown as ItemRecord

describe("about", () => {
  it("reads the words after about", () => {
    expect(readAboutWords("Tell me everything you know about Life 3.0.")).toBe("Life 3.0")
    expect(readAboutWords("what time is it")).toBeNull()
  })
  it("finds one item by title and answers from the graph", () => {
    const items = [item("a", "Life 3.0"), item("b", "Reading", { links: [{ targetId: "a", relation: "mentioned" }] })]
    const t = itemNamed("life 3.0", items)
    expect(t?.id).toBe("a")
    const out = aboutAnswer({ item: t!, items })
    expect(out.text).toContain("LIFE 3.0")
  })
})
