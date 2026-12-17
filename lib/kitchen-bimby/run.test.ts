import { beforeEach, describe, expect, it } from "vitest"
import { undoLastAction } from "@/lib/action-history"
import { itemTitle } from "@/lib/item-utils"
import { useTaskStore } from "@/lib/task-store"
import type { List, Task } from "@/lib/types"
import type { Visit } from "@/lib/browser-history"
import { useKitchenStore } from "@/lib/kitchen-store"
import { looksLikeDump } from "@/lib/dump-bimby/parse"
import { moreThanShown, tryKitchen } from "./run"

const NOW = new Date(2026, 11, 1, 6, 17)
const list = (id: string, name: string) => ({ id, name, color: "#999", createdAt: new Date(2026, 0, 1) }) as List
const item = (id: string, title: string, lists: string[]) => ({ id, title, description: title, type: "item", completed: false, lists, createdAt: new Date(2026, 9, 23) }) as unknown as Task

// The lists as they were in the vault on 2026-12-01.
const LISTS = [
  list("groc", "grocery list"),
  list("cooking", "cooking"),
  list("cook", "cook"),
  list("want", "want to cook"),
  list("jp", "stuff to get at japanese grocery store"),
  list("oo", "order online"),
  list("orders", "Online Orders"),
  { ...list("tidy-k", "Kitchen"), parentListId: "mll-tmpl-0-module-tidy" },
]

const tasks = () => useTaskStore.getState().tasks
const on = (id: string) => tasks().filter((t) => t.lists?.includes(id) && !t.completed).map((t) => itemTitle(t))

beforeEach(() => {
  useTaskStore.setState({
    tasks: [item("e1", "Eggs", ["groc"]), item("c1", "chuck steak + sous vide = ribeeye tender", ["cooking", "cook"]), item("w1", "beef panange curry", ["want"]), item("k1", "Wipe counters", ["tidy-k"])],
    lists: LISTS,
    folders: [],
  } as never)
})

describe("filing the 2026-12-01 lines", () => {
  it("files each grocery thing once, eggs already there, one undo step", () => {
    const r = tryKitchen("add to grocery list: miso, eggs, garlic (bulbs), meat to slow cook", NOW)!
    expect(r.route).toBe("KITCHEN · grocery · 3 items · code")
    expect(on("groc")).toEqual(["Eggs", "Miso", "Garlic (bulbs)", "Meat to slow cook"])
    expect(r.text).toContain("Already on grocery list: Eggs.")
    expect(r.show).toEqual({ title: "grocery list", listIds: ["groc"] })
    undoLastAction()
    expect(on("groc")).toEqual(["Eggs"])
  })

  it("keeps an aside as the item's note", () => {
    tryKitchen("add to grocery list: hoisin, white sugar substitute (turbinado sugar or something idk, for lemonade and stuff)", NOW)
    const sugar = tasks().find((t) => itemTitle(t) === "White sugar substitute")!
    expect(sugar.noteLog?.[0]?.text).toBe("turbinado sugar or something, for lemonade and stuff")
    expect(sugar.type).toBe("item")
    expect(sugar.scheduledDate).toBeUndefined()
  })

  it("puts get-from-amazon on an Amazon list, not the grocery list", () => {
    const r = tryKitchen("get from amazon: heavy duty safety pins, wood glue (asapppp), extension cord", NOW)!
    expect(r.route).toBe("KITCHEN · store · 3 items · code")
    expect(r.text).toContain("Added 3 to Amazon: Heavy duty safety pins, Wood glue (ASAP), Extension cord.")
    expect(on("groc")).toEqual(["Eggs"])
    const bleach = tasks().find((t) => itemTitle(t) === "Wood glue")!
    expect(bleach.urgency).toBe(5)
    expect(bleach.scheduledDate).toBeUndefined()
    expect(tasks().some((t) => /from amazon/i.test(itemTitle(t)))).toBe(false)
  })

  it("puts store things on that store's list and online things on the list named as said", () => {
    tryKitchen("stuff to get at japanese grocery store: fresh wasabi and grater if they everrrr have it, matcha, mirin, ponzu, the yummy hot food they have, the lemon drinks, miso", NOW)
    expect(on("jp")).toHaveLength(7)
    tryKitchen("order online: super dark cocoa, popping chocolate", NOW)
    expect(on("oo")).toEqual(["Super dark cocoa", "Popping chocolate"])
    expect(on("orders")).toEqual([])
  })

  it("keeps cooking ideas with every word, on To Do when a time is said", () => {
    const r = tryKitchen(
      "cooking: want to make my own sparkling lemonade, also can easily made bbq pork bao buns w kaluha pork or other preprepared korean or any even bbq pullled pork preprepared into the bao dough and steam (: want to try asap!!! this week! maybe mealprep/preprepare",
      NOW,
    )!
    expect(r.route).toBe("KITCHEN · cooking · 2 ideas · code")
    const bao = tasks().find((t) => itemTitle(t) === "BBQ pork bao buns")!
    expect(bao.lists).toEqual(["cooking"])
    expect(bao.scheduledWeek).toBeTruthy()
    expect(bao.noteLog?.[0]?.text).toContain("kaluha pork")
    const lemonade = tasks().find((t) => itemTitle(t) === "Sparkling lemonade")!
    expect(lemonade.scheduledWeek).toBeUndefined()
    expect(r.text).toContain("BBQ pork bao buns (on To Do this week, ASAP)")
  })

  it("adds your words to an idea you already had instead of a twin", () => {
    tryKitchen("cook: beef panange curry", NOW)
    expect(tasks().filter((t) => itemTitle(t) === "beef panange curry")).toHaveLength(1)
    expect(tasks().find((t) => t.id === "w1")!.lists).toEqual(["want", "cook"])
  })

  it("makes a To Do to go out, the order as its note", () => {
    const r = tryKitchen("fish order at it's raw: 1/4 lb spicy ahi for $7.50, huge thing of mac salad. ok go tomorrow", NOW)!
    const go = tasks().find((t) => itemTitle(t) === "Go to It's Raw for fish")!
    expect(go.scheduledDate).toBeTruthy()
    expect(go.noteLog?.[0]?.text).toContain("spicy ahi")
    expect(r.text).toContain("Places to eat")
  })

  it("shows every cooking list, not Tidy's kitchen or groceries, when asked", () => {
    tryKitchen("cooking: confit egg yolks", NOW)
    const r = tryKitchen("what are some things i was thinking of cooking", NOW)!
    expect(r.show?.listIds?.sort()).toEqual(["cook", "cooking", "want"])
    expect(r.text).toMatch(/^3 cooking ideas still open, from cooking, cook, want to cook\./)
    expect(r.text).toContain("• Confit egg yolks")
    expect(r.text).toContain("• chuck steak + sous vide = ribeeye tender")
    expect(r.text).toContain("• beef panange curry")
    expect(new Date(tasks().find((t) => itemTitle(t) === "Confit egg yolks")!.createdAt).getTime()).toBe(NOW.getTime())
  })

  it("shows every cooking list for “been wanting to cook”, which used to match only the list titled want to cook", () => {
    const r = tryKitchen("what are some things ive been wanting to cook?", NOW)!
    expect(r.show?.listIds?.sort()).toEqual(["cook", "cooking", "want"])
    expect(r.text).toContain("• beef panange curry")
    expect(r.text).toContain("• chuck steak + sous vide = ribeeye tender")
  })

  it("after one cooking list, “aren't there more?” shows the rest, and says when that is all", () => {
    const wider = moreThanShown("arent there more?", { title: "want to cook", listIds: ["want"] })!
    expect(wider.text).toMatch(/^Yes\. want to cook was only part of it\./)
    expect(wider.text).toContain("• chuck steak + sous vide = ribeeye tender")
    expect(wider.route).toMatch(/more · code$/)
    expect(wider.show?.listIds?.sort()).toEqual(["cook", "cooking", "want"])
    const all = moreThanShown("arent there more?", { title: "Cooking ideas", listIds: ["cook", "cooking", "want"] })!
    expect(all.text).toMatch(/^No\. Those 2 on Cooking ideas are all the open cooking ideas/)
    expect(all.route).toBe("KITCHEN · recall · all · code")
    expect(moreThanShown("arent there more?", { title: "Books I Own", listIds: ["books"] })!.text).toMatch(/^Those 0 are everything on Books I Own|^Books I Own is empty\./)
    expect(moreThanShown("log the curry", { title: "want to cook", listIds: ["want"] })).toBeNull()
  })

  it("brings up every cooking idea for a bare ask that used to be logged", () => {
    for (const q of ["cooking ideas", "things i want to cook list", "what are my cooking ideas"]) {
      const r = tryKitchen(q, NOW)!
      expect(r.show, q).toEqual({ title: "Cooking ideas", listIds: ["cooking", "cook", "want"] })
      expect(r.text, q).toContain("• chuck steak + sous vide = ribeeye tender")
      expect(r.text, q).toContain("• beef panange curry")
      expect(r.text, q).not.toMatch(/Logged/)
    }
    expect(tasks().some((t) => /cooking ideas|things i want to cook/i.test(itemTitle(t)))).toBe(false)
  })

  it("shows a store's list when asked what you wanted there", () => {
    tryKitchen("stuff to get at japanese grocery store: matcha, mirin", NOW)
    const r = tryKitchen("what did I want from the japanese grocery store?", NOW)!
    expect(r.text).toBe("stuff to get at japanese grocery store: Matcha, Mirin.")
  })

  it("files the headerless lines of 2026-12-01", () => {
    const soda = tryKitchen("get soda water to make sparkling lemonade (and simple syrup lol)", NOW)!
    expect(soda.route).toBe("KITCHEN · grocery · 2 items · code")
    expect(on("groc")).toEqual(["Eggs", "Soda water", "Simple syrup"])
    expect(tasks().find((t) => itemTitle(t) === "Soda water")!.noteLog?.[0]?.text).toBe("for sparkling lemonade")
    tryKitchen("i want to cook scallops soon maybe even frozen", NOW)
    tryKitchen("cook fries in beef tallow", NOW)
    tryKitchen("make tiramisu at home, also make those little mini puff pastry little cups yummmmm with brie and proscioto and fig jam and also with goal cheese and sundried tomato maybe for the holidays.", NOW)
    expect(on("cooking")).toEqual(expect.arrayContaining(["Scallops", "Fries in beef tallow", "Tiramisu", "Little mini puff pastry little cups"]))
  })

  it("adds “with hot honey and cashews” to the idea just kept", () => {
    tryKitchen("carrots over whipped feta", NOW, undefined, { kitchen: true })
    const r = tryKitchen("with hot honey and cashews", new Date(NOW.getTime() + 60_000), undefined, { kitchen: true, lastIdea: true })!
    expect(r.route).toBe("KITCHEN · cooking · added to idea · code")
    expect(on("cooking")).toContain("Carrots over whipped feta with hot honey and cashews")
    undoLastAction()
    expect(on("cooking")).toContain("Carrots over whipped feta")
  })

  it("answers what to get at the store from the grocery list", () => {
    tryKitchen("add to grocery list: sweet potato", NOW)
    const r = tryKitchen("if i were to go to the store right now, what should i get?", NOW)!
    expect(r.text).toBe("From grocery list, 2 things: Eggs, Sweet potato.")
    expect(r.show).toEqual({ title: "grocery list", listIds: ["groc"] })
  })

  it("finds the corn chowder in the soup you logged, and narrows it by when you made it", () => {
    const soup = {
      ...item("log1", "", ["list-tracking-log"]),
      type: "log",
      createdAt: new Date("2026-11-23T02:13:00.000Z"),
      description:
        "everything I've eaten today yesterday and the day before. soup which was 1 can of corn 3 smallish medium yukon gold potatoes, a splish or two of heavy whipping cream, chicken broth (maybe like half a boxy little container), 4 thick strips of bacon, some water. (turned out really good would make again maybe save the recipe and create a recipe card). Ate the whole thing over several sittings.",
    } as unknown as Task
    useTaskStore.setState({ tasks: [...tasks(), soup] } as never)
    const r = tryKitchen("what was the corn chowder recipe?", NOW)!
    expect(r.route).toBe("KITCHEN · recipe · log · code")
    expect(r.text).toContain("“soup which was 1 can of corn 3 smallish medium yukon gold potatoes")
    expect(r.text).toContain("(turned out really good would make again")
    expect(r.text).toContain("You called it soup then.")
    expect(r.choices?.[0]?.text).toMatch(/^cooking: corn chowder: soup which was/)
    const then = tryKitchen("i made it like a week or so ago maybe a little more but not too long ago", NOW, undefined, { kitchen: true, lastRecipe: "corn chowder" })!
    expect(then.text).toMatch(/^That fits\. Your corn chowder/)
    expect(tryKitchen("what was the lobster bisque recipe?", NOW)!.route).toBe("KITCHEN · recipe · none · code")
  })

  it("answers muffin tin monkey bread from Google search history, not by logging the question", () => {
    const days = (n: number) => NOW.getTime() - n * 86_400_000
    const visit = (t: number, url: string, title: string): Visit => ({
      t,
      url,
      title,
      host: new URL(url).host.replace(/^www\./, ""),
      transition: "link",
      profile: "Chrome",
    })
    const line = "how did i make that muffin tin monkey bread like a while ago? check my google search history"
    const visits = [
      visit(days(40), "https://www.google.com/search?q=muffin+tin+monkey+bread", "muffin tin monkey bread - Google Search"),
      visit(days(40) + 60_000, "https://www.allrecipes.com/recipe/muffin-tin-monkey-bread", "Muffin Tin Monkey Bread - Allrecipes"),
      visit(days(2), "https://www.google.com/search?q=muffin+tin+monkey+bread+again", "muffin tin monkey bread again - Google Search"),
    ]
    const r = tryKitchen(line, NOW, undefined, {}, visits)!
    expect(r.route).toBe("KITCHEN · recipe · search · code")
    expect(r.text).toContain("“muffin tin monkey bread”")
    expect(r.text).toContain("40 days ago")
    expect(r.text).toContain("Muffin Tin Monkey Bread - Allrecipes")
    expect(r.text).toContain("allrecipes.com")
    expect(r.text).not.toMatch(/^Logged:/)
    const none = tryKitchen(line, NOW, undefined, {}, [])!
    expect(none.route).toBe("KITCHEN · recipe · none · code")
    expect(none.text).toContain("No Google search history is saved on this computer")
    expect(none.text).not.toMatch(/^Logged:/)
    const asked = {
      ...item("log-ask", "", ["list-tracking-log"]),
      type: "log",
      createdAt: new Date("2026-12-01T19:13:00"),
      description: line,
    } as unknown as Task
    useTaskStore.setState({ tasks: [...tasks(), asked] } as never)
    const echoed = tryKitchen(line, NOW, undefined, {}, visits)!
    expect(echoed.route).toBe("KITCHEN · recipe · search · code")
    expect(echoed.text).not.toContain("from what you wrote")
    const stillNone = tryKitchen(line, NOW, undefined, {}, [])!
    expect(stillNone.text).toContain("No Google search history is saved")
    expect(stillNone.text).not.toContain("from what you wrote")
  })

  it("keeps a pasted recipe as a card for the dish just asked, not a brain dump", () => {
    const paste = `Here is a recipe for small-batch, eggless sweetened condensed milk cinnamon monkey bread, tailored for a small baking dish.

Ingredients

For the Dough:
• 1 cup all-purpose flour
• 2 tbsp tapioca flour
• 1 tsp instant dry yeast
• 1/4 tsp salt
• 1/3 cup warm milk
• 2 tbsp sweetened condensed milk
• 1 1/2 tbsp melted butter

Instructions

1. Make the Dough: Whisk the all-purpose flour, tapioca flour, instant yeast, and salt in a bowl.
2. Knead on a lightly floured surface for 5–6 minutes until smooth and elastic.
3. Bake for 20–25 minutes, until golden brown and cooked through.`
    expect(looksLikeDump(paste)).toBe(false)
    useKitchenStore.setState({ recipes: [] })
    const r = tryKitchen(paste, NOW, undefined, { lastRecipe: "muffin tin monkey bread" })!
    expect(r.route).toBe("KITCHEN · recipe · card · code")
    expect(r.text).toContain("Kept “Muffin tin monkey bread”")
    expect(r.text).not.toMatch(/brain dump/i)
    const card = useKitchenStore.getState().recipes.find((row) => row.name === "Muffin tin monkey bread")
    expect(card?.roughText).toContain("1 cup all-purpose flour")
    undoLastAction()
    expect(useKitchenStore.getState().recipes.some((row) => row.name === "Muffin tin monkey bread")).toBe(false)
  })
})

describe("what to get at the store", () => {
  it("reads back the grocery list and what is on To Do to cook this week", () => {
    useTaskStore.setState({
      tasks: [...tasks(), { ...item("f1", "Fries in beef tallow", ["cooking"]), scheduledDate: new Date(2026, 11, 1) }],
    } as never)
    const r = tryKitchen("if i were to go to the grocery store right now, what should i get? respond with a good approximation of the grocery list", NOW)!
    expect(r.route).toBe("KITCHEN · recall · grocery · 1 · 1 cooking · code")
    expect(r.text).toBe("From grocery list, 1 thing: Eggs.\nCooking this week: Fries in beef tallow. Get what those need that you are out of.")
    expect(r.show).toEqual({ title: "grocery list", listIds: ["groc"] })
  })
})

describe("an idea you already had", () => {
  it("adds 'cook scallops soon' to 'Brown butter scallops' instead of a second scallops idea", () => {
    useTaskStore.setState({ tasks: [...tasks(), item("s1", "Brown butter scallops", ["cooking"])] } as never)
    const r = tryKitchen("i want to cook scallops soon maybe even frozen", NOW)!
    expect(r.text).toContain("added to “Brown butter scallops”")
    expect(on("cooking").filter((t) => /scallop/i.test(t))).toEqual(["Brown butter scallops"])
    expect(tasks().find((t) => t.id === "s1")!.noteLog!.at(-1)!.text).toBe("i want to cook scallops soon maybe even frozen")
  })

  it("'with hot honey' goes on the idea said last, even in the same millisecond", () => {
    tryKitchen("cook fries in beef tallow", NOW)
    tryKitchen("carrots over whipped feta", NOW, undefined, { kitchen: true, lean: "cook" })
    const r = tryKitchen("with hot honey and cashews", NOW, undefined, { kitchen: true, lastIdea: true })!
    expect(r.text).toContain("Carrots over whipped feta with hot honey and cashews")
  })
})

describe("a kitchen setup idea that is also kitchen cleaning (2026-12-01, 07:43)", () => {
  const LINE =
    "cooking idea: create a little sharpie scissor white tape labeling station for deli cups to label dates and what it is (superrrrr mise en place fr fr fr need to startttt set it upppp this is cooking idea and idea relation to cleaning kitchen as well"
  beforeEach(() => {
    const s = useTaskStore.getState()
    useTaskStore.setState({
      lists: [...s.lists, list("idea", "cooking idea")],
      tasks: [
        ...s.tasks,
        item("stock", "use instapot and chicken bones to make quick chicken stock (from rotisserie chicken) only take 1 hr also get sharpie and labels and deli cups and store stuff that way to know when to throw out? and schedule regular fridge cleanings as part of cleaning ritual with carl", ["cook", "cooking"]),
      ],
    } as never)
  })

  it("files it on the cooking idea list and Tidy's Kitchen, short title, words whole, linked to the Oct 23 line", () => {
    const r = tryKitchen(LINE, NOW)!
    const t = tasks().find((x) => itemTitle(x).includes("labeling station"))!
    expect(itemTitle(t)).toBe("Sharpie scissor white tape labeling station for deli cups")
    expect(t.lists).toEqual(["idea", "tidy-k"])
    expect(t.noteLog?.[0]?.text).toContain("mise en place")
    expect(t.noteLog?.[0]?.text).toContain("to label dates and what it is")
    expect(t.links).toEqual([expect.objectContaining({ relation: "related", targetId: "stock" })])
    expect(r.route).toBe("KITCHEN · cooking · 1 idea · kitchen cleaning · code")
    expect(r.text).toMatch(/^Added to cooking idea and Tidy's Kitchen:\n• Sharpie scissor white tape labeling station for deli cups\n/)
    expect(r.text).toContain("You said this before on Oct 23: “use instapot and chicken bones")
    expect(r.text).toContain("kept whole as its note")
    expect(r.text).not.toContain("on each")
    expect(r.show).toEqual({ title: "cooking idea", listIds: ["idea"] })
    undoLastAction()
    expect(tasks().some((x) => itemTitle(x).includes("labeling station"))).toBe(false)
  })

  it("leaves plain cooking ideas off the cleaning list", () => {
    tryKitchen("cooking: confit egg yolks", NOW)
    expect(tasks().find((x) => itemTitle(x) === "Confit egg yolks")!.lists).toEqual(["cooking"])
  })
})
