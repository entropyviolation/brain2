import { describe, expect, it } from "vitest"
import type { Task } from "@/lib/types"
import { sanitizeViewFeatures, withViewFeature } from "./catalog"
import { sanitizeListDefaultView } from "@/lib/default-view-prefs"
import {
  combineHits,
  distinctTerms,
  rankRows,
  scoreTermsByMeaning,
  strengthsByWords,
  strengthsFromCosines,
  termsOf,
  wordStrength,
} from "./semantic-search"

const book = (id: string, subjects?: string[] | string): Task =>
  ({ id, title: id, description: id, lists: ["own"], stage: "list", completed: false, createdAt: new Date(2026, 0, 1), attributes: subjects ? { subj: subjects } : {} }) as Task

describe("terms", () => {
  it("splits multi-text and text values, keeps order, drops repeats", () => {
    expect(termsOf(["Mathematics", "mathematics", " Geometry "])).toEqual(["Mathematics", "Geometry"])
    expect(termsOf("Philosophy; Ethics | Logic")).toEqual(["Philosophy", "Ethics", "Logic"])
    expect(termsOf("1,000 years")).toEqual(["1,000 years"])
    expect(termsOf(undefined)).toEqual([])
  })
  it("collects distinct terms across rows", () => {
    expect(distinctTerms([book("a", ["X", "Y"]), book("b", ["y", "Z"])], "subj")).toEqual(["X", "Y", "Z"])
  })
})

describe("strength", () => {
  it("matches by word roots with the model off", () => {
    expect(wordStrength("math", "Mathematics")).toBe(1)
    expect(wordStrength("psychology of the self", "The self")).toBe(0.5)
    expect(wordStrength("cooking", "Mathematics")).toBe(0)
  })
  it("calibrates cosines against the query's own spread", () => {
    const background = Array.from({ length: 40 }, () => 0.45)
    const s = strengthsFromCosines([0.9, 0.62, 0.5, ...background])
    expect(s[0]).toBe(1)
    expect(s[1]).toBeGreaterThan(0)
    expect(s[1]).toBeLessThan(s[0]!)
    expect(s[2]).toBe(0)
  })
  it("adds hits as a noisy-or: two middling hits beat one", () => {
    expect(combineHits([0.5, 0.5])).toBeCloseTo(0.75)
    expect(combineHits([0.5, 0.5])).toBeGreaterThan(combineHits([0.6]))
    expect(combineHits([])).toBe(0)
  })
})

describe("ranking", () => {
  it("puts more and stronger hits first and keeps the rest in order at the bottom", () => {
    const rows = [book("none", ["Cooking"]), book("one", ["Mathematics"]), book("blank"), book("two", ["Mathematics", "Math tables"])]
    const ranked = rankRows(rows, "subj", strengthsByWords("math", distinctTerms(rows, "subj")))
    expect(ranked.map((r) => r.task.id)).toEqual(["two", "one", "none", "blank"])
    expect(ranked[0]!.hits).toBe(2)
    expect(ranked[0]!.terms.every((t) => t.strength > 0)).toBe(true)
  })
  it("uses the model when it answers and words when it does not", async () => {
    const terms = ["Mathematics", "Cooking", ...Array.from({ length: 20 }, (_, i) => `Other ${i}`)]
    const byMeaning = await scoreTermsByMeaning("numbers", terms, { scorer: async (_q, texts) => texts.map((t) => (t === "Mathematics" ? 0.8 : 0.4)) })
    expect(byMeaning.mode).toBe("meaning")
    expect(byMeaning.strengths.get("mathematics")).toBeGreaterThan(0)
    expect(byMeaning.strengths.get("cooking")).toBe(0)
    const off = await scoreTermsByMeaning("math", terms, { scorer: async () => null })
    expect(off.mode).toBe("words")
    expect(off.strengths.get("mathematics")).toBe(1)
  })
})

describe("catalog", () => {
  it("keeps well-formed features on the Default view and drops the rest", () => {
    const features = sanitizeViewFeatures([
      { id: "s", kind: "semantic-search", label: "Subject", attributeId: "subj" },
      { id: "s", kind: "semantic-search", label: "Again", attributeId: "subj" },
      { id: "x", kind: "nope", label: "Bad", attributeId: "subj" },
    ])
    expect(features).toHaveLength(1)
    expect(sanitizeListDefaultView({ features })).toEqual({ features })
    expect(withViewFeature(features!, { id: "s2", kind: "semantic-search", label: "subject", attributeId: "other" })).toHaveLength(1)
  })
})
