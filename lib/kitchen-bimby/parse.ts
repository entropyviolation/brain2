/**
 * lib/kitchen-bimby/parse.ts — What a kitchen line says (pure)
 *
 * Four shapes, read in code:
 * - shop: "add to grocery list: miso, eggs, garlic (bulbs)", "stuff to get at japanese grocery store: …",
 *   "get from amazon: safety pins, an extension cord", "order online: super dark cocoa, popping chocolate".
 *   Each thing becomes its own item. "get from amazon:" names the store, not the first item.
 *   A BIM command ("habits") is never an item, even in a kitchen chat.
 * - cook: "cooking: confit egg yolks", "cooking - want to pick cheaper cut of steak … "<pasted article>"". Each idea
 *   gets a short title; your words and any pasted text are kept whole as its note.
 * - out: "fish order at it's raw: 1/4 lb spicy ahi … ok go tomorrow". One To Do to go there, the order as its note.
 * - recall: "what are some things i was thinking of cooking", "what did I want from the japanese grocery store".
 *
 * Nothing said is lost: a title that drops words keeps the piece whole as the item's note.
 */

import { closeNameLead } from "@/lib/close-names"
import { looksLikeVerb } from "@/lib/ingest/parse-message"
import { shortLineKind } from "@/lib/ingest/short-reply"

export type ShopTarget = { kind: "grocery" } | { kind: "store"; store: string } | { kind: "online"; header: string } | { kind: "wanted"; purpose: string }

export interface ShopItem {
  title: string
  /** The rest of what was said about it ("if they ever have it", "turbinado sugar or something, for lemonade"). */
  note?: string
  /** "asap" or "!!!": hurry, not part of the name. */
  urgent?: boolean
}

export type When = { period: "day" | "week"; offset: number; label: string }

export interface CookIdea {
  title: string
  /** Your words for this idea, and the pasted text, whole. */
  note: string
  when?: When
  urgent: boolean
}

export type KitchenAsk =
  /** `used`: "out of olive oil", so the Kitchen's lots of it are used up too. */
  | { kind: "shop"; target: ShopTarget; items: ShopItem[]; used?: boolean }
  /** `clean`: the line also ties the ideas to cleaning the kitchen ("idea relation to cleaning kitchen as well"). */
  | { kind: "cook"; header: string; ideas: CookIdea[]; clean?: boolean }
  | { kind: "out"; place: string; what: string; note: string; when?: When }
  | { kind: "recall"; about: "cook" }
  | { kind: "recall"; about: "store"; store: string }
  | { kind: "recall"; about: "grocery" }
  /** "list all the complete recipes I have saved", "what recipes do I have?". `complete` keeps only finished cards. */
  | { kind: "recall"; about: "recipes"; complete: boolean }
  /**
   * "what was the corn chowder recipe?", "how did I make the corn soup?".
   * `since` from "a week ago". `whileAgo` from "a while ago" (no tight window).
   * `history`: "check my google search history".
   */
  | { kind: "recipe"; dish: string; since?: number; whileAgo?: boolean; history?: boolean }
  /** "with hot honey and cashews" right after a cooking idea: more of that idea. */
  | { kind: "cook-more"; more: string }
  /** A pasted recipe (ingredients and steps). `dish` is the one just asked, else the name in the paste. */
  | { kind: "keep-recipe"; dish: string; body: string }

/** What the chat around a line says. Only BIM chat fills it. */
export interface KitchenContext {
  /** The last few turns were kitchen lines, or the chat is named for cooking or groceries. */
  kitchen?: boolean
  /**
   * Which way the chat leans: "grocery" (named for groceries or shopping, or the last Kitchen reply was a grocery
   * one) or "cook" (named for cooking or recipes, or the last reply was a cooking idea). A bare thing ("ponzu")
   * goes on the grocery list unless the chat leans cook.
   */
  lean?: "grocery" | "cook"
  /** A cooking idea was kept in the last few minutes, so "with hot honey" adds to it. */
  lastIdea?: boolean
  /** The dish BIM was just asked the recipe of, for "I made it like a week ago". */
  lastRecipe?: string
  /** A food the Kitchen knows, so "we're out of eggs" is read in any chat. Filled by the Kitchen BIMBY. */
  isFood?: (name: string) => boolean
}

/** "superrrr" → "super", "everrrr" → "ever": stretched letters. */
export const unstretch = (s: string) => s.replace(/(\p{L})\1{2,}/gu, "$1")

/** Split on top-level separators only: a comma inside "( … )" or quotes stays with its piece. */
export function splitTop(text: string, sep: RegExp): string[] {
  const out: string[] = []
  let depth = 0
  let quote: string | null = null
  let cur = ""
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quote) {
      if (c === quote || (quote === "“" && c === "”")) quote = null
      cur += c
      continue
    }
    if (c === '"' || c === "“") {
      quote = c
      cur += c
      continue
    }
    if (c === "(" || c === "[") depth++
    if ((c === ")" || c === "]") && depth > 0) depth--
    if (depth === 0) {
      const m = sep.exec(text.slice(i))
      if (m && m.index === 0) {
        out.push(cur)
        cur = ""
        i += m[0].length - 1
        continue
      }
    }
    cur += c
  }
  out.push(cur)
  return out.map((s) => s.trim()).filter(Boolean)
}

const cap = (s: string) => s.replace(/^\p{Ll}/u, (c) => c.toUpperCase())
const tidy = (s: string) =>
  s
    .replace(/\s+/g, " ")
    .replace(/\s+([,.!?])/g, "$1")
    .replace(/^[\s,.;:–—-]+|[\s,;:–—-]+$/g, "")
    .trim()
/** Tone at the end of a piece: "!!!", "idk", "lol", a smiley. */
const strip = (s: string) =>
  tidy(
    s
      .replace(/(?:\s*(?:[:;=]-?[)(DPp3]+|\(+:|<3+))+/g, " ")
      .replace(/\b(?:idk|lol|lmao|tbh|ngl|yum+)\b/gi, "")
      .replace(/[!?]+/g, " "),
  )

const SHOP_LEAD = /^(?:(?:and|also|plus|the|some|a|an|those|these|that|more)\s+)+/i
const CONDITION = /\s+(?:if|when|unless|only if|as long as)\s+.+$/i
const VAGUE = /\s+(?:or something(?: like that)?|or whatever|or smth|etc\.?)$/i
const RELATIVE = /\s+(?:that|which|who)\s+(?:were|was|are|is|had|has|i)\s+.+$/i
/** "asap", "!!!", "urgent", "right away": hurry, on a shopping line or a cooking idea. */
const URGENT = /\basap\b|!{3,}|\burgent(?:ly)?\b|\bright away\b/i

/** One thing to buy, its title cut short and the rest kept as its note. */
export function readShopItem(raw: string): ShopItem | null {
  const said = tidy(unstretch(raw).replace(/[!]+/g, ""))
  if (!said) return null
  let title = said
  const notes: string[] = []
  // A long aside in brackets is a note; a short one ("bulbs") names the thing. "(asap)" is hurry, not a name.
  title = title.replace(/\s*\(([^)]*)\)/g, (whole, inner: string) => {
    const words = inner.trim().split(/\s+/).filter(Boolean)
    if (words.length === 1 && URGENT.test(inner)) return ""
    if (words.length <= 3 && !/[,;]/.test(inner) && !/\b(?:idk|maybe|or|for)\b/i.test(inner)) return ` (${inner.trim()})`
    notes.push(strip(inner))
    return ""
  })
  const cond = CONDITION.exec(title)
  if (cond) {
    notes.push(strip(cond[0]))
    title = title.slice(0, cond.index)
  }
  const rel = RELATIVE.exec(title)
  if (rel && rel.index > 0) {
    notes.push(strip(rel[0].replace(/^\s*(?:that|which|who)\s+(?:were|was|are|is)\s+/i, "")))
    title = title.slice(0, rel.index)
  }
  title = strip(title.replace(VAGUE, "").replace(SHOP_LEAD, "").replace(/^exact\s+/i, ""))
  if (!title) return null
  if (/^(?:those|these|the)\s+exact\b/i.test(said) || /\bexact\b/i.test(said)) notes.unshift("the exact ones:")
  const note = notes.filter(Boolean).join("; ").replace(/:;\s/, ": ")
  return { title: cap(title), ...(note ? { note } : {}), ...(URGENT.test(said) ? { urgent: true } : {}) }
}

/** The things on a shopping line, one each. Not split on "and": "wasabi and grater" is one thing to look for. */
export function readShopItems(body: string): ShopItem[] {
  const seen = new Set<string>()
  const out: ShopItem[] = []
  for (const piece of splitTop(body, /^(?:\s*[,;\n]\s*|\s+\+\s+)/)) {
    const item = readShopItem(piece)
    if (!item) continue
    const key = itemKey(item.title)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
  }
  return out
}

/** Words of a title for matching: lower case, stretched letters and plurals folded. */
export function itemKey(s: string): string {
  return unstretch(s)
    .toLowerCase()
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !/^(?:the|a|an|some)$/.test(w))
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
    .join(" ")
}

const DASH = String.raw`\s*(?::|\s-\s|–|—|-(?=\s))\s*`
const GROCERY_ADD = new RegExp(
  String.raw`^(?:please\s+|can you\s+|pls\s+)?(?:add|put)\s+(?:to|on(?:to)?)\s+(?:my\s+|the\s+)?(?:grocery|groceries|grocery\s+store|shopping)(?:\s+list)?${DASH}([\s\S]+)$`,
  "i",
)
const GROCERY_HEAD = new RegExp(String.raw`^(?:my\s+|the\s+)?(?:grocery|groceries|grocery\s+list|shopping\s+list)${DASH}([\s\S]+)$`, "i")
const GROCERY_TAIL = /^(?:please\s+)?(?:add|put)\s+(.+?)\s+(?:to|on(?:to)?)\s+(?:my\s+|the\s+)?(?:grocery|groceries|shopping)(?:\s+list)?[.!]*$/i
const STORE_HEAD = new RegExp(
  String.raw`^(?:(?:stuff|things|items|what|list of (?:stuff|things))\s+)?(?:i\s+(?:want|need)\s+)?(?:to\s+)?(?:get|buy|grab|pick up)\s+(?:at|from)\s+(?:the\s+)?([\p{L}\d' &.-]{2,40}?)${DASH}([\s\S]+)$`,
  "iu",
)
const ONLINE_HEAD = new RegExp(
  String.raw`^(?:(?:add|put)\s+(?:to|on)\s+(?:my\s+|the\s+)?)?((?:to\s+)?(?:order|buy|get)\s+online|online\s+orders?|online\s+shopping|order\s+online\s+list)${DASH}([\s\S]+)$`,
  "i",
)

/**
 * "Wanted for painting. More canvases, more paintbrushes, …" (2026-12-10 loop, logged whole). A header of wants for a
 * purpose, then the things. A full stop counts as the header's end here, as a colon or a dash does.
 */
const WANTED_HEAD = new RegExp(
  String.raw`^(?:(?:things|stuff|supplies|items)\s+)?(?:i\s+)?(?:wanted|want|need(?:ed)?|to\s+get|to\s+buy|supplies)\s+for\s+([\p{L}\d' &-]{2,40}?)(?:${DASH}|\.\s+)([\s\S]+)$`,
  "iu",
)

const COOK_HEAD = new RegExp(
  String.raw`^((?:want\s+to\s+cook|to\s+cook|cooking(?:\s+ideas?)?|cook(?:\s+ideas?)?|recipes?(?:\s+ideas?)?|meal(?:\s+(?:ideas?|prep))?|food\s+ideas?|kitchen\s+ideas?))${DASH}([\s\S]+)$`,
  "i",
)
/** "fish order at it's raw: …". Only "at": "Order from Chaos: …" is a book. */
const OUT_HEAD = /^(?:([\p{L}' ]{2,20}?)\s+)?order\s+at\s+([\p{L}\d' &.-]{2,40}?)\s*:\s*([\s\S]+)$/iu

/** "today", "tomorrow", "this week", "asap": when a line wants it done. */
export function readWhen(text: string): When | undefined {
  const t = text.toLowerCase()
  if (/\btomorrow\b|\btmrw?\b|\btmr\b/.test(t)) return { period: "day", offset: 1, label: "tomorrow" }
  if (/\btonight\b|\btoday\b/.test(t)) return { period: "day", offset: 0, label: "today" }
  if (/\bthis week\b|\bthis weekend\b/.test(t)) return { period: "week", offset: 0, label: "this week" }
  if (/\bnext week\b/.test(t)) return { period: "week", offset: 7, label: "next week" }
  return undefined
}

const QUOTE = /["“]([^"”]{12,})["”]?/

/** The subject of a pasted sentence ("Carpaccio is a traditional Italian dish …" → "Carpaccio"), or its start. */
function quoteTitle(quote: string): string {
  const first = quote.split(/(?<=[.!?])\s+/)[0]!.trim()
  const subject = /^(?:the\s+)?([\p{L}' -]{3,40}?)\s+(?:is|are|was|were|means)\s/iu.exec(first)
  if (subject && subject[1]!.split(/\s+/).length <= 4) return subject[1]!
  const words = first.replace(/[.!?]+$/, "").split(/\s+/)
  return words.length <= 9 ? words.join(" ") : `${words.slice(0, 8).join(" ")}…`
}

const COOK_LEAD =
  /^(?:(?:also|and|so|ok(?:ay)?|maybe|i|really|still|def(?:initely)?)\s+)*(?:(?:want|wanna|wanted|would like|'d like|need)\s+to\s+|(?:can|could)\s+(?:easily\s+)?(?:make|made|do)\s+|(?:i\s+)?should\s+|try\s+(?:to\s+)?(?:make\s+)?|thinking\s+(?:of|about)\s+(?:making\s+)?)?(?:(?:make|cook|bake)\s+(?:my\s+own\s+)?)?(?:(?:those|these|the|some)\s+)?/i
/** Where a dish's name ends and the how begins. A purpose ("to label dates") or a filing aside ("this is …") ends it too. */
const COOK_CUT =
  /\s+(?:w\/|w|with|using|into|from|but|bc|because|or other|so i|so that|and then)\s+|\s*[(:]|\s+(?:want to try|try it|asap|this week|tomorrow|today|tonight|soon|at home|from scratch)\b|\s+(?:in order\s+)?to\s+(?=(?:label|keep|store|hold|track|mark|organi[sz]e|know)\b)|[,.]?\s+this\s+is\s+/i
/** A thing to set up, not a dish: "create a little labeling station" → "labeling station". */
const SETUP_LEAD = /^(?:(?:create|set\s*up|setup|build|put\s+together|start)\s+)?(?:a|an)\s+(?:little|lil|small|tiny|cute)\s+|^(?:create|set\s*up|setup|build|put\s+together)\s+(?:a|an)\s+/i
/** "idea relation to cleaning kitchen as well", "also for kitchen cleaning": the idea belongs with cleaning the kitchen too. */
const KITCHEN_CLEAN =
  /\b(?:clean(?:ing)?|tidy(?:ing)?|organi[sz](?:e|ing))\s+(?:up\s+)?(?:the\s+|my\s+|our\s+)?kitchen\b|\bkitchen\s+(?:clean(?:ing|up)?|tidy(?:ing)?|organi[sz](?:ation|ing))\b/i

/** One idea: a short title, and the note that holds every word of it. */
export function readCookIdea(raw: string): CookIdea | null {
  const said = raw.trim()
  if (!said) return null
  const quote = QUOTE.exec(said)
  const own = tidy(quote ? said.slice(0, quote.index) + said.slice(quote.index + quote[0].length) : said)
  let title = ""
  if (own && /\p{L}{3,}/u.test(own)) {
    let words = unstretch(own).replace(COOK_LEAD, "").replace(SETUP_LEAD, "")
    const cut = COOK_CUT.exec(words)
    if (cut && cut.index >= 6) words = words.slice(0, cut.index)
    title = strip(words.replace(/\bmaybe\b/gi, "").replace(/\?/g, ""))
  }
  if (!title && quote) title = quoteTitle(quote[1]!)
  if (!title) return null
  title = title.replace(/\bbbq\b/gi, "BBQ").replace(/\bslowcook\b/gi, "slow cook")
  const when = readWhen(said)
  return { title: cap(title), note: tidy(said), ...(when ? { when } : {}), urgent: URGENT.test(said) }
}

/**
 * The ideas on a cooking line. A new idea starts at "also", a ";", a new line, or a ", " before "want to" / "can";
 * a plain comma stays inside one idea ("chuck steak, sous vide"). A pasted article is one idea.
 */
export function readCookIdeas(body: string): CookIdea[] {
  const parts = QUOTE.test(body) ? [body] : splitTop(body, /^(?:\s*[;\n]\s*|\s*[,.]\s+als+o+\s+|\s+als+o+,?\s+(?=(?:can|could|want|wanna|make|try)\b)|\s*,\s+(?=(?:i\s+)?(?:can|could|want|wanna)\s))/i)
  const ideas = parts.map(readCookIdea).filter((i): i is CookIdea => !!i)
  // The urge and the day at the end of the line ("want to try asap!!! this week") are about the idea just before.
  return ideas
}

const COOK_RECALL = [
  /\b(?:thinking|thought|wanted|want(?:ing)?|planning|planned|meaning|meant|going|gonna|hoping|dying|excited)\s+(?:of|about|on|to)?\s*(?:cook|cooking|make|making|bake|baking|try(?:ing)? to (?:cook|make))\b/i,
  /\b(?:cooking|cook|recipe|food|meal|dinner)\s+ideas?\b/i,
  /\b(?:what|which)\s+(?:recipes?|dishes|meals)\b/i,
  /\bwhat\s+(?:should|could|can|do)\s+i\s+(?:cook|make|bake)\b/i,
  /\b(?:recipes?|dishes)\s+(?:i|i've|ive)\s+(?:wanted|want|saved|been wanting)\b/i,
  // "things i want" alone is the Wants BIMBY's: on 2026-12-01 "what are big expensive things i want?" got 54 cooking ideas.
  /\b(?:things|stuff)\s+(?:i|i've|ive)\s+(?:wanted|want|saved|been wanting)\s+to\s+(?:cook|make|bake|try)\b/i,
]
const ASK = /^(?:what|which|whats|what's|show|list|any|remind me|tell me|give me|pull up|do i have|have i|my|all)\b|\?\s*$/i

/**
 * A line that only asks to see the cooking ideas, and names no dish.
 * "cooking ideas" and "things i want to cook list" have no ask-word and no "?", so `ASK` missed them and they
 * were logged. "what are my cooking ideas" was taken by list-show as the one list named "cooking idea".
 */
const COOK_ASK_LEAD =
  "(?:(?:please|pls|can you|could you)\\s+)?" +
  "(?:(?:what|which|whats|what's)\\s+(?:are\\s+|is\\s+|were\\s+)?)?" +
  "(?:(?:show|list|pull up|give|tell)(?: me)?\\s+)?" +
  "(?:(?:all|any|my|the|some|of)\\s+)*"
const COOK_IDEAS_LINE = new RegExp(`^${COOK_ASK_LEAD}(?:cooking|cook|recipe|recipes|meal|meals|dinner|food)\\s+ideas?(?:\\s+list)?$`, "i")
const WANT_COOK_LINE = new RegExp(
  `^${COOK_ASK_LEAD}(?:things|stuff)\\s+(?:i|ive|i've)\\s+(?:been\\s+)?(?:want(?:ing)?|wanted|wanna)\\s+to\\s+(?:cook|make|bake)(?:\\s+list)?$`,
  "i",
)

/**
 * A short challenge to the list just shown: "aren't there more?", "is that all?", "only those?".
 * Not a thing to log. The Kitchen lane answers it from that card.
 */
const MORE_THAN =
  /^(?:(?:are|arent|aren't|isnt|isn't)\s+(?:there|that)\s+(?:more|others|any(?:thing)?(?:\s+else)?)|(?:is|was)\s+that\s+(?:all|it|everything)|only\s+(?:those|that|these|\d+)|any\s+(?:more|others)|(?:there(?:'s| is| are)|thats|that's)\s+more|what about (?:the )?(?:rest|others))$/i

export function asksMoreThanShown(raw: string): boolean {
  const one = raw.trim().replace(/\s+/g, " ").replace(/[?.!]+$/, "")
  return one.length > 0 && one.length <= 60 && MORE_THAN.test(one)
}

export function asksCookIdeas(raw: string): boolean {
  const one = raw.trim().replace(/\s+/g, " ").replace(/[.?!]+$/, "")
  if (!one || one.length > 160 || one.includes(":")) return false
  return COOK_IDEAS_LINE.test(one) || WANT_COOK_LINE.test(one)
}

/** "what did I want from the japanese grocery store", "what was I going to get at costco". */
const STORE_RECALL =
  /^(?:what|which|whats|what's)\b.*?\b(?:get|buy|grab|want(?:ed)?|need(?:ed)?)\b.*?\b(?:at|from)\s+(?:the\s+)?([\p{L}\d' &.-]{2,40}?)\s*\??$/iu

/** "if I were to go to the store right now, what should I get?", "what do I need from the store?". */
const GROCERY_RECALL =
  /\b(?:what|which)\b[^.]*?\b(?:should|do|to|could|can)\s+i\s+(?:get|buy|grab|pick up|need)\b|\bwhat(?:'s| is| do i)?\s+(?:i\s+)?(?:need|left)\s+(?:to\s+(?:get|buy)\s+)?(?:from|at)\s+the\s+(?:grocery\s+)?store\b/i
const STORE_WORD = /\b(?:store|grocery|groceries|market|shopping|trader joe'?s|costco|target|safeway|ralphs|vons|sprouts|whole foods)\b/i

/**
 * "list all the complete recipes I have saved in brain2", "what recipes do I have?", "how many recipes have I saved".
 * Not "recipe for …" (one dish), and not "recipes I want to make" (cooking ideas).
 */
const RECIPE_BOOK =
  /^(?:(?:can you|could you|please|pls)\s+)?(?:list|show|what are|what're|whats|what's|what|which|give me|pull up|tell me|see|how many|do i have|all)\b[^:]{0,80}?\brecipes\b(?!\s+(?:for|of|with|i\s+(?:want|wanted|was)|to\s+(?:make|cook|try))\b)/i
const RECIPE_WANT = /\b(?:want(?:ed)?|thinking|planning|going|gonna|meaning|hoping)\s+(?:to|of|about|on)\b/i
const RECIPE_DONE = /\b(?:complete|completed|full|finished|whole|real|proper)\b/i

/** "what was the corn chowder recipe?", "recipe for the corn soup". "how did I make …" is `readHowMade`. */
const RECIPE_ASK = [
  /^(?:what|whats|what's)\s+(?:was|is|were)\s+(?:the|my|that)\s+(.{3,40}?)\s+recipe\b/i,
  /^(?:what\s+(?:was|is)\s+)?(?:the\s+|my\s+)?recipe\s+(?:for|of)\s+(?:the\s+|my\s+|that\s+)?(.{3,40}?)\s*\??$/i,
  /^how\s+did\s+i\s+(?:make|cook|bake)\s+(?:the\s+|my\s+|that\s+)?(.{3,40}?)\s*\??$/i,
]
/** "check my google search history", "look through my chrome history", "google searches". */
const HISTORY_ASK =
  /\b(?:google|chrome|browser|search)\s+history\b|\b(?:google|chrome|browser)\s+search(?:es)?\b|\bsearch history\b/i
/** The ask to go look, cut off the dish: "…ago? check my google search history". */
const HISTORY_TAIL =
  /(?:^|[?.!]\s*|\s+)(?:(?:and|also|then|please|pls)\s+)*(?:can you\s+|could you\s+)?(?:check|look(?:\s+(?:at|through|in|up))?|search|see)\b[\s\S]*$/i
/** "like a while ago", "a week ago", "last month": when, not part of the dish. */
const WHEN_SAID =
  /\s+(?:like\s+|about\s+|around\s+|maybe\s+|roughly\s+)*(?:a\s+while(?:\s+ago)?|awhile(?:\s+ago)?|a\s+while\s+back|(?:the\s+)?other\s+day|(?:\d+|a|an|one|two|three|four|a\s+couple(?:\s+of)?|few)\s+(?:days?|weeks?|months?)\s+ago|last\s+(?:week|month))\b[\s\S]*$/i

/**
 * "how did I make the corn soup?", and the longer "how did i make that muffin tin monkey bread like a while
 * ago? check my google search history". The dish is what is left once the when and the history ask are cut off.
 */
function readHowMade(one: string): Extract<KitchenAsk, { kind: "recipe" }> | null {
  const m = /^how\s+did\s+i\s+(?:make|cook|bake)\s+(?:the\s+|my\s+|that\s+)?([\s\S]+)$/i.exec(one)
  if (!m) return null
  const history = HISTORY_ASK.test(one)
  let body = history ? m[1]!.replace(HISTORY_TAIL, "") : m[1]!
  body = body.replace(/\s*\?+\s*$/, "").trim()
  const whileAgo = /\b(?:a\s+while|awhile)\b/i.test(body)
  body = body.replace(WHEN_SAID, "").replace(/[?.!\s]+$/, "").trim()
  if (body.length < 3 || body.length > 80) return null
  if (/^(?:cooking|cook|grocery|shopping|it|that|this)$/i.test(body)) return null
  const since = whileAgo ? undefined : readMadeAgo(one) ?? undefined
  return {
    kind: "recipe",
    dish: tidy(body),
    ...(since != null ? { since } : {}),
    ...(whileAgo ? { whileAgo: true } : {}),
    ...(history ? { history: true } : {}),
  }
}
/** "I made it like a week or so ago", "it was 2 weeks ago": when the dish was made. Days back, or null. */
export function readMadeAgo(text: string): number | null {
  const t = text.toLowerCase()
  if (!/\b(?:made|cooked|had|was|did)\b/.test(t) || !/\bago\b|\blast\s+(?:week|month)\b/.test(t)) return null
  const n = /\b(\d+|a|one|two|three|four|a couple(?: of)?|few)\s+(day|week|month)s?\b/.exec(t)
  const num = (w: string) => (/^\d+$/.test(w) ? Number(w) : ({ a: 1, one: 1, two: 2, three: 3, four: 4, few: 3 } as Record<string, number>)[w] ?? 2)
  if (n) return num(n[1]!) * (n[2] === "day" ? 1 : n[2] === "week" ? 7 : 30)
  return /\bmonth\b/.test(t) ? 30 : 7
}

/** Cooking said without a header: "i want to cook scallops soon", "cook fries in beef tallow", "use those beans in the fridge". */
const COOK_VERB =
  /^(?:(?:i|also|so|and|ok(?:ay)?|maybe|really)\s+)*(?:(?:want|wanna|need|would like|'d like|have|going)\s+to\s+|should\s+|gonna\s+|could\s+|can\s+|will\s+)?(?:cook|bake|slow\s?cook|deep\s?fry|air\s?fry|roast|braise|sous\s?vide|meal\s?prep)\b(?!\s+(?:rn|now|right now)\b)\s*\S|^(?:(?:i|also|so|and)\s+)*(?:(?:want|wanna|need)\s+to\s+)?make\s+(?:my\s+own\s+)?.{3,60}?\s+(?:at\s+home|from\s+scratch)\b/i
const USE_UP = /^(?:(?:i|also|so|and)\s+)*(?:(?:need|have|want)\s+to\s+|should\s+)?use\s+(?:up\s+)?(?:those|the|that|my|some|these)?\s*.{2,40}?\s+(?:in|from)\s+the\s+(?:fridge|freezer|pantry)\b/i
/** "get soda water to make sparkling lemonade (and simple syrup lol)": buying for a dish. */
const BUY_FOR = /^(?:(?:i|also|and|so)\s+)*(?:(?:need|have|gotta|got)\s+to\s+|should\s+)?(?:get|buy|grab|pick\s+up)\s+(.+?)\s+(?:to\s+(?:make|cook|bake)|for\s+making)\s+(.+)$/i
/** In a kitchen chat, a short line naming a dish ("carrots over whipped feta") is an idea. Not one about you or a command. */
const NOT_DISH =
  /^(?:i|i'm|im|my|me|we|you|it|this|that|what|whats|what's|when|where|why|who|how|which|is|are|do|does|did|can|could|would|should|rename|call|name|undo|skip|log|ok|okay|yes|yeah|no|nope|thanks|thank|lol|haha|hi|hey|bye|done|stop|start|just|todo|to do|remind|send|tell|show|open|go|went|make|cook|cooking|with|w|plus|over|served|topped|ate|had|made|cooked|figure|plan|look|research|decide|sort|find|buy|order|get|grab|pick|call|text|email|ask|help|pay|book|schedule|clean|finish|work|watch|read|need|have|gotta|must|want|wanna|maybe|also|and|so|then|but)\b|\b(?:made|ate|cooked|went|did|was|were|carl|tomorrow|today|tonight)\b|[?$%@#]|\d/i

/** In a kitchen chat: "need eggs", "get feta", "pick up bread", "need to buy butter", "maybe get some limes". */
const KITCHEN_BUY =
  /^(?:(?:i|we|also|and|so|maybe|ok(?:ay)?|oh)\s+)*(?:(?:need|needs|have|gotta|got|want|wanna|should|gonna|going)\s+(?:to\s+)?)?(?:get|buy|grab|pick\s+up|need|needs)\s+(?:some\s+|more\s+)?(.{2,120})$/i
/** In a kitchen chat: "out of olive oil", "we're out of garlic", "running low on rice", "need more miso". */
const KITCHEN_OUT =
  /^(?:(?:we're|we are|i'm|im|i am|we|i|also|and|so|oh)\s+)*(?:all\s+|almost\s+|basically\s+)?(?:out of|ran out of|run out of|running low on|low on|running out of|need more)\s+(.{2,120})$/i
/** What those reads must not take: you, people, chores, and plans that are not food. */
const NOT_FOOD =
  /^(?:dressed|ready|up|out|in|home|going|started|back|done|over|it|this|that|them|him|her|me|you|us|mom|dad|a ride|gas|the kids?|kids|mail|the mail|laundry|a package|the package|money|cash|paid|a job|sleep|some sleep|rest|a nap|nap|a break|break|a shower|shower|help|a hug|a minute|a sec|space|groceries|food|stuff|things|everything|something|time|energy|patience|my|his|their)\b|\bat\s+\d|\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|\b(?:tomorrow|tonight|today|appointment|meeting|doctor)\b/i
/** Not food, or a close person's name (`lib/close-names.ts`): "pick up Carl at 5". */
const notFood = (s: string) => NOT_FOOD.test(s) || closeNameLead().test(s)
/** In a kitchen chat: "want to make bao buns this week", "gonna cook short ribs", "try making mochi". */
const KITCHEN_MAKE =
  /^(?:(?:i|we|also|and|so|maybe|ok(?:ay)?|really)\s+)*(?:(?:want|wanna|would like|'d like|need|gonna|going|plan|planning)\s+(?:to\s+)?|should\s+|could\s+|try\s+)(?:make|cook|bake|making|cooking|baking|try\s+making)\s+\S/i
/** A day at the end of a dish line ("fries in beef tallow tonight"): kept for To Do, not part of the dish. */
const WHEN_TAIL = /\s+(?:tonight|today|tomorrow|this week|this weekend|next week)\s*[.!]*$/i
/** Doing it now is a log line, not an idea: "making garlic confit now". */
const DOING_NOW = /^(?:making|cooking|baking|eating|frying|roasting)\b|\b(?:now|rn|right now)\s*[.!]*$/i

/**
 * Chat filler: a reaction, not a thing to buy. On 2026-12-03, in a chat named for groceries, "Screenshine ok whatever"
 * went on the grocery list, and "wait" and "nothing" would have too.
 */
const FILLER_WORD = /\b(?:whatever|idk|lol|lmao|lmfao|ok|okay|ugh+|omg|tbh|smh|nvm|anyway|anyways|oops|whoops|yay+|meh|nothing|none)\b/i

/** A line of short things, no dish words: "miso, eggs, garlic", "ponzu", "also milk". */
function bareThings(one: string): ShopItem[] | null {
  const body = one.replace(/^(?:also|and|plus|oh and|\+)\s+/i, "").replace(/[.!]+$/, "")
  if (!body || /[?:]/.test(body) || notFood(body) || FILLER_WORD.test(body)) return null
  const parts = splitTop(body, /^(?:\s*[,;]\s*|\s+\+\s+)/)
  if (!parts.every((p) => p.trim().split(/\s+/).length <= 3 && !/\b(?:over|with|w\/|on|in|into|topped|served)\b/i.test(p))) return null
  if (parts.length === 1 && NOT_DISH.test(body)) return null
  const items = readShopItems(body)
  return items.length ? items : null
}

/**
 * BIM's own words, said alone. Never a thing to buy: on 2026-12-01 "habits" was filed on the grocery list,
 * and "list" was already sitting there the same way. Commands with a payload ("habits", "lists", "today")
 * are `looksLikeVerb`; these are the ones that are not.
 */
const APP_WORD = /^(?:list|goals?|todos?|tracking|people|notes?|money|calendar|home|data|bim|undo)$/i

/**
 * Lines a kitchen chat must not take as a thing or a dish, by class (2026-12-06 replay):
 * a sentence with its own verb ("the dishes are done"), a verb on an object ("resubmit the form",
 * not "half a lemon"), an edit command ("remove E8, E9"), and codes like "E8".
 */
const NOT_KITCHEN_LINE = new RegExp(
  [
    String.raw`\b(?:is|are|was|were|am|been|being|isn't|aren't|wasn't|got|gets)\b`,
    String.raw`^(?!(?:half|quarter|third|bunch|bag|box|can|jar|bottle|pack|loaf|dozen|pound|lb|cup|piece|head|clove|bit|couple|few|lot|slice|stick|tub)\b)[a-z']+\s+(?:the|a|an|my|our|your|this|that|these|those|his|her|their)\b`,
    String.raw`^(?:remove|delete|add|move|rename|submit|resubmit|resend|redo|retry|reschedule|renew|fix|update|change|cancel|clear|check|uncheck|mark|edit|send|sign|file|print|scan|upload|download|install|reply|respond|forward)\b`,
    String.raw`(?:^|[\s,])[a-z]{1,3}\d+(?=$|[\s,.;])`,
  ].join("|"),
  "i",
)

/** "take me to …", "go to my …", "open …", "pull up …", "navigate to …": a place in the app, never a dish. */
const GO_ASK =
  /^(?:(?:can|could) you |please |pls )*(?:(?:take|bring) me (?:to|into|back)|(?:go|jump|navigate|switch) (?:to|back to) (?:the |my )|navigate to|jump to|open (?:up )?(?:the |my )|pull up|show me (?:the |my ))/i

/** What a kitchen chat reads that a plain chat leaves alone. Null when the line is not about food. */
function readInKitchenChat(one: string, ctx: KitchenContext): KitchenAsk | null {
  // A command ("habits", "lists", "groc", "today") stays a command. A kitchen chat was filing it as an item.
  if (looksLikeVerb(one) || APP_WORD.test(one) || shortLineKind(one)) return null
  // A line that asks to be taken somewhere. On 2026-12-18 "take me to all items list in next actions", sent after a
  // cooking card, was kept as a cooking idea.
  if (GO_ASK.test(one)) return null
  if (one.split(" ").length > 20 || DOING_NOW.test(one)) return null
  const out = KITCHEN_OUT.exec(one)
  if (out) {
    // "out of time", "running low on energy": about you, and never a dish either.
    const items = notFood(out[1]!) ? [] : readShopItems(out[1]!)
    return items.length ? { kind: "shop", target: { kind: "grocery" }, items, used: true } : null
  }
  if (KITCHEN_MAKE.test(one)) {
    const idea = readCookIdea(one.replace(/^(?:(?:i|we|also|and|so|maybe|ok(?:ay)?|really)\s+)*(?:(?:plan|planning|gonna|going)\s+(?:to\s+)?)/i, "want to "))
    if (idea) return { kind: "cook", header: "cooking", ideas: [idea] }
  }
  const buy = KITCHEN_BUY.exec(one)
  if (buy && !/^(?:(?:i|we|also|and|so|maybe|ok(?:ay)?|oh)\s+)*(?:need|needs|have|gotta|got|want|wanna|should|gonna|going)\s+to\s+(?!get|buy|grab|pick)/i.test(one) && !notFood(buy[1]!)) {
    const items = readShopItems(buy[1]!)
    if (items.length) return { kind: "shop", target: { kind: "grocery" }, items }
  }
  if (NOT_KITCHEN_LINE.test(one.replace(/^(?:also|and|plus|oh and|\+)\s+/i, ""))) return null
  if (ctx.lean !== "cook") {
    const items = bareThings(one)
    if (items) return { kind: "shop", target: { kind: "grocery" }, items }
  }
  const dish = one.replace(WHEN_TAIL, "")
  if (!NOT_DISH.test(dish) && !FILLER_WORD.test(dish) && dish.split(" ").length <= 10) {
    const idea = readCookIdea(one)
    if (idea) return { kind: "cook", header: "cooking", ideas: [idea] }
  }
  return null
}

/** A line that asks for a summary of something, never a dish or a thing to buy. */
const SUMMARY_ASK = /^(?:(?:can you |could you |please |pls )?(?:summar\w*|sum up|recap|describe|give me (?:a |the )?(?:summary|rundown|gist|overview)|tl;?dr)\b)/i

/**
 * A pasted recipe: ingredients, steps, and amounts. On 2026-12-01 the monkey-bread paste was read as a brain dump
 * (bake, finish, whisk) and matched old flour to-dos.
 */
export function looksLikeRecipe(text: string): boolean {
  const t = text.trim()
  if (t.length < 280) return false
  if (!/\bingredients?\b/i.test(t)) return false
  const steps = /\b(?:instructions?|directions?|method)\b/i.test(t) || (t.match(/(?:^|\n)\s*\d+\.\s+\S/g) ?? []).length >= 3
  const amounts = (t.match(/\b(?:cups?|tbsp|tsp|teaspoons?|tablespoons?|grams?)\b/gi) ?? []).length
  return steps && amounts >= 3
}

/** The dish just asked, else the words after "recipe for", cut before the method. */
function dishFromPaste(text: string, last?: string): string {
  const asked = last?.trim()
  if (asked) return asked
  const one = text.replace(/\s+/g, " ")
  const named = /\brecipe for\s+(.+?)(?:,\s+tailored\b|\.\s|\bingredients\b)/i.exec(one)
  const raw = (named?.[1] ?? "pasted recipe").replace(/^(?:a|an|the|my)\s+/i, "").trim()
  return raw.split(/\s+/).slice(0, 12).join(" ")
}

export function readKitchen(raw: string, ctx: KitchenContext = {}): KitchenAsk | null {
  const text = raw.trim()
  if (!text || /^https?:\/\//i.test(text)) return null
  const one = text.replace(/\s+/g, " ")
  // "summarize my cooking ideas list" asks about a list (lane `list-about`); on 2026-12-01 it was kept as an idea.
  if (SUMMARY_ASK.test(one)) return null
  if (looksLikeRecipe(text)) return { kind: "keep-recipe", dish: dishFromPaste(text, ctx.lastRecipe), body: text }

  const how = readHowMade(one)
  if (how) return how
  for (const re of RECIPE_ASK) {
    const m = re.exec(one)
    if (m && !/^(?:cooking|cook|grocery|shopping)$/i.test(m[1]!.trim())) return { kind: "recipe", dish: tidy(m[1]!) }
  }
  if (ctx.lastRecipe) {
    if (/\b(?:a\s+while|awhile)\b/i.test(one) && /\b(?:ago|back)\b/i.test(one)) return { kind: "recipe", dish: ctx.lastRecipe, whileAgo: true }
    const ago = readMadeAgo(one)
    if (ago != null) return { kind: "recipe", dish: ctx.lastRecipe, since: ago }
  }
  // The "?" may sit mid-line: "…what should i get? respond with a good approximation of the grocery list".
  if (/\?/.test(one) && text.length <= 240 && GROCERY_RECALL.test(one) && (STORE_WORD.test(one) || !/\b(?:at|from)\s+\w/i.test(one))) return { kind: "recall", about: "grocery" }

  // Before the ask-word recall, and before any cook header: a bare "cooking ideas" is the list, not a new idea.
  if (asksCookIdeas(one)) return { kind: "recall", about: "cook" }

  const recall = !text.includes(":") && text.length <= 160 && ASK.test(one)
  // On 2026-12-01 "list all the complete recipes I have saved in brain2" was logged as a note.
  if (!text.includes(":") && text.length <= 160 && RECIPE_BOOK.test(one) && !RECIPE_WANT.test(one)) return { kind: "recall", about: "recipes", complete: RECIPE_DONE.test(one) }
  if (recall && COOK_RECALL.some((re) => re.test(one))) return { kind: "recall", about: "cook" }
  if (recall) {
    const st = STORE_RECALL.exec(one)
    if (st && !/^(?:home|work|school|him|her|them|it)$/i.test(st[1]!.trim())) return { kind: "recall", about: "store", store: tidy(st[1]!) }
  }

  const tail = GROCERY_TAIL.exec(one)
  const groc = GROCERY_ADD.exec(text) ?? GROCERY_HEAD.exec(text)
  const shopBody = groc?.[1] ?? tail?.[1]
  if (shopBody) {
    const items = readShopItems(shopBody)
    return items.length ? { kind: "shop", target: { kind: "grocery" }, items } : null
  }
  const online = ONLINE_HEAD.exec(text)
  if (online) {
    const items = readShopItems(online[2]!)
    return items.length ? { kind: "shop", target: { kind: "online", header: tidy(online[1]!) }, items } : null
  }
  const wanted = WANTED_HEAD.exec(one)
  if (wanted && !/\?/.test(one)) {
    // "More canvases, more paints. Easel." : each sentence and comma is a thing, and "more" is not part of its name.
    const items = readShopItems(wanted[2]!.replace(/\.\s+/g, ", ").replace(/\.\s*$/, "")).map((i) => ({ ...i, title: cap(i.title.replace(/^(?:more|another|some|new)\s+/i, "")) })).filter((i) => i.title)
    return items.length >= 2 ? { kind: "shop", target: { kind: "wanted", purpose: tidy(wanted[1]!) }, items } : null
  }
  const store = STORE_HEAD.exec(text)
  if (store) {
    const items = readShopItems(store[2]!)
    return items.length ? { kind: "shop", target: { kind: "store", store: tidy(store[1]!) }, items } : null
  }
  const out = OUT_HEAD.exec(text)
  if (out) {
    const when = readWhen(out[3]!)
    return { kind: "out", place: tidy(out[2]!), what: tidy(out[1] ?? ""), note: tidy(out[3]!), ...(when ? { when } : {}) }
  }
  const cook = COOK_HEAD.exec(text)
  if (cook) {
    const ideas = readCookIdeas(cook[2]!)
    const clean = KITCHEN_CLEAN.test(unstretch(cook[2]!))
    return ideas.length ? { kind: "cook", header: tidy(cook[1]!).toLowerCase(), ideas, ...(clean ? { clean } : {}) } : null
  }
  if (one.length > 300 || text.includes("\n")) return null
  const buy = BUY_FOR.exec(one)
  if (buy) {
    const items = buyForItems(buy[1]!, buy[2]!)
    if (items.length) return { kind: "shop", target: { kind: "grocery" }, items }
  }
  if (COOK_VERB.test(one) || USE_UP.test(one)) {
    const ideas = readCookIdeas(one)
    if (ideas.length) return { kind: "cook", header: "cooking", ideas, ...(KITCHEN_CLEAN.test(unstretch(one)) ? { clean: true } : {}) }
  }
  if (ctx.lastIdea && /^(?:with|w\/|w|and|plus|\+|topped with|over|on|served with)\s+\S/i.test(one) && one.split(" ").length <= 14 && !/\?/.test(one))
    return { kind: "cook-more", more: strip(one) }
  if (ctx.kitchen) return readInKitchenChat(one, ctx)
  // "we're out of eggs" in any chat, when every thing named is a food the Kitchen knows.
  const usedUp = !/\?/.test(one) && one.split(" ").length <= 14 ? KITCHEN_OUT.exec(one) : null
  if (usedUp && ctx.isFood && !notFood(usedUp[1]!)) {
    const items = readShopItems(usedUp[1]!.replace(/[.!]+$/, ""))
    if (items.length && items.every((i) => ctx.isFood!(i.title))) return { kind: "shop", target: { kind: "grocery" }, items, used: true }
  }
  return null
}

/** "soda water" + "sparkling lemonade (and simple syrup lol)": the things, and what they are for as each one's note. */
function buyForItems(things: string, dish: string): ShopItem[] {
  const extra: string[] = []
  const forDish = dish.replace(/\s*\(\s*(?:and|plus|also|\+)\s+([^)]+)\)/gi, (_, more: string) => {
    extra.push(more)
    return ""
  })
  const why = `for ${strip(forDish)}`
  const items = readShopItems([things, ...extra].join(", "))
  return items.map((i) => ({ ...i, note: i.note ? `${i.note}; ${why}` : why }))
}

/** Each word of a place's name capitalised: "it's raw" → "It's Raw". */
export function placeName(s: string): string {
  return s.replace(/(^|\s)(\p{Ll})/gu, (_, sp: string, c: string) => sp + c.toUpperCase())
}
