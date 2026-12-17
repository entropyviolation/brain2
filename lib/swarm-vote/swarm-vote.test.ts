import { describe, expect, it } from "vitest"
import { VOTE_POINTS } from "./points"
import { runSwarm } from "./run"
import { cleanBallot, earlyStop, nominate, survivors, tally } from "./tally"
import type { Ballot } from "./types"

const ACTIONS = ["merge-items", "exclusive-type", "retype-items", "find-items"]
const ballot = (id: string, family: string, ranking: string[], weight?: number): Ballot => ({
  voter: { id, family, weight },
  ranking,
  ms: 1,
})

describe("cleanBallot", () => {
  it("drops off-list, repeated and non-string entries", () => {
    expect(cleanBallot(["exclusive-type", "nope", "exclusive-type", 3, "find-items"], ACTIONS)).toEqual(["exclusive-type", "find-items"])
    expect(cleanBallot("exclusive-type", ACTIONS)).toEqual([])
  })
})

describe("tally", () => {
  it("is clear when most put the same action first", () => {
    const t = tally([
      ballot("a", "qwen", ["exclusive-type", "retype-items"]),
      ballot("b", "llama", ["exclusive-type", "retype-items"]),
      ballot("c", "gemma", ["exclusive-type"]),
      ballot("d", "qwen", ["retype-items", "exclusive-type"]),
    ])
    expect(t.standings[0]!.action).toBe("exclusive-type")
    expect(t.agreement).toBe(0.75)
    expect(t.families).toBe(3)
    expect(t.verdict).toBe("clear")
  })

  it("is split when voters disagree, and survivors keep the shared ones", () => {
    const t = tally([
      ballot("a", "x", ["exclusive-type", "retype-items"]),
      ballot("b", "y", ["retype-items", "exclusive-type"]),
      ballot("c", "z", ["find-items", "retype-items"]),
    ])
    expect(t.verdict).toBe("split")
    expect(survivors(t)).toEqual(["retype-items", "exclusive-type"])
  })

  it("is empty with no usable ballots", () => {
    expect(tally([ballot("a", "x", [])]).verdict).toBe("empty")
    expect(tally([]).voters).toBe(0)
  })

  it("weights a voter", () => {
    const t = tally([ballot("a", "x", ["find-items"], 3), ballot("b", "y", ["merge-items"]), ballot("c", "z", ["merge-items"])])
    expect(t.standings[0]!.action).toBe("find-items")
  })

  it("gives a short ballot the same say as a long one", () => {
    const t = tally([
      ballot("big", "x", ["merge-items"]),
      ballot("small", "y", ["exclusive-type", "find-items", "view-feature", "merge-items", "retype-items"]),
    ])
    const score = (a: string) => t.standings.find((s) => s.action === a)!.score
    expect(score("merge-items")).toBe(score("exclusive-type") + 2)
    expect(t.standings[0]!.action).toBe("merge-items")
  })

  it("counts an abstaining voter against agreement", () => {
    const t = tally([ballot("a", "x", ["find-items"]), ballot("b", "y", []), ballot("c", "z", [])])
    expect(t.voters).toBe(1)
    expect(t.abstained).toBe(2)
    expect(t.agreement).toBeCloseTo(1 / 3)
    expect(t.verdict).toBe("split")
  })
})

describe("earlyStop", () => {
  it("stops when the lead exceeds the ballots still out", () => {
    const bs = [ballot("a", "x", ["merge-items"]), ballot("b", "x", ["merge-items"]), ballot("c", "x", ["merge-items"])]
    expect(earlyStop(bs, 5)).toBe(true)
    expect(earlyStop(bs, 9)).toBe(false)
  })
})

describe("runSwarm", () => {
  const voter = (id: string, ranking: unknown, delay = 0, fail = false) => ({
    voter: { id, family: id },
    call: () =>
      new Promise<unknown>((res, rej) => setTimeout(() => (fail ? rej(new Error("down")) : res({ ranking })), delay)),
  })

  it("tallies the voters that answer and names the ones that failed", async () => {
    const r = await runSwarm(
      [voter("a", ["merge-items"]), voter("b", ["merge-items", "bogus"]), voter("c", [], 0, true)],
      { actions: ACTIONS, system: "s", line: "l" },
    )
    expect(r.tally.voters).toBe(2)
    expect(r.missed).toEqual(["c"])
    expect(r.tally.verdict).toBe("clear")
  })

  it("votes with whoever answered before the timeout", async () => {
    const r = await runSwarm([voter("a", ["find-items"]), voter("slow", ["merge-items"], 300)], {
      actions: ACTIONS,
      system: "s",
      line: "l",
      timeoutMs: 40,
    })
    expect(r.ballots).toHaveLength(1)
    expect(r.missed).toEqual(["slow"])
  })

  it("stops early when the lead cannot be passed", async () => {
    const r = await runSwarm(
      [voter("a", ["merge-items"]), voter("b", ["merge-items"]), voter("c", ["merge-items"]), voter("slow", ["find-items"], 300)],
      { actions: ACTIONS, system: "s", line: "l", stopEarly: true },
    )
    expect(r.stoppedEarly).toBe(true)
    expect(r.tally.standings[0]!.action).toBe("merge-items")
  })
})

import { cleanKeys, rewordSplit } from "./reword"
import { freezeFamilies, sweep, subset, type Recorded } from "./bench"

describe("reword", () => {
  it("cleans keys to the given actions, falling back to the name", () => {
    const keys = cleanKeys({ keys: [{ action: "exclusive-type", sentence: " Book stays, Task goes " }, { action: "bogus", sentence: "x" }] }, ["exclusive-type", "retype-items"])
    expect(keys).toEqual([
      { action: "exclusive-type", sentence: "Book stays, Task goes", reworded: true },
      { action: "retype-items", sentence: "retype-items", reworded: false },
    ])
  })

  it("only rewords a split vote", async () => {
    const calls: unknown[] = []
    const call = async (req: unknown) => (calls.push(req), { keys: [{ action: "find-items", sentence: "Count them." }] })
    const split = tally([ballot("a", "x", ["find-items", "merge-items"]), ballot("b", "y", ["merge-items", "find-items"])])
    expect(split.verdict).toBe("split")
    const keys = await rewordSplit(call, "line", split)
    expect(keys.map((k) => k.action)).toEqual(["merge-items", "find-items"].sort((a, b) => (split.standings.findIndex((s) => s.action === a) - split.standings.findIndex((s) => s.action === b))))
    expect(calls).toHaveLength(1)
    const clear = tally([ballot("a", "x", ["find-items"]), ballot("b", "y", ["find-items"])])
    expect(await rewordSplit(call, "line", clear)).toEqual([])
    expect(calls).toHaveLength(1)
  })

  it("falls back to names when the model throws or is absent", async () => {
    const split = tally([ballot("a", "x", ["find-items", "merge-items"]), ballot("b", "y", ["merge-items", "find-items"])])
    const boom = async () => { throw new Error("down") }
    expect((await rewordSplit(boom, "l", split)).every((k) => !k.reworded)).toBe(true)
    expect((await rewordSplit(null, "l", split)).every((k) => !k.reworded)).toBe(true)
  })
})

describe("bench", () => {
  const rec: Recorded[] = [
    {
      case: { line: "l", expected: "exclusive-type" },
      ballots: [
        ballot("a1", "qwen", ["find-items"]),
        ballot("a2", "qwen", ["find-items"]),
        ballot("b1", "llama", ["exclusive-type"]),
        ballot("c1", "gemma", ["exclusive-type"]),
        ballot("c2", "gemma", ["exclusive-type"]),
      ],
    },
  ]

  it("picks mixed round-robin across families", () => {
    expect(subset(rec[0]!.ballots, 3, "mixed").map((b) => b.voter.id)).toEqual(["a1", "b1", "c1"])
    expect(subset(rec[0]!.ballots, 3, "copies").map((b) => b.voter.id)).toEqual(["a1", "a2", "b1"])
  })

  it("scores a mixed swarm above copies on correlated errors", () => {
    const rows = sweep(rec, [3])
    const copies = rows.find((r) => r.pick === "copies")!
    const mixed = rows.find((r) => r.pick === "mixed")!
    expect(copies.borda).toBe(0)
    expect(mixed.borda).toBe(1)
  })

  it("names a family only when one voter matches the crowd on two lines", () => {
    const match = (line: string, expected: string): Recorded => ({
      case: { line, expected },
      ballots: [ballot("a", "qwen", [expected]), ballot("b", "llama", [expected]), ballot("c", "gemma", ["find-items"])],
    })
    const families = freezeFamilies([
      match("join the two lists", "merge-lists"),
      match("fold Gym into Fitness", "merge-lists"),
      match("one line only", "find-items"),
      { case: { line: "the crowd disagrees", expected: "exclusive-type" }, ballots: [ballot("a", "qwen", ["find-items"]), ballot("b", "llama", ["exclusive-type"]), ballot("c", "gemma", ["exclusive-type"])] },
    ])
    expect(families).toEqual([{ action: "merge-lists", lines: [{ line: "join the two lists", expected: "merge-lists" }, { line: "fold Gym into Fitness", expected: "merge-lists" }] }])
  })
})

describe("vote points from the line checks", () => {
  it("has split-or-whole, ask-or-file and same-person, each case on its own closed list", () => {
    for (const id of ["split-or-whole", "ask-or-file", "same-person"]) {
      const point = VOTE_POINTS.find((p) => p.id === id)
      expect(point, id).toBeDefined()
      const names = new Set(point!.actions.map((a) => a.name))
      expect(point!.cases.length).toBeGreaterThanOrEqual(7)
      for (const c of point!.cases) expect(names.has(c.expected), `${id}: ${c.line} → ${c.expected}`).toBe(true)
    }
    const kinds = (id: string) => new Set(VOTE_POINTS.find((p) => p.id === id)!.cases.map((c) => c.expected))
    expect(kinds("split-or-whole")).toEqual(new Set(["one-thing", "several-things"]))
    expect(kinds("ask-or-file")).toEqual(new Set(["file-now", "ask-first", "reply-only"]))
    expect(kinds("same-person")).toEqual(new Set(["same", "different"]))
  }, 30_000)
})

describe("output-good and output-right", () => {
  it("are balanced, tiered, on closed lists, and the right/wrong point mirrors the good/bad one", () => {
    const good = VOTE_POINTS.find((p) => p.id === "output-good")!
    const right = VOTE_POINTS.find((p) => p.id === "output-right")!
    expect(good.cases.filter((c) => c.expected === "good").length).toBe(good.cases.length / 2)
    expect(new Set(good.cases.map((c) => c.tier))).toEqual(new Set(["plain", "shorthand", "context", "subtle"]))
    expect(new Set(good.cases.map((c) => c.line)).size).toBe(good.cases.length)
    expect(good.cases.length).toBeGreaterThanOrEqual(90)
    expect(right.cases.map((c) => c.line)).toEqual(good.cases.map((c) => c.line))
    expect(right.cases.every((c, i) => c.expected === (good.cases[i].expected === "good" ? "right" : "wrong"))).toBe(true)
  })
})

import { isRight, rightSet, setScore } from "./bench"
import { LANE_CASES_MORE } from "./lane-cases"
import { VOTE_POINTS as POINTS } from "./points"
import { CHAT_LANES } from "@/lib/ingest/bim-lanes"

describe("multi-lane point", () => {
  it("scores a selection against the whole right set", () => {
    const c = { expected: "remind", also: ["kitchen"] }
    expect(rightSet(c)).toEqual(["remind", "kitchen"])
    expect(isRight(c, "kitchen")).toBe(true)
    expect(isRight(c, "food")).toBe(false)
    expect(setScore(c, ["remind", "kitchen"]).exact).toBe(true)
    expect(setScore(c, ["remind"])).toMatchObject({ exact: false, precision: 1, recall: 0.5 })
    expect(setScore(c, ["remind", "kitchen", "food"]).exact).toBe(false)
  })
  it("the lane set names only real lanes, has no repeated line, and covers most lanes", () => {
    const p = POINTS.find((x) => x.id === "bim-lane")!
    const ids = new Set(CHAT_LANES.map((l) => l.id as string))
    expect(p.multi).toBe(true)
    const lines = p.cases.map((c) => c.line)
    expect(new Set(lines).size).toBe(lines.length)
    for (const c of p.cases) for (const a of [c.expected, ...(c.also ?? [])]) expect(ids.has(a), `${a} in "${c.line}"`).toBe(true)
    expect(LANE_CASES_MORE.filter((c) => c.also).length).toBeGreaterThanOrEqual(10)
    expect(new Set(p.cases.map((c) => c.expected)).size).toBeGreaterThanOrEqual(55)
  })
})

describe("nominate (multi-pick)", () => {
  const ballot = (i: number, ranking: string[]) => ({ voter: { id: `v${i}`, family: "f" }, ranking, ms: 1 })
  // 10 voters: 10 name remind, 4 name kitchen, 2 name food, 1 answers nothing on the list.
  const ballots = [
    ...Array.from({ length: 6 }, (_, i) => ballot(i, ["remind"])),
    ...Array.from({ length: 4 }, (_, i) => ballot(10 + i, ["remind", "kitchen"])),
    ballot(20, ["food"]),
    ballot(21, ["food"]),
    ballot(22, []),
  ]
  it("picks every action nominated by at least the share of answering voters", () => {
    const n = nominate(ballots, 0.3)
    expect(n.picked).toEqual(["remind", "kitchen"])
    expect(n.fanOut).toBe(true)
    expect(n.shares.remind).toBeCloseTo(10 / 13)
  })
  it("a higher share leaves one pick and no fan-out", () => {
    const n = nominate(ballots, 0.5)
    expect(n.picked).toEqual(["remind"])
    expect(n.fanOut).toBe(false)
  })
  it("always keeps the top action and caps the fan-out", () => {
    expect(nominate(ballots, 1).picked).toEqual(["remind"])
    expect(nominate(ballots, 0, 2).picked).toEqual(["remind", "kitchen"])
    expect(nominate([], 0.3).picked).toEqual([])
  })
})
