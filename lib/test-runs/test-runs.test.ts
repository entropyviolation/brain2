import { describe, expect, it } from "vitest"
import { foldVitest, fromFlowResult, fromScorecard, fromTraces, headOf as serverHead } from "../../scripts/test-runs-api.mjs"
import { packBatch } from "../../tests/test-run-reporter"
import { diffRuns, filterHeads, headOf, neuronTree, passRate, seriesOf } from "./ops"
import { fromAgentScorecard, fromCriticBench, fromSwarmBench, fromSwarmLine } from "./sources"
import type { TestRun } from "./types"
import { tally } from "@/lib/swarm-vote/tally"
import type { Ballot } from "@/lib/swarm-vote/types"

const run = (id: string, at: string, cases: [string, TestRun["cases"][number]["status"]][]): TestRun => ({
  v: 1,
  id,
  source: "agent-bench",
  set: "s",
  title: "S",
  at,
  models: ["m"],
  tags: ["t"],
  origin: "lab",
  cases: cases.map(([input, status]) => ({ id: input, input, status, neurons: [] })),
})

const ballot = (id: string, ranking: string[], ms = 10): Ballot => ({ voter: { id, family: id.split(":")[0]! }, ranking, ms })

describe("test runs", () => {
  it("names the cases that flipped between two runs", () => {
    const a = run("a", "2026-12-01T00:00:00Z", [["one", "pass"], ["two", "fail"], ["gone", "pass"]])
    const b = run("b", "2026-12-02T00:00:00Z", [["one", "fail"], ["two", "pass"], ["new", "pass"]])
    const d = diffRuns(a, b)
    expect(d.map((x) => [x.input, x.flip])).toEqual([["one", "lost"], ["two", "gained"], ["new", "new"], ["gone", "gone"]])
  })

  it("draws pass rate over time per set and filters heads", () => {
    const heads = [run("a", "2026-12-01T00:00:00Z", [["x", "pass"], ["y", "fail"]]), run("b", "2026-12-02T00:00:00Z", [["x", "pass"], ["y", "pass"]])].map(headOf)
    const [s] = seriesOf(heads)
    expect(s!.points.map((p) => p.rate)).toEqual([0.5, 1])
    expect(passRate({ pass: 0, fail: 0, n: 2, other: 2 })).toBeNull()
    expect(filterHeads(heads, { result: "fails" }).map((h) => h.id)).toEqual(["a"])
    expect(filterHeads(heads, { from: "2026-12-02" }).map((h) => h.id)).toEqual(["b"])
    expect(filterHeads(heads, { model: "nope" })).toEqual([])
  })

  it("keeps a swarm line with every ballot, the missed voter and the tally as neurons", () => {
    const ballots = [ballot("a:1b#1", ["add", "move"], 40), ballot("b:3b#1", ["add"], 90)]
    const r = fromSwarmLine({ id: "1", at: 0, pointId: "lists", pointLabel: "Lists", line: "buy milk", expected: "add", voterIds: ["a:1b#1", "b:3b#1", "c:7b#1"], ballots, missed: ["c:7b#1"], ms: 100, tally: tally(ballots), rule: { clearAgreement: 0.7, clearMargin: 0.3 } })
    const c = r.cases[0]!
    expect(c.input).toBe("buy milk")
    expect(c.status).toBe("pass")
    expect(c.neurons.map((n) => n.actor)).toEqual(["a:1b#1", "b:3b#1", "c:7b#1", "tally"])
    expect(c.neurons[2]!.status).toBe("error")
    expect(r.models).toEqual(["a:1b", "b:3b", "c:7b"])
  })

  it("keeps a swarm bench with the sweep in its summary", () => {
    const r = fromSwarmBench({ id: "1", at: 0, pointId: "p", pointLabel: "P", voters: 1, recorded: [{ case: { line: "x", expected: "no" }, ballots: [ballot("a#1", ["yes"])] }], tallyOf: (b) => tally(b), sweep: [{ voters: 1, pick: "copies", borda: 0, plurality: 0, clearRate: 1, rightWhenClear: 0 }], ms: 5 })
    expect(r.cases[0]!.status).toBe("fail")
    expect(r.summary).toEqual({ "borda@1 copies": 0 })
  })

  it("maps an Agent bench scorecard: a decline is never a pass", () => {
    const r = fromAgentScorecard(
      { variantId: "kw", label: "Keywords", at: "2026-12-01T00:00:00Z", n: 2, passed: 1, passRate: 0.5, declined: 1, errors: 0, totalMs: 3, rightWhenSure: null, sure: 0, byTag: {}, rows: [{ caseId: "c1", input: "add milk", expect: "add", pick: "add", pass: true, ms: 1, tags: ["easy"] }, { caseId: "c2", input: "hm", expect: "add", pick: null, pass: false, ms: 2, tags: [] }] },
      { agent: "lists-helper", question: "Lists tool" },
    )
    expect(r.cases.map((c) => c.status)).toEqual(["pass", "decline"])
    expect(headOf(r)).toMatchObject({ n: 2, pass: 1, fail: 0, other: 1 })
  })

  it("maps a critic gold case with its findings as neurons", () => {
    const r = fromCriticBench([{ name: "errands", fault: "drop-row", line: "do laundry", expect: { kind: "missing", where: "r2" }, hit: false, findings: [], verdict: "pass", ms: 3, hops: [], draftRows: ["a"] }], {})
    expect(r.cases[0]).toMatchObject({ input: "do laundry", expected: "missing at r2", got: "no findings", status: "fail" })
  })

  it("maps older disk records: a flow bench result, Traces and a scorecard", () => {
    const flow = fromFlowResult({ id: "r1", testId: "t", name: "T", at: "2026-10-30T00:00:00Z", model: "q", flowId: "f", inputLabel: "x", ms: 9, status: "pass", checks: [{ label: "a block", ok: true }], notes: [], output: { answers: [], blocks: [], proposals: [], trace: [], runs: [{ input: "making confit", steps: [{ nodeId: "n", label: "Route", kind: "route", port: "doing", ms: 4, output: { routes: ["doing"] }, prompt: "What kind?" }] }] } })
    expect(flow.cases.map((c: { input: string }) => c.input)).toEqual(["a block", "making confit"])
    expect(flow.cases[1].neurons[0]).toMatchObject({ actor: "Route", t1: 4 })
    const tr = fromTraces("bim-chat", "app", "2026-12-01", [{ run: { id: "t1", blueprint: { id: "bim-chat", rev: "1" }, input: "set a timer", origin: "app", start: "2026-12-01T00:00:00.000Z", end: "2026-12-01T00:00:01.000Z" }, events: [{ id: "e1", kind: "decision", actor: "hello", t0: 0, t1: 1, status: "pass" }], cost: { calls: 0, ms: 0, models: {} }, stop: "done", result: { text: "ok", proposals: 0, wrote: [] } }])
    expect(tr.cases[0]).toMatchObject({ input: "set a timer", got: "ok", ms: 1000 })
    const sc = fromScorecard({ variant: "llm", at: "2026-12-01T00:00:00Z", source: "fixture", rows: [{ id: "r", text: "milk", expected: "todo", observed: "log", laneRight: false, actionRight: false, invented: [], reply: "", ms: 2, neurons: [{ id: "n", kind: "model-reply", actor: "router", t0: 0, t1: 2, status: "ok", model: "q" }] }] }, "x.json")
    expect(serverHead(sc)).toMatchObject({ n: 1, fail: 1, neurons: 1 })
    expect(sc.models).toEqual(["q"])
  })

  it("nests neurons in time order", () => {
    const t = neuronTree([
      { id: "b", parent: "a", kind: "k", actor: "child", t0: 2, t1: 3, status: "ok" },
      { id: "a", kind: "k", actor: "root", t0: 0, t1: 5, status: "ok" },
    ])
    expect(t.map((x) => [x.n.actor, x.depth])).toEqual([["root", 0], ["child", 1]])
  })
  it("packs a vitest run into one record and opens it back, failures whole", () => {
    const file = (title: string, statuses: TestRun["cases"][number]["status"][]): TestRun => ({ ...run(`f-${title}`, "2026-12-01T00:00:00Z", statuses.map((st, i) => [`t${i}`, st])), source: "vitest", title, origin: "vitest" })
    const failed = file("a.test.ts", ["pass", "fail"])
    failed.cases[1]!.neurons = [{ id: "e0", kind: "error", actor: "assert", t0: 0, t1: 1, status: "error", data: "expected 1 to be 2" }]
    const packed = packBatch([failed, file("b.test.ts", ["pass", "skip"])], "x1", "2026-12-01T00:00:00Z")
    expect(packed).toHaveLength(1)
    expect(packed[0]!.cases.map((c) => c.id)).toEqual(["a.test.ts > t1"])
    const [opened] = foldVitest(packed)
    expect(opened.set).toBe("vitest:a.test.ts,b.test.ts")
    expect(opened.cases.map((c: { id: string; status: string }) => `${c.id}:${c.status}`).sort()).toEqual(["a.test.ts > t0:pass", "a.test.ts > t1:fail", "b.test.ts > t0:pass", "b.test.ts > t1:skip"])
    expect(opened.cases.find((c: { status: string }) => c.status === "fail").neurons[0].data).toBe("expected 1 to be 2")
    // Per-file runs from before the packing fold into the same one run.
    const old = foldVitest([{ ...file("a.test.ts", ["pass"]), variant: "batch y" }, { ...file("b.test.ts", ["fail"]), variant: "batch y" }])
    expect(old).toHaveLength(1)
    expect(old[0].cases).toHaveLength(2)
  })

})

describe("fromSwarmDataset", () => {
  it("makes a case per line with the plurality pick and a neuron per sample", async () => {
    const { fromSwarmDataset } = await import("./sources")
    const s = (copy: number, pick: string) => ({ model: "m", point: "p", line: "buy milk", expected: "add", temperature: 0.5, maxTokens: 400, variant: "0", copy, ranking: [pick], ms: 10 })
    const run = fromSwarmDataset({ id: "x", title: "t", at: "2026-12-07T00:00:00.000Z", origin: "lab", samples: [s(0, "add"), s(1, "add"), s(2, "del")] })
    expect(run.source).toBe("swarm-lab")
    expect(run.cases).toHaveLength(1)
    expect(run.cases[0]!.status).toBe("pass")
    expect(run.cases[0]!.neurons).toHaveLength(3)
  })
})
