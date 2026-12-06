import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useKitchenStore } from "@/lib/kitchen-store"
import { nutrientsFrom } from "@/lib/kitchen-nutrients"
import type { FoodHit } from "@/lib/kitchen-search"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { resetFoodApplyForTests, undoLastFood } from "./apply"
import { guessPer100, looksLikeFoodLog, onStatedDay, readMealsReply, statedDayOffset } from "./read"
import { forgetFoodSearches, kcalFits, nameFit, pickHit } from "./research"
import { tryFood } from "./run"

const NOW = new Date(2026, 10, 22, 18, 14)

const PASTED =
  "everything I've eaten today yesterday and the day before. soup which was 1 can of corn 3 smallish medium yukon gold potatoes, a splish or two of heavy whipping cream, chicken broth (maybe like half a boxy little container), 4 thick strips of bacon, some water. (turned out really good would make again maybe save the recipe and create a recipe card). Ate the whole thing over several sittings as well as a BIG container of POM juice 100% pomegranate juice maybe look up the calorie and nutrition info for that. next day had a whole container of pumpkin goat cheese ravioli from target in sauce with shredded cheddar cheese, olive oil (from garlic confit), and splish heavy cream. Also had 2 apple redbulls and 2 mexican cokes (150 calorie ones). Now the plan with this rice is eat it with some fishwife tinned fish, kewpie, sauce. PLEASE LOG ALL THIS FOOD IN FOOD TRACKING INCLUDING RESEARCHING AND LOGGING ALL NUTRITIONAL INFO!!!!"

const g = (kcal: number, proteinG = 0, carbG = 0, fatG = 0, sugarG = 0) => ({ kcal, proteinG, carbG, fatG, sugarG, fiberG: 0, sodiumMg: 0 })
/** A part as the model gives it: the guess is per 100 g here for reading ease, sent as the total eaten. */
const part = (name: string, search: string, amount: string, grams: number, per100g: ReturnType<typeof g>, statedKcal = 0) => ({
  name,
  search,
  amount,
  grams,
  total: Object.fromEntries(Object.entries(per100g).map(([k, v]) => [k, (v * grams) / 100])),
  statedKcal,
})

/** What the local model says for the pasted line. */
const MODEL_READING = {
  eaten: [
    {
      title: "Corn potato bacon soup",
      dayOffset: -2,
      minute: null,
      kind: "meal",
      homemade: true,
      batchServings: 4,
      servingsEaten: 4,
      note: "turned out really good, would make again",
      parts: [
        part("canned corn", "corn sweet yellow canned", "1 can", 432, g(64, 2, 14, 1, 3)),
        part("yukon gold potatoes", "potatoes raw", "3 smallish medium", 450, g(77, 2, 17, 0.1, 1)),
        part("heavy whipping cream", "heavy whipping cream", "a splish or two", 30, g(340, 3, 3, 36, 3)),
        part("chicken broth", "chicken broth", "half a container", 480, g(6, 1, 0.5, 0.2, 0.3)),
        part("bacon", "bacon raw", "4 thick strips", 112, g(417, 13, 1, 40, 0)),
      ],
    },
    { title: "POM 100% pomegranate juice", dayOffset: -2, minute: null, kind: "drink", homemade: false, batchServings: 1, servingsEaten: 1, note: "", parts: [part("POM pomegranate juice", "POM Wonderful 100% pomegranate juice", "a big bottle", 1420, g(66, 0, 16, 0, 15))] },
    { title: "Mexican Coke", dayOffset: -1, minute: null, kind: "drink", homemade: false, batchServings: 1, servingsEaten: 1, note: "", parts: [part("Mexican Coca-Cola", "Mexican Coca-Cola", "2 bottles", 710, g(150, 0, 39, 0, 39), 300)] },
  ],
  planned: ["rice with Fishwife tinned fish, kewpie and sauce"],
}

/** A pretend USDA: one fitting record per search, plus a wrong one with the same word. */
const DB: Record<string, FoodHit[]> = {
  "corn sweet yellow canned": [
    { id: "usda_1", name: "Corn syrup, light", per100g: nutrientsFrom({ kcal: 283, carbG: 77 }), gramsPerUnit: 100, source: "usda" },
    { id: "usda_2", name: "Corn, sweet, yellow, canned, whole kernel, drained solids", per100g: nutrientsFrom({ kcal: 67, proteinG: 2.3, carbG: 14, fatG: 1, sugarG: 3 }), gramsPerUnit: 100, source: "usda" },
  ],
  "POM Wonderful 100% pomegranate juice": [{ id: "usda_3", name: "POM WONDERFUL, 100% POMEGRANATE JUICE", per100g: nutrientsFrom({ kcal: 67, carbG: 16, sugarG: 14 }), gramsPerUnit: 240, source: "usda" }],
}
const search = async (q: string) => DB[q] ?? []

beforeEach(() => {
  resetAllStores()
  useKitchenStore.setState({ foods: [], recipes: [], plates: [], stock: [] })
  resetFoodApplyForTests()
  forgetFoodSearches()
})

describe("nameFit", () => {
  it("does not fit a record on a describing word alone", () => {
    expect(nameFit({ name: "spicy ahi", search: "spicy ahi" }, "POPEYES, Spicy Chicken Strips, analyzed 2006")).toBe(0)
    expect(nameFit({ name: "spicy ahi", search: "spicy ahi tuna" }, "Fish, tuna, yellowfin (ahi), raw")).toBeGreaterThan(0.5)
  })
})

describe("looksLikeFoodLog", () => {
  it("takes the pasted day of food and plain eating lines", () => {
    expect(looksLikeFoodLog(PASTED)).toBe(true)
    expect(looksLikeFoodLog("had ravioli and 2 red bulls")).toBe(true)
    expect(looksLikeFoodLog("log all this food: toast")).toBe(true)
    // 2026-12-04: one listed food and a brand the lists lack was only logged.
    expect(looksLikeFoodLog("just ate 4 mini snickers and .4 of a log of honey truffle goat cheese about to have some water")).toBe(true)
    expect(looksLikeFoodLog("ate a kind bar")).toBe(true)
    expect(looksLikeFoodLog("snacked on pistachios")).toBe(true)
    expect(looksLikeFoodLog("had 2 eggs")).toBe(true)
    expect(looksLikeFoodLog("had pizza for lunch")).toBe(true)
  })

  it("leaves lines that are not food eaten", () => {
    expect(looksLikeFoodLog("had a call with marilyn")).toBe(false)
    expect(looksLikeFoodLog("can you track calories?")).toBe(false)
    expect(looksLikeFoodLog("starting dishes")).toBe(false)
    expect(looksLikeFoodLog("spent 12 on coffee")).toBe(false)
    expect(looksLikeFoodLog("haven't eaten anything today")).toBe(false)
    expect(looksLikeFoodLog("need to eat something soon")).toBe(false)
    expect(looksLikeFoodLog("the meeting ate up my whole afternoon")).toBe(false)
    expect(looksLikeFoodLog("had a call with marilyn about the cheese shop")).toBe(false)
  })
})

describe("readMealsReply", () => {
  it("cleans the model's meals and keeps the plan apart", () => {
    const r = readMealsReply(MODEL_READING)
    expect(r.eaten).toHaveLength(3)
    expect(r.eaten[0]).toMatchObject({ homemade: true, batchServings: 4, servingsEaten: 4, dayOffset: -2 })
    expect(r.planned).toEqual(["rice with Fishwife tinned fish, kewpie and sauce"])
  })

  it("drops a plan that only repeats food eaten", () => {
    const r = readMealsReply({
      eaten: [{ title: "Fishwife tinned fish with rice", dayOffset: 0, kind: "meal", parts: [part("rice", "rice white raw", "1 cup uncooked", 185, g(365)), part("tinned fish", "Fishwife smoked salmon", "1 tin", 100, g(200)), part("kewpie", "kewpie mayonnaise", "1 tbsp", 14, g(700))] }],
      planned: ["1 cup (uncooked) rice", "eat it with some fishwife tinned fish", "kewpie", "dessert later"],
    })
    expect(r.planned).toEqual(["dessert later"])
  })

  it("drops a part with no grams and a whole-portion calorie guess", () => {
    const r = readMealsReply({ eaten: [{ title: "x", dayOffset: 0, kind: "meal", parts: [part("a", "a", "", 0, g(10)), part("b", "b", "", 50, g(1200))] }], planned: [] })
    expect(r.eaten[0]!.parts).toHaveLength(1)
    expect(r.eaten[0]!.parts[0]!.guess).toBeNull()
  })
})

describe("a stated date", () => {
  // Fri Dec 4 2026, 7:31 PM local.
  const now = new Date(2026, 11, 4, 19, 31)
  it("reads a calendar date or a count back as days from today", () => {
    expect(statedDayOffset("on tuesday dec 1 I ate a whole tub of marshmallow fluff", now)).toBe(-3)
    expect(statedDayOffset("3 days ago (dec 1) I finished a jar of fluff, eaten over the 4 days before that", now)).toBe(-3)
    expect(statedDayOffset("on 12/2 I had pho", now)).toBe(-2)
    expect(statedDayOffset("december 4th: rice and eggs", now)).toBe(0)
    expect(statedDayOffset("dec 30 we had pie", new Date(2027, 0, 2, 9))).toBe(-3)
  })
  it("says nothing when no date is stated, two days are, or it is in the future", () => {
    expect(statedDayOffset("yesterday I ate poke", now)).toBeNull()
    expect(statedDayOffset("ate 4 mini snickers at 2:28am", now)).toBeNull()
    expect(statedDayOffset("dec 1 pho and dec 3 tacos", now)).toBeNull()
    expect(statedDayOffset("on dec 9 I will eat cake", now)).toBeNull()
    expect(statedDayOffset("ate 1/4 of a container of poke", now)).toBeNull()
    expect(statedDayOffset("ate marshmallow 2 jars and decaf 3 cups", now)).toBeNull()
    expect(statedDayOffset("ate 1/4 of a container of poke", new Date(2027, 0, 10, 12))).toBeNull()
    expect(statedDayOffset("on 1/4 I ate poke", new Date(2027, 0, 10, 12))).toBe(-6)
  })
  it("moves a one-day reading to the stated day and leaves a several-day reading alone", () => {
    const meal = (dayOffset: number) => ({ title: "fluff", dayOffset, minute: null, kind: "snack" as const, homemade: false, batchServings: 1, servingsEaten: 1, parts: [], note: "" })
    const one = onStatedDay({ eaten: [meal(-4), meal(-4)], planned: [] }, "on tuesday dec 1 I ate fluff and meringues", now)
    expect(one.eaten.map((m) => m.dayOffset)).toEqual([-3, -3])
    const two = onStatedDay({ eaten: [meal(-4), meal(0)], planned: [] }, "on dec 1 fluff, and today rice", now)
    expect(two.eaten.map((m) => m.dayOffset)).toEqual([-4, 0])
  })
})

describe("guessPer100", () => {
  it("turns a total into per 100 g, and stated calories win", () => {
    expect(guessPer100({ kcal: 220, sugarG: 54 }, 500)).toMatchObject({ kcal: 44, sugarG: 10.8 })
    expect(guessPer100({ kcal: 1065, sugarG: 249 }, 710, 300)!.kcal).toBeCloseTo(42.25)
    expect(guessPer100({ kcal: 1065, sugarG: 249 }, 710, 300)!.sugarG).toBeCloseTo(9.9, 1)
    // A serving's numbers for a small amount of a light food are read as per 100 g; candy keeps its density.
    expect(guessPer100({ kcal: 100, proteinG: 15 }, 20, 0, "crawfish claws")).toMatchObject({ kcal: 100, proteinG: 15 })
    expect(guessPer100({ kcal: 170 }, 36, 0, "Snickers Minis")!.kcal).toBeCloseTo(472, 0)
  })
})

describe("picking a hit", () => {
  const hit = (name: string, kcal: number): FoodHit => ({ id: name, name, per100g: nutrientsFrom({ kcal }), gramsPerUnit: 100, source: "catalog" })

  it("does not price uncooked rice as cooked", () => {
    const rice = { name: "rice", search: "rice white raw", amount: "1 cup uncooked", grams: 185, guess: null }
    expect(pickHit(rice, [hit("Rice, white, cooked", 130), hit("Rice, white, long-grain, raw", 365)])?.name).toBe("Rice, white, long-grain, raw")
  })

  it("does not let one generic word stand for the food", () => {
    const cheddar = { name: "cheese", search: "cheddar cheese shredded", amount: "some", grams: 30, guess: null }
    expect(pickHit(cheddar, [hit("Cream cheese", 342)])).toBeNull()
    expect(pickHit(cheddar, [hit("Cheese, cheddar, shredded", 403)])?.name).toBe("Cheese, cheddar, shredded")
  })

  it("refuses a name that shares only a generic word", () => {
    const pom = readMealsReply(MODEL_READING).eaten[1]!.parts[0]!
    expect(pickHit(pom, [{ id: "cat_lemon", name: "Lemon juice", per100g: nutrientsFrom({ kcal: 22 }), gramsPerUnit: 100, source: "catalog" }])).toBeNull()
  })

  it("refuses a record whose calories are far from the guess", () => {
    const corn = readMealsReply(MODEL_READING).eaten[0]!.parts[0]!
    expect(pickHit(corn, DB["corn sweet yellow canned"]!)?.id).toBe("usda_2")
    expect(kcalFits(283, corn.guess)).toBe(false)
  })
})

describe("tryFood", () => {
  it("files the pasted line: a recipe card, plates on the right days, nothing for the plan", async () => {
    const reply = await tryFood(PASTED, NOW, { call: async () => MODEL_READING, search })
    expect(reply?.route).toBe("FOOD · logged · model")
    const entries = useTimeTrackingStore.getState().entries
    expect(entries).toHaveLength(3)
    expect(entries.map((e) => e.date).sort()).toEqual(["2026-11-20", "2026-11-20", "2026-11-21"])
    expect(entries.every((e) => e.intakeClass === "food")).toBe(true)

    const kitchen = useKitchenStore.getState()
    expect(kitchen.recipes).toHaveLength(1)
    expect(kitchen.recipes[0]).toMatchObject({ name: "Corn potato bacon soup", servings: 4 })
    expect(kitchen.plates).toHaveLength(3)
    expect(kitchen.plates.every((p) => p.accepted && p.nutrientSnapshot && p.nutrientSnapshot.kcal > 0)).toBe(true)

    // POM: 1420 g at 67 kcal / 100 g from the USDA record.
    const pom = kitchen.plates.find((p) => p.lines[0]?.foodId === "usda_3")!
    expect(Math.round(pom.nutrientSnapshot!.kcal)).toBe(951)
    expect(reply!.text).toContain("USDA: POM WONDERFUL")
    expect(reply!.text).toContain("recipe card saved")
    expect(reply!.text).toContain("Not logged (not eaten yet): rice")
    // Mexican Coke had no record, so the guess stands, marked, held to the 2 × 150 kcal they said.
    expect(reply!.text).toMatch(/Mexican Coca-Cola .*: 300 kcal · estimate/)
  })

  it("lets the model turn down a wrong record (Red Bull is not red cabbage)", async () => {
    const line = "yesterday had 2 red bulls and a coke, log the food"
    const reading = { eaten: [{ title: "Red Bull", dayOffset: -1, minute: null, kind: "drink", homemade: false, batchServings: 1, servingsEaten: 1, note: "", parts: [part("Red Bull", "Red Bull apple", "2 cans", 500, g(45, 0, 11, 0, 11))] }], planned: [] }
    const seen: string[] = []
    const call = async ({ system, user }: { system: string; user: string }) => {
      if (system.startsWith("You check")) {
        seen.push(user)
        return { picks: [-1] }
      }
      return reading
    }
    const reply = await tryFood(line, NOW, { call, search: async () => [{ id: "off_1", name: "Red Cabbage with Apple", per100g: nutrientsFrom({ kcal: 50 }), gramsPerUnit: 100, source: "off" }] })
    expect(seen[0]).toContain("a) Red Cabbage with Apple")
    expect(reply!.text).toMatch(/Red Bull .*· estimate/)
  })

  it("undo takes back the entries, plates and recipe card", async () => {
    await tryFood(PASTED, NOW, { call: async () => MODEL_READING, search })
    expect(undoLastFood(NOW)).toMatch(/^Undone: 3 food entries \(.+, .+, .+\)\.$/)
    expect(undoLastFood(NOW)).toBeNull()
    expect(useTimeTrackingStore.getState().entries).toHaveLength(0)
    expect(useKitchenStore.getState().plates).toHaveLength(0)
    expect(useKitchenStore.getState().recipes).toHaveLength(0)
  })

  it("with no model, reads the foods in code and still looks them up", async () => {
    const reply = await tryFood("yesterday I ate toast and 2 eggs", NOW, { call: null, search: async () => [] })
    expect(reply?.route).toBe("FOOD · logged · code")
    expect(useTimeTrackingStore.getState().entries[0]?.date).toBe("2026-11-21")
  })

  it("files nothing for a long line the model could not read, and offers to try again", async () => {
    const reply = await tryFood(PASTED, NOW, { call: async () => { throw new Error("gave cut-off JSON (hit the token cap)") }, search })
    expect(reply?.route).toBe("FOOD · unread · model failed")
    expect(reply?.text).toContain("Nothing is logged")
    expect(reply?.choices?.[0]).toEqual({ label: "try again", text: PASTED })
    expect(useTimeTrackingStore.getState().entries).toHaveLength(0)
    expect(useKitchenStore.getState().plates).toHaveLength(0)
  })

  it("reads the model's seven-number guess", () => {
    const r = readMealsReply({ eaten: [{ title: "Red Bull", dayOffset: 0, kind: "drink", parts: [{ name: "Red Bull", search: "Red Bull", amount: "2 cans", grams: 500, total: [220, 0, 54, 0, 54, 0, 200], statedKcal: 0 }] }], planned: [] })
    expect(r.eaten[0]!.parts[0]!.guess).toMatchObject({ kcal: 44, carbG: 10.8, sodiumMg: 40 })
  })

  it("leaves a line that is not food", async () => {
    expect(await tryFood("had a call with marilyn", NOW, { call: null })).toBeNull()
  })
})
