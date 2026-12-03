/**
 * lib/wants-bimby/parse.ts — The Wants BIMBY's reader: a question about things you want or need to buy
 *
 * Pure. "what are big expensive things i want?", "what do I want to buy?", "show me my wishlist",
 * "what cheap stuff do I need?". On 2026-12-01 the first of these was read as a cooking question
 * ("things i want" matched the Kitchen BIMBY's recall) and answered with 54 cooking ideas.
 */

export type WantSize = "big" | "small"
export interface WantsAsk {
  size: WantSize | null
  /** "on amazon", "at target": the store, as a key of `STORES`. */
  store?: string
  /** "for the bathroom", "for the house": a key of `ROOMS`. */
  room?: string
}

const ASK =
  /^(?:what|which|whats|what's|show|list|any|remind me|tell me|give me|pull up|how many|do i have|have i|my|all|name)\b|\?\s*$/i
/** A bare "get" or "own" is not a want: "what things did I get done", "what do I own". */
const WANT =
  /\b(?:want(?:ed|ing|s)?|wanna|wish(?:ing|es)?|wishlist|need(?:ed|s)?|buy|purchase|splurge|sav(?:e|ing) up|look(?:ing)? for|shop(?:ping)? for)\b|\b(?:should|could|can|to)\s+(?:i\s+)?(?:get|grab|pick up)\b/i
const THINGS = /\b(?:things?|stuff|items?|purchases?|wishlist|wish list|wants|needs|gear)\b/i
/** "Own" and "have" are left out: "what books do I want to own" is the List Show BIMBY's. */
const BUY_AFTER = /\b(?:want(?:ed)?|wanna|need(?:ed)?|wish(?:ing)?)\s+(?:to\s+)?(?:buy|get|order|purchase|splurge|save up)\b/i
/** "want to <verb>": only verbs of getting a thing. "things I want to do" is not a purchase. */
const WANT_TO = /\b(?:want(?:ed)?|wanna|need(?:ed)?|wish(?:ing)?|meant|planning|going)\s+to\s+(\w+)/i
const GET_VERBS = /^(?:buy|get|order|purchase|splurge|save|grab|pick|look|shop)$/i
/** "what books do I want to buy": a noun of its own names a list (List Show), not every want. */
const OWN_NOUN = /^(?:what|which)\s+(?:kind of\s+|kinds of\s+)?([a-z]+)\s+(?:do|did|should|could|would|am|have)\b/i
const POOL_NOUN = /^(?:things?|stuff|items?|purchases?|gear|big|bigger|biggest|large|expensive|pricey|cheap|small|little|major|fancy|else|more|other|kind|kinds|do|should)$/i

export const BIG = /\b(?:big|bigger|biggest|large|huge|expensive|pricey|priciest|costly|major|splurges?|luxury|luxurious|big[- ]ticket|investments?|high[- ]end|fancy)\b/i
export const SMALL = /\b(?:small|smaller|little|cheap|cheaper|cheapest|inexpensive|affordable|tiny|under \$?\d+)\b/i

/**
 * Stores that are not for food: what each name looks like, and what kinds of thing it sells (`dept`). A grocery
 * store, Costco and Trader Joe's stay with the Kitchen BIMBY. `null` sells every kind read (`deptOf`). `online` is said "on".
 */
export const STORES: Record<string, { re: RegExp; sells: Dept[] | null; online?: true }> = {
  Amazon: { re: /\bamazon\b/i, sells: null, online: true },
  Target: { re: /\btarget\b/i, sells: ["home", "kitchen", "bath", "cleaning", "beauty", "clothes", "craft", "tech"] },
  Walmart: { re: /\bwalmart\b/i, sells: ["home", "kitchen", "bath", "cleaning", "beauty", "clothes", "craft", "tech"] },
  IKEA: { re: /\bikea\b/i, sells: ["home", "kitchen", "bath"] },
  Temu: { re: /\btemu\b/i, sells: ["home", "kitchen", "bath", "clothes", "craft", "beauty"], online: true },
  "TikTok Shop": { re: /\btik ?tok(?: shop)?\b/i, sells: ["beauty", "clothes", "home", "craft"], online: true },
  "Home Depot": { re: /\bhome ?depot\b/i, sells: ["tools", "cleaning", "home"] },
  "Lowe's": { re: /\blowe'?s\b/i, sells: ["tools", "cleaning", "home"] },
  Etsy: { re: /\betsy\b/i, sells: ["craft", "home", "clothes"], online: true },
  eBay: { re: /\bebay\b/i, sells: null, online: true },
  Sephora: { re: /\bsephora\b/i, sells: ["beauty", "perfume"] },
  Ulta: { re: /\bulta\b/i, sells: ["beauty"] },
  "Best Buy": { re: /\bbest ?buy\b/i, sells: ["tech"] },
  Michaels: { re: /\bmichaels\b/i, sells: ["craft"] },
  "Hobby Lobby": { re: /\bhobby lobby\b/i, sells: ["craft", "home"] },
  HomeGoods: { re: /\b(?:home ?goods|tj ?maxx|marshalls)\b/i, sells: ["home", "kitchen", "bath"] },
  Muji: { re: /\bmuji\b/i, sells: ["home", "craft", "kitchen"] },
  Daiso: { re: /\bdaiso\b/i, sells: ["home", "kitchen", "craft", "cleaning"] },
  "Guitar Center": { re: /\bguitar center\b/i, sells: ["music"] },
  "an antique store": { re: /\b(?:antique|thrift|vintage)(?: store| shop)?s?\b/i, sells: ["home"] },
}

/** Rooms: the words that name one, and what a thing for it is called. */
export const ROOMS: Record<string, { re: RegExp; things: RegExp }> = {
  bathroom: { re: /\b(?:bath ?room|bath)\b/i, things: /\b(?:bath\w*|shower|toilet|bidet|(?<!paper )towels?|sink|loofa|toothbrush|soap)\b/i },
  kitchen: { re: /\bkitchen\b/i, things: /\b(?:kitchen|pans?|pots?|kettle|ramekins?|thermom\w*|spoons?|knives|knife|cutting board|microwave|blender|dish\w*|paper towels?|sous vide|baking|bread pan)\b/i },
  bedroom: { re: /\bbed ?room\b/i, things: /\b(?:bed\w*|night ?stands?|dresser|pillows?|sheets|closet|wardrobe)\b/i },
  "living room": { re: /\bliving ?room\b/i, things: /\b(?:living room|couch|sofa|lamps?|coffee table|tv|rugs?)\b/i },
  "music area": { re: /\b(?:music (?:area|room|corner)|studio)\b/i, things: /\b(?:music|guitar|omnichord|synth\w*|daft punk|amp|speakers?)\b/i },
  office: { re: /\b(?:office|desk)\b/i, things: /\b(?:desk|office|monitor|chair|printer|notebooks?|pens?)\b/i },
  house: { re: /\b(?:house|home|apartment|place)\b/i, things: /\b(?:house|home|wall|shel(?:f|ves)|curtains?|rugs?|mirrors?|lamps?|storage|vacuum|dehumid\w*|swiffer|clean\w*|bleach|lysol)\b/i },
}

export type Dept = "home" | "kitchen" | "bath" | "cleaning" | "beauty" | "clothes" | "craft" | "tech" | "tools" | "music" | "perfume"

/** What kind of thing a title is, for "could get it there". Null for anything not read. */
const DEPTS: [Dept, RegExp][] = [
  ["perfume", /\b(?:perfume|parfum|essential oils?|fragrance|absolute|dilution|co₂|scent|bergamot|vetiver|cedarwood|jasmine|ylang)\b/i],
  ["music", /\b(?:guitar|omnichord|synth\w*|piano|amp|daft punk)\b/i],
  ["tech", /\b(?:printer|cricut|raspberry pi|screen|monitor|camera|phone|laptop|speakers?|headphones|charger|cables?|cords?|chords?|robot\w*)\b/i],
  ["tools", /\b(?:drill|stud ?finder|wd ?40|glue|tools?|screws?|curtain rod|shoe goo)\b/i],
  ["cleaning", /\b(?:clean\w*|bleach|lysol|disinfect\w*|sponges?|swiffer|vacuum|rags?|spray bottles?|buckets?)\b/i],
  ["bath", /\b(?:bath\w*|shower|toilet|bidet|(?<!paper )towels?)\b/i],
  ["kitchen", /\b(?:kitchen|pans?|pots?|kettle|ramekins?|thermom\w*|spoons?|sandwich bags|paper towels?|deli cups)\b/i],
  ["beauty", /\b(?:brow|makeup|eyeshadows?|skincare|shampoo|soap|scrub|exfoliat\w*|nair|hair|lotion|nail)\b/i],
  ["clothes", /\b(?:socks?|tights|shoes|boots|sneakers|birkenstocks|belt|clothes|underwear|bikini|sunglasses|wallet|bangles|cuffs|jewel\w*|hoops)\b/i],
  ["craft", /\b(?:beads?|charms?|clay|paint|brush|sticker\w*|journals?|notebooks?|pens?|candle mold|labels?|markers?|stuff for)\b/i],
  ["home", /\b(?:shel(?:f|ves)|bookshel\w*|rugs?|mirrors?|lamps?|curtains?|table|night ?stands?|dresser|storage|boxes|containers|rack|holder|mat|bench|tapestr\w*|art|bird feeder|globe|dehumid\w*|candles?)\b/i],
]

export function deptOf(title: string): Dept | null {
  const head = title.toLowerCase().split("(")[0]!
  for (const [dept, re] of DEPTS) if (re.test(head)) return dept
  return null
}

function readStore(one: string): { store: string; rest: string } | null {
  for (const [name, { re }] of Object.entries(STORES)) {
    const m = re.exec(one)
    if (m) return { store: name, rest: one.replace(m[0], " ") }
  }
  return null
}

function readRoom(one: string): { room: string; rest: string } | null {
  for (const [name, { re }] of Object.entries(ROOMS)) {
    const m = new RegExp(String.raw`\b(?:for|in|around)\s+(?:the|my|our)\s+(?:${re.source.slice(2, -2)})\b`, "i").exec(one)
    if (m) return { room: name, rest: one.replace(m[0], " ") }
  }
  return null
}

export function readWantsAsk(raw: string): WantsAsk | null {
  let one = raw.trim().replace(/\s+/g, " ")
  if (!one || one.length > 160 || one.includes(":") || /^https?:\/\//i.test(one)) return null
  if (!ASK.test(one) || !WANT.test(one)) return null
  const st = readStore(one)
  if (st) one = st.rest.replace(/\b(?:on|at|from|in)\s+(?:the\s+)?(?=\s|\?|$)/gi, " ")
  const rm = readRoom(one)
  if (rm) one = rm.rest
  if (NOT_MINE.test(one)) return null
  const to = WANT_TO.exec(one)
  if (to && !GET_VERBS.test(to[1]!)) return null
  const noun = OWN_NOUN.exec(one)
  if (noun && !POOL_NOUN.test(noun[1]!) && !st && !rm) return null
  const size: WantSize | null = BIG.test(one) ? "big" : SMALL.test(one) ? "small" : null
  if (!size && !st && !rm && !THINGS.test(one) && !BUY_AFTER.test(one)) return null
  return { size, ...(st ? { store: st.store } : {}), ...(rm ? { room: rm.room } : {}) }
}

/** Food, a grocery store, a to-do, a gift for someone else: another lane's question. */
const NOT_MINE =
  /\b(?:cook|cooking|bake|baking|recipes?|dish(?:es)?|meals?|food|eat|dinner|lunch|breakfast|grocer(?:y|ies)|store|market|costco|trader joe'?s|to[\s-]?dos?|gifts?\s+for|for\s+(?:carl|him|her|them|my\s+\w+)|done|finished|today|yesterday|tonight|last week)\b|\b(?:at|from)\s+(?:the\s+)?\w/i

/** The kinds a big thing falls in, said in this order. Word stems, read at a word's start. */
export const BIG_KINDS: { kind: string; re: RegExp }[] = [
  { kind: "Trips and tickets", re: /\b(?:tickets?|trips?|flights?|vacation|travel|hotel|cruise|concert|festival)\b/i },
  {
    kind: "Furniture and home",
    re: /\b(?:bench|shel(?:f|ves)|bookshel\w*|bookcase|couch|sofa|bed ?frame|mattress|desk|chairs?|table|dresser|night ?stands?|cabinet|wardrobe|armoire|rugs?|mirrors?|lamps?|bidet|sauna|hot tub)\b/i,
  },
  {
    kind: "Tech and gear",
    re: /\b(?:laptop|computer|macbook|mac mini|ipad|iphone|phone|camera|tv|television|monitor|screen|projector|speakers?|headphones|airpods|printer|cricut|synth\w*|omnichord|equipment|robot\w*|drone|console|keyboard|guitar|piano|amp|turntable|record player|raspberry pi|weights|treadmill|rower|peloton)\b/i,
  },
  {
    kind: "Appliances",
    re: /\b(?:vacuum|dyson|dehumid\w*|humidifier|purifier|microwave|insta(?:nt )?pot|blender|espresso|coffee machine|washer|dryer|fridge|freezer|air fryer|sous vide|heater|stand mixer|kitchenaid)\b/i,
  },
  { kind: "Big buys", re: /\b(?:car|bike|bicycle|e-?bike|scooter|auctions?|antique|jewel(?:le)?ry haul|gold|diamond|designer)\b/i },
]

/** A small part of a big thing ("omnichord cord", "guitar stand", "screen cleaner") is small. */
const PART_OF =
  /\b(?:cords?|cables?|chargers?|case|stand|cover|polish|cleaner|spray|holder|adjuster|tool|filters?|bags?|parts?|mount|hooks?|glue|wipes?|stickers?|batter(?:y|ies)|bulbs?|for that|to mount)\b/i
const SMALL_THING =
  /\b(?:socks?|tights|soap|shampoo|sponges?|oils?|polish|glue|beads?|charms?|bags?|towels?|labels?|markers?|pens?|notebooks?|candies|chocolate|cocoa|milk|redbull|ramekins?|bottles?|vials?|pipettes?|rods?|funnels?|gloves|blotters?|dilution|clay|paint|chips|bleach|lysol|cleaner|scrub|loofa|nair|wd ?40)\b/i

/** Which big kind a title falls in, or null when it reads as a smaller thing. */
export function bigKind(title: string): string | null {
  const t = title.toLowerCase()
  // "stuff to mount circle mirror from ceiling", "parts for the bike": the bits for a big thing, not the thing.
  if (/^(?:(?:get|need|buy)\s+)?(?:stuff|things?|parts?|bits)\s+(?:to|for)\b/.test(t)) return null
  // Read the thing, not its aside: "storage for journals (if bookshelf huge …)" is storage.
  const head = t.split("(")[0]!
  for (const { kind, re } of BIG_KINDS) {
    const m = re.exec(head)
    if (!m) continue
    // The words right after the big word: "omnichord cord", "stuff to mount circle mirror" (a part, not the mirror).
    const after = head.slice(m.index + m[0].length, m.index + m[0].length + 18)
    const before = head.slice(Math.max(0, m.index - 18), m.index)
    if (PART_OF.test(after.split(/[,;(]/)[0]!) || /\bfor (?:the )?$/.test(before)) continue
    // "little bench or shelf", "small glass beakers": said small, so not a big buy.
    if (/\b(?:little|small|mini|tiny)\b/.test(head.slice(0, m.index))) continue
    return kind
  }
  return null
}

/** True for a thing that reads as cheap: socks, soap, glue, a vial. Not every unknown thing. */
export function isSmallThing(title: string): boolean {
  return !bigKind(title) && (SMALL_THING.test(title) || PART_OF.test(title))
}
