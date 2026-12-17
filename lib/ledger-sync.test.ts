import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { LEDGER_OUTBOX_KEY, backfillLedgerOnce, flushLedgerOutbox, queueLedgerRows, resetLedgerSyncForTests } from "@/lib/ledger-sync"

vi.mock("@/lib/phone-device", () => ({ isPhoneWebStorage: () => false }))

const store = new Map<string, string>()
const posts: { kind: string; rows: { id: string }[] }[] = []
let hubUp = true

beforeEach(() => {
  store.clear()
  posts.length = 0
  hubUp = true
  vi.stubGlobal("window", {})
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  })
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    if (!hubUp) return { ok: false }
    posts.push(JSON.parse(init.body))
    return { ok: true }
  })
})
afterEach(() => {
  resetLedgerSyncForTests()
  vi.unstubAllGlobals()
})

describe("ledger outbox (G2)", () => {
  it("keeps rows while the hub is down and sends them once it is up", async () => {
    queueLedgerRows("item-activity", [{ id: "a", at: "2026-12-16T00:00:00Z" }])
    hubUp = false
    await flushLedgerOutbox()
    expect(JSON.parse(store.get(LEDGER_OUTBOX_KEY)!)["item-activity"]).toHaveLength(1)
    hubUp = true
    await flushLedgerOutbox()
    expect(posts).toEqual([{ kind: "item-activity", rows: [{ id: "a", at: "2026-12-16T00:00:00Z" }] }])
    expect(JSON.parse(store.get(LEDGER_OUTBOX_KEY)!)).toEqual({})
  })

  it("sends big outboxes in pages of 500", async () => {
    queueLedgerRows("gardener-verdicts", Array.from({ length: 1200 }, (_, i) => ({ id: `v${i}`, at: "2026-12-16T00:00:00Z" })))
    await flushLedgerOutbox()
    expect(posts.map((p) => p.rows.length)).toEqual([500, 500, 200])
  })

  it("backfills the cached rows once per device", () => {
    const rows = vi.fn(() => [{ id: "old", at: "2026-10-01T00:00:00Z" }])
    backfillLedgerOnce("item-activity", rows)
    backfillLedgerOnce("item-activity", rows)
    expect(rows).toHaveBeenCalledTimes(1)
    expect(JSON.parse(store.get(LEDGER_OUTBOX_KEY)!)["item-activity"]).toHaveLength(1)
  })
})
