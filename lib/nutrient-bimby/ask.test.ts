import { describe, expect, it } from "vitest"
import { nutrientsFrom } from "@/lib/kitchen-nutrients"
import type { KitchenFood, KitchenPlate } from "@/lib/kitchen-types"
import { nutrientWindow, readNutrientQuestion, tryNutrients, type FoodLedger } from "./ask"

const NOW = new Date("2026-12-04T01:58:00")

const food = (id: string, name: string, per100: Record<string, number>): KitchenFood =>
  ({ id, name, per100g: nutrientsFrom(per100), gramsPerUnit: 100, source: "custom" }) as KitchenFood

const plate = (entryId: string, foodId: string, grams: number, snap?: Record<string, number>): KitchenPlate =>
  ({
    id: `p_${entryId}`,
    entryId,
    accepted: true,
    slot: "meal",
    mode: "single",
    lines: [{ foodId, grams }],
    fromKitchen: false,
    drawn: [],
    ...(snap ? { nutrientSnapshot: nutrientsFrom(snap) } : {}),
  }) as KitchenPlate

function ledger(): FoodLedger {
  return {
    foods: [
      food("f_rav", "Ravioli", { kcal: 200, sodiumMg: 400, proteinG: 8 }),
      food("f_rb", "Red Bull apple", { kcal: 45, sugarG: 11, sodiumMg: 40 }),
      food("f_soup", "Corn soup (estimate)", { kcal: 80, sodiumMg: 300 }),
    ],
    recipes: [],
    entries: [
      { id: "e1", date: "2026-11-20", startMin: 720, title: "Ravioli" },
      { id: "e2", date: "2026-11-20", startMin: 900, title: "Red Bull" },
      { id: "e3", date: "2026-12-02", startMin: 1100, title: "Corn soup" },
      { id: "e4", date: "2026-12-03", startMin: 600, title: "Red Bull" },
      { id: "old", date: "2026-09-01", startMin: 600, title: "Ravioli" },
    ],
    plates: [
      plate("e1", "f_rav", 300), // 1200 mg sodium
      plate("e2", "f_rb", 250), // 100 mg
      plate("e3", "f_soup", 500), // 1500 mg
      plate("e4", "f_rb", 250, { kcal: 112, sodiumMg: 100, sugarG: 27 }), // snapshot wins
      plate("old", "f_rav", 300),
    ],
  }
}

describe("readNutrientQuestion", () => {
  it("reads caffeine, water and gaps", () => {
    expect(readNutrientQuestion("how much caffeine have i had today")).toMatchObject({ kind: "nutrient", keys: ["caffeineMg"] })
    expect(readNutrientQuestion("how much water did i drink this week?")).toEqual({ kind: "water", perDay: false })
    expect(readNutrientQuestion("what nutrients am i missing most")).toEqual({ kind: "missing" })
    expect(readNutrientQuestion("which vitamins am I low on?")).toEqual({ kind: "missing" })
    expect(readNutrientQuestion("how much water is in a watermelon?")).toBeNull()
  })
  it("reads the line from the screenshot", () => {
    expect(readNutrientQuestion("how much sodium have i had in last month")).toEqual({ kind: "nutrient", keys: ["sodiumMg"], perDay: false })
  })
  it("reads other nutrients and words", () => {
    expect(readNutrientQuestion("how many calories did I eat yesterday?")?.kind).toBe("nutrient")
    expect(readNutrientQuestion("average protein a day this week")).toMatchObject({ keys: ["proteinG"], perDay: true })
    expect(readNutrientQuestion("how much added sugar and fiber have i had this month")).toMatchObject({ keys: ["addedSugarG", "fiberG"] })
    expect(readNutrientQuestion("what's my vitamin c intake lately?")).toMatchObject({ keys: ["vitCMg"] })
  })
  it("reads a food by name", () => {
    expect(readNutrientQuestion("how many red bulls have I had this month?")).toEqual({ kind: "food", terms: ["red", "bulls"] })
  })
  it("leaves facts about food and other lines alone", () => {
    expect(readNutrientQuestion("how much sodium is in a pickle?")).toBeNull()
    expect(readNutrientQuestion("what is sodium?")).toBeNull()
    expect(readNutrientQuestion("ate ravioli with extra salt")).toBeNull()
    expect(readNutrientQuestion("how much did i spend last month")).toBeNull()
  })
})

describe("nutrientWindow", () => {
  it("in last month is the last 30 days; bare last month is the calendar month", () => {
    expect(nutrientWindow("how much sodium have i had in last month", NOW)).toMatchObject({ from: "2026-11-05", to: "2026-12-04" })
    expect(nutrientWindow("how much sodium did i have last month", NOW)).toMatchObject({ from: "2026-11-01", to: "2026-11-30" })
    expect(nutrientWindow("calories in the last 2 weeks", NOW)).toMatchObject({ from: "2026-11-21", to: "2026-12-04" })
    expect(nutrientWindow("how much sodium have i had", NOW)).toMatchObject({ from: "2026-11-05", stated: false })
  })
})

function drinkLedger(): FoodLedger {
  const base = ledger()
  return {
    ...base,
    entries: [
      ...base.entries,
      { id: "d1", date: "2026-12-03", startMin: 480, title: "2 coffees", intake: true },
      { id: "d2", date: "2026-12-03", startMin: 600, title: "2 glasses of water", intake: true },
      { id: "d3", date: "2026-12-04", startMin: 60, penName: "Water", intake: true },
      { id: "d4", date: "2026-12-04", startMin: 70, title: "ibuprofen", intake: true },
    ],
  }
}

describe("caffeine and water", () => {
  it("adds caffeine from plates and from drinks logged by name", () => {
    const a = tryNutrients("how much caffeine have i had this week", drinkLedger(), NOW)!
    // Red Bull plate on Dec 3: 250 g by the table (80 mg); 2 coffees: 190 mg.
    expect(a.text).toContain("Caffeine, this week (Nov 30 to Dec 4): 270 mg.")
    expect(a.text).toContain("caffeine from a typical serving")
  })
  it("adds water, with an untitled pen entry counted as a glass", () => {
    const a = tryNutrients("how much water have i drunk this week?", drinkLedger(), NOW)!
    expect(a.text).toContain("Water, this week (Nov 30 to Dec 4): 750 ml (3.1 cups), from 2 entries on 2 days.")
    expect(a.text).toContain("Other drinks: about")
    expect(a.text).toContain("counts as one 250 ml glass")
  })
  it("counts a drink logged with no plate", () => {
    expect(tryNutrients("how many coffees have i had this week", drinkLedger(), NOW)!.text).toMatch(/^1 time on 1 day, .*\(about 2 servings\)/)
  })
})

describe("what am I missing", () => {
  it("lists the lowest against the daily value and the ceilings that are over", () => {
    const l = ledger()
    l.foods.push(food("f_full", "Bowl", { kcal: 400, proteinG: 20, fiberG: 2, potassiumMg: 200, calciumMg: 600, ironMg: 9, vitCMg: 10, sodiumMg: 1500 }))
    l.entries.push({ id: "b1", date: "2026-12-01", startMin: 700, title: "Bowl" }, { id: "b2", date: "2026-12-02", startMin: 700, title: "Bowl" })
    l.plates = [plate("b1", "f_full", 500), plate("b2", "f_full", 500)]
    const a = tryNutrients("what nutrients am i missing most?", l, NOW)!
    const lines = a.text.split("\n")
    expect(lines[0]).toMatch(/^Lowest against the daily value/)
    expect(lines[1]).toMatch(/^  Potassium: 1,000 mg a day, 21%/)
    expect(a.text).toContain("Vitamin C: 50 mg a day, 56% of 90 mg.")
    expect(a.text).toContain("Fiber: 10 g a day, 36% of 28 g. Found in beans")
    expect(a.text).toContain("Over the daily limit: sodium 7,500 mg a day (326%)")
    expect(a.text).toContain("At or above the daily value: protein, calcium, iron")
    expect(a.text).toContain("No numbers on most plates for")
  })
})

describe("tryNutrients", () => {
  it("adds up sodium over the plates in the window, with sources and gaps", () => {
    const a = tryNutrients("how much sodium have i had in last month", ledger(), NOW)!
    expect(a.plates).toBe(4)
    expect(a.text).toContain("Sodium, last 30 days (Nov 5 to Dec 4): 2,900 mg.")
    expect(a.text).toContain("about 967 mg a day over the 3 days with food logged (daily limit 2,300 mg, so 42%)")
    expect(a.text).toContain("Most from: Corn soup 1,500 mg (52%), Ravioli 1,200 mg (41%), Red Bull 200 mg (7%)")
    expect(a.text).toContain("27 days have no food logged")
    expect(a.text).toContain("1 entry uses an estimate")
    expect(a.evidence[0]).toContain("Sodium 2,900 mg over 4 entries")
  })
  it("says what is missing instead of I don't know", () => {
    const a = tryNutrients("how much sodium did i have yesterday", { ...ledger(), plates: [] }, NOW)!
    expect(a.text).toMatch(/^No food is logged on the Food book for yesterday/)
    expect(a.text).toContain("Nothing has been logged on the Food book yet.")
  })
  it("counts a food by name", () => {
    const a = tryNutrients("how many red bulls have I had in the last month?", ledger(), NOW)!
    expect(a.text).toMatch(/^2 times on 2 days/)
  })
  it("passes on a food the Food book never saw", () => {
    expect(tryNutrients("how many coffees have I had this week?", ledger(), NOW)).toBeNull()
  })
})

describe("food history and graphs (2026-12-13)", () => {
  it("reads a request for everything eaten, and a graph of one nutrient", () => {
    expect(readNutrientQuestion("give me a graph of everything ive eaten in the last week")).toEqual({ kind: "history", chart: true })
    expect(readNutrientQuestion("what did i eat this week")).toEqual({ kind: "history", chart: false })
    expect(readNutrientQuestion("list my meals this week")).toEqual({ kind: "history", chart: false })
    expect(readNutrientQuestion("graph my calories this week")).toMatchObject({ kind: "nutrient", keys: ["kcal"], chart: true })
    expect(readNutrientQuestion("what i ate today was eggs and toast")).toBeNull()
  })
  it("draws calories a day as bars, then each day's entries", () => {
    const a = tryNutrients("give me a graph of everything ive eaten in the last week", ledger(), NOW)!
    expect(a.text).toMatch(/^Everything on the Food book, last 7 days \(Nov 28 to Dec 4\): 2 entries on 2 days/)
    expect(a.text).toContain("Calories a day:")
    expect(a.text).toMatch(/Wed, Dec 2\s+█{16}\s+400 kcal/)
    expect(a.text).toMatch(/Sat, Nov 28\s+· nothing logged/)
    expect(a.text).toContain("• Corn soup: 400 kcal")
    expect(a.text).toContain("5 of 7 days have no food logged.")
  })
  it("says a one-day total in a longer window is that day's", () => {
    const a = tryNutrients("how much sodium have i had in the last week", { ...ledger(), plates: ledger().plates.filter((p) => p.entryId === "e3") }, NOW)!
    expect(a.text).toContain("All of it on Dec 2, the only day with food logged: 65% of the 2,300 mg daily limit for that day.")
    expect(a.text).not.toContain("That is 65%")
  })
  it("still up after midnight, today is the day they woke, running on to now", () => {
    const late = new Date("2026-12-04T00:40:00")
    const day = { base: new Date("2026-12-03T12:00:00"), stillUp: true }
    expect(tryNutrients("how many calories did i eat today", ledger(), late, day)!.text).toMatch(/^Calories, today \(Dec 3\): 112 kcal\./)
    const L = ledger()
    L.entries.push({ id: "e5", date: "2026-12-04", startMin: 20, title: "Red Bull" })
    L.plates.push({ ...L.plates[3]!, id: "p_e5", entryId: "e5" })
    expect(tryNutrients("how many calories did i eat today", L, late, day)!.text).toMatch(/^Calories, today \(Dec 3 to Dec 4\): 224 kcal\./)
  })
})
