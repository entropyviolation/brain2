import { describe, expect, it } from "vitest"
import { MENU_GAP, MENU_MARGIN, menuItems, menuSpot, singleWord, wordAt } from "@/components/Mobile/keyboard/text-menu-logic"

describe("wordAt", () => {
  it("finds the word around the caret", () => {
    expect(wordAt("hello wrold now", 8)).toEqual({ start: 6, end: 11 })
  })

  it("finds the word the caret touches at its end", () => {
    expect(wordAt("hello wrold", 11)).toEqual({ start: 6, end: 11 })
  })

  it("keeps an apostrophe inside, drops quote marks at the ends", () => {
    expect(wordAt("it's 'quoted'", 2)).toEqual({ start: 0, end: 4 })
    expect(wordAt("it's 'quoted'", 8)).toEqual({ start: 6, end: 12 })
  })

  it("is null on a space or a number", () => {
    expect(wordAt("a  b", 2)).toBeNull()
    expect(wordAt("call 555", 7)).toBeNull()
  })

  it("reads accented letters as part of a word", () => {
    expect(wordAt("café au lait", 2)).toEqual({ start: 0, end: 4 })
  })
})

describe("singleWord", () => {
  it("is the text when it is one word", () => {
    expect(singleWord("wrold")).toBe("wrold")
  })

  it("is null for two words or a padded word", () => {
    expect(singleWord("two words")).toBeNull()
    expect(singleWord(" wrold")).toBeNull()
  })
})

describe("menuItems", () => {
  it("offers only the guesses and Learn for a misspelled word", () => {
    const items = menuItems({ selected: false, hasText: true, canPaste: true, guesses: ["world", "wold"] })
    expect(items.map((item) => item.label)).toEqual(["world", "wold", "Learn"])
    expect(items[0]).toMatchObject({ action: "replace", text: "world" })
  })

  it("falls back to the edit keys when the checker has no guess", () => {
    const items = menuItems({ selected: true, hasText: true, canPaste: false, guesses: [] })
    expect(items.map((item) => item.label)).toEqual(["Learn", "Cut", "Copy", "Select All"])
  })

  it("offers Cut, Copy, Paste and Select All for a selection", () => {
    const items = menuItems({ selected: true, hasText: true, canPaste: true, guesses: null })
    expect(items.map((item) => item.label)).toEqual(["Cut", "Copy", "Paste", "Select All"])
  })

  it("offers Paste, Select and Select All at a caret", () => {
    const items = menuItems({ selected: false, hasText: true, canPaste: true, guesses: null })
    expect(items.map((item) => item.label)).toEqual(["Paste", "Select", "Select All"])
  })

  it("offers only Paste in an empty field", () => {
    expect(menuItems({ selected: false, hasText: false, canPaste: true, guesses: null }).map((item) => item.label)).toEqual(["Paste"])
    expect(menuItems({ selected: false, hasText: false, canPaste: false, guesses: null })).toEqual([])
  })
})

describe("menuSpot", () => {
  const screen = { width: 390, height: 844 }
  const menu = { width: 200, height: 52 }

  it("sits centred above the point", () => {
    expect(menuSpot({ x: 195, y: 300 }, menu, screen, 47, 560)).toEqual({ left: 95, top: 300 - MENU_GAP - 52, below: false })
  })

  it("stays inside the screen sides", () => {
    expect(menuSpot({ x: 10, y: 300 }, menu, screen, 47, 560).left).toBe(MENU_MARGIN)
    expect(menuSpot({ x: 385, y: 300 }, menu, screen, 47, 560).left).toBe(390 - 200 - MENU_MARGIN)
  })

  it("drops below the point under the status bar", () => {
    expect(menuSpot({ x: 195, y: 90 }, menu, screen, 47, 560)).toEqual({ left: 95, top: 90 + MENU_GAP, below: true })
  })

  it("never sits under the deck", () => {
    const spot = menuSpot({ x: 195, y: 60 }, menu, screen, 47, 130)
    expect(spot.below).toBe(true)
    expect(spot.top + menu.height).toBeLessThanOrEqual(130 - MENU_MARGIN)
  })
})
