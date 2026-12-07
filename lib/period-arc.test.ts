/**
 * lib/period-arc.test.ts — week / month / season / year reflection prompts and points
 */
import { describe, expect, it } from "vitest"
import type { FileValue, PeriodArcReflection } from "@/lib/types"
import { ARC_GROUPS, arcPhoto, arcPrompts, cleanArc, filledArcSectionIds, periodWords } from "./period-arc"

const photo = (uri: string) => ({ uri, name: "p.jpg" }) as unknown as FileValue

describe("periodWords", () => {
  it.each([
    ["week", "this past week", "next week", "week"],
    ["month", "this past month", "next month", "month"],
    ["quarter", "this season", "next season", "season"],
    ["year", "this past year", "next year", "year"],
  ] as const)("%s", (period, past, next, noun) => {
    expect(periodWords(period)).toEqual({ past, next, noun })
  })

  it("day has no arc words", () => {
    expect(periodWords("day" as never)).toBeNull()
    expect(periodWords("bogus" as never)).toBeNull()
  })
})

describe("arcPrompts", () => {
  it("day has no prompts", () => {
    expect(arcPrompts("day" as never)).toEqual([])
  })

  it("sixteen prompts with unique ids and section ids that match", () => {
    const prompts = arcPrompts("week")
    expect(prompts).toHaveLength(16)
    expect(new Set(prompts.map((p) => p.id)).size).toBe(16)
    for (const p of prompts) expect(p.sectionId).toBe(`arc:${String(p.id)}`)
  })

  it("every group is a known group, in order", () => {
    const groups = [...new Set(arcPrompts("month").map((p) => p.group))]
    expect(groups).toEqual([...ARC_GROUPS])
  })

  it("questions carry the period words", () => {
    const year = arcPrompts("year")
    expect(year.find((p) => p.id === "wins")!.question).toContain("this past year")
    expect(year.find((p) => p.id === "social")!.question).toContain("next year")
    expect(arcPrompts("quarter").find((p) => p.id === "idealNext")!.question).toBe("What an ideal next season would look like")
  })

  it("inspiration takes photos and fear has a reframe beat", () => {
    const prompts = arcPrompts("week")
    expect(prompts.find((p) => p.id === "inspired")!.photos).toBe(true)
    expect(prompts.find((p) => p.id === "fear")!.reframe).toEqual({ id: "fearReframe", question: "How can I reframe that?" })
    expect(prompts.filter((p) => p.photos)).toHaveLength(1)
  })
})

describe("filledArcSectionIds", () => {
  it("nothing for undefined or blank answers", () => {
    expect(filledArcSectionIds(undefined)).toEqual([])
    expect(filledArcSectionIds({ wins: "   ", lessons: "" })).toEqual([])
  })

  it("text answers count once each", () => {
    expect(filledArcSectionIds({ wins: "shipped", joy: "beach", idealNext: "rest" })).toEqual(["arc:wins", "arc:joy", "arc:idealNext"])
  })

  it("inspiration counts with text or a photo", () => {
    expect(filledArcSectionIds({ inspired: "a talk" })).toEqual(["arc:inspired"])
    expect(filledArcSectionIds({ inspiredPhotos: [photo("file://a.jpg")] })).toEqual(["arc:inspired"])
  })

  it("fear is one section, from either beat", () => {
    expect(filledArcSectionIds({ fear: "heights" })).toEqual(["arc:fear"])
    expect(filledArcSectionIds({ fearReframe: "a view" })).toEqual(["arc:fear"])
    expect(filledArcSectionIds({ fear: "heights", fearReframe: "a view" })).toEqual(["arc:fear"])
  })

  it("non-string values are ignored", () => {
    expect(filledArcSectionIds({ wins: 42 as never })).toEqual([])
  })

  it("every prompt section can be filled", () => {
    const all: PeriodArcReflection = {}
    for (const p of arcPrompts("week")) (all as Record<string, string>)[p.id] = "x"
    expect(new Set(filledArcSectionIds(all))).toEqual(new Set(arcPrompts("week").map((p) => p.sectionId)))
  })

  it("a photo with no uri does not count", () => {
    expect(filledArcSectionIds({ inspiredPhotos: [photo("")] })).toEqual([])
  })
})

describe("cleanArc", () => {
  it("undefined and all-blank are undefined", () => {
    expect(cleanArc(undefined)).toBeUndefined()
    expect(cleanArc({ wins: "  ", inspiredPhotos: [] })).toBeUndefined()
  })

  it("trims text and drops blanks", () => {
    expect(cleanArc({ wins: "  shipped  ", lessons: " ", fearReframe: "\tcalm\n" })).toEqual({ wins: "shipped", fearReframe: "calm" })
  })

  it("keeps only photos with a uri", () => {
    const keep = photo("file://a.jpg")
    expect(cleanArc({ inspiredPhotos: [photo(""), keep, null as never] })).toEqual({ inspiredPhotos: [keep] })
  })

  it("drops unknown keys", () => {
    expect(cleanArc({ wins: "a", extra: "b" } as never)).toEqual({ wins: "a" })
  })

  it("keeps unicode", () => {
    expect(cleanArc({ joy: " café au lait " })).toEqual({ joy: "café au lait" })
  })
})

describe("arcPhoto", () => {
  it("is true only with a uri", () => {
    expect(arcPhoto(photo("file://a.jpg"))).toBe(true)
    expect(arcPhoto(photo(""))).toBe(false)
    expect(arcPhoto(undefined as never)).toBe(false)
  })
})
