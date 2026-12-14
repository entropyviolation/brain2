import { describe, expect, it } from "vitest"
import type { BimLine } from "@/lib/ingest/bim-chat"
import type { ItemRecord } from "@/lib/types"
import { topMentions } from "./top-mentions"

const item = (id: string, title: string, extra: Record<string, unknown> = {}) => ({ id, title, ...extra }) as unknown as ItemRecord
const line = (id: string, text: string, who = "you") => ({ id, text, who }) as unknown as BimLine

describe("topMentions", () => {
  const items = [item("a", "Ada Lovelace", { personProfile: {} }), item("b", "Garden shed")]
  it("ranks by how many of your lines name it, skipping one-offs and BIM's lines", () => {
    const lines = [line("1", "saw Ada today"), line("2", "Ada called"), line("3", "Ada again"), line("4", "the garden shed leaks"), line("5", "Ada", "bim")]
    const out = topMentions(lines, items)
    expect(out.map((m) => [m.id, m.count])).toEqual([["a", 3]])
  })
})
