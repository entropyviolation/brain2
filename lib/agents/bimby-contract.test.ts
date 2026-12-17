/**
 * lib/agents/bimby-contract.test.ts — Every BIMBY's contract is sound, and its golden turns still pass
 *
 * No network: each golden turn goes through the real chat with the model off, and the test fails on a lane that
 * changed, a reply that lost its words, a model call a code lane should not make, or a turn over its time budget.
 */
import fs from "node:fs"
import path from "node:path"
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { resetPhoneUndoForTests } from "@/lib/ingest/phone-undo"
import { useTaskStore } from "@/lib/task-store"
import { createOperation } from "@/components/Operations/operation-actions"
import { BIMBY_CONTRACTS, CODE_BUDGET, contractForLane, readBudget, validateContract, validateContracts, type BimbyContract } from "./bimby-contract"
import { builtinBlueprints } from "./registry"
import { getTrace } from "./trace-store"
import { recorder, takenBy } from "./trace"

const AT: [number, number, number, number, number] = [2026, 11, 6, 16, 40]
const ROOT = path.resolve(__dirname, "../..")

/** Fixtures a golden turn may name. Kept here, not in the contract, so the contract stays data. */
const SEEDS: Record<string, () => void> = {
  operation: () => void createOperation("Lighthouse Film"),
}

beforeEach(() => {
  resetAllStores()
  resetPhoneUndoForTests()
  useBimChatStore.setState({ lines: [], busy: false, queued: 0 })
  useTaskStore.setState({ tasks: [] })
})

describe("the contract table", () => {
  it("is sound: lanes exist, code lanes spend no model call, no lane has two owners", () => {
    expect(validateContracts()).toEqual([])
  })

  it("names only Blueprints that are registered, and test files that exist", () => {
    const blueprints = new Set(builtinBlueprints().map((b) => b.id))
    for (const c of BIMBY_CONTRACTS) {
      if (c.blueprint) expect(blueprints.has(c.blueprint), `${c.id}: blueprint ${c.blueprint}`).toBe(true)
      for (const s of c.suites) expect(fs.existsSync(path.join(ROOT, s)), `${c.id}: ${s}`).toBe(true)
    }
  })

  it("refuses a row that breaks the shape", () => {
    const base: BimbyContract = { ...BIMBY_CONTRACTS[0]! }
    expect(validateContract({ ...base, lanes: ["no-such-lane"] })).toContain('lane "no-such-lane" is not in CHAT_LANES')
    expect(validateContract({ ...base, budget: { maxModelCalls: 1, maxMs: 1000 } })).toContain('lane "timer" is code-only, so its budget must be 0 model calls')
    expect(validateContract({ ...base, golden: [] })).toContain("a lane BIMBY needs at least one golden turn")
    expect(validateContract({ ...base, lanes: [], golden: [], suites: [] })).toContain("no golden turns and no suites: nothing proves it")
    expect(validateContracts([base, base])).toContain('contract id "timer-bimby" is used twice')
  })

  it("finds the contract of a lane", () => {
    expect(contractForLane("ops-ask")?.id).toBe("ops-bimby")
    expect(contractForLane("hello")).toBeUndefined()
  })
})

describe("golden turns, model off", () => {
  for (const c of BIMBY_CONTRACTS) {
    for (const g of c.golden) {
      it(`${c.id}: “${g.say}”`, async () => {
        if (g.seed) SEEDS[g.seed]!()
        const line = await sendToBim(g.say, new Date(...(g.at ?? AT)), { llm: false })
        const trace = line.traceId ? getTrace(line.traceId) : undefined
        expect(trace, "the turn kept a Trace").toBeDefined()
        expect(takenBy(trace!), "the lane that took the line").toBe(g.takenBy)
        if (g.says) expect(line.text.toLowerCase()).toContain(g.says.toLowerCase())
        const spent = readBudget(trace!)
        expect(spent?.over ?? []).toEqual([])
      })
    }
  }
})

describe("the budget reading", () => {
  const run = (calls: number, spanMs: number, tokens?: { in: number; out: number }) => {
    let t = 1000
    const rec = recorder({ blueprint: { id: "bim-chat", rev: "1" }, input: "set a timer for 20 minutes", origin: "test" }, () => t)
    rec.add({ kind: "decision", actor: "timer", status: "ok" })
    for (let i = 0; i < calls; i += 1) rec.add({ kind: "model-reply", actor: "timer", status: "ok", model: "m", data: tokens ? { tokensIn: tokens.in, tokensOut: tokens.out } : undefined })
    t += spanMs
    return rec.finish("done")
  }

  it("is clean for a code lane that stayed code", () => {
    expect(readBudget(run(0, 40))?.over).toEqual([])
  })

  it("names every way a turn went over", () => {
    const over = readBudget(run(2, CODE_BUDGET.maxMs + 5, { in: 100, out: 20 }))?.over ?? []
    expect(over.join("|")).toMatch(/2 model calls, budget 0/)
    expect(over.join("|")).toMatch(/ms, budget 1500ms/)
  })

  it("is over when a code lane made one model call", () => {
    const over = readBudget(run(1, 40))?.over ?? []
    expect(over).toEqual(["1 model call, budget 0"])
  })

  it("allows a second hop and marks a third over", () => {
    expect(readBudget(run(2, 40))?.over ?? []).toEqual(["2 model calls, budget 0"])
    expect(readBudget(run(3, 40))?.over ?? []).toContain("a third hop is over")
  })

  it("keeps the time split on the reading when a call reported one", () => {
    let t = 1000
    const rec = recorder({ blueprint: { id: "bim-chat", rev: "1" }, input: "keep this", origin: "test" }, () => t)
    rec.add({ kind: "decision", actor: "timer", status: "ok" })
    rec.add({ kind: "model-reply", actor: "timer", status: "ok", model: "m", data: { loadMs: 12, promptMs: 1800, evalMs: 40 } })
    t += 40
    const spent = readBudget(rec.finish("done"))
    expect(spent?.times).toEqual({ loadMs: 12, promptMs: 1800, evalMs: 40, marks: ["prefix"] })
    expect(spent?.over).toEqual(["1 model call, budget 0"])
  })

  it("says nothing for a lane no contract owns", () => {
    const rec = recorder({ blueprint: { id: "bim-chat", rev: "1" }, input: "hi", origin: "test" })
    rec.add({ kind: "decision", actor: "hello", status: "ok" })
    expect(readBudget(rec.finish("done"))).toBeNull()
  })

  it("counts tokens and cache hits on the Trace cost, and leaves them out when there are none", () => {
    expect(run(2, 10, { in: 100, out: 20 }).cost.tokens).toEqual({ in: 200, out: 40 })
    expect(run(1, 10).cost).not.toHaveProperty("tokens")
    expect(run(1, 10).cost).not.toHaveProperty("cached")
  })
})
