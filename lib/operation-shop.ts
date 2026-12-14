/**
 * lib/operation-shop.ts — Shop options as Items
 *
 * One option, many places to buy it. Vendor chips are a multistring on the
 * item. This is not the grocery list.
 */
import type { AttributeValue, Task } from "@/lib/types"

export const SHOP_ATTR = {
  forOperation: "shopFor",
  vendors: "shopVendors",
  priceBand: "shopPriceBand",
  forWhom: "shopForWhom",
  bought: "shopBought",
} as const

export interface ShopOption {
  id: string
  name: string
  vendors: string[]
  priceBand: string
  forWhom: string
  bought: boolean
}

function stringAttr(task: Pick<Task, "attributes">, key: string): string {
  const value = task.attributes?.[key]
  return typeof value === "string" ? value : ""
}

function stringList(value: AttributeValue | undefined): string[] {
  const raw = Array.isArray(value) ? value : typeof value === "string" ? [value] : []
  const seen = new Set<string>()
  const out: string[] = []
  for (const entry of raw) {
    if (typeof entry !== "string") continue
    const name = entry.trim()
    if (!name) continue
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(name)
  }
  return out
}

export function shopVendors(value: unknown): string[] {
  return stringList(value as AttributeValue)
}

export function isShopOption(task: Pick<Task, "attributes">, operationId: string): boolean {
  return task.attributes?.[SHOP_ATTR.forOperation] === operationId
}

export function readShopOption(task: Task): ShopOption {
  return {
    id: task.id,
    name: task.title?.trim() || task.description?.trim() || "Untitled",
    vendors: shopVendors(task.attributes?.[SHOP_ATTR.vendors]),
    priceBand: stringAttr(task, SHOP_ATTR.priceBand),
    forWhom: stringAttr(task, SHOP_ATTR.forWhom),
    bought: task.attributes?.[SHOP_ATTR.bought] === true,
  }
}

export function shopOptions(tasks: readonly Task[], operationId: string): ShopOption[] {
  return tasks
    .filter((task) => isShopOption(task, operationId))
    .map(readShopOption)
    .sort((a, b) => {
      if (a.bought !== b.bought) return a.bought ? 1 : -1
      return a.name.localeCompare(b.name)
    })
}

export interface ShopItemInput {
  id: string
  operationId: string
  name: string
  vendors?: string[]
  priceBand?: string
  forWhom?: string
  bought?: boolean
  now?: Date
}

export function buildShopItem(input: ShopItemInput): Task {
  const name = input.name.trim() || "Untitled"
  const vendors = shopVendors(input.vendors ?? [])
  const priceBand = input.priceBand?.trim() ?? ""
  const forWhom = input.forWhom?.trim() ?? ""
  const attributes: Record<string, AttributeValue> = {
    [SHOP_ATTR.forOperation]: input.operationId,
    [SHOP_ATTR.bought]: input.bought === true,
  }
  if (vendors.length) attributes[SHOP_ATTR.vendors] = vendors
  if (priceBand) attributes[SHOP_ATTR.priceBand] = priceBand
  if (forWhom) attributes[SHOP_ATTR.forWhom] = forWhom
  return {
    id: input.id,
    title: name,
    description: name,
    type: "item",
    stage: "clarified",
    createdAt: input.now ?? new Date(),
    completed: false,
    lists: [],
    tags: [],
    links: [],
    attributes,
  }
}

/** Next vendor list after adding or removing one chip. */
export function shopVendorsWith(vendors: readonly string[], vendor: string, on: boolean): string[] {
  const next = shopVendors(vendors)
  const name = vendor.trim()
  if (!name) return next
  if (!on) return next.filter((entry) => entry.toLowerCase() !== name.toLowerCase())
  return shopVendors([...next, name])
}
