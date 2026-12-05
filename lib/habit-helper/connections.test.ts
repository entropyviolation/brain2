import { describe, expect, it } from "vitest"
import { editProposal } from "./compute"
import { connectionsReply, proposeKeywordConnections, readConnections } from "./connections"
import { starterFlow } from "./flow"
import type { BimLog } from "./evidence"
import { runHabitsBimby } from "./run"
import { TEST_NOW, fixtureCtx } from "./tests"
import type { HabitBrief } from "./types"

const flow = starterFlow()
const h = (o: Partial<HabitBrief> & Pick<HabitBrief, "id" | "name">): HabitBrief => ({ kind: "yesno", words: [], days: {}, ...o })
const at = (d: number, hh = 12) => new Date(2026, 11, d, hh).toISOString()
const now = new Date(2026, 11, 4, 22, 0)
const habits: HabitBrief[] = [
  h({ id: "water", name: "Drink water" }),
  h({ id: "skin", name: "Skincare" }),
  h({ id: "read", name: "Read 5 pages", kind: "goal", goal: 5, unit: "page" }),
]
const ctx = { now, habits }

const logs: BimLog[] = [
  { text: "drank water", at: at(1, 9) },
  { text: "drank water", at: at(2, 9) },
  { text: "drank water", at: at(3, 9) },
  { text: "skincare", at: at(1, 21) },
  { text: "skincare", at: at(2, 21) },
  { text: "read 10 pages", at: at(1, 20) },
  { text: "read 10 pages", at: at(2, 20) },
  { text: "water", at: at(1, 11) },
  { text: "bought water", at: at(1, 12) },
  { text: "bought water", at: at(2, 12) },
]

describe("BIM keyword connections", () => {
  it("reads the ask, including the exact sentence", () => {
    expect(readConnections("propose new bim chat keyword connections for my existing habits")).toBe(true)
    expect(readConnections("add some BIM keywords")).toBe(true)
    expect(readConnections("connect my habits to BIM chat")).toBe(true)
    expect(readConnections("which habits do I complete the most?")).toBe(false)
    expect(readConnections("give my habits shorthand names")).toBe(false)
  })

  it("proposes a repeated whole line, not an amount, a want or a one-off", () => {
    const found = proposeKeywordConnections(ctx, logs)
    expect(found.proposals.map((p) => `${p.habitId}:${p.to}`)).toEqual(["water:“drank water”", "skin:“skincare”"])
    expect(found.proposals[0]!.why).toContain("said 3 times on 3 days")
    expect(found.linesRead).toBe(logs.length)
  })

  it("leaves a phrase the habit already listens for, and a logged row, alone", () => {
    const already = [{ ...habits[0]!, keywords: ["drank water"] }, habits[1]!, habits[2]!]
    expect(proposeKeywordConnections({ now, habits: already }, logs).proposals.map((p) => p.habitId)).toEqual(["skin"])
    const logged = [{ ...habits[0]!, keywordUse: "logged" as const }, habits[1]!, habits[2]!]
    expect(proposeKeywordConnections({ now, habits: logged }, logs).proposals.map((p) => p.habitId)).toEqual(["skin"])
  })

  it("turns the ask into rows with a keyword to edit, and says so", async () => {
    const run = await runHabitsBimby({ text: "propose new bim chat keyword connections for my existing habits", flow, ctx, call: null, ladder: [], logs })
    expect(run.route).toBe("connections")
    expect(run.proposals[0]!.keyword).toEqual({ keyword: "drank water", mode: "done", use: "received" })
    expect(run.reply).toContain("Accept a row to add it")
    expect(editProposal(run.proposals[0]!, "drank h2o").keyword?.keyword).toBe("drank h2o")
    expect(connectionsReply({ proposals: [], linesRead: 4, since: "2026-12-01" })).toContain("No repeated habit line")
    expect(connectionsReply({ proposals: [], linesRead: 0, since: "2026-12-01" })).toContain("can't see your BIM chat lines")
  })
})
