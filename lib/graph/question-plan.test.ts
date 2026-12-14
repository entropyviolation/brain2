import { describe, expect, it } from "vitest"
import { formatPlan, parsePlan, PLAN_WINDOW_MAX } from "./question-plan"

const GIFT = "me=material,spiritual face=* kind=wants,likes threads=inventory,spend,loops:buy window=365d predictor=gift"

describe("parsePlan", () => {
  it("reads a full plan line", () => {
    const { plan, problems } = parsePlan(GIFT)
    expect(problems).toEqual([])
    expect(plan).toEqual({
      me: ["material", "spiritual"],
      face: [],
      kind: ["wants", "likes"],
      threads: ["inventory", "spend", "loops:buy"],
      windowDays: 365,
      predictor: "gift",
    })
  })

  it("formats back to the same line", () => {
    expect(formatPlan(parsePlan(GIFT).plan!)).toBe(GIFT)
  })

  it("keeps about= last and with its spaces", () => {
    const { plan } = parsePlan("me=* predictor=list about=the merch table")
    expect(plan?.about).toBe("the merch table")
    expect(formatPlan(plan!)).toBe("me=* face=* kind=* threads=none window=120d predictor=list about=the merch table")
  })

  it("drops a leading 'plan' or 'plan name:' label", () => {
    expect(parsePlan("plan predictor=list").problems).toEqual([])
    expect(parsePlan("Plan gift-ideas: predictor=gift").plan?.predictor).toBe("gift")
  })

  it("keeps social:<who> with the name as written", () => {
    expect(parsePlan("me=Social:Ada,material predictor=list").plan?.me).toEqual(["social:Ada", "material"])
  })

  it("reads kind=none as no claims and threads=none as nothing", () => {
    const { plan } = parsePlan("kind=none threads=none predictor=list")
    expect(plan?.kind).toEqual(["none"])
    expect(plan?.threads).toEqual([])
  })

  it("defaults the window to 120 days", () => {
    expect(parsePlan("predictor=list").plan?.windowDays).toBe(120)
  })

  it("names every bad token and runs nothing", () => {
    const { plan, problems } = parsePlan(
      `me=work face=felt kind=hopes threads=loops:steal,gossip window=${PLAN_WINDOW_MAX + 1}d predictor=vibes color=blue stray`,
    )
    expect(plan).toBeNull()
    expect(problems.map((p) => p.why)).toEqual([
      "unknown Me",
      "unknown face",
      "unknown claim kind",
      "unknown loop close-by",
      "unknown thread",
      `window is 1 to ${PLAN_WINDOW_MAX} days`,
      "unknown predictor",
      'unknown key "color"',
      "not key=value",
    ])
  })

  it("requires a predictor", () => {
    const { plan, problems } = parsePlan("me=* face=*")
    expect(plan).toBeNull()
    expect(problems).toEqual([{ token: "predictor", why: "a plan names its predictor" }])
  })

  it("never throws on junk", () => {
    expect(() => parsePlan("")).not.toThrow()
    expect(() => parsePlan("=== about=")).not.toThrow()
    expect(parsePlan("window=0 predictor=list").plan).toBeNull()
  })
})
