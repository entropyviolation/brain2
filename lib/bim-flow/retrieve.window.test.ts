import { describe, expect, it } from "vitest"
import { retrieve } from "./retrieve"
import type { HistoryEntry, VaultSnapshot } from "./vault-search"

// Wednesday 2026-12-03, evening. "This month" is Dec 1 to Dec 3, not the last 30 days.
const NOW = new Date("2026-12-03T18:43:00")
const at = (date: string, hm: string) => new Date(`${date}T${hm}:00`).toISOString()
const showered = (date: string): HistoryEntry => ({ date, scope: "activity", pen: "shower", startMin: 600, endMin: 620, text: "" })

const snap: VaultSnapshot = {
  items: [],
  lists: [],
  habits: [],
  scopes: [],
  skipListIds: new Set(),
  history: {
    entries: [showered("2026-11-09"), showered("2026-11-24"), showered("2026-12-01")],
    feed: [
      { at: at("2026-11-09", "09:14"), text: "Got out of the shower" },
      { at: at("2026-12-01", "10:30"), text: "just took a shower" },
      { at: at("2026-12-03", "18:38"), text: "showered and then fell asleep" },
    ],
    logs: [],
    dayNotes: [],
    scopeNames: { activity: "Activity" },
  },
}

const ask = (kind: "entries" | "text", question: string, days?: number) =>
  retrieve(snap, { kind, ...(days ? { days } : {}) }, { terms: ["shower"], question, now: NOW })

describe("retrieve reads the calendar span the question names", () => {
  it("reads only December for 'this month', even when the plan said 30 days", async () => {
    const e = await ask("entries", "how many times have I showered this month?", 30)
    expect(e.rows.map((r) => r.when.slice(0, 10))).toEqual(["2026-12-01"])
    expect(e.facts[0]).toBe("Time asked about: this month, 2026-12-01 to 2026-12-03. Only rows in it are read.")
    const t = await ask("text", "how many times have I showered this month?", 30)
    expect(t.rows.map((r) => r.when.slice(0, 10)).sort()).toEqual(["2026-12-01", "2026-12-03"])
  })

  it("reads all of November for 'last month', and nothing after it", async () => {
    const e = await ask("entries", "how many times did I shower last month?")
    expect(e.rows.map((r) => r.when.slice(0, 10)).sort()).toEqual(["2026-11-09", "2026-11-24"])
  })

  it("keeps the plan's rolling days when the question names no time", async () => {
    const e = await ask("entries", "when do I shower?", 30)
    expect(e.rows).toHaveLength(3)
    expect(e.facts.some((f) => f.startsWith("Time asked about"))).toBe(false)
  })
})
