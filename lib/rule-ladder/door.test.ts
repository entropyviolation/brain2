import { describe, expect, it } from "vitest"
import { RUNG_NAMES, type Case, type RuleCard } from "./card"
import { door, formatMoves, judgeSurvived, STABLE_DAYS, type LadderState } from "./door"

const shadow = (id: string): Case => ({ source: "shadow", id })

const card = (over: Partial<RuleCard> = {}): RuleCard => ({
  id: "lane:notes",
  kind: "lane",
  name: "notes",
  rung: 3,
  state: "on",
  evidence: [],
  counterexamples: [],
  proposedBy: "code",
  why: "",
  ...over,
})

const night = (n: number) => new Date(Date.UTC(2026, 11, 16 + n))
const EMPTY: LadderState = { cards: {} }

/** Runs the door over several nights, carrying the state. */
function nights(...each: RuleCard[][]) {
  let state = EMPTY
  return each.map((cards, i) => {
    const r = door(state, cards, night(i))
    state = r.state
    return r
  })
}

describe("door", () => {
  it("adds new cards silently when they are clean", () => {
    const r = door(EMPTY, [card()], night(0))
    expect(r.moves).toEqual([])
    expect(r.added).toBe(1)
    expect(r.state.cards["lane:notes"]).toMatchObject({ rung: 3, storeRung: 3, cleanSince: night(0).toISOString() })
  })

  it("drops a rule one rung for each night with a new counterexample, not again for a known one", () => {
    const [a, b, c] = nights([card({ counterexamples: [shadow("x")] })], [card({ counterexamples: [shadow("x")] })], [card({ counterexamples: [shadow("x"), shadow("y")] })])
    expect(a.moves.map((m) => [m.kind, m.from, m.to])).toEqual([["drop", 3, 2]])
    expect(b.moves).toEqual([])
    expect(c.moves.map((m) => [m.kind, m.from, m.to, m.cases.map((x) => x.id)])).toEqual([["drop", 2, 1, ["y"]]])
  })

  it("climbs back from Trusted, and leaves Survived until a person or a marked model promotes it", () => {
    const r = nights([card({ counterexamples: [shadow("x"), shadow("y")] })], [card({ counterexamples: [shadow("x"), shadow("y"), shadow("z")] })], [card()], [card()])
    expect(r.map((n) => n.moves.map((m) => `${m.kind}:${m.to}`))).toEqual([["drop:2"], ["drop:1"], [], []])
    expect(r[2].waiting).toEqual(["lane:notes"])
    const judged = judgeSurvived(r[3].state, [{ id: "lane:notes", by: "person" }], night(4))
    expect(judged.moves.map((m) => [m.kind, m.to, m.by])).toEqual([["judged", 2, "person"]])
    const model = judgeSurvived(r[3].state, [{ id: "lane:notes", by: "model" }], night(4))
    expect(model.moves[0]?.why).toContain("Marked as a model")
    expect(model.moves[0]?.by).toBe("model")
    const back = door(judged.state, [card()], night(5))
    expect(back.moves.map((m) => `${m.kind}:${m.to}`)).toEqual(["climb:3"])
  })

  it("brings a rule that fell to Guess back to Survived once it is clean, and stops there", () => {
    const r = nights(
      [card({ counterexamples: [shadow("a")] })],
      [card({ counterexamples: [shadow("a"), shadow("b")] })],
      [card({ counterexamples: [shadow("a"), shadow("b"), shadow("c")] })],
      [card()],
    )
    expect(r.map((n) => n.moves.map((m) => m.to))).toEqual([[2], [1], [0], [1]])
    expect(r[3].waiting).toEqual(["lane:notes"])
  })

  it("does not let a model judge a card whose room is still a guess", () => {
    const held = door(EMPTY, [card({ id: "skill:a:s1", kind: "skill", rung: 0, state: "off", evidence: [shadow("e")] })], night(0))
    expect(judgeSurvived(held.state, [{ id: "skill:a:s1", by: "model" }], night(1)).moves).toEqual([])
  })

  it("lists a Trusted or Code card with no case as unproven, and does not move it", () => {
    const r = door(EMPTY, [card()], night(0))
    expect(r.moves).toEqual([])
    expect(r.unproven).toEqual(["lane:notes"])
    expect(formatMoves(r, (n) => RUNG_NAMES[n])).toContain("The door leaves them on the rung their room gave them.")
  })

  it("lifts a guess with a clean replay to Survived, where it waits for a judge", () => {
    const guess = card({ id: "skill:a:s1", kind: "skill", rung: 0, state: "off", evidence: [shadow("e")] })
    const [a, b] = nights([guess], [guess])
    expect(a.moves.map((m) => [m.kind, m.from, m.to])).toEqual([["climb", 0, 1]])
    expect(a.waiting).toEqual(["skill:a:s1"])
    expect(b.moves).toEqual([])
  })

  it("keeps a guess at 0 when nothing replayed it", () => {
    const r = door(EMPTY, [card({ rung: 0, evidence: [{ source: "skill-experience", id: "e" }] })], night(0))
    expect(r.moves).toEqual([])
    expect(r.state.cards["lane:notes"].rung).toBe(0)
  })

  it("follows its store up when a person accepts it", () => {
    const [, b] = nights([card({ rung: 0 })], [card({ rung: 2 })])
    expect(b.moves.map((m) => [m.kind, m.from, m.to])).toEqual([["judged", 0, 2]])
  })

  it("offers a stable Trusted rule as code once, and changes no rung", () => {
    const trusted = card({ rung: 2, evidence: [shadow("e")] })
    let state = door(EMPTY, [trusted], night(0)).state
    expect(door(state, [trusted], night(STABLE_DAYS - 1)).moves).toEqual([])
    const offer = door(state, [trusted], night(STABLE_DAYS))
    expect(offer.moves.map((m) => [m.kind, m.from, m.to])).toEqual([["offer-code", 2, 2]])
    state = offer.state
    expect(door(state, [trusted], night(STABLE_DAYS + 1)).moves).toEqual([])
  })

  it("never offers code without evidence", () => {
    const state = door(EMPTY, [card({ rung: 2 })], night(0)).state
    expect(door(state, [card({ rung: 2 })], night(STABLE_DAYS * 2)).moves).toEqual([])
  })

  it("keeps retired and vanished rules as tombstones, moved once", () => {
    const [, b, c] = nights([card(), card({ id: "lane:old", name: "old" })], [card({ state: "retired" })], [card({ state: "retired" })])
    expect(b.moves.map((m) => [m.id, m.kind])).toEqual([
      ["lane:notes", "retired"],
      ["lane:old", "gone"],
    ])
    expect(b.state.cards["lane:old"].goneAt).toBe(night(1).toISOString())
    expect(c.moves).toEqual([])
    expect(c.state.cards["lane:old"]).toBeDefined()
  })

  it("writes the moves for the person", () => {
    const r = door(EMPTY, [card({ counterexamples: [shadow("a"), shadow("b"), shadow("c"), shadow("d")] })], night(0))
    const md = formatMoves(r, (n) => RUNG_NAMES[n])
    expect(md).toContain("| lane:notes | drop | Code → Trusted | 4 new counterexamples. | a, b, c +1 |")
    expect(formatMoves(door(EMPTY, [], night(0)), (n) => RUNG_NAMES[n])).toContain("No moves.")
  })
})
