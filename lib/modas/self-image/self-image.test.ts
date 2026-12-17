import { describe, expect, it } from "vitest"
import { getItemType, collectTypeAttributes } from "@/lib/item-types"
import { BELIEF_TYPE_ID } from "@/lib/second-brain-types"
import { CLAIM_ATTR, CLAIM_TYPE_ID, withSelfImageTypes } from "@/lib/modas/claim-type"
import {
  checkClaim,
  claimFields,
  claimFreshness,
  claimStrength,
  explainClaimStrength,
  FADE_HALF_LIFE_DAYS,
  halfLifeFor,
  identityTrait,
  isCoreClaim,
  meCircle,
  readClaim,
  selfImageBoard,
  type ClaimItemLike,
  type ClaimProposal,
} from "@/lib/modas/claim"
import { accommodate, placement } from "@/lib/modas/self-image/place"
import type { Episode } from "@/lib/episodes/types"

const linen: ClaimProposal = {
  text: "Chose linen over wool 7 of 9 times, Sep–Dec 2026",
  me: "material",
  kind: "likes",
  order: "counted",
  by: "derived",
  supportedBy: ["activity:a1", "message:bim:c1"],
  seenFirst: "2026-09-02",
  seenLast: "2026-12-10",
}

function item(id: string, p: ClaimProposal, status?: string): ClaimItemLike {
  const f = claimFields(p)
  if (status) f.attributes[CLAIM_ATTR.status] = status
  return { id, title: p.text, type: CLAIM_TYPE_ID, attributes: f.attributes, links: f.links }
}

describe("claim type", () => {
  it("is a child of belief and inherits its statement and strength", () => {
    const types = withSelfImageTypes([])
    expect(getItemType(types, CLAIM_TYPE_ID).parentTypeId).toBe(BELIEF_TYPE_ID)
    const ids = collectTypeAttributes(CLAIM_TYPE_ID, types).map((a) => a.id)
    expect(ids).toEqual(expect.arrayContaining(["statement", "strength", "me", "face", "claimKind", "claimOrder", "index", "by", "seenFirst", "seenLast"]))
  })

  it("seeds once", () => {
    const once = withSelfImageTypes([])
    expect(withSelfImageTypes(once)).toBe(once)
  })
})

describe("wording", () => {
  it("finds the is of identity", () => {
    expect(identityTrait("You are a night owl")).toBe("night")
    expect(identityTrait("I'm so lazy about email")).toBe("lazy")
    expect(identityTrait("I am not a morning person")).toBe("morning")
  })

  it("lets situations through", () => {
    expect(identityTrait("Said I'm going home on the 20th")).toBeNull()
    expect(identityTrait("You are at the studio most Tuesdays")).toBeNull()
    expect(identityTrait("Chose linen over wool 7 of 9 times")).toBeNull()
  })
})

describe("checkClaim", () => {
  it("passes a counted, dated, evidenced claim", () => {
    expect(checkClaim(linen)).toEqual([])
  })

  it("refuses a claim with no reason (law 2)", () => {
    expect(checkClaim({ ...linen, supportedBy: [] })).toContain("no-evidence")
  })

  it("refuses a trait label unless it is your own quote", () => {
    expect(checkClaim({ ...linen, text: "You are a linen person, 7 times" })).toContain("identity")
    expect(checkClaim({ ...linen, text: "I'm a linen person", order: "said", by: "told" })).toEqual([])
  })

  it("keeps sources honest about where a claim came from (M1b: no face to propose)", () => {
    expect(checkClaim({ ...linen, sources: ["charge"], order: "inferred", standsOn: ["c1"] })).toContain("charged-needs-count")
    expect(checkClaim({ ...linen, sources: ["charge"] })).toEqual([])
    expect(checkClaim({ ...linen, sources: ["nope" as never] })).toContain("bad-field")
    expect(checkClaim({ ...linen, order: "inferred" })).toContain("inferred-needs-claims")
    expect(checkClaim({ ...linen, text: "Chose linen over wool most times" })).toContain("counted-needs-count")
  })

  it("reads social Me's per person", () => {
    expect(checkClaim({ ...linen, me: "social:Ada Lovelace" })).toEqual([])
    expect(checkClaim({ ...linen, me: "material:shoes" })).toContain("bad-me")
    expect(meCircle("social:Ada Lovelace")).toBe("Ada Lovelace")
  })
})

describe("strength and fade", () => {
  const claim = readClaim(item("c1", linen))!

  it("comes from the evidence, never from the proposal", () => {
    const s = claimStrength(claim, new Date(2026, 11, 10))
    expect(s).toBeGreaterThan(0.6)
  })

  it("drifts back to 0.5 when unfed, fast for states, slow for dispositions", () => {
    const later = new Date(2027, 2, 10)
    expect(claimFreshness({ kind: "state", seenLast: "2026-12-10" }, later)).toBeLessThan(0.001)
    expect(claimFreshness({ kind: "disposition", seenLast: "2026-12-10" }, later)).toBeGreaterThan(0.9)
    expect(Math.abs(claimStrength({ ...claim, kind: "state" }, later) - 0.5)).toBeLessThan(0.001)
  })

  it("an override half-life fades as 0.5^(days/half); no override keeps the defaults", () => {
    const now = new Date(2026, 11, 20)
    const c = { kind: "pattern" as const, seenLast: "2026-12-10" }
    expect(claimFreshness(c, now, { pattern: 5 })).toBeCloseTo(Math.pow(0.5, 10 / 5))
    expect(claimFreshness(c, now)).toBeCloseTo(Math.pow(0.5, 10 / 90))
    expect(claimFreshness(c, now, {})).toBe(claimFreshness(c, now))
    expect(halfLifeFor("pattern", { pattern: 0 })).toBe(FADE_HALF_LIFE_DAYS.pattern)
    expect(halfLifeFor("pattern", { pattern: -3 })).toBe(90)
    expect(FADE_HALF_LIFE_DAYS).toMatchObject({ state: 1, plan: 14, pattern: 90, values: 365, disposition: 730 })
  })

  it("explainClaimStrength shows every term and equals claimStrength", () => {
    const now = new Date(2026, 11, 20)
    for (const settings of [{}, { halfLives: { [claim.kind]: 3 } }, { evidenceHalfMass: 2.5, observationTrust: 0.4 }]) {
      const e = explainClaimStrength(claim, now, [], settings)
      expect(e.finalStrength).toBe(claimStrength(claim, now, [], settings))
      expect(e.finalStrength).toBeCloseTo(0.5 + (e.rawStrength - 0.5) * Math.pow(0.5, e.daysSinceSeen! / e.halfLifeDays))
      expect(e.evidence.terms).toHaveLength(claim.evidence.length)
    }
    expect(explainClaimStrength(claim, now, [], { halfLives: { [claim.kind]: 3 } }).halfLifeFrom).toBe("override")
    expect(explainClaimStrength({ ...claim, seenLast: undefined }, now).daysSinceSeen).toBeNull()
  })

  it("calls a strong, leaned-on, long-seen claim core", () => {
    expect(isCoreClaim(claim, 0.85, 3)).toBe(true)
    expect(isCoreClaim(claim, 0.85, 1)).toBe(false)
    expect(isCoreClaim({ seenFirst: "2026-12-01", seenLast: "2026-12-10" }, 0.9, 5)).toBe(false)
  })
})

describe("placement", () => {
  it("writes a new claim as proposed; a told claim as held", () => {
    const a = placement([], linen)
    expect(a.kind).toBe("new")
    if (a.kind === "new") expect(a.fields.attributes[CLAIM_ATTR.status]).toBe("proposed")
    const told = placement([], { ...linen, text: "I want a film camera", order: "said", by: "told", kind: "wants" })
    if (told.kind === "new") expect(told.fields.attributes[CLAIM_ATTR.status]).toBe("held")
  })

  it("feeds the same claim instead of writing a second one", () => {
    const a = placement([item("c1", linen)], { ...linen, text: "chose LINEN over wool 7 of 9 times sep dec 2026", supportedBy: ["block:b1@2026-12-11"], seenLast: "2026-12-11" })
    expect(a.kind).toBe("feed")
    if (a.kind === "feed") {
      expect(a.patch.links.map((l) => l.targetId)).toContain("block:b1@2026-12-11")
      expect(a.patch.attributes[CLAIM_ATTR.seenLast]).toBe("2026-12-11")
    }
    expect(placement([item("c1", linen)], linen).kind).toBe("same")
  })

  it("keeps a rejected claim as a tombstone", () => {
    expect(placement([item("c1", linen, "rejected")], linen)).toEqual({ kind: "tombstone", id: "c1" })
  })

  it("refuses a failing proposal", () => {
    expect(placement([], { ...linen, supportedBy: [] }).kind).toBe("refused")
  })

  it("does not merge across contexts (many small I's)", () => {
    expect(placement([item("c1", linen)], { ...linen, index: "on tour" }).kind).toBe("new")
  })
})

describe("selfImageBoard", () => {
  it("sorts by Me then face, strongest first, and leaves rejected out", () => {
    const now = new Date(2026, 11, 12)
    const board = selfImageBoard(
      [
        item("c1", linen),
        item("c2", { ...linen, text: "Saw Ada Lovelace 11 weeks in a row", me: "social:Ada Lovelace", kind: "relation" }),
        item("c3", { ...linen, text: "I value making things", me: "spiritual", order: "said", by: "told", kind: "values" }),
        item("c4", { ...linen, text: "Bought 3 wool scarves" }, "rejected"),
      ],
      now,
    )
    expect(board.map((r) => r.me)).toEqual(["material", "social:Ada Lovelace", "spiritual"])
    expect(board[0]!.faces.lived.map((c) => c.id)).toEqual(["c1"])
    expect(board[2]!.faces.told[0]!.status).toBe("held")
  })
})

describe("accommodate", () => {
  const trip: Episode = {
    id: "ep:2026-10-01",
    from: "2026-10-01",
    to: "2026-10-05",
    days: 5,
    darkDays: 0,
    score: 2,
    peak: 3,
    marks: [],
    suggestedKind: "trip",
    status: "proposed",
  }

  it("tries an episode scope before a split", () => {
    const days = ["2026-10-01", "2026-10-02", "2026-10-03"]
    const scoped = accommodate({ days }, [trip])
    expect(scoped.kind).toBe("scope")
    if (scoped.kind === "scope") expect(scoped.scope.key).toBe("episode-kind:trip")
    const scattered = accommodate({ days: ["2026-09-01", "2026-09-08", "2026-11-02", "2026-11-20"] }, [trip])
    expect(scattered).toEqual({ kind: "split" })
  })
})
