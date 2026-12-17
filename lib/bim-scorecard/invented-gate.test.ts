/**
 * lib/bim-scorecard/invented-gate.test.ts — G10: a loop fix that raises invented writes is rejected. Demo fiction.
 */
import { describe, expect, it } from "vitest"
import { inventedGate, inventedRate } from "./invented-gate.mjs"

const row = (text: string, invented: string[] = []) => ({ id: text, text, invented })

describe("G10 invented-write gate", () => {
  const before = { rows: [row("buy milk"), row("call Ada Lovelace"), row("ran 5k", ["todo:create"])] }

  it("rejects a change that raises invented writes, with before and after numbers", () => {
    const after = { rows: [row("buy milk", ["habit:cell"]), row("call Ada Lovelace", ["log:x", "todo:create"]), row("ran 5k", ["todo:create"])] }
    const g = inventedGate(before, after)
    expect(g.ok).toBe(false)
    expect(g.line).toBe("invented writes 1/3 (33.3%) → 3/3 (100.0%): rejected")
    expect(g.newly).toEqual(["buy milk → habit:cell", "call Ada Lovelace → log:x, todo:create"])
  })

  it("passes a change that keeps or lowers the rate, over the lines both cards scored", () => {
    const after = { rows: [row("buy milk"), row("call Ada Lovelace"), row("ran 5k"), row("new line", ["x:y"])] }
    const g = inventedGate(before, after)
    expect(g.ok).toBe(true)
    expect(g.before).toEqual({ n: 3, invented: 1, rate: 1 / 3 })
    expect(g.after.invented).toBe(0)
    expect(inventedRate([])).toEqual({ n: 0, invented: 0, rate: 0 })
  })
})
