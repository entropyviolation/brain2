import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { beforeEach, describe, expect, it } from "vitest"
import { appendLedger, ledgerDir, readLedger, resetLedgerCache } from "@/lib/ledger/store.mjs"

let dir = ""
beforeEach(() => {
  resetLedgerCache()
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-"))
})

const row = (id: string, at: string, extra = {}) => ({ id, at, ...extra })

describe("vault ledger (G2)", () => {
  it("appends one file per month and writes a resent id once", () => {
    expect(appendLedger(dir, "item-activity", [row("a", "2026-11-30T10:00:00Z"), row("b", "2026-12-01T10:00:00Z")])).toEqual({ written: 2, skipped: 0, refused: 0 })
    resetLedgerCache()
    expect(appendLedger(dir, "item-activity", [row("a", "2026-11-30T10:00:00Z"), row("c", "2026-12-02T10:00:00Z")])).toEqual({ written: 1, skipped: 1, refused: 0 })
    expect(fs.readdirSync(ledgerDir(dir, "item-activity")).sort()).toEqual(["2026-11.jsonl", "2026-12.jsonl"])
    expect(readLedger(dir, "item-activity").map((r: { id: string }) => r.id)).toEqual(["a", "b", "c"])
    expect(readLedger(dir, "item-activity", "2026-12-01T12:00:00Z").map((r: { id: string }) => r.id)).toEqual(["c"])
  })

  it("refuses a row with no id or date, and an unknown ledger", () => {
    expect(appendLedger(dir, "gardener-verdicts", [{ at: "2026-12-01T00:00:00Z" }, { id: "x" }])).toEqual({ written: 0, skipped: 0, refused: 2 })
    expect(() => appendLedger(dir, "chat", [])).toThrow(/unknown ledger/)
  })

  it("keeps every row: a 10 MB ledger reads back whole", () => {
    const pad = "x".repeat(1000)
    const rows = Array.from({ length: 10_500 }, (_, i) => row(`r${i}`, `2026-12-${String((i % 28) + 1).padStart(2, "0")}T00:00:00Z`, { pad }))
    appendLedger(dir, "item-activity", rows)
    expect(fs.statSync(path.join(ledgerDir(dir, "item-activity"), "2026-12.jsonl")).size).toBeGreaterThan(10_000_000)
    expect(readLedger(dir, "item-activity")).toHaveLength(10_500)
  })
})
