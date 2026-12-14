/**
 * lib/nutrient-bimby/ask.ts — The Nutrient BIMBY: "how much sodium have I had in the last month?", added up in code
 *
 * Every accepted Food book plate carries its nutrients (a snapshot at accept, else the foods' numbers now). A
 * question that names a nutrient (sodium, calories, protein, any of the 60 the Food book keeps) is summed over
 * the plates in the window, with the daily average, how many days had food logged, the biggest sources, and the
 * daily value where there is one. A question that names a food instead ("how many red bulls have I had this
 * month?") counts the plates and intake entries that name it. Caffeine and water also read drinks logged by name
 * ("2 coffees", "32 oz water") through `drinks.ts`. "What nutrients am I missing most?" sets the daily average of
 * every nutrient against its daily value. No model, so it answers at once with LLM on or off.
 *
 * Why: on 2026-12-04 "how much sodium have i had in last month" went to the Ask flow, which reads log rows, not
 * plates. It said "I don't know … the notes do not record it" and asked to be told, while the Food book had the
 * numbers.
 *
 * Pure: give it a `FoodLedger`. The stores are read in `run.ts`. Lane `nutrients` in `lib/ingest/bim-lanes.ts`.
 */

import { parseWhen, type Window } from "@/lib/bim-flow/compute"
import { NUTRIENT_FACE, NUTRIENT_LAB, sumNutrients, type NutrientKey, type NutrientMeta, type Nutrients } from "@/lib/kitchen-nutrients"
import { nutrientsForPlate, plateGramLines } from "@/lib/kitchen-plate"
import type { KitchenFood, KitchenPlate, KitchenRecipe } from "@/lib/kitchen-types"
import { drinkByGrams, readDrink, type DrinkRead } from "./drinks"

const DAY = 86400_000
const pad = (n: number) => String(n).padStart(2, "0")
const dateKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const addDays = (key: string, n: number) => dateKey(new Date(new Date(`${key}T12:00:00`).getTime() + n * DAY))
const spanDays = (w: Window) => Math.round((new Date(`${w.to}T12:00:00`).getTime() - new Date(`${w.from}T12:00:00`).getTime()) / DAY) + 1

/** One food or intake entry on the tracking clock. Only the fields this reads. */
export interface FoodEntry {
  id: string
  date: string
  startMin: number
  title?: string
  /** The pen's name, when the entry has no title ("Coffee"). */
  penName?: string
  /** A food, drink or drug intake. Entries with a plate are read through the plate. */
  intake?: boolean
}

export interface FoodLedger {
  entries: FoodEntry[]
  plates: KitchenPlate[]
  foods: KitchenFood[]
  recipes: KitchenRecipe[]
}

export type NutrientQuestion =
  | { kind: "nutrient"; keys: NutrientKey[]; perDay: boolean; chart?: boolean }
  | { kind: "history"; chart: boolean }
  | { kind: "food"; terms: string[] }
  | { kind: "water"; perDay: boolean }
  | { kind: "missing" }

export interface NutrientAnswer {
  text: string
  evidence: string[]
  plates: number
}

const META: NutrientMeta[] = [...NUTRIENT_FACE, ...NUTRIENT_LAB]
const metaOf = (key: NutrientKey) => META.find((m) => m.key === key)!

/** Extra words for a nutrient, beside its label. Longest first when read, so "added sugar" beats "sugar". */
const ALIASES: Partial<Record<NutrientKey, string[]>> = {
  kcal: ["calories", "calorie", "cals", "kcal", "kcals"],
  proteinG: ["protein"],
  carbG: ["carbs", "carb", "carbohydrates", "carbohydrate"],
  fatG: ["fat", "fats", "total fat"],
  fiberG: ["fiber", "fibre"],
  sugarG: ["sugar", "sugars"],
  sodiumMg: ["sodium", "salt"],
  satFatG: ["saturated fat", "sat fat", "saturated fats"],
  transFatG: ["trans fat", "trans fats"],
  addedSugarG: ["added sugar", "added sugars"],
  vitCMg: ["vitamin c", "vit c"],
  vitDMcg: ["vitamin d", "vit d"],
  vitAMcg: ["vitamin a", "vit a"],
  vitEMg: ["vitamin e", "vit e"],
  vitKMcg: ["vitamin k", "vit k"],
  vitB6Mg: ["vitamin b6", "b6"],
  vitB12Mcg: ["vitamin b12", "b12"],
  omega3G: ["omega 3", "omega-3", "omega 3s", "omega3"],
  omega6G: ["omega 6", "omega-6", "omega6"],
  folateMcg: ["folate", "folic acid"],
  luteinMcg: ["lutein", "zeaxanthin"],
  caffeineMg: ["caffeine"],
}

const WORDS: { word: string; key: NutrientKey }[] = (() => {
  const out: { word: string; key: NutrientKey }[] = []
  for (const m of META) {
    out.push({ word: m.label.toLowerCase(), key: m.key })
    for (const a of ALIASES[m.key] ?? []) out.push({ word: a, key: m.key })
  }
  return out.sort((a, b) => b.word.length - a.word.length)
})()

/** Daily values (US FDA, adults). Shown beside the daily average, and the yardstick for "what am I missing". */
const DAILY_VALUE: Partial<Record<NutrientKey, number>> = {
  proteinG: 50,
  carbG: 275,
  fatG: 78,
  fiberG: 28,
  sodiumMg: 2300,
  potassiumMg: 4700,
  calciumMg: 1300,
  ironMg: 18,
  vitCMg: 90,
  vitDMcg: 20,
  satFatG: 20,
  cholesterolMg: 300,
  addedSugarG: 50,
  vitAMcg: 900,
  vitEMg: 15,
  vitKMcg: 120,
  thiaminMg: 1.2,
  riboflavinMg: 1.3,
  niacinMg: 16,
  pantothenicMg: 5,
  vitB6Mg: 1.7,
  folateMcg: 400,
  vitB12Mcg: 2.4,
  cholineMg: 550,
  magnesiumMg: 420,
  phosphorusMg: 1250,
  zincMg: 11,
  seleniumMcg: 55,
  copperMg: 0.9,
  manganeseMg: 2.3,
  caffeineMg: 400,
}

/** Numbers that are a ceiling, not a goal: more than the value is the thing to watch. */
const LIMITS = new Set<NutrientKey>(["sodiumMg", "satFatG", "cholesterolMg", "addedSugarG", "caffeineMg", "fatG", "carbG"])

/** A few everyday foods rich in each, for "what am I missing". */
const GOOD_SOURCES: Partial<Record<NutrientKey, string>> = {
  proteinG: "eggs, chicken, fish, beans, Greek yogurt",
  fiberG: "beans, lentils, oats, berries, whole grains",
  potassiumMg: "potatoes, beans, bananas, spinach, yogurt",
  calciumMg: "yogurt, milk, cheese, tofu, sardines",
  ironMg: "lentils, beans, beef, spinach, fortified cereal",
  vitCMg: "citrus, bell peppers, kiwi, strawberries, broccoli",
  vitDMcg: "salmon, sardines, eggs, fortified milk, sunlight",
  vitAMcg: "carrots, sweet potato, spinach, kale",
  vitEMg: "almonds, sunflower seeds, avocado",
  vitKMcg: "kale, spinach, broccoli",
  thiaminMg: "pork, whole grains, beans",
  riboflavinMg: "milk, eggs, mushrooms",
  niacinMg: "chicken, tuna, peanuts",
  pantothenicMg: "chicken, mushrooms, avocado",
  vitB6Mg: "chickpeas, salmon, potatoes, bananas",
  folateMcg: "leafy greens, lentils, asparagus",
  vitB12Mcg: "fish, meat, eggs, dairy, fortified foods",
  cholineMg: "eggs, beef, chicken, soybeans",
  magnesiumMg: "pumpkin seeds, almonds, spinach, black beans",
  phosphorusMg: "dairy, meat, beans, nuts",
  zincMg: "oysters, beef, pumpkin seeds, chickpeas",
  seleniumMcg: "Brazil nuts, tuna, eggs",
  copperMg: "cashews, sesame, dark chocolate",
  manganeseMg: "oats, nuts, brown rice, tea",
}

const QUESTION = /\?|^(how|what|whats|what's|which|tell me|show me|give me|total|sum|count|did|have|has|am|was|average|avg|daily|is|are|do)\b/
const ABOUT_ME = /\b(i|i've|ive|i'd|my|me|mine)\b/
const AMOUNT = /\bhow (much|many)\b|\b(total|totals|sum|intake|average|avg|per day|a day|daily|so far)\b/
const ATE = /\b(had|have|eaten|eat|ate|drank|drunk|drink|consumed|consume|taken|gotten|get)\b/
const PER_DAY = /\b(per day|a day|daily|each day|on average|average|avg)\b/
/** "how much sodium is in a pickle?" is about the food, not your intake (checked only when the line has no I/my). */
const FOOD_FACT = /\b(in an?|in one|in 1|per serving|per 100)\b/

const QUESTION_WORDS = new Set(
  `how much many what whats tell show give me total totals sum count did do does have has had am was were i ive i've my mine
the a an of in on at for to so far this last past week weeks month months year years day days today yesterday since
eaten eat ate drank drunk drink consumed consume taken gotten get got been average avg per daily each intake lately recently
over during all time is are it there`.split(/\s+/),
)

const norm = (t: string) => t.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim()

/** The nutrients a line names, longest phrase first, each once. */
export function namedNutrients(text: string): NutrientKey[] {
  let t = ` ${norm(text).replace(/[^a-z0-9' -]/g, " ")} `
  const out: NutrientKey[] = []
  for (const { word, key } of WORDS) {
    const at = t.indexOf(` ${word} `)
    if (at < 0) continue
    if (!out.includes(key)) out.push(key)
    t = `${t.slice(0, at)} ${" ".repeat(word.length)} ${t.slice(at + word.length + 2)}`
  }
  return out
}

/** "What nutrients am I missing most?", "what vitamins am I low on?", "where are my nutrition gaps?" */
const MISSING = /\b(missing|lacking|lack|deficien\w*|low on|low in|short on|not getting enough|don't get enough|dont get enough|need more of|gaps?|falling short)\b/
const NUTRITION = /\b(nutrients?|nutrition|vitamins?|minerals?|micros|micronutrients?|diet|macros)\b/

/** "Graph", "chart", "plot", "bars": draw the days. */
const CHART = /\b(graph|graphs|chart|charts|plot|bars?|visuali[sz]e|trend)\b/
/** A request, not a statement: "what" only as a question ("what did I eat"), so "what I ate today was eggs" logs. */
const REQUEST = /^(?:(?:can|could|would) you |please |pls )?(?:give|show|send|make|draw|list|graph|chart|plot|pull up|tell me|(?:what|which)(?: all)? (?:did|have|has|do|foods? did|foods? have|else did)\b|(?:what's|whats|what is) (?:my|the)\b)(?![^:]*:)/
/**
 * "Give me a graph of everything I've eaten in the last week", "what did I eat this week", "list my meals",
 * "show me my food log". 2026-12-13: the graph ask went to the Food BIMBY, which read it as food to log.
 */
const HISTORY =
  /\b(?:everything|all(?: of)?(?: the)?(?: food| foods| stuff)?|what(?: all)?|which foods?) (?:i'?ve|i have|i|did i|have i) (?:eaten|ate|eat|had|drank|consumed)\b|\bmy (?:food|foods|meals?|eating|diet|intake|food log|food diary|plates)\b|\b(?:food|meals?|eating|calories|kcal) (?:log|history|diary|by day|per day|each day|over|this|last|in the)\b/

/** A question about how much of a nutrient or a food you had. Null for anything else. */
export function readNutrientQuestion(text: string): NutrientQuestion | null {
  const t = norm(text)
  if (!QUESTION.test(t) && !REQUEST.test(t)) return null
  if (MISSING.test(t) && NUTRITION.test(t) && (ABOUT_ME.test(t) || /\bmissing\b/.test(t))) return { kind: "missing" }
  const chart = CHART.test(t)
  if (REQUEST.test(t) && !/\bhow (much|many)\b/.test(t) && HISTORY.test(t)) {
    const keys = namedNutrients(t)
    if (chart && keys.length && !(keys.length === 1 && keys[0] === "kcal" && /\b(everything|all|what)\b/.test(t))) return { kind: "nutrient", keys, perDay: true, chart }
    return { kind: "history", chart }
  }
  if (chart && ABOUT_ME.test(t) && namedNutrients(t).length) return { kind: "nutrient", keys: namedNutrients(t), perDay: true, chart }
  if (!QUESTION.test(t) || !AMOUNT.test(t)) return null
  if (/\bwater\b/.test(t) && ABOUT_ME.test(t) && !/\b(watermelon|in (an?|one|1)\b)/.test(t) && !namedNutrients(t).length) return { kind: "water", perDay: PER_DAY.test(t) }
  const keys = namedNutrients(t)
  if (keys.length) {
    if (!ABOUT_ME.test(t) && (FOOD_FACT.test(t) || !parseWhen(t, new Date()))) return null
    return { kind: "nutrient", keys, perDay: PER_DAY.test(t) }
  }
  // A food by name: "how many red bulls have I had this month", "how much ravioli did I eat last week".
  if (!/\bhow (much|many)\b/.test(t) || !ABOUT_ME.test(t) || !ATE.test(t)) return null
  const terms = t
    .replace(/[^a-z0-9' ]/g, " ")
    .split(" ")
    .filter((w) => w.length > 1 && !QUESTION_WORDS.has(w) && !/^\d+$/.test(w))
  return terms.length ? { kind: "food", terms } : null
}

/**
 * The window: "in the last month" / "past month" is the last 30 days, "last 3 months" that many, a named span
 * ("last month", "this week", "yesterday") as `parseWhen` reads it, else the last 30 days.
 */
export function nutrientWindow(text: string, now: Date): Window & { stated: boolean } {
  const t = norm(text)
  const today = dateKey(now)
  const back = (days: number, label: string) => ({ from: addDays(today, -(days - 1)), to: today, label, stated: true })
  const n = /\b(?:in the|in|over the|the|past|last) (?:last |past )?(\d+|two|three|four|six|twelve) (week|month|year)s?\b/.exec(t)
  if (n) {
    const count = Number(n[1]) || { two: 2, three: 3, four: 4, six: 6, twelve: 12 }[n[1]!] || 1
    const unit = n[2] === "week" ? 7 : n[2] === "month" ? 30 : 365
    return back(count * unit, `last ${count} ${n[2]}s`)
  }
  if (/\b(in (the )?last|in (the )?past|over the (last|past)|past|this last) month\b/.test(t)) return back(30, "last 30 days")
  if (/\b(in (the )?last|in (the )?past|over the (last|past)|past) week\b/.test(t)) return back(7, "last 7 days")
  if (/\b(in (the )?last|in (the )?past|over the (last|past)|past) year\b/.test(t)) return back(365, "last 365 days")
  if (/\b(ever|all time|in total|overall)\b/.test(t)) return { from: "0000-01-01", to: today, label: "all time", stated: true }
  const named = parseWhen(t, now)
  if (named) return { ...named, stated: true }
  return { ...back(30, "last 30 days"), stated: false }
}

const round = (v: number, digits: number) => {
  const f = 10 ** digits
  return Math.round(v * f) / f
}
const num = (v: number, digits: number) => round(v, digits).toLocaleString("en-US", { maximumFractionDigits: digits })
const amount = (key: NutrientKey, v: number) => {
  const m = metaOf(key)
  // Big gram totals read better as kg; mg past 10,000 as grams.
  if (m.unit === "mg" && v >= 10_000) return `${num(v / 1000, 1)} g`
  return `${num(v, m.digits)} ${m.unit}`
}
const shortDate = (key: string) => new Date(`${key}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })

interface PlateRow {
  /** Absent on an intake entry with no plate (a drink logged as "coffee"). */
  plate?: KitchenPlate
  entry: FoodEntry
  nutrients: Nutrients
  title: string
  /** Food names on the plate (recipe lines included). */
  foods: string[]
  estimated: boolean
  /** Drinks read on it, for caffeine and water. */
  drinks: DrinkRead[]
  /** Caffeine came from the drink table, not a looked-up label. */
  caffeineGuessed: boolean
}

function plateRows(ledger: FoodLedger, win: Window): PlateRow[] {
  const byEntry = new Map(ledger.entries.map((e) => [e.id, e]))
  const foods = new Map(ledger.foods.map((f) => [f.id, f]))
  const resolve = (id: string) => foods.get(id) ?? null
  const out: PlateRow[] = []
  for (const plate of ledger.plates) {
    if (!plate.accepted) continue
    const entry = byEntry.get(plate.entryId)
    if (!entry || entry.date < win.from || entry.date > win.to) continue
    const recipe = plate.recipeId ? ledger.recipes.find((r) => r.id === plate.recipeId) ?? null : null
    const lines = plateGramLines(plate, recipe)
    const names = lines.map((l) => resolve(l.foodId)?.name ?? "").filter(Boolean)
    const title = entry.title?.trim() || recipe?.name || names[0] || "Food"
    const nutrients = { ...nutrientsForPlate(plate, resolve, recipe) }
    const drinks = lines.map((l) => drinkByGrams(resolve(l.foodId)?.name ?? "", l.grams)).filter((d): d is DrinkRead => !!d)
    if (!drinks.length) {
      const byTitle = readDrink(title)
      if (byTitle) drinks.push(byTitle)
    }
    // A label lookup with no caffeine number (most branded drinks) falls back to the drink table.
    const guessed = nutrients.caffeineMg === 0 && drinks.some((d) => d.caffeineMg > 0)
    if (guessed) nutrients.caffeineMg = drinks.reduce((sum, d) => sum + d.caffeineMg, 0)
    out.push({
      plate,
      entry,
      nutrients,
      title,
      foods: recipe ? [recipe.name, ...names] : names,
      estimated: names.some((n) => /\(estimate\)/i.test(n)),
      drinks,
      caffeineGuessed: guessed,
    })
  }
  return out.sort((a, b) => a.entry.date.localeCompare(b.entry.date) || a.entry.startMin - b.entry.startMin)
}

/** Intake entries with no plate (a drink or a dose logged by name), read through the drink table. */
function intakeRows(ledger: FoodLedger, win: Window, all = false): PlateRow[] {
  const plated = new Set(ledger.plates.filter((p) => p.accepted).map((p) => p.entryId))
  const out: PlateRow[] = []
  for (const entry of ledger.entries) {
    if (!entry.intake || plated.has(entry.id) || entry.date < win.from || entry.date > win.to) continue
    const title = entry.title?.trim() || entry.penName?.trim() || ""
    if (!title) continue
    const drink = readDrink(title)
    if (!drink && !all) continue
    const nutrients = sumNutrients([])
    if (drink) nutrients.caffeineMg = drink.caffeineMg
    out.push({ entry, nutrients, title, foods: [], estimated: !!drink, drinks: drink ? [drink] : [], caffeineGuessed: !!drink && drink.caffeineMg > 0 })
  }
  return out
}

const byTime = (a: PlateRow, b: PlateRow) => a.entry.date.localeCompare(b.entry.date) || a.entry.startMin - b.entry.startMin

const stem = (w: string) => (w.endsWith("ies") ? `${w.slice(0, -3)}y` : w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)
const hasTerms = (hay: string, terms: string[]) => {
  const words = norm(hay).replace(/[^a-z0-9 ]/g, " ").split(" ").map(stem)
  return terms.every((t) => words.includes(stem(t)) || norm(hay).includes(t))
}

function lastFoodBefore(ledger: FoodLedger, day: string): string | null {
  const ids = new Set(ledger.plates.filter((p) => p.accepted).map((p) => p.entryId))
  const dates = ledger.entries.filter((e) => ids.has(e.id) && e.date <= day).map((e) => e.date).sort()
  return dates.at(-1) ?? null
}

const yardstick = (key: NutrientKey) => (key === "caffeineMg" ? "suggested daily limit" : LIMITS.has(key) && key !== "fatG" && key !== "carbG" ? "daily limit" : "daily value")

function nothingLogged(ledger: FoodLedger, win: Window & { stated: boolean }, what: string, today: string, drinks = false): NutrientAnswer {
  const last = lastFoodBefore(ledger, today)
  const span = `${win.label} (${shortDate(win.from)}${win.from === win.to ? "" : ` to ${shortDate(win.to)}`})`
  if (drinks) {
    const lines = [`No food or drinks are logged for ${span}, so I can't add up ${what}.`, 'Tell me when you have one ("had a cold brew", "drank 2 glasses of water") and it is counted next time.']
    return { text: lines.join("\n"), evidence: [], plates: 0 }
  }
  const lines = [`No food is logged on the Food book for ${span}, so I can't ${what.startsWith("what ") ? "tell" : "add up"} ${what}.`]
  lines.push(last ? `The last food logged is from ${shortDate(last)}.` : "Nothing has been logged on the Food book yet.")
  lines.push('Tell me what you ate ("log food: oatmeal and a banana for breakfast") and I will look up the numbers, so this can count them.')
  return { text: lines.join("\n"), evidence: [], plates: 0 }
}

function answerNutrients(ledger: FoodLedger, keys: NutrientKey[], perDay: boolean, win: Window & { stated: boolean }, today: string, chart = false): NutrientAnswer {
  const caffeine = keys.includes("caffeineMg")
  const rows = [...plateRows(ledger, win), ...(caffeine ? intakeRows(ledger, win) : [])].sort(byTime)
  const names = keys.map((k) => metaOf(k).label.toLowerCase())
  const what = names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
  if (!rows.length) return nothingLogged(ledger, win, what, today, caffeine)

  const total = sumNutrients(rows.map((r) => r.nutrients))
  const days = [...new Set(rows.map((r) => r.entry.date))].sort()
  const firstDay = win.from === "0000-01-01" ? days[0]! : win.from
  const windowDays = spanDays({ ...win, from: firstDay })
  const span = `${win.label} (${shortDate(firstDay)}${firstDay === win.to ? "" : ` to ${shortDate(win.to)}`})`
  const out: string[] = []

  for (const key of keys) {
    const sum = total[key]
    const avg = sum / days.length
    const dv = DAILY_VALUE[key]
    const head = perDay && days.length > 1 ? `${amount(key, avg)} a day on average` : amount(key, sum)
    out.push(`${metaOf(key).label}, ${span}: ${head}.`)
    if (days.length > 1) {
      const parts = [perDay ? `${amount(key, sum)} in all` : `about ${amount(key, avg)} a day`, `over the ${days.length} day${days.length === 1 ? "" : "s"} with ${caffeine ? "anything" : "food"} logged`]
      out.push(`  ${parts.join(" ")}${dv ? ` (${yardstick(key)} ${amount(key, dv)}, so ${Math.round((avg / dv) * 100)}%)` : ""}.`)
    } else if (windowDays > 1) {
      // One day logged in a longer window: the total is that day's, not the window's (2026-12-13: "55.9 g in the
      // last week, 20% of the daily value" read as a week of eating).
      out.push(`  All of it on ${shortDate(days[0]!)}, the only day with ${caffeine ? "anything" : "food"} logged${dv ? `: ${Math.round((sum / dv) * 100)}% of the ${amount(key, dv)} ${yardstick(key)} for that day` : ""}.`)
    } else if (dv) {
      out.push(`  That is ${Math.round((sum / dv) * 100)}% of the ${amount(key, dv)} ${yardstick(key)}.`)
    }
    // Biggest sources, by entry title.
    const bySource = new Map<string, number>()
    for (const r of rows) bySource.set(r.title, (bySource.get(r.title) ?? 0) + r.nutrients[key])
    const top = [...bySource.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 3)
    if (top.length > 1 && sum > 0) out.push(`  Most from: ${top.map(([n, v]) => `${n} ${amount(key, v)} (${Math.round((v / sum) * 100)}%)`).join(", ")}.`)
    if (sum === 0) out.push(`  None of the plates logged has a ${metaOf(key).label.toLowerCase()} number.`)
  }

  if (chart && windowDays <= 62) {
    const key = keys[0]!
    out.push("", `${metaOf(key).label} a day (${metaOf(key).unit}):`, ...dayBars(firstDay, win.to, (d) => rows.filter((r) => r.entry.date === d).reduce((s, r) => s + r.nutrients[key], 0), (v) => amount(key, v)))
  }

  const missing = windowDays - days.length
  const notes: string[] = [`Counted from ${rows.length} entr${rows.length === 1 ? "y" : "ies"} on ${days.length} of ${windowDays} days.`]
  if (missing > 0) notes.push(`${missing} day${missing === 1 ? " has" : "s have"} ${caffeine ? "nothing" : "no food"} logged, so the real total is higher than this.`)
  const est = rows.filter((r) => r.estimated || (caffeine && r.caffeineGuessed)).length
  if (est) notes.push(`${est} entr${est === 1 ? "y uses" : "ies use"} an estimate${caffeine ? " (caffeine from a typical serving of that drink)" : ""}, not a looked-up label.`)
  if (!win.stated) notes.push("No time was named, so this is the last 30 days.")
  out.push("", notes.join(" "))

  const key = keys[0]!
  const evidence = [
    `${keys.map((k) => `${metaOf(k).label} ${amount(k, total[k])}`).join(" · ")} over ${rows.length} entries, ${win.from === "0000-01-01" ? firstDay : win.from} to ${win.to}`,
    ...days.map((d) => {
      const day = rows.filter((r) => r.entry.date === d)
      return `${d} · ${amount(key, day.reduce((s, r) => s + r.nutrients[key], 0))} · ${day.map((r) => r.title).join(", ")}`.slice(0, 200)
    }),
  ]
  return { text: out.join("\n"), evidence, plates: rows.length }
}

const BAR = 16
const dayName = (key: string) => new Date(`${key}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })

/** One text bar per day, longest = `BAR` blocks; a day with nothing logged says so. Monospace in the chat. */
export function dayBars(from: string, to: string, value: (day: string) => number | null, say: (v: number) => string): string[] {
  const keys: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) keys.push(d)
  const vals = keys.map((d) => value(d))
  const max = Math.max(0, ...vals.map((v) => v ?? 0))
  const width = Math.max(...keys.map((d) => dayName(d).length))
  return keys.map((d, i) => {
    const v = vals[i]
    const label = dayName(d).padEnd(width)
    if (v === null || v <= 0) return `  ${label}  · nothing logged`
    const n = max > 0 ? Math.max(1, Math.round((v / max) * BAR)) : 1
    return `  ${label}  ${"█".repeat(n)}${"░".repeat(BAR - n)}  ${say(v)}`
  })
}

/**
 * "Everything I've eaten in the last week" (with "graph": the bars first): calories a day as text bars, then
 * each day's entries with their calories. Intake entries with no plate are listed too, unpriced.
 */
function answerHistory(ledger: FoodLedger, chart: boolean, win: Window & { stated: boolean }, today: string): NutrientAnswer {
  const rows = [...plateRows(ledger, win), ...intakeRows(ledger, win, true)].sort(byTime)
  if (!rows.length) return nothingLogged(ledger, win, "what you ate", today)
  const days = [...new Set(rows.map((r) => r.entry.date))].sort()
  const firstDay = win.from === "0000-01-01" ? days[0]! : win.from
  const windowDays = spanDays({ ...win, from: firstDay })
  const span = `${win.label} (${shortDate(firstDay)}${firstDay === win.to ? "" : ` to ${shortDate(win.to)}`})`
  const kcalOf = (d: string) => rows.filter((r) => r.entry.date === d && r.plate).reduce((s, r) => s + r.nutrients.kcal, 0)
  const total = sumNutrients(rows.map((r) => r.nutrients))
  const out = [`Everything on the Food book, ${span}: ${rows.length} entr${rows.length === 1 ? "y" : "ies"} on ${days.length} day${days.length === 1 ? "" : "s"}, ${amount("kcal", total.kcal)} in all.`]
  if ((chart || days.length > 1) && windowDays <= 62) out.push("", "Calories a day:", ...dayBars(firstDay, win.to, (d) => (days.includes(d) ? kcalOf(d) || 0.0001 : null), (v) => (v < 1 ? "no numbers" : amount("kcal", v))))
  for (const d of days) {
    out.push("", `${dayName(d)}${days.length > 1 ? ` · ${amount("kcal", kcalOf(d))}` : ""}`)
    for (const r of rows.filter((x) => x.entry.date === d)) {
      const n = r.nutrients
      out.push(r.plate ? `  • ${r.title}: ${amount("kcal", n.kcal)} · P ${num(n.proteinG, 1)} g · C ${num(n.carbG, 1)} g · F ${num(n.fatG, 1)} g${r.estimated ? " (estimate)" : ""}` : `  • ${r.title} (no plate, not priced)`)
    }
  }
  const notes: string[] = []
  const missing = windowDays - days.length
  if (missing > 0) notes.push(`${missing} of ${windowDays} days have no food logged.`)
  const est = rows.filter((r) => r.plate && r.estimated).length
  if (est) notes.push(`${est} entr${est === 1 ? "y uses" : "ies use"} an estimate, not a looked-up label.`)
  if (!win.stated) notes.push("No time was named, so this is the last 30 days.")
  if (notes.length) out.push("", notes.join(" "))
  const evidence = [`${rows.length} entries on ${days.length} days, ${firstDay} to ${win.to} · ${amount("kcal", total.kcal)}`, ...days.map((d) => `${d} · ${amount("kcal", kcalOf(d))} · ${rows.filter((r) => r.entry.date === d).map((r) => r.title).join(", ")}`.slice(0, 200))]
  return { text: out.join("\n"), evidence, plates: rows.length }
}

function answerFood(ledger: FoodLedger, terms: string[], win: Window & { stated: boolean }, today: string): NutrientAnswer | null {
  const ever = { from: "0000-01-01", to: today, label: "all" }
  const all = [...plateRows(ledger, ever), ...intakeRows(ledger, ever, true)].sort(byTime)
  // A food or drink never logged is left to the other lanes (tracking counts, the Ask flow).
  if (!all.some((r) => hasTerms([r.title, ...r.foods].join(" "), terms))) return null
  const rows = [...plateRows(ledger, win), ...intakeRows(ledger, win, true)].sort(byTime).filter((r) => hasTerms([r.title, ...r.foods].join(" "), terms))
  const subject = terms.join(" ")
  const span = `${win.label} (${shortDate(win.from === "0000-01-01" ? all[0]!.entry.date : win.from)} to ${shortDate(win.to)})`
  if (!rows.length) {
    const last = all.filter((r) => hasTerms([r.title, ...r.foods].join(" "), terms)).at(-1)!
    return { text: `None, ${span}. The last "${subject}" on the Food book is ${last.title} on ${shortDate(last.entry.date)}.`, evidence: [], plates: 0 }
  }
  const total = sumNutrients(rows.map((r) => r.nutrients))
  const days = new Set(rows.map((r) => r.entry.date)).size
  const servings = rows.reduce((sum, r) => sum + (r.drinks.length ? r.drinks.reduce((s, d) => s + (d.stated ? d.servings : 1), 0) : 1), 0)
  const said = Math.round(servings * 10) / 10
  const out = [`${rows.length} time${rows.length === 1 ? "" : "s"} on ${days} day${days === 1 ? "" : "s"}, ${span}${said > rows.length ? ` (about ${said} servings)` : ""}.`]
  const plated = rows.filter((r) => r.plate)
  if (plated.length)
    out.push(`The plates add up to ${amount("kcal", total.kcal)}, ${amount("sugarG", total.sugarG)} sugar and ${amount("sodiumMg", total.sodiumMg)} sodium (the whole plate each time, not only the ${subject}).`)
  if (total.caffeineMg > 0) out.push(`Caffeine from them: about ${amount("caffeineMg", total.caffeineMg)}.`)
  if (!win.stated) out.push("No time was named, so this is the last 30 days.")
  const evidence = rows.map((r) => `${r.entry.date} · ${r.title}${r.plate ? ` · ${amount("kcal", r.nutrients.kcal)}` : ""}`)
  return { text: out.join("\n"), evidence, plates: rows.length }
}

const litres = (ml: number) => (ml >= 1000 ? `${num(ml / 1000, 1)} L` : `${Math.round(ml)} ml`)
const cups = (ml: number) => `${num(ml / 240, 1)} cup${Math.abs(ml / 240 - 1) < 0.05 ? "" : "s"}`

function answerWater(ledger: FoodLedger, perDay: boolean, win: Window & { stated: boolean }, today: string): NutrientAnswer {
  const rows = [...plateRows(ledger, win), ...intakeRows(ledger, win)].sort(byTime)
  const water = rows.flatMap((r) => r.drinks.filter((d) => d.kind.water).map((d) => ({ r, d })))
  const other = rows.flatMap((r) => r.drinks.filter((d) => !d.kind.water && d.ml > 0).map((d) => ({ r, d })))
  const firstDay = win.from === "0000-01-01" ? rows[0]?.entry.date ?? today : win.from
  const span = `${win.label} (${shortDate(firstDay)}${firstDay === win.to ? "" : ` to ${shortDate(win.to)}`})`
  if (!water.length && !other.length) {
    return {
      text: [`No water or other drinks are logged for ${span}.`, 'Tell me when you drink some ("drank 2 glasses of water", "32 oz water") and it is counted next time.'].join("\n"),
      evidence: [],
      plates: 0,
    }
  }
  const ml = water.reduce((s, x) => s + x.d.ml, 0)
  const days = [...new Set(water.map((x) => x.r.entry.date))].sort()
  const windowDays = spanDays({ ...win, from: firstDay })
  const out: string[] = []
  if (water.length) {
    const avg = ml / days.length
    out.push(`Water, ${span}: ${perDay && days.length > 1 ? `${litres(avg)} a day on average` : `${litres(ml)} (${cups(ml)})`}, from ${water.length} entr${water.length === 1 ? "y" : "ies"} on ${days.length} day${days.length === 1 ? "" : "s"}.`)
    if (days.length > 1) out.push(`  About ${litres(avg)} (${cups(avg)}) a day on the days you logged water. A common rule of thumb is 8 cups (1.9 L) a day, more when it is hot or you exercise; food and other drinks count too.`)
  } else out.push(`No plain water is logged, ${span}.`)
  if (other.length) {
    const oml = other.reduce((s, x) => s + x.d.ml, 0)
    const kinds = [...new Set(other.map((x) => x.d.kind.label))].slice(0, 4).join(", ")
    out.push(`Other drinks: about ${litres(oml)} more (${kinds}), so about ${litres(ml + oml)} of fluid in all.`)
  }
  const notes: string[] = []
  const missing = windowDays - days.length
  if (water.length && missing > 0) notes.push(`${missing} day${missing === 1 ? " has" : "s have"} no water logged.`)
  if (water.some((x) => !x.d.stated)) notes.push("An entry with no amount counts as one 250 ml glass.")
  if (!win.stated) notes.push("No time was named, so this is the last 30 days.")
  if (notes.length) out.push("", notes.join(" "))
  const evidence = [...water, ...other].sort((a, b) => byTime(a.r, b.r)).map((x) => `${x.r.entry.date} · ${x.r.title} · ${litres(x.d.ml)}${x.d.stated ? "" : " (usual glass)"}`)
  return { text: out.join("\n"), evidence, plates: water.length + other.length }
}

/**
 * "What nutrients am I missing most?": the daily average over the days with food logged, against the daily
 * value. A nutrient counts only when at least half the plates have a number for it, because an estimate or a
 * thin label carries only the main seven and would read as zero. Ceilings (sodium, added sugar, saturated fat,
 * cholesterol) are shown when over, not as gaps.
 */
function answerMissing(ledger: FoodLedger, win: Window & { stated: boolean }, today: string): NutrientAnswer {
  const rows = plateRows(ledger, win)
  if (!rows.length) return nothingLogged(ledger, win, "what you are low on", today)
  const days = [...new Set(rows.map((r) => r.entry.date))].sort()
  const total = sumNutrients(rows.map((r) => r.nutrients))
  const firstDay = win.from === "0000-01-01" ? days[0]! : win.from
  const span = `${win.label} (${shortDate(firstDay)}${firstDay === win.to ? "" : ` to ${shortDate(win.to)}`})`
  const goals: { key: NutrientKey; pct: number; avg: number }[] = []
  const over: { key: NutrientKey; pct: number; avg: number }[] = []
  const unknown: NutrientKey[] = []
  for (const [k, dv] of Object.entries(DAILY_VALUE) as [NutrientKey, number][]) {
    if (k === "carbG" || k === "fatG") continue
    const covered = rows.filter((r) => r.nutrients[k] > 0).length / rows.length
    const avg = total[k] / days.length
    const pct = Math.round((avg / dv) * 100)
    if (LIMITS.has(k)) {
      if (pct > 100) over.push({ key: k, pct, avg })
      continue
    }
    if (covered < 0.5) unknown.push(k)
    else goals.push({ key: k, pct, avg })
  }
  goals.sort((a, b) => a.pct - b.pct)
  const low = goals.filter((g) => g.pct < 100).slice(0, 6)
  const out: string[] = []
  if (low.length) {
    out.push(`Lowest against the daily value, ${span} (a day's average over the ${days.length} day${days.length === 1 ? "" : "s"} with food logged):`)
    for (const g of low) {
      const src = GOOD_SOURCES[g.key]
      out.push(`  ${metaOf(g.key).label}: ${amount(g.key, g.avg)} a day, ${g.pct}% of ${amount(g.key, DAILY_VALUE[g.key]!)}.${src ? ` Found in ${src}.` : ""}`)
    }
  } else if (goals.length) out.push(`Nothing with numbers is under its daily value, ${span}.`)
  else out.push(`The plates logged, ${span}, carry too few numbers to say what is low.`)
  if (over.length) out.push(`Over the daily limit: ${over.sort((a, b) => b.pct - a.pct).map((o) => `${metaOf(o.key).label.toLowerCase()} ${amount(o.key, o.avg)} a day (${o.pct}%)`).join(", ")}.`)
  const met = goals.filter((g) => g.pct >= 100).map((g) => metaOf(g.key).label.toLowerCase())
  if (met.length) out.push(`At or above the daily value: ${met.slice(0, 8).join(", ")}${met.length > 8 ? ` and ${met.length - 8} more` : ""}.`)
  const notes: string[] = []
  if (unknown.length) notes.push(`No numbers on most plates for ${unknown.slice(0, 6).map((k) => metaOf(k).label.toLowerCase()).join(", ")}${unknown.length > 6 ? ` and ${unknown.length - 6} more` : ""}, so those are left out (an estimate carries only calories, macros, sugar, fiber and sodium).`)
  const kcalDay = total.kcal / days.length
  if (kcalDay < 1400) notes.push(`Your logged days average only ${num(kcalDay, 0)} kcal, so some meals are probably not logged and every number here reads low.`)
  const windowDays = spanDays({ ...win, from: firstDay })
  if (windowDays > days.length) notes.push(`${windowDays - days.length} of ${windowDays} days have no food logged and are not counted.`)
  if (!win.stated) notes.push("No time was named, so this is the last 30 days.")
  notes.push("Daily values are the US FDA ones for adults; your own needs can differ.")
  out.push("", notes.join(" "))
  const evidence = [
    `${rows.length} plates on ${days.length} days, ${firstDay} to ${win.to}`,
    ...goals.map((g) => `${metaOf(g.key).label} · ${amount(g.key, g.avg)}/day · ${g.pct}% DV · on ${Math.round((rows.filter((r) => r.nutrients[g.key] > 0).length / rows.length) * 100)}% of plates`),
  ]
  return { text: out.join("\n"), evidence, plates: rows.length }
}

/**
 * The whole lane: read the question, then add it up. Null when the line is not this kind of question.
 * `day` is the person's day (`lib/waking-day.ts`): still up after midnight, "today" and "yesterday" count from
 * the day they woke, and a window ending on it runs on to now.
 */
export function tryNutrients(text: string, ledger: FoodLedger, now: Date, day?: { base: Date; stillUp: boolean }): NutrientAnswer | null {
  const q = readNutrientQuestion(text)
  if (!q) return null
  const base = day?.stillUp ? day.base : now
  const read = nutrientWindow(text, base)
  // Food logged after midnight belongs to this window too; with none, the window ends on the day they woke.
  const afterMidnight = day?.stillUp && read.to === dateKey(base) && ledger.entries.some((e) => e.date === dateKey(now))
  const win = afterMidnight ? { ...read, to: dateKey(now) } : read
  const today = dateKey(now)
  if (q.kind === "missing") return answerMissing(ledger, win, today)
  if (q.kind === "water") return answerWater(ledger, q.perDay, win, today)
  if (q.kind === "history") return answerHistory(ledger, q.chart, win, today)
  return q.kind === "nutrient" ? answerNutrients(ledger, q.keys, q.perDay, win, today, q.chart) : answerFood(ledger, q.terms, win, today)
}
