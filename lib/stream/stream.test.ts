import { describe, expect, it } from "vitest"
import { isObservationAddress } from "@/lib/graph/vault-graph"
import { daysBetween, heartbeat, minuteIso, sourceLive, streamCounts, streamOf, streamRange, type StreamRow, type StreamVault } from "./stream"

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
    expect(streamCounts(rows)).toEqual({ chat: 1, ingest: 1, text: 0, activity: 1, block: 2, spend: 0, item: 2, calendar: 0 })
  })

  it("returns nothing for a bad day key", () => {
    expect(streamOf("Dec 10", vault)).toEqual([])
  })

  it("places a block at its start minute", () => {
    expect(rows.find((r) => r.id === "block:b1")!.at).toBe(minuteIso(DAY, 600))
  })
})

describe("streamRange", () => {
  it("gives each day exactly what streamOf gives", () => {
    const range = streamRange("2026-12-09", "2026-12-11", vault)
    expect([...range.keys()]).toEqual(["2026-12-09", "2026-12-10", "2026-12-11"])
    for (const [day, rows] of range) expect(rows).toEqual(streamOf(day, vault))
  })

  it("walks days across a month end", () => {
    expect(daysBetween("2026-11-29", "2026-12-02")).toEqual(["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"])
  })
})

describe("machine rows", () => {
  it("marks derived and inferred ledger lines, and only those", () => {
    const rows = streamOf(DAY, {
      activity: {
        t1: [
          { id: "m1", itemId: "t1", at: at(10), summary: "Staple added by rule", order: "derived" },
          { id: "m2", itemId: "t1", at: at(11), summary: "Marked done", order: "recorded" },
        ],
      },
    })
    expect(rows.map((r) => [r.id, r.machine ?? false])).toEqual([
      ["activity:m1", true],
      ["activity:m2", false],
    ])
  })
})

describe("heartbeat", () => {
  const row = (source: StreamRow["source"], day: string, i: number): StreamRow => ({ id: `${source}${day}${i}`, address: "x", source, order: "said", day, at: day, text: "x" })
  const rows = (source: StreamRow["source"], day: string, n: number) => Array.from({ length: n }, (_, i) => row(source, day, i))
  const byDay = new Map<string, StreamRow[]>([
    ["2026-12-01", rows("chat", "2026-12-01", 8)],
    ["2026-12-02", rows("chat", "2026-12-02", 8)],
    ["2026-12-03", rows("chat", "2026-12-03", 1)],
    ["2026-12-04", []],
  ])
  const beats = heartbeat(byDay)

  it("says on, quiet against the usual, and off", () => {
    const chat = beats.filter((b) => b.source === "chat").map((b) => [b.day, b.state, b.usual])
    expect(chat).toEqual([
      ["2026-12-01", "on", 8],
      ["2026-12-02", "on", 8],
      ["2026-12-03", "quiet", 8],
      ["2026-12-04", "off", 8],
    ])
  })

  it("counts a day as live only when its source was on", () => {
    expect(sourceLive(beats, "chat", "2026-12-01")).toBe(true)
    expect(sourceLive(beats, "chat", "2026-12-04")).toBe(false)
    expect(sourceLive(beats, "block", "2026-12-01")).toBe(false)
  })
})

describe("texts and spends", () => {
  const scopes = [{ id: "iphone-texts", pens: [{ id: "ada", name: "Ada Lovelace", color: "#000" }] }]
  const entries = [
    { id: "t1", date: DAY, scopeId: "iphone-texts", penId: "ada", startMin: 600, endMin: 600, title: "→ I'll send the file tonight", generatedBy: { kind: "phone-sync", id: "messages:A" } },
    { id: "t2", date: DAY, scopeId: "iphone-texts", penId: "ada", startMin: 610, endMin: 610, title: "← thanks!!", generatedBy: { kind: "phone-sync", id: "messages:B" } },
    { id: "s1", date: DAY, scopeId: "activity", penId: "x", startMin: 700, endMin: 700, title: "Lunch", eventKind: "spend", spendOn: "Film camera", spendAmount: 12000 },
  ]
  const statements = [{ id: "st", name: "dec.txt", text: "12/10/2026 HARDWARE STORE 23.50" }]
  const rows = streamOf(DAY, { entries, scopes, statements })

  it("reads a sent text as said and a received one as observed, with the person", () => {
    const texts = rows.filter((r) => r.source === "text").map((r) => [r.text, r.order, r.kind, r.with])
    expect(texts).toEqual([
      ["I'll send the file tonight", "said", "sent", "Ada Lovelace"],
      ["thanks!!", "observed", "received", "Ada Lovelace"],
    ])
  })

  it("reads spends from the time grid and from statements, citable", () => {
    const spends = rows.filter((r) => r.source === "spend")
    expect(spends[0]).toMatchObject({ text: "Film camera", cents: 12000 })
    expect(spends.every((r) => isObservationAddress(r.address))).toBe(true)
    expect(streamRange(DAY, DAY, { entries, scopes, statements }).get(DAY)).toEqual(rows)
  })
})
