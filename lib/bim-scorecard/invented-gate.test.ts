/**
 * lib/bim-scorecard/invented-gate.test.ts — G10: a loop fix that raises invented writes is rejected. Demo fiction.
 */
import { describe, expect, it } from "vitest"
import { inventedGate, inventedGates, inventedRate } from "./invented-gate.mjs"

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

  it("rejects when the test account's vault invents more writes, even if the loop set does not", () => {
    const same = { rows: [row("buy milk"), row("call Ada Lovelace"), row("ran 5k", ["todo:create"])] }
    const accountBefore = { rows: [row("buy milk")] }
    const accountAfter = { rows: [row("buy milk", ["list:create"])] }
    const g = inventedGates([
      { name: "loop set", before: same, after: same },
      { name: "test account", before: accountBefore, after: accountAfter },
    ])
    expect(g.ok).toBe(false)
    expect(g.line).toContain("loop set: invented writes 1/3 (33.3%) → 1/3 (33.3%): passed")
    expect(g.line).toContain("test account: invented writes 0/1 (0.0%) → 1/1 (100.0%): rejected")
    expect(g.newly).toEqual(["test account: buy milk → list:create"])
  })
})
