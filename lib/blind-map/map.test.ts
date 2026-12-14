import { describe, expect, it } from "vitest"
import { CLAIM_ATTR, CLAIM_TYPE_ID } from "@/lib/modas/claim-type"
import { claimFields, type ClaimItemLike, type ClaimProposal } from "@/lib/modas/claim"
import type { SourceBeat } from "@/lib/stream/stream"
import { blindCandidates, blindMap, coverageOf, evidenceFamily, evidenceWords, gapNote, leanNote, meTopic, sourceGaps } from "./map"

// Demo fiction only.
const NOW = new Date(2026, 11, 13, 12)

function claim(id: string, p: Partial<ClaimProposal> & Pick<ClaimProposal, "supportedBy">, status?: string): ClaimItemLike {
  const full: ClaimProposal = { text: "Bought linen shirts 3 times in December", me: "material", kind: "pattern", order: "counted", by: "derived", seenLast: "2026-12-12", ...p }
  const f = claimFields(full)
  if (status) f.attributes[CLAIM_ATTR.status] = status
  return { id, title: full.text, type: CLAIM_TYPE_ID, attributes: f.attributes, links: f.links }
}

const beat = (source: string, day: string, state: SourceBeat["state"]): SourceBeat => ({ source: source as SourceBeat["source"], day, rows: state === "off" ? 0 : 5, usual: 5, state })

describe("evidenceFamily", () => {
  it("reads the family from the address", () => {
    expect(evidenceFamily("message:bim:c1")).toBe("chat")
    expect(evidenceFamily("message:tg-9")).toBe("message")
    expect(evidenceFamily("block:b1@2026-12-01")).toBe("block")
    expect(evidenceFamily("activity:a1")).toBe("activity")
    expect(evidenceFamily("week:2026-W50")).toBe("spine")
    expect(evidenceFamily("item:t1")).toBe("item")
    expect(evidenceFamily("t1")).toBe("item")
  })
})

describe("blindMap", () => {
  it("keeps a row for every root Me, so an empty one reads as blind", () => {
    const map = blindMap([], NOW)
    expect(map.rows.map((r) => r.me)).toEqual(["material", "social", "spiritual"])
    expect(map.rows.every((r) => r.all.level === "blind" && r.all.claims === 0 && r.all.strength === 0.5)).toBe(true)
    expect(map.day).toBe("2026-12-13")
  })

  it("counts claims, evidence rows and independent sources per Me and face", () => {
    const items = [
      claim("c1", { supportedBy: ["message:bim:1", "message:bim:2", "block:b1@2026-12-01"] }),
      claim("c2", { text: "Spent on records 4 times this fall", supportedBy: ["message:bim:2", "activity:a1"] }, "held"),
      claim("c3", { text: "Said they want a slower month", kind: "wants", order: "said", by: "told", supportedBy: ["message:bim:3"] }),
      { id: "t1", title: "not a claim", type: "task" },
    ]
    const map = blindMap(items, NOW)
    const lived = coverageOf(map, "material", "lived")
    expect(lived.claims).toBe(2)
    expect(lived.held).toBe(1)
    expect(lived.evidence).toBe(4)
    expect(lived.byFamily).toEqual({ chat: 2, block: 1, activity: 1 })
    expect(lived.sources).toBe(3)
    expect(lived.level).toBe("known")
    expect(lived.strength).toBeGreaterThan(0.5)
    expect(lived.lastSeen).toBe("2026-12-12")
    // Faces are filters (M1b): every claim citing a chat line passes told too.
    expect(coverageOf(map, "material", "told").claims).toBe(3)
    expect(coverageOf(map, "material").claims).toBe(3)
    expect(coverageOf(map, "spiritual").level).toBe("blind")
  })

  it("gives each named social circle its own row and skips rejected and closed claims", () => {
    const items = [
      claim("s1", { me: "social:Ada Lovelace", text: "Texted Ada Lovelace on 12 of 30 days", supportedBy: ["message:tg-1"] }),
      claim("s2", { me: "social", text: "Saw friends 3 weekends in a row", supportedBy: ["block:b9@2026-12-06"] }, "rejected"),
      { ...claim("s3", { me: "social", text: "Called family 2 times a week", supportedBy: ["block:b2@2026-12-05"] }), attributes: { ...claim("s3", { me: "social", text: "x", supportedBy: ["block:b2"] }).attributes, until: "2026-12-01" } },
    ]
    const map = blindMap(items, NOW)
    expect(map.rows.map((r) => r.me)).toEqual(["material", "social", "social:Ada Lovelace", "spiritual"])
    expect(coverageOf(map, "social:Ada Lovelace").claims).toBe(1)
    expect(coverageOf(map, "social").claims).toBe(0)
  })

  it("marks a cell thin when its claims have gone stale", () => {
    const old = claim("o1", { kind: "state", seenLast: "2026-11-01", supportedBy: ["message:bim:1", "block:b1", "activity:a1"] })
    expect(coverageOf(blindMap([old], NOW), "material", "lived").level).toBe("thin")
  })
})

describe("source gaps", () => {
  const beats = [
    beat("chat", "2026-12-10", "on"),
    beat("chat", "2026-12-11", "off"),
    beat("chat", "2026-12-12", "off"),
    beat("chat", "2026-12-13", "quiet"),
    beat("block", "2026-12-10", "off"),
    beat("block", "2026-12-11", "off"),
    beat("block", "2026-12-12", "off"),
    beat("block", "2026-12-13", "off"),
  ]

  it("counts on, quiet and off days, the longest off run and the run up to today", () => {
    const gaps = sourceGaps(beats)
    expect(gaps.map((g) => g.source)).toEqual(["block", "chat"])
    expect(gaps[1]).toEqual({ source: "chat", days: 4, on: 1, quiet: 1, off: 2, longestOff: 2, offNow: 0, lastOn: "2026-12-10" })
    expect(gaps[0]).toMatchObject({ off: 4, longestOff: 4, offNow: 4 })
    expect(gaps[0]!.lastOn).toBeUndefined()
  })

  it("says so in an answer only when a source was off for much of the window", () => {
    const gaps = sourceGaps(beats)
    expect(gapNote(gaps, "chat")).toBe("BIM chat was off on 2 of the last 4 days; nothing from those days is here.")
    expect(gapNote(gaps, "block")).toBe("Time blocks has nothing in the last 4 days.")
    expect(gapNote(sourceGaps([beat("chat", "2026-12-13", "on")]), "chat")).toBeNull()
  })
})

describe("leanNote", () => {
  it("names what little it stands on, says nothing for a known area", () => {
    const thin = blindMap([claim("c1", { supportedBy: ["message:bim:1", "message:bim:2"] })], NOW)
    expect(leanNote(thin, "material")).toBe("I know little about your money and things; this is from two chat lines.")
    expect(leanNote(thin, "spiritual")).toBe("I know nothing yet about your values and aims.")
    expect(leanNote(thin, "social:Marilyn Monroe")).toBe("I know nothing yet about you and Marilyn Monroe.")
    const known = blindMap([claim("c1", { supportedBy: ["message:bim:1", "block:b1", "activity:a1"] })], NOW)
    expect(leanNote(known, "material")).toBeNull()
  })

  it("dates a stale area by its newest evidence", () => {
    const map = blindMap([claim("c1", { kind: "state", seenLast: "2026-10-02", supportedBy: ["message:bim:1"] })], NOW)
    expect(leanNote(map, "material")).toBe("I know little about your money and things; this is from one chat line; the newest is from 2026-10-02.")
  })

  it("words evidence most first", () => {
    expect(evidenceWords({ block: 1, chat: 2 })).toBe("two chat lines and one time block")
    expect(evidenceWords({ chat: 12, item: 1, activity: 1 })).toBe("12 chat lines, one edit and one item")
    expect(evidenceWords({})).toBe("nothing")
    expect(meTopic("social")).toBe("your people")
  })
})

describe("blindCandidates", () => {
  it("turns blind and thin cells into questions and sources, blind first", () => {
    const map = blindMap([claim("c1", { order: "said", by: "told", kind: "wants", text: "Want a quieter studio", supportedBy: ["message:bim:1"] })], NOW, {
      beats: [beat("chat", "2026-12-12", "on"), beat("block", "2026-12-12", "off"), beat("block", "2026-12-13", "off"), beat("chat", "2026-12-13", "on")],
    })
    const cands = blindCandidates(map)
    const told = cands.find((c) => c.me === "material" && c.face === "told")!
    expect(told).toMatchObject({ kind: "question", level: "thin", text: "What would you say about your money and things?" })
    // `whole` is dropped (M1b): a blind Me asks through told.
    const spiritTold = cands.find((c) => c.me === "spiritual" && c.face === "told")!
    expect(spiritTold).toMatchObject({ kind: "question", level: "blind", text: "What would you say about your values and aims?" })
    expect(cands.find((c) => c.me === "social" && c.face === "lived")).toMatchObject({ kind: "source", text: "More texts and calls would fill in your people." })
    expect(cands.some((c) => c.face === "unsaid")).toBe(false)
    expect(cands.find((c) => c.source === "block")).toMatchObject({ kind: "source", level: "gap", why: "never on in the window" })
    expect(cands.find((c) => c.source === "chat")).toBeUndefined()
    expect(cands[0]!.weight).toBeGreaterThanOrEqual(cands[cands.length - 1]!.weight)
    // A thin question ranks under a blind one.
    expect(cands.indexOf(told)).toBeGreaterThan(cands.indexOf(spiritTold))
  })
})
