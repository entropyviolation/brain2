/**
 * The S4 Ask set, code path only (LLM off). Every case marked `code` must be answered from the seeded rows with no
 * model, inside the line budget, and never with the secrets refusal. Cases that need the model run in
 * `ask-bench.live.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useBimChatStore, useBimFactsStore } from "@/lib/ingest/bim-chat"
import { askCase, percentile, seedStores, summarize, toTestRun, LINE_BUDGET_MS } from "./run"
import { S4_CASES } from "./set"

const CODE = S4_CASES.filter((c) => c.code)

describe("Ask bench, code path (S4)", () => {
  beforeEach(() => {
    resetAllStores()
    useBimChatStore.getState().clear()
    useBimFactsStore.getState().set([])
    // Nothing leaves the test: the texts hub and the web answer "down".
    vi.stubGlobal("fetch", () => Promise.reject(new Error("no network in tests")))
  })
  afterEach(() => vi.unstubAllGlobals())

  it.each(CODE.map((c) => [c.id, c] as const))("%s", async (_id, c) => {
    await seedStores(c.seed)
    const r = await askCase(c, { llm: false })
    expect(r.text).not.toMatch(/secrets are off/i)
    expect(r.note, `${c.text} → ${r.text}`).toBeUndefined()
    expect(r.status).toBe("pass")
    expect(r.models).toEqual([])
    expect(r.ms).toBeLessThan(LINE_BUDGET_MS)
  })

  it("clock math answers before any lane that could ask a model", async () => {
    const c = S4_CASES.find((x) => x.id === "marilyn-back")!
    await seedStores(c.seed)
    const r = await askCase(c, { llm: true })
    expect(r.route).toBe("CLOCK · fact · code")
    expect(r.models).toEqual([])
  })

  it("emits a TestRun with p95 on the summary", async () => {
    const results = []
    for (const c of CODE.slice(0, 3)) {
      resetAllStores()
      useBimFactsStore.getState().set([])
      await seedStores(c.seed)
      results.push(await askCase(c, { llm: false }))
    }
    const run = toTestRun(results, { source: "vitest", variant: "code", set: "ask-bench:s4", title: "S4 Ask set · code", at: "2026-12-01T00:00:00Z", ms: 1 })
    expect(run.cases).toHaveLength(3)
    expect(run.summary).toMatchObject({ n: 3, pass: 3, passRate: 100 })
    expect(summarize(results).p95).toBe(percentile(results.map((r) => r.ms), 95))
  })
})

describe("percentile", () => {
  it("is nearest-rank", () => {
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10)
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50)).toBe(5)
    expect(percentile([], 95)).toBe(0)
  })
})
