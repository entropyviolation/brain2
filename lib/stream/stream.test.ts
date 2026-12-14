import { describe, expect, it } from "vitest"
import { isObservationAddress } from "@/lib/graph/vault-graph"
import { minuteIso, streamCounts, streamOf, type StreamVault } from "./stream"

const DAY = "2026-12-10"
const at = (h: number, m = 0, day = DAY) => {
  const [y, mo, d] = day.split("-").map(Number)
  return new Date(y!, mo! - 1, d!, h, m).toISOString()
}

const vault: StreamVault = {
  chat: [
    { id: "c1", at: at(9), who: "you", text: "gonna redo the merch site" },
    { id: "c2", at: at(9, 1), who: "bim", text: "Logged." },
    { id: "c3", at: at(9, 2), who: "you", text: "", waiting: true },
    { id: "c4", at: at(9, 3, "2026-12-11"), who: "you", text: "next day" },
  ],
  ingest: [
    { id: "e1", at: at(8), channel: "telegram", raw: "call the label", kind: "capture", status: "applied", itemIds: ["t9"] },
    { id: "e2", at: at(9), channel: "simulate", raw: "gonna redo the merch site", status: "applied" },
    { id: "e3", at: at(10), channel: "telegram", raw: "garbled", status: "error" },
  ],
  activity: {
    cl1: [{ id: "a9", itemId: "cl1", at: at(14), summary: "created" }],
    t1: [
      { id: "a1", itemId: "t1", at: at(11), summary: "Marked done", create: false },
      { id: "a0", itemId: "t1", at: at(7, 0, "2026-12-09"), summary: "created" },
    ],
  },
  scopes: [{ id: "work", pens: [{ id: "studio", name: "Studio", color: "#000" }] }],
  entries: [
    { id: "b1", date: DAY, scopeId: "work", penId: "studio", startMin: 600, endMin: 720 },
    { id: "b2", date: DAY, scopeId: "sleep", penId: "asleep", startMin: 0, endMin: 420, generatedBy: { kind: "sleep", id: "n1" } },
    { id: "b3", date: "2026-12-09", scopeId: "work", penId: "studio", startMin: 600, endMin: 660 },
  ],
  items: [
    { id: "t1", title: "Merch site", createdAt: at(7), completed: true, completedDate: at(11) },
    { id: "t2", title: "Hoodie idea", createdAt: at(12) },
    { id: "cl1", type: "claim", title: "Chose linen 7 of 9 times", createdAt: at(14) },
    { id: "t3", title: "Old thing", createdAt: at(12, 0, "2026-11-01"), completed: true, completedDate: at(13) },
  ],
}

describe("streamOf", () => {
  const rows = streamOf(DAY, vault)

  it("reads every source for the day, in time order", () => {
    expect(rows.map((r) => r.id)).toEqual([
      "block:b2",
      "ingest:e1",
      "chat:c1",
      "block:b1",
      "activity:a1",
      "item:t2:created",
      "item:t3:done",
    ])
  })

  it("keeps only your chat words, skips BIM chat echoes and failed ingest", () => {
    expect(rows.filter((r) => r.source === "chat").map((r) => r.text)).toEqual(["gonna redo the merch site"])
    expect(rows.some((r) => r.id === "ingest:e2" || r.id === "ingest:e3")).toBe(false)
  })

  it("marks order by source: said, observed, recorded", () => {
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]))
    expect(byId["chat:c1"]!.order).toBe("said")
    expect(byId["block:b2"]!.order).toBe("observed")
    expect(byId["block:b1"]!.order).toBe("recorded")
    expect(byId["block:b1"]!.text).toBe("Studio")
  })

  it("does not repeat an item the ledger already covers", () => {
    expect(rows.some((r) => r.id.startsWith("item:t1"))).toBe(false)
  })

  it("leaves self-claims out: they are built from the Stream", () => {
    expect(rows.some((r) => r.id === "activity:a9" || r.id.startsWith("item:cl1"))).toBe(false)
  })

  it("gives chat, ingest, block, and ledger rows observation addresses a claim can cite", () => {
    for (const row of rows.filter((r) => r.source !== "item")) expect(isObservationAddress(row.address)).toBe(true)
  })

  it("counts rows per source", () => {
    expect(streamCounts(rows)).toEqual({ chat: 1, ingest: 1, activity: 1, block: 2, item: 2 })
  })

  it("returns nothing for a bad day key", () => {
    expect(streamOf("Dec 10", vault)).toEqual([])
  })

  it("places a block at its start minute", () => {
    expect(rows.find((r) => r.id === "block:b1")!.at).toBe(minuteIso(DAY, 600))
  })
})
