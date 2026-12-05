/**
 * lib/nutrient-bimby/drinks.ts — Caffeine and water in a drink named in words
 *
 * The Food book has a caffeine number only when a lookup gave one, and no water number at all, and most drinks
 * are logged as a bare intake ("coffee", "2 glasses of water", "16oz cold brew"). This reads the name and the
 * amount and gives the caffeine (mg) and the liquid (ml), from typical serving values. Every number from here is
 * an estimate and the reply says so. Pure.
 */

export interface DrinkKind {
  id: string
  label: string
  /** Matched against the lowercased name. More specific kinds come first. */
  match: RegExp
  /** Caffeine in one usual serving. */
  mg: number
  /** Millilitres in that serving. */
  ml: number
  /** Plain water (sparkling counts). */
  water?: boolean
}

/** Typical values for one serving (USDA and the makers' labels, rounded). First match wins. */
export const DRINKS: DrinkKind[] = [
  { id: "decaf", label: "decaf", match: /\bdecaf\b/, mg: 2, ml: 240 },
  { id: "caffeine-pill", label: "caffeine pill", match: /\b(caffeine (pill|tablet)s?|no ?doz|vivarin)\b/, mg: 200, ml: 0 },
  { id: "pre-workout", label: "pre-workout", match: /\bpre-? ?workout\b/, mg: 200, ml: 300 },
  { id: "double-espresso", label: "double espresso", match: /\b(double espresso|doppio|double shot)\b/, mg: 126, ml: 60 },
  { id: "espresso", label: "espresso", match: /\b(espresso|ristretto)\b/, mg: 63, ml: 30 },
  { id: "cold-brew", label: "cold brew", match: /\bcold ?brew\b/, mg: 200, ml: 473 },
  { id: "coffee-drink", label: "espresso drink", match: /\b(latte|cappuccino|americano|flat white|macchiato|cortado|mocha|frappuccino)s?\b/, mg: 130, ml: 350 },
  { id: "matcha", label: "matcha", match: /\bmatcha\b/, mg: 70, ml: 240 },
  { id: "yerba-mate", label: "yerba mate", match: /\b(yerba ?mate|mate)\b/, mg: 80, ml: 240 },
  { id: "herbal-tea", label: "herbal tea", match: /\b(herbal|chamomile|peppermint|rooibos|mint) tea\b/, mg: 0, ml: 240 },
  { id: "green-tea", label: "green tea", match: /\bgreen tea\b/, mg: 30, ml: 240 },
  { id: "chai", label: "chai", match: /\bchai\b/, mg: 50, ml: 240 },
  { id: "tea", label: "tea", match: /\b(black tea|iced tea|tea)s?\b/, mg: 47, ml: 240 },
  { id: "red-bull", label: "Red Bull", match: /\bred ?bulls?\b/, mg: 80, ml: 250 },
  { id: "monster", label: "Monster", match: /\bmonsters?\b/, mg: 160, ml: 473 },
  { id: "celsius", label: "Celsius", match: /\bcelsius\b/, mg: 200, ml: 355 },
  { id: "bang", label: "Bang", match: /\bbang energy\b/, mg: 300, ml: 473 },
  { id: "energy-drink", label: "energy drink", match: /\b(energy drinks?|rockstar|ghost energy|prime energy|alani|c4 energy|reign)\b/, mg: 160, ml: 473 },
  { id: "diet-coke", label: "Diet Coke", match: /\bdiet cokes?\b/, mg: 46, ml: 355 },
  { id: "mountain-dew", label: "Mountain Dew", match: /\b(mountain dew|mtn dew)\b/, mg: 54, ml: 355 },
  { id: "dr-pepper", label: "Dr Pepper", match: /\bdr\.? ?pepper\b/, mg: 41, ml: 355 },
  { id: "pepsi", label: "Pepsi", match: /\bpepsis?\b/, mg: 38, ml: 355 },
  { id: "coke", label: "Coke", match: /\b(coke|coca[- ]cola|cola)s?\b/, mg: 34, ml: 355 },
  { id: "coffee", label: "coffee", match: /\b(coffees?|drip|pour ?over|cup of joe)\b/, mg: 95, ml: 240 },
  { id: "water", label: "water", match: /\b(water|seltzer|la ?croix|topo chico|perrier|san pellegrino|club soda)\b/, mg: 0, ml: 250, water: true },
]

export interface DrinkRead {
  kind: DrinkKind
  /** Servings, or the stated volume over the serving. */
  servings: number
  caffeineMg: number
  ml: number
  /** The amount came from the words (a count or a volume), not the usual serving. */
  stated: boolean
}

const WORD_COUNT: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, couple: 2, few: 3 }
const OZ = 29.5735

/** The drink a name means, or null. "water" inside "watermelon" is not water. */
export function drinkKind(name: string): DrinkKind | null {
  const t = name.toLowerCase()
  if (/\bwatermelon|water ?chestnut|coconut water\b/.test(t) && !/\b(glass|bottle|cup)s? of water\b/.test(t)) return null
  return DRINKS.find((d) => d.match.test(t)) ?? null
}

/** The volume said in the words, in ml. */
function statedMl(t: string, kind: DrinkKind): number | null {
  const n = (s: string) => Number(s.replace(",", "."))
  let m = /(\d+(?:[.,]\d+)?)\s*(?:fl\.?\s*)?(oz|ounces?)\b/.exec(t)
  if (m) return n(m[1]!) * OZ
  m = /(\d+(?:[.,]\d+)?)\s*(ml|milliliters?|millilitres?)\b/.exec(t)
  if (m) return n(m[1]!)
  m = /(\d+(?:[.,]\d+)?)\s*(l|liters?|litres?)\b/.exec(t)
  if (m) return n(m[1]!) * 1000
  m = /(?:(\d+(?:\.\d+)?)|\b(a|an|one|two|three|four|five|six|seven|eight|couple|few))\s*(?:of\s*)?(cups?|glass(?:es)?|bottles?|cans?|mugs?)\b/.exec(t)
  if (m) {
    const count = m[1] ? n(m[1]) : WORD_COUNT[m[2]!] ?? 1
    const unit = m[3]!.replace(/s$|es$/, "")
    const each = unit === "cup" || unit === "mug" ? 240 : unit === "glass" ? 250 : unit === "bottle" ? 500 : kind.ml || 355
    return count * each
  }
  return null
}

/** A count of servings said in the words: "2 coffees", "two red bulls", "coffee x2". */
function statedCount(t: string): number | null {
  const m = /^(?:had |drank |drink |a )?(\d+(?:\.\d+)?|two|three|four|five|six|seven|eight|couple of|few)\b/.exec(t) ?? /\bx\s*(\d+)\b/.exec(t)
  if (!m) return null
  const raw = m[1]!.replace(/ of$/, "")
  return Number(raw) || WORD_COUNT[raw] || null
}

/** Caffeine and liquid in one logged drink. Null when the name is not a drink this knows. */
export function readDrink(name: string): DrinkRead | null {
  const kind = drinkKind(name)
  if (!kind) return null
  const t = name.toLowerCase().replace(/\s+/g, " ").trim()
  const explicitMg = /(\d+)\s*mg\b/.exec(t)
  const ml = statedMl(t, kind)
  const size = /\b(large|venti|big|xl)\b/.test(t) ? 1.5 : /\b(small|short|mini|tall)\b/.test(t) ? 0.75 : 1
  let servings: number
  let stated = true
  if (ml !== null && kind.ml > 0) servings = ml / kind.ml
  else {
    const count = statedCount(t)
    servings = (count ?? 1) * size
    stated = count !== null
  }
  const liquid = ml ?? servings * kind.ml
  const caffeine = explicitMg && kind.id !== "water" ? Number(explicitMg[1]) : kind.mg * servings
  return { kind, servings, caffeineMg: Math.round(caffeine), ml: Math.round(liquid), stated: stated || !!explicitMg }
}

/** Caffeine in a gram line of a Food book plate whose food is a drink: grams are taken as ml. */
export function drinkByGrams(foodName: string, grams: number): DrinkRead | null {
  const kind = drinkKind(foodName)
  if (!kind || kind.ml <= 0 || grams <= 0) return null
  const servings = grams / kind.ml
  return { kind, servings, caffeineMg: Math.round(kind.mg * servings), ml: Math.round(grams), stated: true }
}
