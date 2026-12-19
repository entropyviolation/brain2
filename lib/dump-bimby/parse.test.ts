import { describe, expect, it } from "vitest"
import { looksLikeDump, readDump, stripQuoted } from "./parse"
import { readPatterns } from "@/lib/thought-patterns/patterns"

export const DUMP = `Maybe in llm mode you shouldnt just default to logging so much but i guess i would rather you err on the side of that as you're learning. <3 currently allowing myself to work on brain2 because THAT'S THE EFFECT IBUPROFEN HAS ON ME (i took one of my last ones knowing carl has a refill on the way). So many things. So many things. Need 2.5 and balls (or hopefully less cash and more balls) to call cap again and clear car once and for all and be permanently mobile. I definitely should be at my big age and it will help for social and revenue. and mailing, and everything. anyway. gotta book arkansas tickets also. ASAP!!!! and figure out timing tulsa whatever. and need to make a christmas list. and need to make/ get chrsitmas gifts for everyone. also send hypatia and lynn margulis and hedy lamarr mail ASAP!!!!!!!!!!! and alan/hedy thank u note and necklace. But right the fuck now (before 2pm) need to clean entire house.`

const NOW = new Date(2026, 10, 24, 7, 12)

describe("dump", () => {
  it("is a dump", () => {
    expect(looksLikeDump(DUMP)).toBe(true)
    expect(looksLikeDump("who do i need to text back?")).toBe(false)
  })
  it("reads the plans, one per person for mail", () => {
    const r = readDump(DUMP, NOW)
    expect(r.intentions.map((i) => i.title)).toEqual([
      "Call cap again and clear car",
      "Book arkansas tickets",
      "Figure out timing tulsa",
      "Make a christmas list",
      "Make or get chrsitmas gifts for everyone",
      "Send Hypatia mail",
      "Send Lynn Margulis mail",
      "Send Hedy Lamarr mail",
      "Send alan/hedy thank u note and necklace",
      "Clean entire house",
    ])
    expect(r.intentions[0]!.gate).toBe("2.5 and balls")
    expect(r.intentions[1]!.urgency).toBe(4)
    const house = r.intentions.at(-1)!
    expect(house.urgency).toBe(5)
    expect(house.by).toBe(new Date(2026, 10, 24, 14, 0).getTime())
    expect(r.intake).toMatchObject({ drug: "ibuprofen", last: true })
    expect(r.waiting).toEqual(["Carl has refill on the way"])
    expect(r.feedback).toHaveLength(1)
  })
  it("reads the thought patterns", () => {
    expect(readPatterns(DUMP).map((h) => h.pattern).sort()).toEqual(
      ["deferral", "money-gate", "overwhelm", "permission", "scarcity", "self-kindness", "should", "substance-credit", "urgency-stack"],
    )
  })
  it("is not a stream or a short line", () => {
    expect(looksLikeDump("add to inbox: buy milk. need to call mom. gotta book flights and need to pack for the trip this week, also send the card")).toBe(false)
    expect(looksLikeDump("need to call mom")).toBe(false)
    expect(looksLikeDump(`Here is a recipe for cinnamon monkey bread, tailored for a small pan.

Ingredients
• 1 cup all-purpose flour
• 2 tbsp tapioca flour
• 1 tsp instant dry yeast
• 1/3 cup warm milk
• 2 tbsp sweetened condensed milk

Instructions
1. Whisk the flour, yeast, and salt.
2. Knead for 5 minutes until smooth.
3. Bake for 20 minutes until golden.`)).toBe(false)
  })
})

describe("stripQuoted", () => {
  it("drops a long pasted block and keeps a short quoted phrase with the words around them", () => {
    const reply = `1. Creating and setting up meta ads is the crucial next step for "Christmas Cards" operation which is my mainnn money scheme at the moment other than foxtide stuff. 2. I ordered underwear and brow bleach only, full order text: "Order Summary
Order placed December 18, 2026  Order # 112-0058037-6034676
Print
Ship to
subatomic particle
$14.99"`
    const { text, dropped, pastes } = stripQuoted(reply)
    expect(dropped).toBe(true)
    expect(text).toContain('for "Christmas Cards" operation')
    expect(text).toContain("full order text:")
    expect(text).not.toContain("Order placed")
    expect(text).not.toContain("Print")
    expect(text).not.toContain("Ship to")
    expect(text).not.toContain("$14.99")
    expect(pastes).toHaveLength(1)
    expect(pastes[0]).toContain("Order placed December 18, 2026")
    expect(pastes[0]).toContain("$14.99")
  })

  it("keeps a short quoted phrase when there is no long block", () => {
    const { text, dropped } = stripQuoted('I like "Christmas Cards" a lot')
    expect(dropped).toBe(false)
    expect(text).toBe('I like "Christmas Cards" a lot')
  })

  it("drops a long quoted block on its own", () => {
    const { text, dropped } = stripQuoted('full order text: "Order placed December 18, 2026 Order # 112-0058037-6034676"')
    expect(dropped).toBe(true)
    expect(text).toContain("full order text:")
    expect(text).not.toContain("Order placed")
  })
})
