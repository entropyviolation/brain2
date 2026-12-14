import { describe, it, expect } from "vitest"
import {
  computeBeliefStrength,
  computeBeliefStrengthDetailed,
  explainBeliefStrength,
  getSourceTrust,
  type SourceLike,
  type BeliefLike,
} from "@/lib/belief-strength"
import { SOURCE_ATTR } from "@/lib/second-brain-types"
import type { ItemLink, LinkStance } from "@/lib/types"

function source(id: string, trust?: number): SourceLike {
  return { id, attributes: trust === undefined ? {} : { [SOURCE_ATTR.trust]: trust } }
}

let linkSeq = 0
function link(relation: string, targetId: string, stance?: LinkStance): ItemLink {
  return { id: `l${linkSeq++}`, relation, targetId, stance }
}

function belief(links: ItemLink[]): BeliefLike {
  return { id: "b1", links }
}

describe("getSourceTrust", () => {
  it("defaults to 0.5 when unset/blank/invalid", () => {
    expect(getSourceTrust(source("s"))).toBe(0.5)
    expect(getSourceTrust(undefined)).toBe(0.5)
    expect(getSourceTrust({ id: "s", attributes: { [SOURCE_ATTR.trust]: "" } })).toBe(0.5)
    expect(getSourceTrust({ id: "s", attributes: { [SOURCE_ATTR.trust]: "nope" as never } })).toBe(0.5)
  })

  it("clamps to [0,1] and coerces numeric strings", () => {
    expect(getSourceTrust(source("s", 0.8))).toBe(0.8)
    expect(getSourceTrust(source("s", 2))).toBe(1)
    expect(getSourceTrust(source("s", -1))).toBe(0)
    expect(getSourceTrust({ id: "s", attributes: { [SOURCE_ATTR.trust]: "0.3" as never } })).toBeCloseTo(0.3)
  })
})

describe("computeBeliefStrength", () => {
  it("empty: no links → neutral 0.5", () => {
    expect(computeBeliefStrength(belief([]), [])).toBe(0.5)
    expect(computeBeliefStrength({ id: "b" }, [])).toBe(0.5)
  })

  it("supporting-only → above 0.5", () => {
    const links = [link("supported-by", "s1", "strong-support")]
    const s = computeBeliefStrength(belief(links), [source("s1", 1)])
    expect(s).toBeGreaterThan(0.5)
    expect(s).toBeCloseTo(0.75) // direction 1, confidence 1/(1+1)=0.5
  })

  it("refuting-only → below 0.5 (mirror of supporting)", () => {
    const links = [link("refuted-by", "s1", "strong-refute")]
    const s = computeBeliefStrength(belief(links), [source("s1", 1)])
    expect(s).toBeLessThan(0.5)
    expect(s).toBeCloseTo(0.25)
  })

  it("mixed equal support/refute → balanced 0.5", () => {
    const links = [
      link("supported-by", "s1", "strong-support"),
      link("refuted-by", "s2", "strong-refute"),
    ]
    const s = computeBeliefStrength(belief(links), [source("s1", 1), source("s2", 1)])
    expect(s).toBeCloseTo(0.5)
  })

  it("trust-weighting: high-trust support beats low-trust refute", () => {
    const links = [
      link("supported-by", "s1", "strong-support"),
      link("refuted-by", "s2", "strong-refute"),
    ]
    const s = computeBeliefStrength(belief(links), [source("s1", 0.9), source("s2", 0.1)])
    // net=0.8, mass=1.0, direction=0.8, confidence=0.5 → 0.5 + 0.5*0.8*0.5 = 0.7
    expect(s).toBeCloseTo(0.7)
  })

  it("more supporting sources push strength higher (count matters)", () => {
    const one = computeBeliefStrength(
      belief([link("supported-by", "s1", "strong-support")]),
      [source("s1", 1)],
    )
    const many = computeBeliefStrength(
      belief([
        link("supported-by", "s1", "strong-support"),
        link("supported-by", "s2", "strong-support"),
        link("supported-by", "s3", "strong-support"),
      ]),
      [source("s1", 1), source("s2", 1), source("s3", 1)],
    )
    expect(many).toBeGreaterThan(one)
  })

  it("weak stance moves strength less than strong stance", () => {
    const weak = computeBeliefStrength(
      belief([link("supported-by", "s1", "weak-support")]),
      [source("s1", 1)],
    )
    const strong = computeBeliefStrength(
      belief([link("supported-by", "s1", "strong-support")]),
      [source("s1", 1)],
    )
    expect(weak).toBeGreaterThan(0.5)
    expect(weak).toBeLessThan(strong)
  })

  it("ignores links to unknown sources and non-evidence relations", () => {
    const links = [
      link("supported-by", "unknown", "strong-support"),
      link("related", "s1", "strong-support"),
      link("blocks", "s1"),
    ]
    expect(computeBeliefStrength(belief(links), [source("s1", 1)])).toBe(0.5)
  })

  it("falls back to relation-implied stance when none set", () => {
    const supported = computeBeliefStrength(
      belief([link("supported-by", "s1")]),
      [source("s1", 1)],
    )
    const refuted = computeBeliefStrength(
      belief([link("refuted-by", "s1")]),
      [source("s1", 1)],
    )
    expect(supported).toBeCloseTo(0.75)
    expect(refuted).toBeCloseTo(0.25)
  })

  it("stance:none contributes no evidence mass", () => {
    const r = computeBeliefStrengthDetailed(
      belief([link("supported-by", "s1", "none")]),
      [source("s1", 1)],
    )
    expect(r.mass).toBe(0)
    expect(r.strength).toBe(0.5)
  })

  it("zero-trust sources contribute nothing", () => {
    const s = computeBeliefStrength(
      belief([link("supported-by", "s1", "strong-support")]),
      [source("s1", 0)],
    )
    expect(s).toBe(0.5)
  })

  it("respects an explicit links argument over belief.links", () => {
    const b = belief([link("refuted-by", "s1", "strong-refute")])
    const override = [link("supported-by", "s1", "strong-support")]
    expect(computeBeliefStrength(b, [source("s1", 1)], override)).toBeCloseTo(0.75)
  })

  it("evidenceHalfMass tunes how fast confidence grows", () => {
    const links = [link("supported-by", "s1", "strong-support")]
    const sources = [source("s1", 1)]
    const sharp = computeBeliefStrength(belief(links), sources, links, { evidenceHalfMass: 0.1 })
    const flat = computeBeliefStrength(belief(links), sources, links, { evidenceHalfMass: 10 })
    expect(sharp).toBeGreaterThan(flat)
  })

  it("detailed result reports net/mass/contributingLinks", () => {
    const links = [
      link("supported-by", "s1", "strong-support"),
      link("refuted-by", "s2", "weak-refute"),
    ]
    const r = computeBeliefStrengthDetailed(belief(links), [source("s1", 1), source("s2", 1)])
    expect(r.contributingLinks).toBe(2)
    expect(r.net).toBeCloseTo(0.5) // +1*1 + (-0.5*1)
    expect(r.mass).toBeCloseTo(1.5) // 1 + 0.5
    expect(r.strength).toBeGreaterThan(0.5)
  })

  it("always returns a value within [0,1]", () => {
    const links = Array.from({ length: 50 }, (_, i) => link("supported-by", `s${i}`, "strong-support"))
    const sources = Array.from({ length: 50 }, (_, i) => source(`s${i}`, 1))
    const s = computeBeliefStrength(belief(links), sources)
    expect(s).toBeGreaterThan(0.9)
    expect(s).toBeLessThanOrEqual(1)
  })

  it("counts an observation address at trust 1 and still ignores an unknown item", () => {
    const onlyBlock = computeBeliefStrengthDetailed(belief([link("supported-by", "block:b1@2026-10-27", "strong-support")]), [])
    expect(onlyBlock.contributingLinks).toBe(1)
    expect(onlyBlock.strength).toBeGreaterThan(0.5)
    const unknown = computeBeliefStrengthDetailed(belief([link("supported-by", "missing-source", "strong-support")]), [])
    expect(unknown.contributingLinks).toBe(0)
    expect(unknown.strength).toBe(0.5)
  })
})

describe("explainBeliefStrength (M0, the math sheet)", () => {
  const STANCES: (LinkStance | undefined)[] = [undefined, "strong-support", "weak-support", "none", "weak-refute", "strong-refute"]
  const RELATIONS = ["supported-by", "refuted-by", "supports", "refutes", "related-to"]
  const TARGETS = ["s1", "s2", "s3", "ghost", "message:2026-12-01:3", "block:2026-12-02:x"]

  // A tiny seeded generator, so a failure names its seed.
  function rng(seed: number) {
    let x = seed >>> 0 || 1
    return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32)
  }

  it("returns the same strength as computeBeliefStrength over generated inputs", () => {
    for (let seed = 1; seed <= 300; seed += 1) {
      const r = rng(seed)
      const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)]!
      const links = Array.from({ length: Math.floor(r() * 7) }, () => link(pick(RELATIONS), pick(TARGETS), pick(STANCES)))
      const sources = [source("s1", r()), source("s2"), source("s3", r() * 2 - 0.5)]
      const options = r() < 0.5 ? {} : { evidenceHalfMass: 0.1 + r() * 3, observationTrust: r() }
      const explained = explainBeliefStrength(belief(links), sources, links, options)
      expect(explained.strength, `seed ${seed}`).toBe(computeBeliefStrength(belief(links), sources, links, options))
      const d = computeBeliefStrengthDetailed(belief(links), sources, links, options)
      expect(explained.net).toBe(d.net)
      expect(explained.mass).toBe(d.mass)
      expect(explained.terms).toHaveLength(links.length)
      expect(explained.terms.filter((t) => !t.skipped)).toHaveLength(d.contributingLinks)
    }
  })

  it("names each term's trust source and each skip", () => {
    const links = [
      link("supported-by", "s1"),
      link("supported-by", "s2", "weak-support"),
      link("refuted-by", "message:2026-12-01:3"),
      link("supported-by", "ghost"),
      link("related-to", "s1"),
    ]
    const e = explainBeliefStrength(belief(links), [source("s1", 0.8), source("s2")], links)
    expect(e.terms.map((t) => t.trustFrom)).toEqual(["source", "default", "observation", null, null])
    expect(e.terms.map((t) => t.skipReason)).toEqual([undefined, undefined, undefined, "unknown-source", "not-evidence"])
    expect(e.terms[1]).toMatchObject({ stance: "weak-support", sign: 0.5, trust: 0.5, signed: 0.25, mass: 0.25 })
    expect(e.terms[2]).toMatchObject({ stance: "strong-refute", sign: -1, trust: 1, signed: -1 })
    expect(e.K).toBe(1)
    expect(e.direction).toBeCloseTo(e.net / e.mass)
    expect(e.confidence).toBeCloseTo(e.mass / (e.mass + 1))
  })

  it("observation trust and what-if trust shift the number; defaults are unchanged", () => {
    const links = [link("supported-by", "block:2026-12-02:x")]
    expect(computeBeliefStrength(belief(links), [], links)).toBeCloseTo(0.75)
    expect(computeBeliefStrength(belief(links), [], links, { observationTrust: 0.5 })).toBeCloseTo(0.5 + 0.5 * (0.5 / 1.5))
    const e = explainBeliefStrength(belief(links), [], links, { trustOverrides: { "block:2026-12-02:x": 0 } })
    expect(e.terms[0]!.trustFrom).toBe("what-if")
    expect(e.strength).toBe(0.5)
  })
})
