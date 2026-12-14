/**
 * A late-night food chat, paraphrased and made up: lines sent after midnight by someone who has not slept.
 * "Yesterday" and "the day before" count from the day they woke; "around the time I woke up" is the logged
 * wake, not a wake now; a request for a graph of food is not food to log; a curry is not a curry sauce.
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { nutrientsFrom } from "@/lib/kitchen-nutrients"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { stillUpFrom } from "@/lib/waking-day"
import { readFiling, claims } from "@/lib/filing-bimby/read"
import { mealWhen, resetFoodApplyForTests } from "./apply"
import { looksLikeFoodLog, wakeAnchor, type EatenMeal } from "./read"
import { forgetFoodSearches, formFits } from "./research"
import { tryFood, whenSaid } from "./run"

/** Sun Dec 13, 12:58 AM. Woke Sat at 11:40 AM, no sleep since. */
const NOW = new Date(2026, 11, 13, 0, 58)
const DAY = stillUpFrom(NOW, undefined, 11 * 60 + 40)

const meal = (over: Partial<EatenMeal> = {}): EatenMeal => ({ title: "Food", dayOffset: 0, minute: null, kind: "meal", homemade: false, batchServings: 1, servingsEaten: 1, parts: [], note: "", ...over })
const reading = (title: string, dayOffset: number, name: string, grams: number, total: number[]) => ({
  eaten: [{ title, dayOffset, minute: null, kind: "meal", homemade: false, batchServings: 1, servingsEaten: 1, note: "", parts: [{ name, search: name, amount: "", grams, total, statedKcal: 0 }] }],
  planned: [],
})

beforeEach(() => {
  resetAllStores()
  resetFoodApplyForTests()
  forgetFoodSearches()
})

describe("the waking day", () => {
  it("is the day before while still up after midnight, and the calendar day once a wake is logged", () => {
    expect(DAY).toMatchObject({ stillUp: true, wakeMin: 700 })
    expect(DAY.base.getDate()).toBe(12)
    // A wake logged at 12:30 AM, before now, means they slept: the calendar day is theirs.
    expect(stillUpFrom(NOW, 30)).toMatchObject({ stillUp: false, wakeMin: 30 })
    expect(stillUpFrom(new Date(2026, 11, 13, 9, 0)).stillUp).toBe(false)
  })

  it("tells the model the clock and which day offsets count from", () => {
    const said = whenSaid(NOW, DAY)
    expect(said).toContain("12:58 AM")
    expect(said).toContain("dayOffset 0 is 2026-12-12")
    expect(said).toContain("-1 is 2026-12-11")
  })
})

describe("where a late-night meal goes", () => {
  it("puts today on the day they woke, yesterday the day before it", () => {
    expect(mealWhen(meal(), NOW, { day: DAY })).toEqual({ date: "2026-12-12", minute: 0, clock: "unknown" })
    expect(mealWhen(meal({ dayOffset: -1 }), NOW, { day: DAY }).date).toBe("2026-12-11")
    expect(mealWhen(meal({ dayOffset: -2 }), NOW, { day: DAY }).date).toBe("2026-12-10")
  })

  it("puts an after-midnight clock or 'just ate' on the calendar day, and 'around 2' at 2 PM", () => {
    expect(mealWhen(meal({ minute: 30 }), NOW, { day: DAY })).toEqual({ date: "2026-12-13", minute: 30, clock: "estimated" })
    expect(mealWhen(meal(), NOW, { day: DAY, justNow: true })).toEqual({ date: "2026-12-13", minute: 58, clock: "estimated" })
    expect(mealWhen(meal({ minute: 120 }), NOW, { day: DAY })).toEqual({ date: "2026-12-12", minute: 840, clock: "estimated" })
  })

  it("times food 'around the time I woke up' at the logged wake", () => {
    expect(wakeAnchor("i also had a black coffee around the time i woke up (ada made it for me)")).toBe(0)
    expect(wakeAnchor("had toast right after I got up")).toBe(15)
    expect(wakeAnchor("woke up a bit ago")).toBeNull()
    expect(mealWhen(meal(), NOW, { day: DAY, wakeAnchor: 0 })).toEqual({ date: "2026-12-12", minute: 700, clock: "estimated" })
  })
})

describe("the lines", () => {
  it("leaves a request for a graph of food to the Nutrient BIMBY", () => {
    expect(looksLikeFoodLog("give me a graph of everything ive eaten in the last week")).toBe(false)
    expect(looksLikeFoodLog("show me what i ate yesterday")).toBe(false)
    expect(looksLikeFoodLog("what i ate today was eggs and toast")).toBe(true)
  })

  it("does not price a curry as a curry sauce", () => {
    const part = { name: "panang curry", search: "panang curry", amount: "a little bit" }
    expect(formFits(part, "PANANG GINGER CURRY SAUCE")).toBe(false)
    expect(formFits(part, "Panang curry with chicken")).toBe(true)
    expect(formFits({ name: "pesto", search: "pesto sauce", amount: "" }, "Pesto sauce")).toBe(true)
  })

  it("files 'yesterday' said at 12:58 AM on the day before the one they woke on", async () => {
    const reply = await tryFood("yesterday i didnt eat anything other than 4 chicken wings and rice", NOW, {
      day: DAY,
      call: async () => reading("Chicken wings and rice", -1, "chicken wings", 200, [500, 40, 0, 35, 0, 0, 150]),
      search: async () => [],
    })
    expect(useTimeTrackingStore.getState().entries[0]?.date).toBe("2026-12-11")
    expect(reply!.text).toContain("Yesterday (Fri, Dec 11)")
    expect(reply!.text).toContain('"today" is Sat, Dec 12')
  })

  it("files the coffee at the logged wake on the day they woke", async () => {
    await tryFood("i also had a black coffee around the time i woke up (ada made it for me)", NOW, {
      day: DAY,
      call: async () => reading("Black coffee", 0, "black coffee", 240, [2, 0.3, 0, 0, 0, 0, 5]),
      search: async () => [{ id: "usda_c", name: "Coffee, brewed, black", per100g: nutrientsFrom({ kcal: 1, sodiumMg: 2 }), gramsPerUnit: 240, source: "usda" }],
    })
    const e = useTimeTrackingStore.getState().entries[0]!
    expect(e.date).toBe("2026-12-12")
    expect(e.startMin).toBe(700)
  })

  it("is not a wake for the Filing BIMBY, and it leaves the line to the Food BIMBY", () => {
    const line = "i also had a black coffee around the time i woke up (ada made it for me)"
    const r = readFiling(line, { now: NOW, people: ["Ada"], items: [], habits: [], thread: [], model: "off" })
    expect(r.filings.some((f) => /^Wake/.test(f.title))).toBe(false)
    expect(r.reply).not.toContain("Morning.")
    expect(claims(line, r)).toBe(false)
  })
})
