/**
 * lib/list-find-bimby/find.ts — The List Find BIMBY's reads: which of your lists are a kind of list
 *
 * Pure. `readListFindAsk` reads "find all my lists that look like shopping lists" (a line about lists, plural,
 * that names a kind). `shoppingGroup` reads one list's name; `findKindLists` picks and groups the lists.
 *
 * One kind today, `shopping`: lists of things to get. Groceries, a store or an online shop, secondhand lookout
 * (thrift, estate sales, marketplace, "ISO"), and wants and needs. A list is also one when it keeps the Shopping
 * item type, or when most of its open items are Shopping items or carry a price or store. The next kind is one
 * more row in `KINDS` and one more group reader.
 */

import type { Task } from "@/lib/types"

export type ListKind = "shopping"

export interface ListFindAsk {
  kind: ListKind
}

/** The groups a shopping list falls in, in the order the reply and the card show them. */
export const SHOPPING_GROUPS = ["Groceries and food", "Stores and online", "Secondhand lookout", "Wants and needs"] as const
export type ShoppingGroup = (typeof SHOPPING_GROUPS)[number]

/** A line that changes lists is never an ask to find them. */
const WRITE = /^\s*(?:add|put|move|remove|delete|merge|rename|archive|make|create|new|combine|mark|file)\b|^[^\s:]{1,20}:/i

/** The line is about lists, more than one: "lists", "which list(s)", "what lists", "all my … lists". */
const ABOUT_LISTS = /\blists\b|\b(?:which|what)\s+(?:of\s+my\s+)?lists?\b/i

/** An ask to see or find: find, list, show, pull up, gather, what, which, or a closing "?". */
const ASK = /\b(?:find|list|show|pull\s+up|bring\s+up|gather|collect|give\s+me|get\s+me|look\s+up|search|what|which|where|do\s+i\s+have|how\s+many)\b|\?\s*$/i

/** Shopping words that mean it on their own. */
const SHOP_STRONG =
  /\b(?:shop(?:ping)?|grocer(?:y|ies)|groc|buy(?:ing)?|purchases?|orders?|stores?|amazon|temu|target|ikea|costco|thrift(?:ing)?|estate\s+sales?|marketplace|wish\s*lists?|wanted|errands?|look\s*out|iso)\b/i
/** Weaker: want, need, get. Taken unless the line is about to-dos ("lists of things I need to do"). */
const SHOP_WEAK = /\b(?:wants?|needs?|needed|get|to\s+get|pick\s+up)\b/i
const TODO_TALK = /\b(?:to\s*-?\s*dos?|todos?|tasks?|chores?|habits?|reminders?|need\s+to\s+(?:do|finish|send|tell|call|text|write|fix|make|clean))\b/i

/**
 * A plan or a brain dump that happens to say "lists" and "amazon order" is not an ask. Why (2026-12-18, live):
 * "in the meantime (before 6:20 I intend to …, make a lists of texts to reply to, …, finish amazon order …)" got
 * every shopping list back.
 */
const PLAN_TALK =
  /\b(?:i\s+(?:intend|plan|am\s+going|'?m\s+going|will|'ll|gotta|have\s+to|need\s+to)|i'll|gonna|in\s+the\s+meantime|before\s+\d{1,2}(?::\d{2})?|make\s+(?:a|my|the)\s+lists?\s+of)\b/i
/** The ask word is right before the lists it asks for ("find and list all of my lists", "which lists"), or the line is a question about lists. */
const ASK_NEAR_LISTS =
  /\b(?:find|list|show|pull\s+up|bring\s+up|gather|collect|give\s+me|get\s+me|look\s+up|search|what|which|where|do\s+i\s+have|how\s+many)\b(?:\s+[^\s,.;!?]+){0,8}?\s+lists?\b|\blists?\b[^.;!]*\?\s*$/i

/** "Find and list all of my lists that look like shopping lists, grocery lists, amazon list, thrift lookout lists". */
export function readListFindAsk(text: string): ListFindAsk | null {
  const t = text.replace(/\s+/g, " ").trim()
  if (!t || t.length > 400 || WRITE.test(t) || PLAN_TALK.test(t)) return null
  if (!ABOUT_LISTS.test(t) || !ASK.test(t) || !ASK_NEAR_LISTS.test(t)) return null
  if (SHOP_STRONG.test(t)) return { kind: "shopping" }
  if (SHOP_WEAK.test(t) && !TODO_TALK.test(t)) return { kind: "shopping" }
  return null
}

// ── Which lists ────────────────────────────────────────────────────────────

/** Names that say need, want or get but hold something else: food to cook, texts, money, plans, to-dos, shows. */
const NOT_SHOPPING =
  /\b(?:cook\w*|recipes?|eps?|send|texts?|tell|to\s*-?\s*do|todos?|money|budget|healthcare|plans?|before|shows?|episodes?|films?|movies?|purchased|bought|sources?|widgets?)\b/i

const GROCERY =
  /\b(?:grocer(?:y|ies)|groc|food\s+to\s+(?:get|buy)|costco|trader\s+joe'?s|whole\s+foods|aldi|h\s?mart|safeway|kroger|publix|wegmans|(?<!face\s?book\s)market(?!place))\b/i
const LOOKOUT =
  /\b(?:thrift\w*|estate\s+sales?|garage\s+sales?|yard\s+sales?|flea|antiques?|vintage|marketplace|craigslist|depop|poshmark|ebay|iso|look(?:ing)?\s+(?:out\s+)?for|look\s*out|keep\s+an\s+eye\s+out|hunt(?:ing)?)\b/i
const STORE =
  /\b(?:amazon|target(?!\s+the\b)|walmart|ikea|temu|tik\s?tok\s+shop|home\s?depot|lowe'?s|etsy|sephora|ulta|best\s?buy|michaels|hobby\s+lobby|home\s?goods|tj\s?maxx|marshalls|muji|daiso|guitar\s+center|staples|cvs|walgreens|online|orders?|to\s+order|at\s+the\s+store|(?:get|need)\s+(?:at|from)\s+\S+)\b/i
const WANTS =
  /^(?:wants?|wanted|wish(?:ing)?(?:\s+for|\s+list)?|wishlist|needs?|needed|all\s+needed|purchases?|get|to\s+get|to\s+buy)$|\b(?:wanted|wish\s*list|needed|shopping|to\s+(?:buy|get|purchase)|(?:want|need)\s+to\s+(?:buy|get|own|try)|i\s+want\s+to\s+(?:own|try|buy|get)|get\s+me\s+as\s+gifts|gifts?\s+to\s+get|wishing\s+for|essentials?)\b/i

/** The words left of a name once need / want / get are gone: "need ada" leaves "ada", a person, not a thing. */
function leftover(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}' ]+/gu, " ")
    .replace(/\b(?:i|my|all|need(?:ed)?|want(?:ed)?|get|to)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

/** Which shopping group a list's name puts it in, or null when the name does not read as a list of things to get. */
export function shoppingGroup(name: string, personNames: ReadonlySet<string> = new Set()): ShoppingGroup | null {
  const n = name.replace(/\s+/g, " ").trim()
  if (!n || n.length > 70 || n.split(" ").length > 12) return null
  if (NOT_SHOPPING.test(n)) return null
  const rest = leftover(n)
  if (rest && !rest.includes(" ") && personNames.has(rest)) return null
  if (GROCERY.test(n)) return "Groceries and food"
  if (LOOKOUT.test(n)) return "Secondhand lookout"
  if (STORE.test(n)) return "Stores and online"
  if (WANTS.test(n)) return "Wants and needs"
  return null
}

export interface KindListRow {
  listId: string
  name: string
  group: ShoppingGroup
  /** Why it was picked: its name, or what it holds. */
  why: "name" | "items"
  open: number
}

type ListLike = { id: string; name: string; itemTypeId?: string; itemTypeIds?: readonly string[] }

const isShoppingItem = (t: Task) => {
  const a = (t as { attributes?: Record<string, unknown> }).attributes ?? {}
  return (t as { type?: string }).type === "shopping" || a.price != null || a.store != null
}

/**
 * The lists of `kind`, grouped. A list is picked by its name, or by what it holds (the Shopping item type, or
 * three or more open items, most of them Shopping items or with a price or store). Within a group: most open first.
 * `skip` holds lists that are never shown (Instagram follows, word decks, Completed).
 */
export function findKindLists(
  kind: ListKind,
  lists: readonly ListLike[],
  tasks: readonly Task[],
  opts: { skip?: ReadonlySet<string>; personNames?: ReadonlySet<string>; isOpen?: (t: Task) => boolean } = {},
): KindListRow[] {
  if (kind !== "shopping") return []
  const isOpen = opts.isOpen ?? ((t: Task) => !(t as { completed?: boolean }).completed)
  const openOn = new Map<string, Task[]>()
  for (const t of tasks) {
    if (!isOpen(t)) continue
    for (const id of t.lists ?? []) {
      const row = openOn.get(id)
      if (row) row.push(t)
      else openOn.set(id, [t])
    }
  }
  const rows: KindListRow[] = []
  for (const l of lists) {
    if (opts.skip?.has(l.id)) continue
    const open = openOn.get(l.id) ?? []
    const byName = shoppingGroup(l.name, opts.personNames)
    if (byName) {
      rows.push({ listId: l.id, name: l.name.trim(), group: byName, why: "name", open: open.length })
      continue
    }
    if (NOT_SHOPPING.test(l.name)) continue
    const typed = l.itemTypeId === "shopping" || !!l.itemTypeIds?.includes("shopping")
    const held = open.length >= 3 && open.filter(isShoppingItem).length * 2 > open.length
    if (typed || held) rows.push({ listId: l.id, name: l.name.trim(), group: "Wants and needs", why: "items", open: open.length })
  }
  const order = (g: ShoppingGroup) => SHOPPING_GROUPS.indexOf(g)
  return rows.sort((a, b) => order(a.group) - order(b.group) || b.open - a.open || a.name.localeCompare(b.name))
}
