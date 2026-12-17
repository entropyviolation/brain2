import { describe, expect, it } from "vitest"
import type { BimLine } from "@/lib/ingest/bim-chat"
import { themes } from "./themes"

const line = (i: number, text: string) => ({ id: String(i), text, who: "you" }) as unknown as BimLine

describe("themes", () => {
  it("finds a phrase said in three or more lines and drops the shorter copy", () => {
    const lines = [
      line(1, "worked on the tide clock firmware"),
      line(2, "tide clock firmware is flaky"),
      line(3, "fix the tide clock firmware tomorrow"),
      line(4, "bought milk"),
      line(5, "walked the dog and then ate lunch"),
      line(6, "called mom about the weekend"),
      line(7, "read a chapter tonight"),
      line(8, "slept late and woke up slowly"),
      line(9, "cleaned the kitchen before dinner"),
      line(10, "watched a film with friends"),
    ]
    const out = themes(lines)
    expect(out[0]).toEqual({ phrase: "tide clock firmware", count: 3 })
    expect(out.some((t) => t.phrase === "tide clock")).toBe(false)
  })
})
