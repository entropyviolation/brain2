import { describe, expect, it } from "vitest"
import type { HistoryEntry } from "@/lib/bim-flow/vault-search"
import { readBeats } from "./beats"
import { buildEvidence } from "./evidence"
import { looksLikeReport, parseReport } from "./parse"
import { buildPlan, type PlanDeps } from "./plan"
import { fieldValue } from "./types"

// A told stretch after a late night: a shower, sleep with no bedtime, a wake "around 1", an outing with a friend
// "around 2", a meal that was loved, then rest until the message. Names come from the famous-names list.
const MSG =
  "showered and then fell asleep and then woke up around 1 or something went and got fish around 2 with carl ate it and it was soooo good esp the crawfish then some chilling and scrolling"

// Thursday 3 Dec 2026, 18:38. Sources stop in the early morning: Mac Screen Time 06:54, Chrome 07:11, a log item 07:57.
const now = new Date(2026, 11, 3, 18, 38)
const at = (h: number, m = 0) => new Date(2026, 11, 3, h, m).getTime()
const mac = (pen: string, startMin: number, endMin: number): HistoryEntry => ({ date: "2026-12-03", scope: "screentime", pen, startMin, endMin, text: "", confirmed: false, source: "screentime" })

function deps(over: Partial<PlanDeps> = {}): PlanDeps {
  return {
    inventory: () => null,
    lastTrackedEnd: () => null,
    matchPen: () => null,
    visits: [{ t: at(7, 11), url: "https://www.youtube.com/", host: "www.youtube.com", title: "A video", transition: "link", profile: "Chrome" }],
    existingSleep: () => null,
    evidence: buildEvidence({
      visits: [{ t: at(7, 11), url: "https://www.youtube.com/", host: "www.youtube.com", title: "A video", transition: "link", profile: "Chrome" }],
      entries: [mac("Google Chrome", 5 * 60, 6 * 60 + 54)],
      texts: null,
      files: null,
      feed: [],
      logs: [{ at: new Date(at(7, 57)).toISOString(), text: "a log line" }],
      items: [],
    }),
    ...over,
  }
}

const plan = (over: Partial<PlanDeps> = {}) => buildPlan(MSG, parseReport(MSG), now, deps(over))

describe("a told stretch: shower, sleep, outing, meal, rest", () => {
  it("reads every beat in order, with who, when, what and how it was", () => {
    const beats = readBeats(MSG)
    expect(beats.map((b) => [b.kind, b.label, b.phase])).toEqual([
      ["care", "Shower", "before-sleep"],
      ["outing", "Got fish", "after-wake"],
      ["meal", "Eating", "after-wake"],
      ["rest", "Chilling and scrolling", "after-wake"],
    ])
    expect(beats[1]).toMatchObject({ with: ["Carl"], clock: { minute: 120, ampm: false, approx: true } })
    expect(beats[2]).toMatchObject({ foods: ["fish", "crawfish"], satisfaction: 4, best: "crawfish", with: ["Carl"] })
    expect(looksLikeReport(MSG)).toBe(true)
    expect(parseReport(MSG).wake).toMatchObject({ minute: 60, approx: true, sure: false })
  })

  it("files the whole stretch, not only the sleep", () => {
    const p = plan()
    expect(p.effects.map((e) => e.title)).toEqual([
      "Activity: Shower 08:00–08:20",
      "Sleep: 08:20–13:00 (4.7 h), night of 2026-12-03",
      "Activity: Got fish with Carl 14:00–14:30",
      "Activity: Eating with Carl 14:30–15:00",
      "Intake: Fish, Crawfish at 14:30",
      "Activity: Chilling and scrolling 15:00–18:38",
    ])
    const sleep = p.effects.find((e) => e.kind === "sleep")!
    expect(fieldValue(sleep, "wakeSure")).toBe("estimated")
    expect(sleep.reasoning.join(" ")).toContain("woke up around 13:00")
    expect(sleep.reasoning.join(" ")).toContain("shower came first")
    expect(sleep.reasoning.join(" ")).not.toContain("YouTube")
    // The sources stop at 07:57, so their silence after the wake is said to be missing data, once.
    expect(sleep.evidence.join(" ")).toContain("Nothing from any source reaches past")
    expect(sleep.evidence.join(" ")).not.toMatch(/No sign of you \(Screen Time/)
    expect(p.trace.join(" ")).toContain("Nothing said for 13:00–14:00")
    const intake = p.effects.find((e) => e.kind === "intake")!
    expect(fieldValue(intake, "class")).toBe("food")
    expect(intake.reasoning.join(" ")).toContain("great")
  })

  it("puts the friend on Company when they have a pen", () => {
    const p = plan({ companyPen: (who) => (who === "Carl" ? { view: "Company", pen: "Carl" } : null) })
    const company = p.effects.find((e) => e.kind === "entry-add")!
    expect(company.title).toBe("Company: Carl 14:00–15:00")
    expect([fieldValue(company, "view"), fieldValue(company, "pen"), fieldValue(company, "start"), fieldValue(company, "end")]).toEqual(["Company", "Carl", "14:00", "15:00"])
    expect(plan().effects.some((e) => e.kind === "entry-add")).toBe(false)
    expect(plan().effects.find((e) => e.title.startsWith("Activity: Got fish"))!.reasoning.join(" ")).toContain("No Company pen called Carl")
  })

  it("leaves the night message's own blocks alone", () => {
    const night = "I was pretty much just scrolling and watching youtube since i woke up at 1:30 am after falling asleep at around 8 or something yesterday"
    const p = buildPlan(night, parseReport(night), new Date(2026, 10, 7, 13, 36), deps({ evidence: null }))
    expect(p.effects.filter((e) => e.kind === "timeblock")).toHaveLength(1)
  })
})

describe("the told day held against the plan", () => {
  it("says what was followed through, what is not done, and what was done instead", async () => {
    const { compareDay } = await import("./compare")
    const iso = (h: number, m = 0) => new Date(2026, 11, 3, h, m).toISOString()
    const c = compareDay(
      [
        { what: "get food with carl", hedge: "will", verdict: "done", plannedAt: iso(7, 30), doneWhat: "Got fish", doneAt: iso(14) },
        { what: "pay rent", hedge: "must", verdict: "open", plannedAt: iso(7, 30) },
        { what: "maybe call ada", hedge: "maybe", verdict: "open", plannedAt: iso(7, 30) },
      ],
      [{ title: "Laundry" }],
      [
        { what: "Shower", at: iso(8), end: iso(8, 20), linked: false },
        { what: "Got fish", at: iso(14), end: iso(14, 30), linked: true },
        { what: "Chilling and scrolling", at: iso(15), end: iso(18, 38), linked: false },
      ],
    )
    expect(c.followed).toEqual(['get food with carl (14:00, as "Got fish")'])
    expect(c.notYet).toEqual(["pay rent (you said you need to)", "maybe call ada (a maybe)", "Laundry"])
    expect(c.instead).toEqual(["Shower 08:00–08:20", "Chilling and scrolling 15:00–18:38"])
    expect(compareDay([], [], []).lines[0]).toContain("No plan or intention for today")
  })
})
