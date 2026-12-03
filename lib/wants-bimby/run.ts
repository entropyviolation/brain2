/**
 * lib/wants-bimby/run.ts — The Wants BIMBY: what you want or need to buy, from every list that holds it
 *
 * Lane `wants`, right before `list-show`. Works with LLM off. Pools the open items of the want, need, wishlist,
 * shopping and order lists (`wantLists`), one row per thing however many lists hold it, newest first.
 * "On amazon" / "at target" narrows to that store, "for the bathroom" to that room.
 * "Big" or "expensive" keeps $100 and up, "cheap" or "small" under $25. A price is the item's own (`price` or
 * `cost`, or "$40" in its words), else the model's guess (LLM on), else read from the name (`bigKind`).
 */

import { isClearedFromWork } from "@/lib/completion-status"
import { isGroceryListName } from "@/lib/ingest/apply-grocery"
import { itemTitle } from "@/lib/item-utils"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { visibleTasks, type ListShow } from "@/lib/list-show-bimby/run"
import type { ModelCall } from "@/lib/bim-flow/ollama"
import { BIG_KINDS, ROOMS, STORES, bigKind, deptOf, isSmallThing, readWantsAsk, type WantsAsk } from "./parse"

/** A list of things to get: wanted, needed, wishlist, shopping, order, a store online, gifts for me. */
const WANT_LIST =
  /^(?:wants?|wanted|wish(?:ing)?(?: for| list)?|wishlist|needs?|needed|all needed|purchases?)$|\b(?:wanted|wish ?list|needed|shopping|to (?:buy|get|order|purchase)|get online|order(?:s)? online|online orders|amazon|temu|tiktok shop|get me as gifts|want to (?:buy|get|own))\b|^needed\b/i
/** Lists whose name says need or want but holds something else: food, a person, texts, money, a copy, gifts out. */
const NOT_WANT_LIST =
  /\b(?:grocer(?:y|ies)|cook\w*|recipes?|eps?|send|texts?|tell|to do|money|healthcare|carl|eva|gifts? (?:to get|ideas?)|gift ideas|purchased|copy|wishing for)\b/i

export interface WantsDeps {
  lists: () => { id: string; name: string }[]
  tasks: () => readonly Task[]
  /** LLM on: guesses a price for the things that keep none. */
  model?: { call: ModelCall; model?: string } | null
  /** Wait for the guesses before answering (tests, scripts). The chat does not: they fill in the background. */
  waitForGuesses?: boolean
}

const storeDeps: WantsDeps = {
  lists: () => useTaskStore.getState().lists,
  tasks: () => visibleTasks(),
}

export function wantLists(lists: readonly { id: string; name: string }[]): { id: string; name: string }[] {
  return lists.filter((l) => {
    const n = l.name.trim()
    return n.length <= 60 && WANT_LIST.test(n) && !NOT_WANT_LIST.test(n) && !isGroceryListName(n)
  })
}

/** One thing kept on several lists ("Essential oils" on five) is one row: "need a new wallet" and "new wallet" match. */
function thingKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/^\s*(?:also\s+)?(?:need|get|buy|want|we need|i need)?\s*(?:a|an|the|new|more|another|some)?\s+/, " ")
    .replace(/\b(?:a|an|the|new|more)\b/g, " ")
    .replace(/s\b/g, "")
    .replace(/\s+/g, "")
}

const time = (t: Task) => new Date(t.createdAt as unknown as string).getTime() || 0

function short(title: string): string {
  // "Get daft punk equipment", "need new wallet": the thing, not the verb.
  const one = title.replace(/\s+/g, " ").trim().replace(/^(?:also\s+)?(?:get|need|buy|want|we need|i need)\s+(?=\S)/i, "")
  const cut = one.length > 60 ? `${one.slice(0, 57).replace(/\s+\S*$/, "")}…` : one
  return cut.charAt(0).toUpperCase() + cut.slice(1)
}

export interface WantsReply {
  text: string
  route: string
  show: ListShow
}

/** At or above: a big buy. Under SMALL_AT: a small one. In dollars. */
export const BIG_AT = 100
export const SMALL_AT = 25

type Price = { usd: number; from: "item" | "model" }

const num = (v: unknown) => (typeof v === "number" && isFinite(v) && v > 0 ? v : typeof v === "string" && /^\$?\s*\d/.test(v) ? parseFloat(v.replace(/[$,\s]/g, "")) || null : null)

/** The item's own price: its `price` or `cost`, else a "$40" (or "$1.2k") in its title or note. */
export function ownPrice(t: Task): number | null {
  const a = (t as { attributes?: Record<string, unknown> }).attributes ?? {}
  const kept = num(a.price) ?? num(a.cost)
  if (kept) return kept
  const m = /\$\s?(\d[\d,]*(?:\.\d+)?)\s*(k)?\b/i.exec(`${itemTitle(t)} ${t.description ?? ""}`)
  return m ? parseFloat(m[1]!.replace(/,/g, "")) * (m[2] ? 1000 : 1) : null
}

/**
 * Model guesses by title, kept in localStorage so a thing is guessed once. A 14b model took 7 minutes for the
 * vault's 262 things on 2026-12-01, so the chat never waits for them: guesses fill in the background.
 */
const GUESS_KEY = "brain2.wants.priceGuesses"
let guessed: Map<string, number> | null = null
const inFlight = new Set<string>()

function guesses(): Map<string, number> {
  if (guessed) return guessed
  guessed = new Map()
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(GUESS_KEY) : null
    for (const [k, v] of Object.entries(raw ? (JSON.parse(raw) as Record<string, number>) : {})) if (typeof v === "number") guessed.set(k, v)
  } catch {
    /* a bad cache is no cache */
  }
  return guessed
}

function saveGuesses(): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(GUESS_KEY, JSON.stringify(Object.fromEntries(guesses())))
  } catch {
    /* full or blocked: the guesses stay for this session */
  }
}

const PRICE_SYSTEM = `You guess what things cost. Each numbered line is a thing the owner wants to buy, in their own words. Give the typical US retail price in dollars for one ordinary version of it, as a plain number.
Be specific: do not round everything to 100. A hobby supply (a perfume raw material, a bead, a paint) is the small amount a hobbyist buys. "Tickets" to a city are round-trip travel for one. A bundle ("lamps for the living room") is the likely total. Something that is not a thing to buy gets 0.
Answer only in JSON: {"prices":[{"n":1,"usd":40}, ...]} with one entry per number.`
const PRICE_SCHEMA = {
  type: "object",
  properties: { prices: { type: "array", items: { type: "object", properties: { n: { type: "number" }, usd: { type: "number" } }, required: ["n", "usd"] } } },
  required: ["prices"],
}

/** The model's guesses for titles not guessed yet (nor being guessed), 60 at a time. A failed call guesses nothing. */
export async function guessPrices(titles: readonly string[], model: { call: ModelCall; model?: string }): Promise<void> {
  const g = guesses()
  const todo = [...new Set(titles.map((t) => t.trim()).filter((t) => t && !g.has(t.toLowerCase()) && !inFlight.has(t.toLowerCase())))]
  todo.forEach((t) => inFlight.add(t.toLowerCase()))
  try {
    for (let i = 0; i < todo.length; i += 60) {
      const batch = todo.slice(i, i + 60)
      const user = batch.map((t, j) => `${j + 1}. ${t.replace(/\s+/g, " ").slice(0, 140)}`).join("\n")
      const out = (await model
        .call({ ...(model.model ? { model: model.model } : {}), system: PRICE_SYSTEM, user, schema: PRICE_SCHEMA, maxTokens: 1600, temperature: 0 })
        .catch(() => null)) as { prices?: { n?: unknown; usd?: unknown }[] } | null
      for (const row of out?.prices ?? []) {
        const n = typeof row.n === "number" ? row.n : NaN
        const usd = typeof row.usd === "number" ? row.usd : NaN
        const title = batch[n - 1]
        if (title && isFinite(usd) && usd >= 0 && usd < 1_000_000) g.set(title.toLowerCase(), usd)
      }
      saveGuesses()
    }
  } finally {
    todo.forEach((t) => inFlight.delete(t.toLowerCase()))
  }
}

export function clearGuessedPrices(): void {
  guesses().clear()
  inFlight.clear()
  saveGuesses()
}

function priceOf(t: Task): Price | null {
  const own = ownPrice(t)
  if (own) return { usd: own, from: "item" }
  const g = guesses().get(itemTitle(t).trim().toLowerCase())
  return g ? { usd: g, from: "model" } : null
}

function money(p: Price): string {
  const n = p.usd >= 1000 ? `${(p.usd / 1000).toFixed(p.usd >= 10_000 ? 0 : 1).replace(/\.0$/, "")}k` : `${Math.round(p.usd)}`
  return p.from === "model" ? `~$${n}` : `$${n}`
}

function isBig(t: Task): boolean {
  const p = priceOf(t)
  return p ? p.usd >= BIG_AT : !!bigKind(itemTitle(t))
}

function isSmall(t: Task): boolean {
  const p = priceOf(t)
  return p ? p.usd < SMALL_AT : isSmallThing(itemTitle(t))
}

const words = (t: Task) => `${itemTitle(t)} ${t.description ?? ""}`

/** Where the thing is to be had: on a list named for the store, kept with that store, or naming it in its words. */
function atStore(t: Task, store: string, storeLists: Set<string>): "named" | "could" | null {
  const { re, sells } = STORES[store]!
  const kept = (t as { attributes?: Record<string, unknown> }).attributes?.store
  if ((t.lists ?? []).some((l) => storeLists.has(l)) || (typeof kept === "string" && re.test(kept)) || re.test(words(t))) return "named"
  // Amazon and eBay sell every kind read; a thing of no known kind (food, a ticket, an auction) is left out.
  const dept = deptOf(itemTitle(t))
  if (sells === null) return dept ? "could" : null
  return dept && sells.includes(dept) ? "could" : null
}

function inRoom(t: Task, room: string, roomLists: Set<string>): boolean {
  const { re, things } = ROOMS[room]!
  const kept = (t as { attributes?: Record<string, unknown> }).attributes?.room
  if (typeof kept === "string" && kept.trim()) return re.test(kept) || room === "house"
  if ((t.lists ?? []).some((l) => roomLists.has(l))) return true
  if (re.test(words(t)) || things.test(itemTitle(t).split("(")[0]!)) return true
  // The whole house holds every room's things.
  return room === "house" && Object.entries(ROOMS).some(([k, r]) => k !== "house" && (r.re.test(words(t)) || r.things.test(itemTitle(t))))
}

function scope(ask: WantsAsk): string {
  const at = ask.store ? `${STORES[ask.store]?.online ? "on" : "at"} ${ask.store}` : ""
  return [at, ask.room ? `for the ${ask.room}` : ""].filter(Boolean).join(" ")
}

export async function tryWants(text: string, deps: WantsDeps = storeDeps): Promise<WantsReply | null> {
  const ask = readWantsAsk(text)
  if (!ask) return null
  const all = deps.lists()
  const lists = wantLists(all)
  if (!lists.length) {
    return { text: "You have no wanted, needed or shopping list yet. Make one in Lists and I will read it.", route: "WANTS · none · code", show: { title: "Wants" } }
  }
  const ids = new Set(lists.map((l) => l.id))
  const seen = new Set<string>()
  let pool = deps
    .tasks()
    .filter((t) => (t.lists ?? []).some((l) => ids.has(l)) && !isClearedFromWork(t) && itemTitle(t).trim())
    .sort((a, b) => time(b) - time(a))
    .filter((t) => {
      const k = thingKey(itemTitle(t))
      if (!k || seen.has(k)) return false
      seen.add(k)
      return true
    })
  const from = (rows: Task[]) => {
    const used = lists.filter((l) => rows.some((t) => t.lists?.includes(l.id))).map((l) => l.name.trim())
    return [...new Set(used.map((n) => n.toLowerCase()))].map((low) => used.find((n) => n.toLowerCase() === low)!)
  }
  const where = scope(ask)
  const routeBits = [ask.store ? `store ${ask.store}` : "", ask.room ? `room ${ask.room}` : ""].filter(Boolean)

  // Narrow first, so the model is asked about fewer things.
  let named: Task[] = []
  if (ask.store) {
    const storeLists = new Set(lists.filter((l) => STORES[ask.store!]!.re.test(l.name)).map((l) => l.id))
    named = pool.filter((t) => atStore(t, ask.store!, storeLists) === "named")
    const could = pool.filter((t) => atStore(t, ask.store!, storeLists) === "could")
    pool = [...named, ...could]
  }
  if (ask.room) {
    const roomLists = new Set(all.filter((l) => ROOMS[ask.room!]!.re.test(l.name)).map((l) => l.id))
    pool = pool.filter((t) => inRoom(t, ask.room!, roomLists))
    named = named.filter((t) => pool.includes(t))
  }

  let guessing = 0
  if (deps.model && ask.size) {
    const missing = pool.filter((t) => !priceOf(t)).map((t) => itemTitle(t))
    if (deps.waitForGuesses) await guessPrices(missing, deps.model)
    else if (missing.length) {
      guessing = missing.length
      void guessPrices(missing, deps.model).catch(() => undefined)
    }
  }
  // Only when a guess is in hand: a model that is down leaves the sizes read from names.
  const guessedBy = pool.some((t) => priceOf(t)?.from === "model") ? (deps.model?.model ?? "model") : ""
  const priced = pool.filter((t) => priceOf(t)).length
  const byPrice = (rows: Task[]) => [...rows].sort((a, b) => (priceOf(b)?.usd ?? -1) - (priceOf(a)?.usd ?? -1))
  const label = (t: Task) => {
    const p = priceOf(t)
    return p ? `${short(itemTitle(t))} ${money(p)}` : short(itemTitle(t))
  }
  const howSized = (word: string) => {
    const said =
      priced === pool.length && pool.length
        ? ""
        : priced
          ? `\n\n${priced} of ${pool.length} have a price${guessedBy ? " (~ is the model's guess)" : ""}; the rest are ${word} by name.`
          : `\n\nNo prices are kept, so “${word}” is read from the names.`
    const later = guessing ? `\n\nGuessing prices for ${guessing} thing${guessing === 1 ? "" : "s"} in the background; ask again in a few minutes to sort by them.` : ""
    return said + later
  }
  const shown = (title: string, rows: Task[]): ListShow => ({ title, listIds: lists.map((l) => l.id), itemIds: rows.map((t) => t.id) })
  const titleFor = (what: string) => `${what}${where ? ` ${where}` : ""}`
  const empty = (what: string) => `Nothing you want${where ? ` ${where}` : ""} reads as ${what}.`

  if (ask.size === "big") {
    const rows = byPrice(pool.filter(isBig))
    const show = shown(titleFor("Big things you want"), rows)
    const route = ["WANTS · big", ...routeBits, `${rows.length}`, guessedBy ? "model" : "code"].join(" · ")
    if (!rows.length) return { text: `${empty("a big buy")} ${pool.length} open thing${pool.length === 1 ? "" : "s"} there, all smaller.`, route, show }
    const kindOf = (t: Task) => bigKind(itemTitle(t)) ?? "Other big buys"
    const kinds = [...BIG_KINDS.map((k) => k.kind), "Other big buys"]
    const parts = kinds
      .map((kind) => ({ kind, rows: rows.filter((t) => kindOf(t) === kind) }))
      .filter((g) => g.rows.length)
      .map((g) => `${g.kind}: ${g.rows.slice(0, 10).map(label).join("; ")}${g.rows.length > 10 ? `; and ${g.rows.length - 10} more on the card` : ""}.`)
    const total = rows.reduce((sum, t) => sum + (priceOf(t)?.usd ?? 0), 0)
    const said = `${rows.length} big thing${rows.length === 1 ? "" : "s"} you want${where ? ` ${where}` : ""}, of ${pool.length} open on ${from(rows).join(", ")}${total ? `, about $${Math.round(total).toLocaleString("en-US")} all told` : ""}.\n\n${parts.join("\n")}${howSized("big")}`
    return { text: said, route, show }
  }

  if (ask.size === "small") {
    const rows = pool.filter(isSmall)
    const show = shown(titleFor("Small things you want"), rows)
    const route = ["WANTS · small", ...routeBits, `${rows.length}`, guessedBy ? "model" : "code"].join(" · ")
    const said = rows.length
      ? `${rows.length} small thing${rows.length === 1 ? "" : "s"} you want${where ? ` ${where}` : ""}, of ${pool.length} open. Newest first: ${rows.slice(0, 10).map(label).join("; ")}.${howSized("small")}`
      : `${empty("small")} ${pool.length} open there.`
    return { text: said, route, show }
  }

  const show = shown(titleFor("Things you want"), pool)
  const route = ["WANTS · all", ...routeBits, `${pool.length}`, "code"].join(" · ")
  if (!pool.length) return { text: where ? `Nothing on your want and need lists ${where}.` : "Your want and need lists are all done.", route, show }
  if (ask.store) {
    const could = pool.filter((t) => !named.includes(t))
    const lines = [
      named.length ? `Kept for ${ask.store}: ${named.slice(0, 12).map(label).join("; ")}${named.length > 12 ? `; and ${named.length - 12} more` : ""}.` : `Nothing is kept for ${ask.store} by name.`,
      could.length ? `Could get there too: ${could.slice(0, 12).map(label).join("; ")}${could.length > 12 ? `; and ${could.length - 12} more on the card` : ""}.` : "",
    ].filter(Boolean)
    return { text: `${pool.length} thing${pool.length === 1 ? "" : "s"} to look for ${where}.\n\n${lines.join("\n")}`, route, show }
  }
  const big = pool.filter((t) => isBig(t)).length
  const said = `${pool.length} thing${pool.length === 1 ? "" : "s"} you want or need${where ? ` ${where}` : ""}, from ${from(pool).join(", ")}. Newest first: ${pool.slice(0, 10).map(label).join("; ")}${pool.length > 10 ? "; and the rest on the card" : ""}.${big ? `\n\n${big} of them read as big buys; ask “what big things do I want${where ? ` ${where}` : ""}?” for those.` : ""}`
  return { text: said, route, show }
}
