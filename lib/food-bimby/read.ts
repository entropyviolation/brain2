/**
 * lib/food-bimby/read.ts — Is this line about food eaten, and what was eaten
 *
 * `looksLikeFoodLog` is code: the line asks for food tracking or nutrition, or names eating and two foods.
 * `MEALS_SCHEMA` / `MEALS_SYSTEM` ask the local model to turn the line into meals, each with its
 * ingredients in grams and a nutrition guess for the amount eaten. Models think in servings, so the guess is a
 * total, and code turns it into per-100 g; calories the person stated win. The guess only checks (and, with no
 * hit, stands in for) a lookup.
 * `readMealsReply` cleans what the model said. `readMealsInCode` is the no-model reading.
 * Pure: no stores, no network.
 */

import { gramsFromMeasure, parseIngredientLine } from "@/lib/kitchen-ingredient-list"

export type MealKind = "meal" | "snack" | "drink"

export interface Per100Guess {
  kcal: number
  proteinG: number
  carbG: number
  fatG: number
  sugarG: number
  fiberG: number
  sodiumMg: number
}

export interface EatenPart {
  /** What the person called it. */
  name: string
  /** Words for a nutrition search, brand first when there is one (“POM Wonderful 100% pomegranate juice”). */
  search: string
  /** The amount in their words (“1 can”, “a splish”, “4 thick strips”). */
  amount: string
  /** The model's gram (or ml) estimate for the whole amount eaten. */
  grams: number
  /** The model's guess, per 100 g. Checks a lookup; stands in when nothing is found. */
  guess: Per100Guess | null
}

export interface EatenMeal {
  title: string
  /** 0 today, -1 yesterday, -2 the day before. */
  dayOffset: number
  /** Minutes past midnight when the line says a time; null when it does not. */
  minute: number | null
  kind: MealKind
  /** Made at home from the parts: kept as a recipe card. */
  homemade: boolean
  /** Servings the whole batch makes (homemade only). */
  batchServings: number
  /** Servings of the batch eaten. */
  servingsEaten: number
  parts: EatenPart[]
  /** The person's own words about it (“turned out really good, would make again”). */
  note: string
}

export interface MealsReading {
  eaten: EatenMeal[]
  /** Food named as a plan, not eaten yet (“the plan with this rice is …”). Not logged. */
  planned: string[]
}

const ASKS_TRACKING =
  /\b(?:food\s+(?:track(?:ing|er)?|log|diary|journal)|(?:log|track|record)\s+(?:all\s+)?(?:of\s+)?(?:this|that|these|the|my|what\s+i)\s*(?:food|meals?|eat(?:en)?|ate)?|nutrition(?:al)?(?:\s+(?:info|facts|breakdown|data))?|calories|kcal|macros)\b/i
const EAT_WORD = /\b(?:ate|eaten|eat|eating|had|have\s+had|drank|drink|snacked|munched|devoured|finished)\b/i
/** Common foods and drinks. Two of them with an eating word is a food log. */
const FOOD_WORD =
  /\b(?:soup|stew|salad|sandwich|burger|pizza|pasta|ravioli|noodles?|ramen|rice|bread|toast|bagel|eggs?|bacon|sausage|ham|chicken|beef|steak|pork|fish|tuna|salmon|shrimp|tofu|beans?|potato(?:es)?|fries|corn|cheese|cheddar|mozzarella|yogurt|milk|cream|butter|oil|apple|banana|berries|orange|grapes|avocado|tomato(?:es)?|onions?|garlic|carrots?|broccoli|spinach|cereal|oats|oatmeal|granola|chips|crackers|cookies?|cake|candy|chocolate|ice\s+cream|juice|soda|coke|pepsi|sprite|red\s?bulls?|monster|coffee|latte|tea|smoothie|beer|wine|burrito|taco|sushi|curry|dumplings?|kewpie|mayo|sauce|broth)\b/gi

/**
 * A verb that only means eating, then what was eaten: "just ate 4 mini snickers", "snacked on almonds".
 * 2026-12-04: "just ate 4 mini snickers and .4 of a log of honey truffle goat cheese" named one listed food
 * (cheese), missed the two-food rule, and was only logged. Snickers is in no list; the verb is enough.
 */
const ATE_THING =
  /\b(?:ate|eaten|snacked\s+on|munched(?:\s+on)?|devoured|scarfed(?:\s+down)?|wolfed(?:\s+down)?|chowed\s+down\s+on|polished\s+off)\s+(?!up\b|out\b|nothing\b|anything\b|too\b|so\b|yet\b|today\b|enough\b|it\s+(?:up|all\s+up)\b|shit\b|my\s+(?:time|day|words)\b)(?:[^\s.,!?;]+)/i
/** "haven't eaten", "didn't eat", "need to eat": not food eaten. */
const NOT_ATE = /\b(?:haven'?t|have\s+not|hasn'?t|didn'?t|did\s+not|never|not|need\s+to|should|gonna|going\s+to|want\s+to|wanna|will|about\s+to|plan\s+to)\s+(?:have\s+|even\s+|really\s+)?(?:ate|eaten|eat)\b/i
/** "had 2 eggs", "had pizza for lunch": a softer eating word with a listed food within three words of it. */
const EAT_NEAR_FOOD = new RegExp(`${EAT_WORD.source}\\s+(?:[^\\s.,!?;]+\\s+){0,3}${FOOD_WORD.source}`, "i")

/**
 * A request about food already logged, not food to log: "give me a graph of everything ive eaten in the last
 * week", "show me what I ate yesterday", "list my meals this week". 2026-12-13: the graph ask hit `ATE_THING`
 * ("eaten in"), was read as food, found nothing to price, and said "nothing is logged". The Nutrient BIMBY
 * answers these.
 */
export const ASKS_FOR_FOOD =
  /^(?:(?:can|could|would)\s+you\s+|please\s+|pls\s+)?(?:(?:give|show|send|make|draw|list|graph|chart|plot|pull\s+up|tell)\b(?:(?!\b(?:log|track|record|add|file)\b).)*\b(?:ate|eaten|eat|had|drank|food|meals?|calories|diet)\b|(?:what|which|how\s+much|how\s+many)\b[^:]*\b(?:did|have|has)\s+i\b|(?:what|which)\s+(?:i'?ve|i\s+have)\s+(?:eaten|had)\b(?![^:]*:))/i

/** "Just ate", "just had", "rn": eaten moments ago. */
export const JUST_NOW = /\b(?:just\s+(?:ate|had|finished|drank|snacked)|right\s+now|rn)\b/i

/**
 * Food timed by a wake that already happened: "a black coffee around the time I woke up". Minutes from the
 * wake (after +15, before -10), or null. Not a wake report: the Filing BIMBY leaves it alone too.
 */
export function wakeAnchor(text: string): number | null {
  const m = WAKE_ANCHOR.exec(text)
  if (!m) return null
  return /after|once/i.test(m[1]!) ? 15 : /before/i.test(m[1]!) ? -10 : 0
}

export const WAKE_ANCHOR =
  /\b(around|about|at|right\s+after|after|soon\s+after|just\s+after|before|once|when)\s+(?:the\s+time\s+(?:that\s+)?)?(?:i|we)\s+(?:first\s+)?(?:woke|got)\s+up\b/i

/** True when the line is about food eaten and should be looked up and logged. */
export function looksLikeFoodLog(raw: string): boolean {
  const text = raw.trim()
  if (text.length < 6) return false
  if (/\?\s*$/.test(text) && !ASKS_TRACKING.test(text)) return false
  if (ASKS_FOR_FOOD.test(text)) return false
  const foods = new Set((text.match(FOOD_WORD) ?? []).map((w) => w.toLowerCase()))
  if (ASKS_TRACKING.test(text) && (EAT_WORD.test(text) || foods.size >= 1)) return true
  if (ATE_THING.test(text) && !NOT_ATE.test(text)) return true
  if (!EAT_WORD.test(text)) return false
  // "just had two truffles and three chicken wings": counted things eaten, one of them a listed food, though
  // not within three words of the verb (2026-12-13). "had two meetings" names no food; "had a call … cheese
  // shop" has no count.
  if (foods.size >= 1 && ATE_COUNTED.test(text)) return true
  return foods.size >= 2 || (EAT_NEAR_FOOD.test(text) && !NOT_ATE.test(text))
}

const ATE_COUNTED = /\b(?:just\s+)?(?:had|ate)\s+(?:two|three|four|five|six|seven|eight|a\s+couple(?:\s+of)?|a\s+few|\d+)\s+\p{L}/iu

// ---------------------------------------------------------------- the model

/**
 * The guess is seven numbers in a fixed order, not seven named keys: a day of food is fifteen or more parts,
 * and named keys pushed the answer past the token cap (2026-11-22, "gave cut-off JSON").
 */
const GUESS_SCHEMA = { type: "array", items: { type: "number" }, minItems: 7, maxItems: 7 }

export const MEALS_SCHEMA = {
  type: "object",
  properties: {
    eaten: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          dayOffset: { type: "integer" },
          minute: { type: ["integer", "null"] },
          kind: { type: "string", enum: ["meal", "snack", "drink"] },
          homemade: { type: "boolean" },
          batchServings: { type: "number" },
          servingsEaten: { type: "number" },
          note: { type: "string" },
          parts: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                search: { type: "string" },
                amount: { type: "string" },
                grams: { type: "number" },
                total: GUESS_SCHEMA,
                statedKcal: { type: "number" },
              },
              required: ["name", "search", "amount", "grams", "total", "statedKcal"],
            },
          },
        },
        required: ["title", "dayOffset", "minute", "kind", "homemade", "batchServings", "servingsEaten", "note", "parts"],
      },
    },
    planned: { type: "array", items: { type: "string" } },
  },
  required: ["eaten", "planned"],
}

export const MEALS_SYSTEM = [
  "You read what a person says they ate and turn it into a food log. Reply with JSON only.",
  "eaten: one entry per dish or drink they actually ate or drank. A drink with calories (juice, soda, energy drink) is its own entry, kind drink.",
  "dayOffset: 0 today, -1 yesterday, -2 the day before yesterday. When they list days in order, follow that order: \"everything I ate today, yesterday and the day before: A ... next day B ... tonight C\" means A is -2, B is -1, C is 0. When no day is said, 0.",
  "A named day is its offset from today: on 2026-12-04, \"on nov 30\" or \"monday\" (Nov 30) is -4.",
  "Offsets count from the day the first line below names as dayOffset 0. Read \"today\", \"yesterday\" and \"the day before\" from that day, not from the calendar.",
  "minute: minutes after midnight only if a clock time is said, else null.",
  "homemade: true for something they cooked from parts (a soup they made). Then parts are the recipe's ingredients for the whole batch, batchServings is how many servings the batch makes (guess 4 if unsure), and servingsEaten is how many of those they ate (all of it = batchServings).",
  "Separate foods are separate entries: \"had some ramen and a few bites of sweet potato\" is two entries. Only food eaten \"with\" a dish, or added to it, is a part of that dish.",
  "title: a short clean name with the brand in its usual spelling (\"Tony's Chocolonely milk chocolate\", not \"milk chocolate tony's chocolate bar\").",
  "For a bought dish they added things to, parts are the dish plus each addition. Food eaten \"with\" something is a part of that same entry (\"rice with tinned fish, kewpie and sauce\" is one entry of four parts). For a single item, one part.",
  "parts.grams: your best estimate of the grams (or ml) eaten for that amount. Use real package sizes: a standard can of corn is about 432 g with liquid, a medium Yukon Gold potato about 170 g, one thick-cut bacon strip about 28 g raw, a splash of cream about 15 g, a 12 oz soda can or Mexican Coke bottle 355 ml, an 8.4 oz Red Bull 250 ml, a large POM juice bottle 1420 ml (48 oz), a Target refrigerated ravioli container about 255 g, a mini candy bar (Snickers Minis, Butterfinger mini) about 9 g and 42 kcal, a fun size bar about 17 g and 80 kcal, a goat cheese log 113 g (4 oz), a full-size chocolate bar about 100 g (a Tony's Chocolonely bar 180 g, a Hershey's bar 43 g), a restaurant curry about 350 g plus 150 g rice, a black coffee 240 ml and about 2 kcal. \"Most of\" is about three quarters of the whole, \"half\" half, \"a little bit\" or \"a few bites\" about 30 to 60 g. Multiply by the count: \"4 mini snickers\" is 4 × 9 g = 36 g, about 170 kcal, and amount says \"4 minis\".",
  "search names the dish, not a sauce or paste for it: panang curry searches \"panang curry with chicken\", not \"panang curry sauce\".",
  "Say uncooked or dry in search when the amount is uncooked (\"1 cup uncooked rice\" searches \"rice white raw\", about 185 g and 680 kcal).",
  "parts.search: words for a nutrition database search, brand first when said (\"POM Wonderful 100% pomegranate juice\", \"Red Bull apple\", \"Mexican Coca-Cola\", \"Good & Gather pumpkin goat cheese ravioli\", \"bacon raw\", \"heavy whipping cream\"). Plain names, no amounts.",
  "parts.total: your best nutrition estimate for the whole amount eaten of that part, as on a label times the count, as seven numbers in this order: [kcal, protein g, carb g, fat g, sugar g, fiber g, sodium mg]. Two 8.4 oz Red Bulls are about 220 kcal; a 48 oz bottle of pomegranate juice about 960 kcal.",
  "Check each total against its grams: most dishes are 1 to 3 kcal per gram (mac salad about 2, ice cream about 2.3), candy and cheese 4 to 5, oil 9. A few bites is about 30 g.",
  "parts.statedKcal: total calories the person said for that part (\"2 Mexican Cokes, 150 calorie ones\" is 300), else 0.",
  "note: their own words about how it was or wanting to keep the recipe, else empty.",
  "planned: food they say they will eat or plan to eat, not eaten yet, each as a short phrase. Food is either eaten or planned, never both: \"tonight ate rice\" is eaten and planned is empty.",
].join("\n")

const num = (v: unknown, fallback = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : fallback)
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "")

const GUESS_KEYS = ["kcal", "proteinG", "carbG", "fatG", "sugarG", "fiberG", "sodiumMg"] as const

/**
 * The model's total for the amount eaten, as per 100 g. A stated calorie count rescales the whole guess
 * (a macro-free guess keeps only the stated calories). Null when there is nothing usable.
 */
/** Foods that can hold over 4 kcal a gram. Anything else guessed that high was guessed per serving. */
const DENSE_FOOD =
  /\b(?:oil|butter|ghee|lard|nuts?|almonds?|peanuts?|cashews?|pecans?|walnuts?|pistachios?|seeds?|chocolate|candy|candies|snickers|butterfingers?|twix|reese'?s|kit\s*kat|m&ms?|bars?|chips?|crisps|cheese|bacon|cookies?|crackers?|fluff|marshmallows?|mayo|mayonnaise|granola|jerky|sugar|honey|meringues?|cereal|powder|dried|pretzels?|popcorn|cake|pastry|croissant|donuts?|doughnuts?)\b/i

export function guessPer100(total: unknown, grams: number, statedKcal = 0, name = ""): Per100Guess | null {
  if (grams <= 0) return null
  // Seven numbers in `GUESS_KEYS` order, or (older answers, tests) an object with those keys.
  const t: Record<string, unknown> = Array.isArray(total)
    ? Object.fromEntries(GUESS_KEYS.map((k, i) => [k, total[i]]))
    : total && typeof total === "object"
      ? (total as Record<string, unknown>)
      : {}
  const row = Object.fromEntries(GUESS_KEYS.map((k) => [k, Math.max(0, num(t[k]))])) as unknown as Per100Guess
  if (statedKcal > 0) {
    const scale = row.kcal > 0 ? statedKcal / row.kcal : 0
    for (const k of GUESS_KEYS) row[k] = scale ? row[k] * scale : 0
    row.kcal = statedKcal
  }
  if (!total && statedKcal <= 0) return null
  const per = Object.fromEntries(GUESS_KEYS.map((k) => [k, (row[k] * 100) / grams])) as unknown as Per100Guess
  // Nothing holds more than 900 kcal in 100 g (pure fat): a bigger guess is wrong.
  if (per.kcal > 900) return null
  // 2026-12-04: the local model gave a serving's numbers for a small amount ("crawfish claws, ~20 g: 100 kcal",
  // "mac salad, ~30 g: 150 kcal"), 5 kcal a gram. For a food that is not fat- or sugar-dense, such a row is
  // read as per 100 g, the size it was most likely guessed at.
  if (statedKcal <= 0 && name && per.kcal > 400 && !DENSE_FOOD.test(name) && row.kcal <= 400) return row
  return per
}

/** The model's answer, cleaned. Empty when it said nothing usable. */
export function readMealsReply(raw: unknown): MealsReading {
  const out: MealsReading = { eaten: [], planned: [] }
  if (!raw || typeof raw !== "object") return out
  const body = raw as { eaten?: unknown; planned?: unknown }
  for (const m of Array.isArray(body.eaten) ? body.eaten : []) {
    if (!m || typeof m !== "object") continue
    const meal = m as Record<string, unknown>
    const parts: EatenPart[] = []
    for (const p of Array.isArray(meal.parts) ? meal.parts : []) {
      if (!p || typeof p !== "object") continue
      const part = p as Record<string, unknown>
      const name = str(part.name)
      const grams = num(part.grams)
      // Plain water carries nothing to count.
      if (!name || grams <= 0 || grams > 5000 || /^(?:some\s+)?(?:tap\s+)?water$/i.test(name)) continue
      parts.push({ name, search: str(part.search) || name, amount: str(part.amount).replace(/[{}[\]]/g, "").trim(), grams: Math.round(grams), guess: guessPer100(part.total, grams, num(part.statedKcal), `${name} ${str(part.search)}`) })
    }
    if (!parts.length) continue
    const kind = meal.kind === "drink" || meal.kind === "snack" ? meal.kind : "meal"
    const homemade = meal.homemade === true && parts.length > 1
    const batch = Math.max(1, Math.min(24, num(meal.batchServings, 1)))
    const minute = typeof meal.minute === "number" && meal.minute >= 0 && meal.minute < 1440 ? Math.round(meal.minute) : null
    out.eaten.push({
      title: str(meal.title) || parts.map((p) => p.name).slice(0, 3).join(", "),
      dayOffset: Math.max(-14, Math.min(0, Math.round(num(meal.dayOffset)))),
      minute,
      kind,
      homemade,
      batchServings: homemade ? batch : 1,
      servingsEaten: homemade ? Math.max(0.25, Math.min(batch, num(meal.servingsEaten, batch))) : 1,
      parts,
      note: str(meal.note),
    })
  }
  // The model sometimes repeats eaten food under planned. A plan whose words are all eaten words is dropped.
  const eatenWords = new Set(out.eaten.flatMap((m) => [m.title, m.note, ...m.parts.flatMap((p) => [p.name, p.search, p.amount])]).flatMap(contentWords))
  for (const p of Array.isArray(body.planned) ? body.planned : []) {
    const said = str(p)
    const words = contentWords(said)
    if (!said || (words.length && words.every((w) => eatenWords.has(w)))) continue
    out.planned.push(said)
  }
  return out
}

const FILLER = new Set(["some", "with", "eat", "ate", "the", "and", "this", "that", "plan", "will", "later", "tonight", "cup", "cups", "uncooked", "cooked", "can", "tin", "bit"])

function contentWords(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/(?:es|s)$/, ""))
    .filter((w) => w.length > 2 && !FILLER.has(w))
}

// ---------------------------------------------------------------- a stated date

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
const AGO_NUM: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, "a few": 3, few: 3, "a couple": 2, "a couple of": 2, couple: 2 }

/** Whole calendar days from `day` to `now`, local time. */
function daysBack(day: Date, now: Date): number {
  const a = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const b = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()
  return Math.round((a - b) / 86_400_000)
}

/** The most recent past day with this month and date: "dec 30" said on Jan 2 is last year's. */
function lastDate(month: number, date: number, now: Date): Date | null {
  if (month < 0 || month > 11 || date < 1 || date > 31) return null
  const d = new Date(now.getFullYear(), month, date)
  if (d.getMonth() !== month) return null
  return daysBack(d, now) < 0 ? new Date(now.getFullYear() - 1, month, date) : d
}

/**
 * The day offset the line states outright, or null. Only a calendar date ("dec 1", "december 1st", "12/1") or a
 * count back ("3 days ago") counts, and only when every one the line names is the same day, 0 to 14 days back.
 * Why: on 2026-12-04 "on tuesday dec 1 I ate a whole tub of …" came back from the model as -4 (Mon, Nov 30); a
 * date in the line is arithmetic, not a reading.
 */
export function statedDayOffset(text: string, now: Date): number | null {
  const found = new Set<number>()
  const monthDay = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?!\s*(?:am\b|pm\b|oz\b|g\b|%))/gi
  for (const m of text.matchAll(monthDay)) {
    const d = lastDate(MONTHS.indexOf(m[1]!.toLowerCase().slice(0, 3)), Number(m[2]), now)
    if (d) found.add(0 - daysBack(d, now))
  }
  for (const m of text.matchAll(/(?<![\d/.])(\d{1,2})\/(\d{1,2})(\/(?:\d{2}|\d{4}))?(?![\d/])/g)) {
    // "1/4 of a container" is a fraction: a small one is a date only after "on" or with a year.
    const [a, b] = [Number(m[1]), Number(m[2])]
    if (a < b && b <= 8 && !m[3] && !/\bon\s*$/i.test(text.slice(0, m.index))) continue
    const d = lastDate(a - 1, b, now)
    if (d) found.add(0 - daysBack(d, now))
  }
  for (const m of text.matchAll(/\b(\d{1,2}|a few|a couple(?: of)?|few|couple|a|one|two|three|four|five|six|seven)\s+days?\s+ago\b/gi)) {
    const n = Number(m[1]) || AGO_NUM[m[1]!.toLowerCase()]
    if (n) found.add(0 - n)
  }
  if (found.size !== 1) return null
  const off = [...found][0]!
  return off <= 0 && off >= -14 ? off : null
}

/** A line that states one date puts a one-day reading on that day. A reading over several days is left as read. */
export function onStatedDay(reading: MealsReading, text: string, now: Date): MealsReading {
  const off = statedDayOffset(text, now)
  if (off === null || !reading.eaten.length) return reading
  if (new Set(reading.eaten.map((m) => m.dayOffset)).size !== 1 || reading.eaten[0]!.dayOffset === off) return reading
  return { ...reading, eaten: reading.eaten.map((m) => ({ ...m, dayOffset: off })) }
}

// ---------------------------------------------------------------- no model

const DAY_WORD: [RegExp, number][] = [
  [/\b(?:day\s+before\s+yesterday|two\s+days\s+ago)\b/i, -2],
  [/\byesterday\b/i, -1],
]

/** Words past this, or more than one sentence, are more than a comma split can read (several days, a plan, a recipe). */
export const CODE_MAX_WORDS = 25

/** True when the no-model reading can be trusted with the line: one sentence, a short list of foods. */
export function codeCanRead(raw: string): boolean {
  const text = raw.replace(/\bPLEASE\b[\s\S]*$/i, "").trim()
  const sentences = text.split(/[.!?]+\s+(?=\S)/).filter((s) => s.trim().length > 2)
  return sentences.length <= 1 && text.split(/\s+/).length <= CODE_MAX_WORDS && !/\b(?:plan|will|going\s+to|later|tomorrow)\b/i.test(text)
}

/**
 * The line read with no model, for short lines only (`codeCanRead`): split on commas, "and", "also", "as well as"; each piece one food,
 * all on one plate on the day a day word names (today otherwise). Amounts become grams only when written
 * as a weight or a spoon; a bare count is one 100 g portion.
 */
export function readMealsInCode(raw: string, now = new Date()): MealsReading {
  const text = raw.replace(/\bPLEASE\b[\s\S]*$/i, "").trim()
  if (!codeCanRead(text)) return { eaten: [], planned: [] }
  const dayOffset = DAY_WORD.find(([re]) => re.test(text))?.[1] ?? statedDayOffset(text, now) ?? 0
  const pieces = text
    .replace(/^(?:today\s+|yesterday\s+)?(?:i\s+)?(?:ate|had|eaten|drank)\s+/i, "")
    .split(/\s*(?:,|;|\band\b|\balso\s+had\b|\balso\b|\bas\s+well\s+as\b|\bplus\b|\bwith\b)\s*/i)
    .map((p) => p.replace(/^(?:a|an|some|the)\s+/i, "").replace(/[.!]+$/, "").trim())
    .filter((p) => p.length >= 2 && p.length <= 60)
  const parts: EatenPart[] = []
  for (const piece of pieces) {
    const parsed = parseIngredientLine(piece)
    const name = parsed?.query?.trim() || piece
    const grams = (parsed ? gramsFromMeasure(parsed.quantity, parsed.unit) ?? parsed.gramsGuess : null) ?? 100 * (parsed?.quantity && parsed.unit === "count" ? parsed.quantity : 1)
    parts.push({ name, search: name, amount: piece, grams: Math.round(grams), guess: null })
  }
  if (!parts.length) return { eaten: [], planned: [] }
  return {
    eaten: [{ title: parts.map((p) => p.name).slice(0, 3).join(", "), dayOffset, minute: null, kind: "meal", homemade: false, batchServings: 1, servingsEaten: 1, parts, note: "" }],
    planned: [],
  }
}
