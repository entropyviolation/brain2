import { describe, expect, it } from "vitest"
import { SHOPPING_ATTR } from "@/lib/catalog-types"
import type { Task } from "@/lib/types"
import { CART_ATTR, cartItemId, cartListPreset, cartSummary, findCartList, planCart, shortNameByRules, type CartEnvelope } from "./cart"
import { cleanNames, nameCartRows } from "./names"

const env = (items: CartEnvelope["items"]): CartEnvelope => ({
  profile: "Chrome",
  store: "Amazon",
  storeKey: "amazon",
  url: "https://www.amazon.com/cart",
  currency: "USD",
  subtotal: null,
  readAt: Date.UTC(2026, 11, 20),
  items,
})

const row = (productId: string, name: string, extra: Partial<CartEnvelope["items"][number]> = {}) => ({
  productId,
  name,
  url: `https://www.amazon.com/dp/${productId}`,
  image: "https://m.media-amazon.com/images/I/x.jpg",
  price: 10,
  quantity: 1,
  variant: "",
  delivery: "",
  selected: true,
  ...extra,
})

function task(id: string, attrs: Record<string, unknown>, extra: Partial<Task> = {}): Task {
  return { id, description: id, title: id, lists: ["L"], attributes: attrs, completed: false, createdAt: new Date(), ...extra } as unknown as Task
}

describe("shortNameByRules", () => {
  it("leads with the colour and drops filler, sizes and packs", () => {
    expect(shortNameByRules("Brandco Women Cotton Ankle Socks, Soft Ribbed Cuff | 5 Pack", "Size: Small · Color: B-5 Pack Black")).toBe(
      "black cotton ankle socks",
    )
    expect(shortNameByRules("Stepco Women's Low Top Sneaker Fashion, Green Matte, 8")).toBe("green low top sneaker")
    expect(shortNameByRules("Glowco Hand Balm Original Formula 125ml")).toBe("glowco hand balm")
    expect(shortNameByRules("Heavy Canvas Tote Bag with Inner Pocket, Navy")).toBe("navy canvas tote bag")
    expect(shortNameByRules("Brassline Desk Lamp LED Dimmable Original Model 2024")).toBe("desk lamp led")
  })
})

describe("planCart", () => {
  it("adds new products with short names and cart columns", () => {
    const changes = planCart([], "L", env([row("A1", "Canvas Tote Bag, Navy", { variant: "Color: Navy", price: 12.5 })]), { A1: "navy tote bag" })
    expect(changes).toHaveLength(1)
    expect(changes[0]).toMatchObject({ id: cartItemId("amazon", "A1"), create: true, title: "navy tote bag" })
    expect(changes[0].attributes[CART_ATTR.inCart]).toBe(true)
    expect(changes[0].attributes[SHOPPING_ATTR.price]).toBe(12.5)
    expect(changes[0].attributes[CART_ATTR.link]).toBe("https://www.amazon.com/dp/A1")
  })

  it("updates held rows without a new title, and marks the ones that left", () => {
    const held = [
      task("t1", { [CART_ATTR.productId]: "A1", [CART_ATTR.inCart]: true, mine: "kept" }),
      task("t2", { [CART_ATTR.productId]: "B2", [CART_ATTR.inCart]: true }),
    ]
    const changes = planCart(held, "L", env([row("A1", "Tote", { quantity: 3 })]), {})
    const a = changes.find((c) => c.id === "t1")!
    expect(a.create).toBe(false)
    expect(a.title).toBeUndefined()
    expect(a.attributes.mine).toBe("kept")
    expect(a.attributes[SHOPPING_ATTR.quantity]).toBe(3)
    const b = changes.find((c) => c.id === "t2")!
    expect(b.attributes[CART_ATTR.inCart]).toBe(false)
  })

  it("reopens a bought product that is back in the cart", () => {
    const held = [task("t1", { [CART_ATTR.productId]: "A1", [CART_ATTR.inCart]: false, [SHOPPING_ATTR.purchased]: true }, { completed: true })]
    const [c] = planCart(held, "L", env([row("A1", "Tote")]), {})
    expect(c.reopen).toBe(true)
    expect(c.attributes[SHOPPING_ATTR.purchased]).toBe(false)
  })
})

describe("cart list", () => {
  it("finds the marked list, else one named for the store", () => {
    const preset = cartListPreset("Amazon", "amazon")
    expect(preset.name).toBe("Amazon cart")
    expect(preset.defaultView?.custom).toBe(true)
    const byName = { id: "x", name: "amazon cart", color: "", createdAt: new Date() }
    expect(findCartList([byName], "amazon", "Amazon")?.id).toBe("x")
    const marked = { ...byName, id: "y", name: "Stuff", cartStore: "amazon" }
    expect(findCartList([byName, marked], "amazon", "Amazon")?.id).toBe("y")
  })

  it("totals only what is in the cart", () => {
    const tasks = [
      task("a", { [CART_ATTR.inCart]: true, [SHOPPING_ATTR.price]: 10, [SHOPPING_ATTR.quantity]: 2 }),
      task("b", { [CART_ATTR.inCart]: true, [SHOPPING_ATTR.price]: 5.25 }),
      task("c", { [CART_ATTR.inCart]: false, [SHOPPING_ATTR.price]: 99 }),
    ]
    expect(cartSummary(tasks)).toEqual({ count: 2, total: 25.25, currency: "USD" })
  })
})

describe("Cart BIMBY names", () => {
  const rows = [row("A1", "Canvas Tote Bag, Navy"), row("B2", "Desk Lamp LED")]
  it("keeps only known ids and short names", () => {
    expect(cleanNames({ names: [{ id: "A1", name: "Navy Tote" }, { id: "Z", name: "x" }, { id: "B2", name: "a b c d e f g h" }] }, rows)).toEqual({ A1: "navy tote" })
  })
  it("falls back to rules with no model, and fills gaps a model left", async () => {
    expect((await nameCartRows(rows, { call: null, ladder: [] })).by).toBe("rules")
    const call = async () => ({ names: [{ id: "A1", name: "navy tote" }] })
    const out = await nameCartRows(rows, { call, ladder: ["m"] })
    expect(out.by).toBe("model")
    expect(out.names.A1).toBe("navy tote")
    expect(out.names.B2).toBeTruthy()
  })
})
