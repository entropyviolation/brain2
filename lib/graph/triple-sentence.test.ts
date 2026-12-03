import { describe, expect, it } from "vitest"
import { TRIPLE_SENTENCE_CAP, tripleSentences } from "@/lib/graph/triple-sentence"

const labels = {
  "item:ada": "Ada",
  "item:lio": "Lio",
  "item:nap": "Nap",
  "item:note1": "Dear diary",
}

const items = [
  { id: "ada", title: "Ada", type: "person" },
  { id: "lio", title: "Lio", type: "person" },
  { id: "nap", title: "Nap", type: "log", lists: ["sleep"] },
  { id: "note1", title: "Dear diary", type: "note" },
]

describe("triple sentences", () => {
  it("says a mother-of link as one sentence", () => {
    const lines = tripleSentences(
      [{ s: "item:ada", p: "mother-of", o: "item:lio", order: "recorded", at: "2026-10-27" }],
      { labels },
    )
    expect(lines).toEqual(["Ada · mother-of · Lio · recorded · 2026-10-27"])
    expect(lines[0]).not.toMatch(/\byou will\b|\byou should\b/i)
  })

  it("says a derived family-of is derived", () => {
    expect(
      tripleSentences([{ s: "item:ada", p: "family-of", o: "item:lio", order: "derived" }], { labels }),
    ).toEqual(["Ada · family-of · Lio · derived"])
  })

  it("says nothing for an empty slice", () => {
    expect(tripleSentences([])).toEqual([])
  })

  it("leaves out a private item and a person's note", () => {
    const lines = tripleSentences(
      [
        { s: "item:ada", p: "mother-of", o: "item:lio", order: "recorded" },
        { s: "item:ada", p: "about", o: "item:nap", order: "recorded" },
        { s: "item:note1", p: "mentions", o: "item:ada", order: "observed" },
      ],
      { labels, items },
    )
    expect(lines).toEqual(["Ada · mother-of · Lio · recorded"])
  })

  it("caps at 12", () => {
    const triples = Array.from({ length: 20 }, (_, i) => ({
      s: "item:ada",
      p: "mother-of",
      o: `item:lio${i}`,
      order: "recorded" as const,
    }))
    expect(tripleSentences(triples, { labels })).toHaveLength(TRIPLE_SENTENCE_CAP)
  })
})
