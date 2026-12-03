/**
 * lib/inbox-bimby/context.ts — What the model is shown (pure)
 *
 * The idea's own words (title, notes, tags) are the query. Candidates are every list,
 * every open item already filed, and every other idea still in the Inbox, ranked by
 * shared words and, when given, embedding scores. Exact title repeats are found here
 * without a model, so a plain duplicate is never missed. Nothing here calls a model.
 *
 * _2026-12-02:_ shared words are weighted by how rare they are across every list and item
 * name (IDF). A word that sits in hundreds of names ("need", "new", "make") counts for
 * little; a rare one leads. Lists named with a whole sentence (a recipe step) stay out.
 */

import { words } from "@/lib/link-bimby/context"
import type { List, Task } from "@/lib/types"
import type { Candidate, MatchGuess } from "./types"

export const nameOf = (t: Task) => (t.title || t.description || "").trim()

/** Lower-case letters and digits, one space between words. */
export function normalTitle(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
}

/** The idea's own text, as one query. */
export function ideaText(task: Task): string {
  return [nameOf(task), task.notes ?? "", (task.tags ?? []).join(" ")].map((s) => s.trim()).filter(Boolean).join("\n")
}

/** How rare each word is across the vault's names. Kept per tasks array, so one pass computes it once. */
export interface Rarity {
  /** Inverse document frequency; a word never seen gets the top weight. */
  idf: (w: string) => number
  /** True for a word too common to be a reason ("need", "new"). */
  common: (w: string) => boolean
}

const rarityCache = new WeakMap<readonly Task[], WeakMap<readonly List[], Rarity>>()

export function rarityOf(tasks: readonly Task[], lists: readonly List[]): Rarity {
  const byLists = rarityCache.get(tasks)?.get(lists)
  if (byLists) return byLists
  const df = new Map<string, number>()
  let n = 0
  const add = (text: string) => {
    n += 1
    for (const w of new Set(words(text))) df.set(w, (df.get(w) ?? 0) + 1)
  }
  for (const t of tasks) if (!t.savedLink && !t.loggedAction && nameOf(t)) add(nameOf(t))
  for (const l of lists) if (l.name.trim()) add(l.name)
  const top = Math.log((n + 1) / 1) + 1
  const idf = (w: string) => {
    const d = df.get(w) ?? 0
    return d ? Math.log((n + 1) / (d + 1)) + 1 : top
  }
  // Common: in more than 1 name in 150, and at least 4 names.
  const cut = Math.max(4, n / 150)
  const r: Rarity = { idf, common: (w) => (df.get(w) ?? 0) > cut }
  const inner = rarityCache.get(tasks) ?? new WeakMap()
  inner.set(lists, r)
  rarityCache.set(tasks, inner)
  return r
}

/** Weighted cosine of two word sets: rare shared words count most. */
function overlap(query: Set<string>, text: string, rare?: Rarity): number {
  const have = new Set(words(text))
  if (!have.size || !query.size) return 0
  const wt = (w: string) => (rare ? rare.idf(w) : 1)
  let hit = 0
  let qn = 0
  let dn = 0
  for (const w of query) qn += wt(w) ** 2
  for (const w of have) dn += wt(w) ** 2
  for (const w of query) if (have.has(w)) hit += wt(w) ** 2
  return hit / Math.sqrt(qn * dn)
}

/** Shared words worth saying, rarest first. Common words are never a reason. */
export function sharedRare(query: string, text: string, rare: Rarity, limit = 4): string[] {
  const q = new Set(words(query))
  return [...new Set(words(text))]
    .filter((w) => q.has(w) && !rare.common(w))
    .sort((a, b) => rare.idf(b) - rare.idf(a))
    .slice(0, limit)
}

/** A list named with a whole sentence (a recipe step, a pasted note) is not a place to file. */
export function sentenceName(name: string): boolean {
  const t = name.trim()
  return t.length > 64 || t.split(/\s+/).length > 9
}

export interface Pool {
  lists: Candidate[]
  items: Candidate[]
}

/** Ideas that count as something to match: named, not a saved link, not a log row, not done. */
function matchable(t: Task): boolean {
  return Boolean(nameOf(t)) && !t.savedLink && !t.loggedAction && !t.completed
}

export function buildPool(target: Task, tasks: readonly Task[], lists: readonly List[], query: string): Pool {
  const q = new Set(words(query))
  const rare = rarityOf(tasks, lists)
  const listName = new Map(lists.map((l) => [l.id, l.name]))
  const byList = new Map<string, string[]>()
  const items: Candidate[] = []
  for (const t of tasks) {
    if (t.id === target.id || t.savedLink || t.loggedAction) continue
    const name = nameOf(t)
    if (!name) continue
    if (t.stage !== "inbox") {
      for (const id of t.lists ?? []) {
        const names = byList.get(id) ?? []
        if (names.length < 8) names.push(name)
        byList.set(id, names)
      }
    }
    if (!matchable(t)) continue
    const inLists = (t.lists ?? []).map((id) => listName.get(id)).filter(Boolean).join(", ")
    items.push({
      ref: "",
      kind: "item",
      id: t.id,
      name: name.slice(0, 120),
      where: t.stage === "inbox" ? "inbox" : "vault",
      context: inLists,
      score: overlap(q, `${name} ${(t.tags ?? []).join(" ")}`, rare) + 0.4 * overlap(q, inLists, rare),
    })
  }
  const listCands: Candidate[] = lists
    .filter((l) => !(l as { archived?: boolean }).archived && l.name.trim() && !sentenceName(l.name))
    .map((l) => {
      const sample = (byList.get(l.id) ?? []).join("; ")
      return {
        ref: "",
        kind: "list" as const,
        id: l.id,
        name: l.name.trim(),
        context: sample.slice(0, 200),
        score: overlap(q, `${l.name} ${l.description ?? ""}`, rare) * 1.2 + 0.5 * overlap(q, sample, rare),
      }
    })
  return { lists: listCands, items }
}

/** Fold embedding scores in (cosine, 0–1) and keep the best of each kind, with refs `L…`, `I…`, `S…`. */
export function shortlist(
  pool: Pool,
  embed: { lists: number[] | null; items: number[] | null } = { lists: null, items: null },
  keep = { lists: 12, items: 12, inbox: 8 },
): Candidate[] {
  const mix = (cands: Candidate[], emb: number[] | null) =>
    cands.map((c, i) => ({ ...c, score: c.score + (emb ? Math.max(0, (emb[i] ?? 0) - 0.35) * 2 : 0), ...(emb ? { meaning: emb[i] ?? 0 } : {}) }))
  const top = (cands: Candidate[], n: number) => [...cands].sort((a, b) => b.score - a.score).slice(0, n)
  const lists = top(mix(pool.lists, embed.lists), keep.lists).map((c, i) => ({ ...c, ref: `L${i + 1}` }))
  const scored = mix(pool.items, embed.items)
  const vault = top(scored.filter((c) => c.where !== "inbox"), keep.items).map((c, i) => ({ ...c, ref: `I${i + 1}` }))
  const inbox = top(scored.filter((c) => c.where === "inbox"), keep.inbox).map((c, i) => ({ ...c, ref: `S${i + 1}` }))
  return [...lists, ...vault, ...inbox]
}

/**
 * Other ideas whose title is the same words (case and punctuation aside). Needs no model.
 * Every copy is one line: the first is the target, the rest ride along as `copies`.
 */
export function exactMatches(target: Task, tasks: readonly Task[]): MatchGuess[] {
  const mine = normalTitle(nameOf(target))
  if (mine.length < 3) return []
  const same = tasks.filter((t) => t.id !== target.id && matchable(t) && normalTitle(nameOf(t)) === mine)
  if (!same.length) return []
  // A filed copy survives over an Inbox one.
  same.sort((a, b) => Number(a.stage === "inbox") - Number(b.stage === "inbox"))
  const head = same[0]!
  return [
    {
      id: head.id,
      name: nameOf(head).slice(0, 120),
      where: head.stage === "inbox" ? ("inbox" as const) : ("vault" as const),
      relation: "duplicate" as const,
      why: same.length > 1 ? `Same title, ${same.length} copies.` : "Same title.",
      sure: 0.97,
      ...(same.length > 1 ? { copies: same.slice(1).map((t) => t.id) } : {}),
    },
  ]
}
