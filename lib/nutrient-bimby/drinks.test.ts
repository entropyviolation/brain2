import { describe, expect, it } from "vitest"
import { drinkByGrams, drinkKind, readDrink } from "./drinks"

describe("readDrink", () => {
  it("reads a bare drink as one usual serving", () => {
    expect(readDrink("coffee")).toMatchObject({ caffeineMg: 95, ml: 240, stated: false })
    expect(readDrink("Red Bull")).toMatchObject({ caffeineMg: 80, ml: 250 })
  })
  it("reads counts, volumes and sizes", () => {
    expect(readDrink("2 coffees")).toMatchObject({ caffeineMg: 190, stated: true })
    expect(readDrink("16 oz cold brew")).toMatchObject({ caffeineMg: 200 })
    expect(readDrink("large latte")?.caffeineMg).toBe(195)
    expect(readDrink("2 glasses of water")).toMatchObject({ ml: 500, caffeineMg: 0 })
    expect(readDrink("32oz water")?.ml).toBe(946)
    expect(readDrink("1.5 liters water")?.ml).toBe(1500)
    expect(readDrink("caffeine pill 100mg")?.caffeineMg).toBe(100)
  })
  it("tells the specific drink from the general one", () => {
    expect(drinkKind("diet coke")?.id).toBe("diet-coke")
    expect(drinkKind("mexican coke")?.id).toBe("coke")
    expect(drinkKind("decaf coffee")?.id).toBe("decaf")
    expect(drinkKind("peppermint tea")?.id).toBe("herbal-tea")
    expect(drinkKind("sparkling water")?.water).toBe(true)
    expect(drinkKind("watermelon")).toBeNull()
    expect(drinkKind("ravioli")).toBeNull()
  })
  it("takes grams on a plate as ml", () => {
    expect(drinkByGrams("Red Bull apple", 500)).toMatchObject({ caffeineMg: 160, ml: 500 })
  })
})
