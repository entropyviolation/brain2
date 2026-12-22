/**
 * lib/shopping-cart/cart.ts — A store cart as a Brain2 list (pure).
 *
 * The Brain2 Chrome extension reads a cart page (`extensions/chrome-history/
 * cart-readers.js`) and posts it to `/api/shopping-cart`. This file says what
 * that cart becomes: one list, "{Store} cart", of Shopping items, one per
 * product, with the picture, link, price, quantity, size / colour and delivery.
 *
 * A cart list is a plain list with a preset, not a new kind of object:
 * `cartListPreset` fills the list fields (row type, cart columns, Default view).
 * `planCart` is the sync. It adds new products, updates the ones still in the
 * cart, and marks the ones that left `In cart: no` instead of deleting them
 * (they may have been bought). A name the person changed is never overwritten.
 */
import { SHOPPING_ATTR, SHOPPING_TYPE_ID } from "@/lib/catalog-types"
import type { AttributeDefinition, AttributeValue, List, ListDefaultView, Task } from "@/lib/types"

export interface CartRow {
  productId: string
  name: string
  url: string
  image: string
  price: number | null
  quantity: number
  variant: string
  delivery: string
  selected: boolean
}

export interface CartEnvelope {
  id?: string
  profile: string
  store: string
  storeKey: string
  url: string
  currency: string
  subtotal: number | null
  readAt: number
  items: CartRow[]
}

/** Columns a cart list adds on top of the Shopping item type (store, price, quantity, purchased). */
export const CART_ATTR = {
  link: "cartLink",
  image: "cartImage",
  fullName: "cartFullName",
  variant: "cartVariant",
  delivery: "cartDelivery",
  productId: "cartProductId",
  inCart: "cartInCart",
  readAt: "cartReadAt",
  currency: "cartCurrency",
} as const

export const CART_ATTRIBUTES: AttributeDefinition[] = [
  { id: CART_ATTR.image, name: "Picture", type: "image" },
  { id: CART_ATTR.link, name: "Link", type: "link" },
  { id: CART_ATTR.fullName, name: "Store's name", type: "string" },
  { id: CART_ATTR.variant, name: "Size / colour", type: "string" },
  { id: CART_ATTR.delivery, name: "Delivery", type: "string" },
  { id: CART_ATTR.inCart, name: "In cart", type: "boolean", booleanDisplay: "checkbox" },
  { id: CART_ATTR.productId, name: "Product id", type: "string" },
  { id: CART_ATTR.readAt, name: "Cart read", type: "string" },
  { id: CART_ATTR.currency, name: "Currency", type: "string" },
]

/**
 * The Default view of a cart: picture, short name, size / colour, delivery,
 * price × quantity and an Open key (drawn by `CartRowParts`), with the cart's
 * total above. Planning chrome (pip, U·I, dates, estimates) is off.
 */
export const CART_DEFAULT_VIEW: ListDefaultView = {
  custom: true,
  show: {
    pip: false,
    orb: false,
    type: false,
    priority: false,
    date: false,
    tags: false,
    listNames: false,
    estimate: false,
    description: false,
    attributeChips: false,
  },
  density: "comfortable",
  sort: { key: `attr:${CART_ATTR.inCart}`, dir: "desc" },
}

export function cartListName(store: string): string {
  return `${store.trim() || "Store"} cart`
}

export function cartItemId(storeKey: string, productId: string): string {
  return `cart-${storeKey}-${productId}`.toLowerCase().replace(/[^a-z0-9-]+/g, "-")
}

/** The list fields a cart list starts with. Ids and order are the caller's. */
export function cartListPreset(store: string, storeKey: string): Omit<List, "id" | "createdAt"> {
  return {
    name: cartListName(store),
    color: "#5b6b7a",
    description: `Mirrors your ${store} cart. The Brain2 Chrome extension updates it when you open the cart.`,
    // Not the Shopping type's "$" column: a cart keeps its store's currency (`cartCurrency`).
    cartStore: storeKey,
    itemTypeId: SHOPPING_TYPE_ID,
    itemTypeIds: [SHOPPING_TYPE_ID],
    itemAttributes: CART_ATTRIBUTES,
    defaultAttributeValues: { [SHOPPING_ATTR.store]: store },
    displayedAttributes: [CART_ATTR.image, SHOPPING_ATTR.price, SHOPPING_ATTR.quantity, CART_ATTR.variant, CART_ATTR.delivery, CART_ATTR.inCart],
    enabledDisplays: ["default", "table", "spreadsheet", "checklist"],
    defaultView: CART_DEFAULT_VIEW,
    selectionActions: [
      {
        id: "cart-bought",
        label: "Bought",
        effects: [{ kind: "set-attribute", attributeId: SHOPPING_ATTR.purchased, value: true, name: "Purchased" }, { kind: "complete" }],
        createdAt: new Date(0).toISOString(),
      },
    ],
  }
}

/** The cart list for this store: marked first, then by name. */
export function findCartList(lists: readonly List[], storeKey: string, store: string): List | undefined {
  return (
    lists.find((l) => l.cartStore === storeKey) ??
    lists.find((l) => !l.cartStore && l.name.trim().toLowerCase() === cartListName(store).toLowerCase())
  )
}

// ---- Short names by rules (the Cart BIMBY's fallback) -----------------------

const COLOURS = [
  "black", "white", "red", "blue", "navy", "green", "yellow", "pink", "purple", "orange", "brown", "beige", "tan",
  "grey", "gray", "silver", "gold", "cream", "ivory", "khaki", "olive", "teal", "burgundy", "nude", "clear",
]

const FILLER = new Set([
  "women", "womens", "women's", "woman", "men", "mens", "men's", "unisex", "kids", "girls", "boys", "ladies",
  "fashion", "original", "formula", "new", "pack", "set", "of", "for", "with", "and", "the", "a", "premium",
  "comfortable", "comfy", "soft", "breathable", "stretch", "classic", "size", "color", "colour", "style",
])

function colourOf(text: string): string {
  const words = text.toLowerCase().split(/[^a-z]+/)
  return COLOURS.find((c) => words.includes(c)) ?? ""
}

/**
 * "Brandco Women Cotton Ankle Socks, Soft Ribbed Cuff…" with "Color: B-5 Pack Black"
 * → "black cotton ankle socks". Colour from the size / colour line first, then
 * the head of the title (before "with" / "for") without filler, units and
 * sizes; a head of four words or more loses its first word (the brand). At most four words.
 */
export function shortNameByRules(name: string, variant = ""): string {
  const head = (name.split(/[,|(–—]| - /)[0] ?? name).split(/\s(?:with|for|featuring|includes?)\s/i)[0]
  const words = head
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}'-]/gu, ""))
    .filter((w) => w && !FILLER.has(w.toLowerCase()) && !/\d/.test(w))
  const colour = colourOf(variant) || colourOf(head) || colourOf(name)
  const kept = words.filter((w) => w.toLowerCase() !== colour)
  // A long head starts with the brand, then names the thing; selling words trail.
  const thing = (kept.length >= 4 ? kept.slice(1) : kept).slice(0, 3)
  const out = [colour, ...thing].filter(Boolean).join(" ").toLowerCase()
  return out || name.slice(0, 40).toLowerCase()
}

// ---- The sync ----------------------------------------------------------------

export interface CartChange {
  id: string
  create: boolean
  title?: string
  attributes: Record<string, AttributeValue>
  /** Reopen a row that was marked bought, when the product is back in the cart. */
  reopen?: boolean
}

function rowAttributes(env: CartEnvelope, row: CartRow): Record<string, AttributeValue> {
  const attrs: Record<string, AttributeValue> = {
    [SHOPPING_ATTR.store]: env.store,
    [SHOPPING_ATTR.quantity]: row.quantity,
    [CART_ATTR.fullName]: row.name,
    [CART_ATTR.productId]: row.productId,
    [CART_ATTR.inCart]: true,
    [CART_ATTR.readAt]: new Date(env.readAt).toISOString(),
    [CART_ATTR.currency]: env.currency || "USD",
  }
  if (row.price != null) attrs[SHOPPING_ATTR.price] = row.price
  if (row.url) attrs[CART_ATTR.link] = row.url
  if (row.image) attrs[CART_ATTR.image] = row.image
  if (row.variant) attrs[CART_ATTR.variant] = row.variant
  if (row.delivery) attrs[CART_ATTR.delivery] = row.delivery
  return attrs
}

/**
 * What one cart read changes on its list. `names` are short names for new
 * products (the Cart BIMBY's, or `shortNameByRules`). Pure.
 */
export function planCart(tasks: readonly Task[], listId: string, env: CartEnvelope, names: Record<string, string>): CartChange[] {
  const onList = new Map<string, Task>()
  for (const t of tasks) {
    if (!t.lists?.includes(listId)) continue
    const pid = t.attributes?.[CART_ATTR.productId]
    if (typeof pid === "string" && pid) onList.set(pid, t)
  }
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const changes: CartChange[] = []
  const seen = new Set<string>()
  for (const row of env.items) {
    if (seen.has(row.productId)) continue
    seen.add(row.productId)
    const held = onList.get(row.productId) ?? byId.get(cartItemId(env.storeKey, row.productId))
    const attributes = rowAttributes(env, row)
    if (!held) {
      changes.push({
        id: cartItemId(env.storeKey, row.productId),
        create: true,
        title: names[row.productId]?.trim() || shortNameByRules(row.name, row.variant),
        attributes: { ...attributes, [SHOPPING_ATTR.purchased]: false },
      })
      continue
    }
    const wasBought = held.completed || held.attributes?.[SHOPPING_ATTR.purchased] === true
    const wasOut = held.attributes?.[CART_ATTR.inCart] === false
    changes.push({
      id: held.id,
      create: false,
      attributes: { ...(held.attributes ?? {}), ...attributes, ...(wasBought && wasOut ? { [SHOPPING_ATTR.purchased]: false } : {}) },
      reopen: wasBought && wasOut,
    })
  }
  for (const [pid, held] of onList) {
    if (seen.has(pid) || held.attributes?.[CART_ATTR.inCart] === false) continue
    changes.push({ id: held.id, create: false, attributes: { ...(held.attributes ?? {}), [CART_ATTR.inCart]: false } })
  }
  return changes
}

/** "3 in cart · $62.58" for the list's header. The currency is the first row's. */
export function cartSummary(tasks: readonly Task[]): { count: number; total: number; currency: string } {
  let count = 0
  let total = 0
  let currency = ""
  for (const t of tasks) {
    if (t.attributes?.[CART_ATTR.inCart] !== true) continue
    count += 1
    const cur = t.attributes?.[CART_ATTR.currency]
    if (!currency && typeof cur === "string" && cur) currency = cur
    const price = t.attributes?.[SHOPPING_ATTR.price]
    const qty = t.attributes?.[SHOPPING_ATTR.quantity]
    if (typeof price === "number") total += price * (typeof qty === "number" && qty > 0 ? qty : 1)
  }
  return { count, total: Math.round(total * 100) / 100, currency: currency || "USD" }
}

/** "$18.99", "£18.99", "18,99 €" for the browser's language. */
export function formatCartMoney(n: number, currency = "USD"): string {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(n)
  } catch {
    return `${currency} ${n.toFixed(2)}`
  }
}

export function isCartRow(task: Task): boolean {
  return typeof task.attributes?.[CART_ATTR.productId] === "string"
}
