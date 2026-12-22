/**
 * lib/shopping-cart/names.ts — The Cart BIMBY: short plain names for cart products.
 *
 * Store titles are long ("… Cotton Ankle Socks, Soft Ribbed Cuff | 5 Pack …").
 * One schema-bound call on the `pick` ladder names every new product in a
 * cart at once, the way a person would say it ("black socks"). With no
 * model, or a missing answer, `shortNameByRules` names it. Only new products
 * are named; a row's name is never changed after it is made.
 */
import { escalate } from "@/lib/bim-flow/crew"
import type { ModelCall } from "@/lib/bim-flow/ollama"
import { shortNameByRules, type CartRow } from "./cart"

export const NAME_SYSTEM = [
  "You name products in a shopping cart the way a person says them out loud.",
  "Two to four words, lowercase. Lead with the colour when there is one.",
  "Name the thing, not the listing: no sizes, pack counts, materials or selling words.",
  "Keep the brand only when people call the thing by its brand.",
  'Examples: "Classic Canvas Low Top Sneaker Unisex, Navy, 9" → "navy sneakers"; "Stainless Steel Insulated Water Bottle 32 oz" → "steel water bottle".',
  "Answer with every id you were given.",
].join(" ")

export const NAME_SCHEMA = {
  type: "object",
  properties: {
    names: {
      type: "array",
      items: {
        type: "object",
        properties: { id: { type: "string" }, name: { type: "string" } },
        required: ["id", "name"],
      },
    },
  },
  required: ["names"],
} as const

export function namePrompt(rows: readonly CartRow[]): string {
  return rows.map((r) => `${r.productId}: ${r.name}${r.variant ? ` [${r.variant}]` : ""}`).join("\n")
}

/** Ids → names the model gave, cleaned. Drops unknown ids and empty or long names. */
export function cleanNames(out: unknown, rows: readonly CartRow[]): Record<string, string> {
  const ids = new Set(rows.map((r) => r.productId))
  const list = out && typeof out === "object" && Array.isArray((out as { names?: unknown }).names) ? (out as { names: unknown[] }).names : []
  const names: Record<string, string> = {}
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue
    const { id, name } = entry as { id?: unknown; name?: unknown }
    if (typeof id !== "string" || !ids.has(id) || typeof name !== "string") continue
    const clean = name.replace(/["“”]/g, "").replace(/\s+/g, " ").trim().toLowerCase()
    if (clean && clean.split(" ").length <= 6) names[id] = clean
  }
  return names
}

export async function nameCartRows(
  rows: readonly CartRow[],
  model: { call: ModelCall | null; ladder: string[] },
): Promise<{ names: Record<string, string>; by: "model" | "rules" }> {
  const rules = () => Object.fromEntries(rows.map((r) => [r.productId, shortNameByRules(r.name, r.variant)]))
  if (!rows.length) return { names: {}, by: "rules" }
  if (!model.call || !model.ladder.length) return { names: rules(), by: "rules" }
  const { out } = await escalate<unknown>(
    model.call,
    model.ladder,
    { system: NAME_SYSTEM, user: namePrompt(rows), schema: NAME_SCHEMA, maxTokens: 60 + rows.length * 24 },
    (o) => (Object.keys(cleanNames(o, rows)).length === rows.length ? null : "not every product named"),
  )
  const named = cleanNames(out, rows)
  if (!Object.keys(named).length) return { names: rules(), by: "rules" }
  return { names: { ...rules(), ...named }, by: "model" }
}
