import { describe, expect, it } from "vitest"
import { asksMoreThanShown, readKitchen, readMadeAgo } from "./parse"

// The lines are BIM chat's own, 2026-12-01 06:16–06:53.
describe("readKitchen", () => {
  it("splits a grocery line into one item each", () => {
    expect(readKitchen("add to grocery list: miso, eggs, garlic (bulbs), meat to slow cook")).toEqual({
      kind: "shop",
      target: { kind: "grocery" },
      items: [{ title: "Miso" }, { title: "Eggs" }, { title: "Garlic (bulbs)" }, { title: "Meat to slow cook" }],
    })
  })

  it("keeps a long aside as the item's note, its comma inside", () => {
    const ask = readKitchen("add to grocery list: hoisin, white sugar substitute (turbinado sugar or something idk, for lemonade and stuff)")
    expect(ask).toEqual({
      kind: "shop",
      target: { kind: "grocery" },
      items: [{ title: "Hoisin" }, { title: "White sugar substitute", note: "turbinado sugar or something, for lemonade and stuff" }],
    })
  })

  it("reads get-from-a-store as that store, and asap as hurry", () => {
    // On 2026-12-01 this was three grocery items, the first titled "From amazon: heavy duty safety pins".
    const ask = readKitchen("get from amazon: heavy duty safety pins, wood glue (asapppp), extension cord")
    expect(ask?.kind).toBe("shop")
    if (ask?.kind !== "shop") return
    expect(ask.target).toEqual({ kind: "store", store: "amazon" })
    expect(ask.items.map((i) => i.title)).toEqual(["Heavy duty safety pins", "Wood glue", "Extension cord"])
    expect(ask.items[1]!.urgent).toBe(true)
    expect(ask.items[0]!.urgent).toBeUndefined()
    expect(readKitchen("buy at costco: paper towels")).toMatchObject({ kind: "shop", target: { kind: "store", store: "costco" } })
  })

  it("reads a store's list, a condition kept as a note", () => {
    const ask = readKitchen(
      "stuff to get at japanese grocery store: fresh wasabi and grater if they everrrr have it, matcha, mirin, ponzu, the yummy hot food they have, the lemon drinks, miso",
    )
    expect(ask?.kind).toBe("shop")
    if (ask?.kind !== "shop") return
    expect(ask.target).toEqual({ kind: "store", store: "japanese grocery store" })
    expect(ask.items.map((i) => i.title)).toEqual(["Fresh wasabi and grater", "Matcha", "Mirin", "Ponzu", "Yummy hot food they have", "Lemon drinks", "Miso"])
    expect(ask.items[0]!.note).toBe("if they ever have it")
  })

  it("reads order online, the describing words kept", () => {
    const ask = readKitchen("order online: those exact japanese lemon candies that were superrrr lemony and vitamin c and store brand")
    expect(ask).toEqual({
      kind: "shop",
      target: { kind: "online", header: "order online" },
      items: [{ title: "Japanese lemon candies", note: "the exact ones: super lemony and vitamin c and store brand" }],
    })
    const two = readKitchen("order online: super dark cocoa, popping chocolate")
    expect(two?.kind === "shop" && two.items.map((i) => i.title)).toEqual(["Super dark cocoa", "Popping chocolate"])
  })

  it("keeps a cooking idea with a dash and a pasted article as one idea, titled from your words", () => {
    const ask = readKitchen(`cooking - want to pick cheaper cut of steak and slowcook maybe ? michelin style? "Ever had a delicious, unusual cut of meat? The secret is slow cooking."`)
    expect(ask?.kind).toBe("cook")
    if (ask?.kind !== "cook") return
    expect(ask.ideas).toHaveLength(1)
    expect(ask.ideas[0]!.title).toBe("Pick cheaper cut of steak and slow cook michelin style")
    expect(ask.ideas[0]!.note).toContain("The secret is slow cooking.")
  })

  it("titles a pasted article by its subject", () => {
    const ask = readKitchen(`cooking: "Carpaccio is a traditional Italian dish of thinly sliced raw meat or fish served as an appetiser."`)
    expect(ask?.kind === "cook" && ask.ideas[0]!.title).toBe("Carpaccio")
  })

  it("splits ideas at also, with the when and the urge on the idea that said them", () => {
    const ask = readKitchen(
      "cooking: want to make my own sparkling lemonade, also can easily made bbq pork bao buns w kaluha pork or other preprepared korean or any even bbq pullled pork preprepared into the bao dough and steam (: want to try asap!!! this week! maybe mealprep/preprepare",
    )
    expect(ask?.kind).toBe("cook")
    if (ask?.kind !== "cook") return
    expect(ask.ideas.map((i) => i.title)).toEqual(["Sparkling lemonade", "BBQ pork bao buns"])
    expect(ask.ideas[0]!.when).toBeUndefined()
    expect(ask.ideas[1]!.when?.label).toBe("this week")
    expect(ask.ideas[1]!.urgent).toBe(true)
    expect(ask.ideas[1]!.note).toContain("kaluha pork")
  })

  it("reads an order at a place as a trip, with its day", () => {
    const ask = readKitchen("fish order at it's raw: 1/4 lb spicy ahi for $7.50, huge thing of mac salad, soda. ok go tomorrow")
    expect(ask).toMatchObject({ kind: "out", place: "it's raw", what: "fish", when: { label: "tomorrow" } })
  })

  it("reads asks back", () => {
    for (const q of ["what are some things i was thinking of cooking", "what did I want to cook?", "what are some things ive been wanting to cook?", "cooking ideas?", "what should i make for dinner"])
      expect(readKitchen(q), q).toEqual({ kind: "recall", about: "cook" })
    expect(readKitchen("what are big expensive things i want?")).toBeNull()
    expect(readKitchen("what did I want from the japanese grocery store?")).toEqual({ kind: "recall", about: "store", store: "japanese grocery store" })
  })

  it("reads a bare cooking-ideas ask, with no question mark, as the list", () => {
    // On 2026-12-01 "cooking ideas" and "things i want to cook list" were logged as thoughts.
    for (const q of [
      "cooking ideas",
      "cooking ideas list",
      "my cooking ideas",
      "what are my cooking ideas",
      "show me my cooking ideas",
      "things i want to cook list",
      "things i want to cook",
      "list of things i want to cook",
    ])
      expect(readKitchen(q), q).toEqual({ kind: "recall", about: "cook" })
    expect(readKitchen("i want to cook scallops soon")?.kind).toBe("cook")
    expect(readKitchen("things i want to buy")).toBeNull()
    expect(readKitchen("summarize my cooking ideas list")).toBeNull()
  })

  it("reads 'what should I get at the store' as the grocery list, even with words after the ?", () => {
    for (const q of [
      "if i were to go to the store right now, what should i get?",
      "if i were to go to the grocery store right now, what should i get? respond with a good approximation of the grocery list",
      "what do i need from the store?",
    ])
      expect(readKitchen(q), q).toEqual({ kind: "recall", about: "grocery" })
  })

  it("leaves other lines alone", () => {
    for (const l of [
      "cooking egg bites rn",
      "need to get groceries",
      "what did carl say about dinner?",
      "had a whole container of ravioli",
      "60% off holiday card from staples!! 50 for $44",
      "add this to to do today list as well as the Carl asked list",
      "what time does the japanese store close?",
      "Order from Chaos: The Everyday Grind of Staying Organized with Adult ADHD",
    ])
      expect(readKitchen(l), l).toBeNull()
  })

  it("leaves to-dos and plain notes alone in a kitchen chat", () => {
    for (const l of [
      "also figure out what i want from staples",
      "plan holiday card with carl (another good amex expense)",
      "skip: help Carl with some paperwork for his lease ASAP",
      "rename this conversation \"grocery and cooking\"",
      "i made it like a week or so ago",
      "60% off holiday card from staples!! 50 for $44... i want the foil though.",
      "make a call to mom",
      "need to get dressed",
      "wait",
      "nothing",
      "hmm",
      "Screenshine ok whatever",
      "ugh idk",
      // 2026-12-18: asked to be taken somewhere right after a cooking card.
      "take me to all items list in next actions",
      "bring me to my goals",
      "go to the next actions folder",
      "pull up brain2",
    ])
      expect(readKitchen(l, { kitchen: true }), l).toBeNull()
    expect(readKitchen("take me to all items list in next actions", { kitchen: true, lean: "cook", lastIdea: true })).toBeNull()
    expect(readKitchen("Screenshine ok whatever", { kitchen: true, lean: "grocery" })).toBeNull()
  })

  it("in a kitchen chat, reads plain shopping lines as grocery items", () => {
    const k = { kitchen: true }
    const shop = (l: string, lean?: "grocery" | "cook") => {
      const r = readKitchen(l, { ...k, ...(lean ? { lean } : {}) })
      return r?.kind === "shop" && r.target.kind === "grocery" ? r.items.map((i) => i.title) : r?.kind ?? null
    }
    expect(shop("need eggs")).toEqual(["Eggs"])
    expect(shop("we're out of garlic")).toEqual(["Garlic"])
    expect(shop("out of olive oil")).toEqual(["Olive oil"])
    expect(shop("running low on rice")).toEqual(["Rice"])
    expect(shop("miso, eggs, garlic")).toEqual(["Miso", "Eggs", "Garlic"])
    expect(shop("also milk")).toEqual(["Milk"])
    expect(shop("maybe get some limes")).toEqual(["Limes"])
    expect(shop("need to buy butter")).toEqual(["Butter"])
    expect(shop("pick up bread")).toEqual(["Bread"])
    expect(shop("ponzu")).toEqual(["Ponzu"])
    // A command is not a thing to buy. On 2026-12-01 "habits" was filed as a grocery item.
    for (const l of ["habits", "lists", "today", "groc", "list", "undo"]) expect(shop(l), l).toBeNull()
    // A chat leaning to cooking reads a bare dish word as an idea instead.
    expect(shop("ponzu", "cook")).toBe("cook")
    // Not food, even in a kitchen chat.
    for (const l of ["out of time lol", "i'm out of energy", "need a nap", "get the mail", "pick up carl at 5", "need to call mom", "making garlic confit now", "clean the fridge"])
      expect(readKitchen(l, k), l).toBeNull()
  })

  it("in a kitchen chat, reads 'want to make …' and a dish with a day as cooking ideas", () => {
    expect(readKitchen("want to make bao buns this week", { kitchen: true })).toMatchObject({ kind: "cook", ideas: [{ title: "Bao buns", when: { period: "week" } }] })
    expect(readKitchen("fries in beef tallow tonight", { kitchen: true })).toMatchObject({ kind: "cook", ideas: [{ title: "Fries in beef tallow" }] })
    expect(readKitchen("want to make bao buns this week")).toBeNull()
  })

  it("reads a short dish line as an idea only in a kitchen chat", () => {
    expect(readKitchen("carrots over whipped feta")).toBeNull()
    expect(readKitchen("carrots over whipped feta", { kitchen: true })).toMatchObject({ kind: "cook", ideas: [{ title: "Carrots over whipped feta" }] })
    expect(readKitchen("with hot honey and cashews", { kitchen: true })).toBeNull()
    expect(readKitchen("with hot honey and cashews", { lastIdea: true })).toEqual({ kind: "cook-more", more: "with hot honey and cashews" })
  })

  it("reads recipe questions and when it was made", () => {
    expect(readKitchen("what was the corn chowder recipe?")).toEqual({ kind: "recipe", dish: "corn chowder" })
    expect(readKitchen("how did I make the corn soup?")).toEqual({ kind: "recipe", dish: "corn soup" })
    expect(readKitchen("how did I make the corn soup a week ago?")).toEqual({ kind: "recipe", dish: "corn soup", since: 7 })
    expect(readKitchen("how did i make that muffin tin monkey bread like a while ago? check my google search history")).toEqual({
      kind: "recipe",
      dish: "muffin tin monkey bread",
      whileAgo: true,
      history: true,
    })
    expect(readMadeAgo("i made it like a week or so ago")).toBe(7)
    expect(readMadeAgo("made it 3 days ago")).toBe(3)
    expect(readKitchen("i made it like a week ago")).toBeNull()
  })
})

describe("the recipe book", () => {
  it("reads a question about saved recipes, not a dish or an idea", () => {
    // On 2026-12-01 this line was logged as a note.
    expect(readKitchen("list all the complete recipes I have saved in brain2")).toEqual({ kind: "recall", about: "recipes", complete: true })
    expect(readKitchen("what recipes do I have?")).toEqual({ kind: "recall", about: "recipes", complete: false })
    expect(readKitchen("how many recipes have I saved")).toEqual({ kind: "recall", about: "recipes", complete: false })
    expect(readKitchen("what recipes did I want to make?")?.kind).not.toBe("recall-recipes")
    expect(readKitchen("what recipes did I want to make?")).not.toEqual(expect.objectContaining({ about: "recipes" }))
    expect(readKitchen("recipe for the corn soup")).toEqual({ kind: "recipe", dish: "corn soup" })
  })
})

describe("aren't there more", () => {
  it("is a challenge to the card just shown, not a line to log", () => {
    for (const q of ["arent there more?", "aren't there more", "is that all?", "only those?", "any more?"]) expect(asksMoreThanShown(q), q).toBe(true)
    expect(asksMoreThanShown("i want to cook more")).toBe(false)
    expect(asksMoreThanShown("what are some things ive been wanting to cook?")).toBe(false)
  })
})

describe("out of a thing, outside a kitchen chat", () => {
  const isFood = (n: string) => /^(?:eggs?|olive oil)$/i.test(n)
  it("reads it when the Kitchen knows the food", () => {
    expect(readKitchen("we're out of eggs", { isFood })).toEqual({ kind: "shop", target: { kind: "grocery" }, items: [{ title: "Eggs" }], used: true })
    expect(readKitchen("we're out of eggs")).toBeNull()
    expect(readKitchen("out of patience", { isFood })).toBeNull()
    expect(readKitchen("ran out of tape", { isFood })).toBeNull()
  })
})

describe("wanted for a purpose (2026-12-10 loop)", () => {
  it("reads the header, a full stop as its end, each thing, and drops 'more'", () => {
    const ask = readKitchen("Wanted for painting. More canvases, more paintbrushes, more paints, metal palette knife, more solvents. Easel.")
    expect(ask).toMatchObject({ kind: "shop", target: { kind: "wanted", purpose: "painting" } })
    expect(ask && ask.kind === "shop" ? ask.items.map((i) => i.title) : []).toEqual(["Canvases", "Paintbrushes", "Paints", "Metal palette knife", "Solvents", "Easel"])
    expect(readKitchen("supplies for the garden: twine, gloves")).toMatchObject({ target: { kind: "wanted", purpose: "the garden" } })
  })
  it("leaves a sentence and a question alone", () => {
    expect(readKitchen("i wanted for nothing as a kid. it was nice")).toBeNull()
    expect(readKitchen("what do i need for painting? canvases, paints")).not.toMatchObject({ target: { kind: "wanted" } })
  })
})
