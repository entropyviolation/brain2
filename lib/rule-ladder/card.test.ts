import { describe, expect, it } from "vitest"
import type { LaneDef } from "@/lib/ingest/bim-lanes"
import { CHAT_LANES } from "@/lib/ingest/bim-lanes"
import { judgeLine } from "@/lib/bim-scorecard/shadow"
import type { Rule } from "@/lib/rules/rule-types"
import type { Skill } from "@/lib/skills/types"
import { claimRuleCards, formatLadder, gateCards, ladderSummary, laneCards, listRuleCards, relationRuleCards, replayFromScorecard, replayFromVerdict, RULE_KINDS, skillCards, standingRuleCards } from "./card"

const LANES: LaneDef[] = [
  { id: "notes", cost: "code", does: "Notes." },
  { id: "kitchen", cost: "local-model", does: "Kitchen." },
  { id: "ladder", cost: "local-model", does: "Catch-all." },
]

const row = (id: string, expected: string, chain: string[]) => judgeLine({ id, text: "x", expected, chain })

const skill = (over: Partial<Skill>): Skill => ({
  id: "s1",
  name: "Name lists",
  principle: "Say the list name.",
  whenToApply: "lists",
  kind: "task",
  category: "lists:names",
  status: "proposed",
  source: "distilled",
  from: ["e1", "e2"],
  uses: 0,
  wins: 0,
  ...over,
})

describe("laneCards", () => {
  it("makes one card per real lane, code lanes on rung 3 and model lanes on rung 2", () => {
    const cards = laneCards()
    expect(cards).toHaveLength(CHAT_LANES.length)
    expect(new Set(cards.map((c) => c.id)).size).toBe(cards.length)
    for (const c of cards) expect(c.rung).toBe(CHAT_LANES.find((l) => `lane:${l.id}` === c.id)!.cost === "code" ? 3 : 2)
  })

  it("turns shadow rows into evidence and counterexamples", () => {
    const cards = laneCards(
      [
        row("a", "notes", ["notes", "ladder"]), // right: for notes
        row("b", "kitchen", ["notes", "kitchen", "ladder"]), // shadowed: against notes
        row("c", "kitchen", ["ladder"]), // unclaimed: against kitchen, never against the ladder
        row("d", "ladder", ["kitchen", "ladder"]), // kitchen took a ladder line
      ],
      LANES,
    )
    const by = (id: string) => cards.find((c) => c.id === `lane:${id}`)!
    expect(by("notes").evidence.map((c) => c.id)).toEqual(["a"])
    expect(by("notes").counterexamples.map((c) => [c.id, c.note])).toEqual([["b", "took a line labelled kitchen"]])
    expect(by("kitchen").counterexamples.map((c) => [c.id, c.note])).toEqual([
      ["c", "never takes its own line"],
      ["d", "took a line labelled ladder"],
    ])
    expect(by("ladder").counterexamples).toEqual([])
  })

  it("counts a scorecard row and a chat-lane route the same way, and skips a coarse route", () => {
    const lanes = new Set(LANES.map((l) => l.id))
    const replays = [
      replayFromScorecard({ id: "s1", expectedChatLane: "notes", chatLane: "notes", chatLaneRight: true }),
      replayFromScorecard({ id: "s2", expectedChatLane: "kitchen", chatLane: "ladder", chatLaneRight: false }),
      replayFromVerdict({ id: "v1", was: "notes", shouldBe: "kitchen" }, lanes),
      replayFromVerdict({ id: "v2", was: "todo", shouldBe: "ask" }, lanes),
    ].filter((r) => r != null)
    const cards = laneCards([], LANES, replays)
    const by = (id: string) => cards.find((c) => c.id === `lane:${id}`)!
    expect(by("notes").evidence.map((c) => [c.source, c.id])).toEqual([["scorecard", "s1"]])
    expect(by("notes").counterexamples.map((c) => [c.source, c.id, c.note])).toEqual([["verdict-replay", "v1", "took a line labelled kitchen"]])
    expect(by("kitchen").counterexamples.map((c) => c.note)).toEqual(["never takes its own line"])
    expect(by("ladder").counterexamples).toEqual([])
  })
})

describe("skillCards", () => {
  it("puts proposed on rung 0, active on rung 2, retired as a tombstone", () => {
    const cards = skillCards({
      agentId: "lists-helper",
      skills: [skill({}), skill({ id: "s2", status: "active", source: "hand", uses: 5, wins: 3 }), skill({ id: "s3", status: "retired" })],
    })
    expect(cards.map((c) => [c.id, c.rung, c.state, c.proposedBy])).toEqual([
      ["skill:lists-helper:s1", 0, "off", "bimby:lists-helper"],
      ["skill:lists-helper:s2", 2, "on", "person"],
      ["skill:lists-helper:s3", 0, "retired", "bimby:lists-helper"],
    ])
    expect(cards[0].evidence.map((c) => c.id)).toEqual(["e1", "e2"])
    expect(cards[1].why).toContain("Used 5 times, 3 accepted, 2 not.")
  })
})

describe("standingRuleCards", () => {
  it("keeps a standing rule on rung 2, on or off", () => {
    const rule: Rule = {
      id: "r1",
      name: "Mirror",
      on: false,
      trigger: { kind: "typed-text", overWords: 40 },
      sink: { kind: "doc-append", docId: "d1", title: "Mirrortext" },
      createdAt: "2026-12-01T00:00:00.000Z",
      seen: ["h1"],
    }
    const [card] = standingRuleCards([rule])
    expect(card).toMatchObject({ id: "standing-rule:r1", rung: 2, state: "off", since: rule.createdAt, proposedBy: "person" })
    expect(card.why).toContain("Mirrortext")
  })
})

describe("the other kinds", () => {
  it("gives the gate floor, a list rule, a relation rule and a claim seed a card", () => {
    expect(gateCards()[0]).toMatchObject({ id: "gate:mixed-floor", kind: "gate-threshold", rung: 2, state: "on" })
    expect(listRuleCards([{ id: "m1", listId: "books", listName: "Books", match: "all", conditions: 1 }])[0]).toMatchObject({ id: "list-rule:books:m1", kind: "list-rule", rung: 2, state: "on" })
    expect(relationRuleCards([{ id: "r1", label: "Grandparent", chain: ["parent-of", "parent-of"], head: "grandparent-of", enabled: false, origin: "model:x" }])[0]).toMatchObject({
      id: "relation-rule:r1",
      state: "off",
      proposedBy: "bim",
    })
    expect(claimRuleCards([{ key: "likes", kind: "likes" }])[0]).toMatchObject({ id: "claim-rule:likes", kind: "claim-rule", rung: 3, proposedBy: "code" })
  })
})

describe("ladderSummary", () => {
  it("counts rungs and kinds without tombstones and lists running cards with counterexamples", () => {
    const cards = [
      ...laneCards([row("b", "kitchen", ["notes", "kitchen", "ladder"])], LANES),
      ...skillCards({ agentId: "a", skills: [skill({}), skill({ id: "s3", status: "retired" })] }),
    ]
    const sum = ladderSummary(cards)
    expect(sum.cards).toBe(5)
    expect(sum.retired).toBe(1)
    expect(sum.byRung).toEqual({ 0: 1, 1: 0, 2: 2, 3: 1, 4: 0 })
    expect(sum.byKind).toEqual({ ...Object.fromEntries(RULE_KINDS.map((k) => [k, 0])), lane: 3, skill: 1 })
    expect(sum.contradicted.map((c) => c.id)).toEqual(["lane:notes"])
    const md = formatLadder(sum, ["Shadow: test"])
    expect(md).toContain("| 3 Code | 1 |")
    expect(md).toContain("| lane:notes | 3 Code | 0 | 1 | took a line labelled kitchen |")
  })

  it("says None when nothing running is contradicted", () => {
    expect(formatLadder(ladderSummary(laneCards([], LANES)))).toContain("None.")
  })
})
