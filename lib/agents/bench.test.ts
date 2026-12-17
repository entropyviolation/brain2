import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { compareCards, confusions, runSuite, trimHistory, type BenchCase, type Variant } from "./bench"
import { LISTS_CASES } from "./bench-cases"
import { keywordBaseline, oneThenClimb, swarmVariant, type ClosedList } from "./bench-variants"
import { TOOLS } from "@/lib/lists-helper/tools"

const cases: BenchCase[] = [
  { id: "a", input: "one", expect: "x", tags: ["t"] },
  { id: "b", input: "two", expect: "y", tags: ["t", "u"] },
  { id: "c", input: "three", expect: "x" },
]
const table = (m: Record<string, string | null | "throw">): Variant => ({
  id: "v",
  label: "V",
  run: async (i) => {
    if (m[i] === "throw") throw new Error("boom")
    return { pick: m[i] ?? null, confidence: i === "one" ? 0.9 : undefined }
  },
})

describe("runSuite", () => {
  it("scores passes, declines and errors, and counts per tag", async () => {
    const card = await runSuite(table({ one: "x", two: null, three: "throw" }), cases)
    expect(card.n).toBe(3)
    expect(card.passed).toBe(1)
    expect(card.declined).toBe(1)
    expect(card.errors).toBe(1)
    expect(card.byTag).toEqual({ t: { n: 2, passed: 1 }, u: { n: 1, passed: 0 } })
    expect(card.rightWhenSure).toBe(1)
    expect(card.rows[2]!.error).toBe("boom")
  })
  it("stops when aborted and reports only what ran", async () => {
    const ctl = new AbortController()
    const card = await runSuite(table({ one: "x", two: "y", three: "x" }), cases, { signal: ctl.signal, onRow: (_r, n) => n === 1 && ctl.abort() })
    expect(card.n).toBe(1)
  })
})

describe("compareCards", () => {
  it("names gained, lost, stuck and held on the shared lines", async () => {
    const before = await runSuite(table({ one: "x", two: "z", three: "z" }), cases)
    const after = await runSuite(table({ one: "z", two: "y", three: "z" }), cases.slice(0, 2))
    const c = compareCards(before, after)
    expect(c).toMatchObject({ shared: 2, gained: ["b"], lost: ["a"], stuck: [], held: [] })
    expect(c.delta).toBe(0)
  })
})

describe("confusions and trimHistory", () => {
  it("counts wrong answers by expected and picked", async () => {
    const card = await runSuite(table({ one: "y", two: "x", three: "y" }), cases)
    expect(confusions(card)[0]).toEqual({ expect: "x", pick: "y", count: 2 })
  })
  it("keeps the newest few of each variant", async () => {
    const mk = async (at: string) => ({ ...(await runSuite(table({}), [])), at })
    const out = trimHistory([await mk("2026-01-01"), await mk("2026-01-03"), await mk("2026-01-02")], 2)
    expect(out.map((c) => c.at)).toEqual(["2026-01-03", "2026-01-02"])
  })
})

const list: ClosedList = { actions: TOOLS.map((t) => t.name), does: TOOLS.map((t) => t.does), system: "s" }

describe("variants", () => {
  it("the keyword baseline declines with no words in common and is deterministic", async () => {
    const v = keywordBaseline(list)
    expect((await v.run("zzz qqq")).pick).toBeNull()
    expect((await v.run("find duplicates")).pick).toBe("find-duplicates")
  })
  it("a swarm that splits declines when asked to", async () => {
    const voter = (id: string, fam: string, ranking: string[]) => ({ voter: { id, family: fam }, call: async () => ({ ranking }) })
    const split = [voter("a", "f1", ["find-items"]), voter("b", "f2", ["merge-items"])]
    expect((await swarmVariant("s", "S", list, split).run("x")).pick).not.toBeNull()
    expect((await swarmVariant("s", "S", list, split, { declineOnSplit: true }).run("x")).pick).toBeNull()
    const clear = [voter("a", "f1", ["find-items"]), voter("b", "f2", ["find-items"]), voter("c", "f3", ["find-items"])]
    expect((await swarmVariant("s", "S", list, clear, { declineOnSplit: true }).run("x")).pick).toBe("find-items")
  })
  it("one voter climbs once on a thin margin, then keys, and never a third call", async () => {
    const thin = ["find-items", "merge-items", "add-items", "lookup-id"]
    let residentCalls = 0
    let climbCalls = 0
    const resident = { model: "resident", call: async () => { residentCalls++; return { ranking: ["find-items"] } } }
    const up = { model: "climb", call: async () => { climbCalls++; return { ranking: ["merge-items"] } } }
    expect((await oneThenClimb(list, resident, up).run("clear")).pick).toBe("find-items")
    expect(residentCalls).toBe(1)
    expect(climbCalls).toBe(0)

    residentCalls = 0
    const thinResident = { model: "resident", call: async () => { residentCalls++; return { ranking: thin } } }
    const climbed = await oneThenClimb(list, thinResident, up).run("thin")
    expect(climbed.pick).toBe("merge-items")
    expect(climbed.note).toContain("climbed")
    expect(residentCalls).toBe(1)
    expect(climbCalls).toBe(1)

    climbCalls = 0
    const stillThin = { model: "climb", call: async () => { climbCalls++; return { ranking: thin } } }
    const keys = await oneThenClimb(list, thinResident, stillThin).run("still")
    expect(keys.pick).toBeNull()
    expect(keys.note).toContain("keys")
    expect(climbCalls).toBe(1)

    residentCalls = 0
    const alone = await oneThenClimb(list, thinResident, null).run("no-rung")
    expect(alone.pick).toBeNull()
    expect(alone.note).toContain("1 call")
    expect(residentCalls).toBe(1)

    residentCalls = 0
    const same = { model: "resident", call: async () => { residentCalls += 10; return { ranking: ["merge-items"] } } }
    expect((await oneThenClimb(list, thinResident, same).run("same")).pick).toBeNull()
    expect(residentCalls).toBe(1)
  })
  it("a thrown first ballot climbs once", async () => {
    let n = 0
    const resident = { model: "resident", call: async () => { n++; throw new Error("bad json") } }
    const up = { model: "climb", call: async () => { n++; return { ranking: ["find-items"] } } }
    expect((await oneThenClimb(list, resident, up).run("x")).pick).toBe("find-items")
    expect(n).toBe(2)
  })
  it("no chat lane imports runSwarm", () => {
    const dir = join(process.cwd(), "lib/ingest")
    const hits = readdirSync(dir).filter((entry) => entry.endsWith(".ts") && !entry.endsWith(".test.ts") && /\brunSwarm\b/.test(readFileSync(join(dir, entry), "utf8")))
    expect(hits).toEqual([])
  })
})

describe("LISTS_CASES", () => {
  it("only expects real tools and has unique ids", () => {
    const names = new Set(TOOLS.map((t) => t.name))
    expect(LISTS_CASES.every((c) => names.has(c.expect as never))).toBe(true)
    expect(new Set(LISTS_CASES.map((c) => c.id)).size).toBe(LISTS_CASES.length)
  })
})

import { callsOf, cleanSettings, MAX_VOTERS, PROMPTS, roomFor, selectCases, setCopies, tempFor, whichUseCase } from "./bench-config"

describe("bench config", () => {
  it("caps the swarm at 50 voters across every model", () => {
    let p = setCopies({}, "a", 40)
    p = setCopies(p, "b", 30)
    expect(p).toEqual({ a: 40, b: 10 })
    expect(roomFor(p, "a")).toBe(40)
    expect(setCopies({}, "a", 99)).toEqual({ a: MAX_VOTERS })
    expect(setCopies({}, "a", -3)).toEqual({ a: 0 })
  })
  it("gives every tool in the list a use case and filters lines by it", () => {
    for (const t of TOOLS) expect(whichUseCase(t.name)).not.toBe("other")
    const all = selectCases(LISTS_CASES, { offUseCases: {}, offCases: {}, perUseCase: 0 })
    expect(all).toHaveLength(LISTS_CASES.length)
    const noFind = selectCases(LISTS_CASES, { offUseCases: { find: true }, offCases: {}, perUseCase: 0 })
    expect(noFind.some((c) => whichUseCase(c.expect) === "find")).toBe(false)
    const one = selectCases(LISTS_CASES, { offUseCases: {}, offCases: { "ex-1": true }, perUseCase: 1 })
    expect(one.length).toBeLessThanOrEqual(4)
    expect(one.find((c) => c.id === "ex-1")).toBeUndefined()
  })
  it("builds each prompt with every tool name, and spreads temperature", () => {
    const list = { actions: TOOLS.map((t) => t.name), does: TOOLS.map((t) => t.does), system: "" }
    for (const p of PROMPTS) for (const a of list.actions) expect(p.build(list)).toContain(a)
    expect([0, 1, 2].map((i) => tempFor(0.5, 0.3, i, 3))).toEqual([0.2, 0.5, 0.8])
    expect(tempFor(0.5, 0.3, 0, 1)).toBe(0.5)
  })
  it("cleans stored settings and counts calls", () => {
    expect(cleanSettings({ maxTokens: -5, temperature: 9 })).toMatchObject({ maxTokens: 20, temperature: 2, timeoutSec: 30 })
    expect(callsOf({ lines: 10, voters: 50, singles: 1, prompts: 2, swarm: true, clear: true })).toBe(2020)
    expect(callsOf({ lines: 10, voters: 50, singles: 1, prompts: 2, swarm: true, clear: true, climb: true, climbCalls: 2 })).toBe(2060)
  })
})
