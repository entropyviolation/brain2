/**
 * lib/inbox-bimby/suggest.ts — One model call per Inbox idea: where does it go?
 *
 * POOL (lists, filed items, other Inbox ideas, ranked by shared words and embeddings)
 * → PICK (schema-bound, `pick` ladder, answers only with shortlist refs)
 * → CLEAN (unknown refs dropped; exact title repeats added without the model).
 * With no model, the best word matches are offered with a plain "shares words" reason.
 */

import { escalate } from "@/lib/bim-flow/crew"
import type { ModelCall } from "@/lib/bim-flow/ollama"
import { words } from "@/lib/link-bimby/context"
import type { List, Task } from "@/lib/types"
import { buildPool, exactMatches, ideaText, nameOf, normalTitle, rarityOf, sharedRare, shortlist, type Rarity } from "./context"
import type { Candidate, FileGuess, HelperSuggestion, MatchGuess, NextStep } from "./types"

export const HELP_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    files: {
      type: "array",
      maxItems: 3,
      items: {
        type: "object",
        properties: { ref: { type: "string" }, why: { type: "string" }, sure: { type: "number" } },
        required: ["ref", "why", "sure"],
      },
    },
    matches: {
      type: "array",
      maxItems: 3,
      items: {
        type: "object",
        properties: {
          ref: { type: "string" },
          relation: { type: "string", enum: ["duplicate", "similar"] },
          why: { type: "string" },
          sure: { type: "number" },
        },
        required: ["ref", "relation", "why", "sure"],
      },
    },
    questions: { type: "array", maxItems: 2, items: { type: "string" } },
  },
  required: ["files", "matches", "questions"],
}

export const HELP_SYSTEM = `You are the Inbox Helper in a personal planner, Brain2. You look at one idea the person captured in a hurry and help them sort it.
You get the idea (title, notes, tags, lists it already has) and a numbered shortlist: their lists (L…), items already filed (I…) and other ideas still in the Inbox (S…).
Return:
- "files": up to 3 lists (refs starting with L) where this idea belongs, best first, with a short "why". Match how the kind of thing is filed: use the sample items shown inside each list.
- "matches": items (refs starting with I or S) that are the same thing ("duplicate") or closely related and worth merging ("similar"). A duplicate repeats the same task or thought in other words. Do not call something similar just because it shares one common word.
- "questions": up to 2 short questions that would make a vague idea clear enough to file (what exactly, by when, for whom). Ask none when the idea is clear. Never ask what you can see.
Rules:
- "ref" must be copied exactly from the shortlist. Never invent one. Return an empty list rather than a stretch.
- Never write refs like L3 or I7 in "why" or "questions"; say the name.
- "sure": 0 to 1. Below 0.4 when it is a stretch.
- A list the idea is already on is not a suggestion.`

function block(c: Candidate): string {
  const lead = c.kind === "list" ? "list" : c.where === "inbox" ? "inbox idea" : "item"
  return `${c.ref} ${lead}: ${c.name}${c.context ? ` — ${c.kind === "list" ? "has" : "in"} ${c.context}` : ""}`
}

export function helpPrompt(task: Task, cands: Candidate[], listNames: Map<string, string>): string {
  const on = (task.lists ?? []).map((id) => listNames.get(id)).filter(Boolean).join(", ")
  return [
    `IDEA: ${nameOf(task) || "(untitled)"}`,
    `NOTES: ${task.notes?.trim() || "(none)"}`,
    `TAGS: ${(task.tags ?? []).join(", ") || "(none)"}`,
    `ALREADY ON LISTS: ${on || "(none)"}`,
    `SHORTLIST:\n${cands.map(block).join("\n")}`,
  ].join("\n\n")
}

const refOf = (raw: unknown) => /^\s*([LIS])\s*-?\s*(\d{1,3})\b/i.exec(String(raw ?? ""))?.slice(1).join("").toUpperCase() ?? ""

/** The model sometimes writes "L3" despite the rule; put the name in its place. */
function named(text: string, byRef: Map<string, Candidate>): string {
  return text
    .replace(/\b([LIS]\d{1,3})(?:'s)?\b/g, (m, ref: string) => {
      const c = byRef.get(ref.toUpperCase())
      return c ? `“${c.name}”` : m
    })
    .trim()
}

const clamp = (n: unknown) => (Number.isFinite(Number(n)) ? Math.max(0, Math.min(1, Number(n))) : 0.5)

interface Raw {
  ref?: unknown
  why?: unknown
  sure?: unknown
  relation?: unknown
}

/** Keep refs on the shortlist, once each. A list the idea is already on is dropped. */
export function cleanHelp(out: unknown, cands: Candidate[], task: Task): { files: FileGuess[]; matches: MatchGuess[]; questions: string[] } {
  const o = (out ?? {}) as { files?: unknown; matches?: unknown; questions?: unknown }
  const byRef = new Map(cands.map((c) => [c.ref.toUpperCase(), c]))
  const have = new Set(task.lists ?? [])
  const seen = new Set<string>()
  const files: FileGuess[] = []
  for (const g of Array.isArray(o.files) ? (o.files as Raw[]) : []) {
    const c = byRef.get(refOf(g.ref))
    if (!c || c.kind !== "list" || have.has(c.id) || seen.has(c.id)) continue
    seen.add(c.id)
    files.push({ listId: c.id, name: c.name, why: named(String(g.why ?? ""), byRef).slice(0, 200), sure: clamp(g.sure) })
  }
  const matches: MatchGuess[] = []
  for (const g of Array.isArray(o.matches) ? (o.matches as Raw[]) : []) {
    const c = byRef.get(refOf(g.ref))
    if (!c || c.kind !== "item" || seen.has(c.id)) continue
    seen.add(c.id)
    matches.push({
      id: c.id,
      name: c.name,
      where: c.where ?? "vault",
      relation: g.relation === "duplicate" ? "duplicate" : "similar",
      why: named(String(g.why ?? ""), byRef).slice(0, 200),
      sure: clamp(g.sure),
    })
  }
  const questions = (Array.isArray(o.questions) ? o.questions : [])
    .map((q) => named(String(q ?? ""), byRef).slice(0, 160))
    .filter((q) => q.length > 3)
    .slice(0, 2)
  files.sort((a, b) => b.sure - a.sure)
  matches.sort((a, b) => b.sure - a.sure)
  return { files, matches, questions }
}

/** Merge model matches with exact title repeats; an exact repeat wins its row. */
export function withExact(matches: MatchGuess[], exact: MatchGuess[]): MatchGuess[] {
  const ids = new Set(exact.map((m) => m.id))
  return [...exact, ...matches.filter((m) => !ids.has(m.id))].slice(0, 4)
}

/** Embedding cosine a "close in meaning" guess needs when no rare word is shared. */
export const MEANING_LIST = 0.62
export const MEANING_ITEM = 0.75

/** The best word matches, for when no model answers. Reasons name only rare shared words. */
export function helpByRules(task: Task, query: string, cands: Candidate[], rare?: Rarity): { files: FileGuess[]; matches: MatchGuess[]; questions: string[] } {
  const r = rare ?? { idf: () => 1, common: () => false }
  const shared = (c: Candidate) => sharedRare(query, `${c.name} ${c.context}`, r)
  const have = new Set(task.lists ?? [])
  const pct = (n: number) => Math.min(0.6, n)
  const files = cands
    .filter((c) => c.kind === "list" && !have.has(c.id) && c.score > 0.1)
    .map((c) => ({ c, s: shared(c) }))
    .filter(({ c, s }) => s.length > 0 || (c.meaning ?? 0) >= MEANING_LIST)
    .sort((a, b) => b.c.score - a.c.score)
    .slice(0, 3)
    .map(({ c, s }) => ({ listId: c.id, name: c.name, why: s.length ? `Shares ${s.join(", ")}.` : "Close in meaning.", sure: pct(c.score) }))
  const matches = cands
    .filter((c) => c.kind === "item" && c.score > 0.5)
    .map((c) => ({ c, s: shared(c) }))
    .filter(({ c, s }) => s.length >= 2 || (c.meaning ?? 0) >= MEANING_ITEM)
    .sort((a, b) => b.c.score - a.c.score)
    .slice(0, 2)
    .map(({ c, s }) => ({
      id: c.id,
      name: c.name,
      where: c.where ?? ("vault" as const),
      relation: "similar" as const,
      why: s.length ? `Shares ${s.join(", ")}.` : "Close in meaning.",
      sure: pct(c.score),
    }))
  const bare = words(ideaText(task)).length <= 1 && !task.notes?.trim()
  return { files, matches, questions: bare ? ["What do you want to do with this?"] : [] }
}

/**
 * One line per thing. Same-title items fold into one line with `copies`. A "close to" item named
 * like a list the idea could be filed to is left out: File says it once.
 */
export function tidyMatches(matches: MatchGuess[], files: FileGuess[]): MatchGuess[] {
  const fileNames = new Set(files.map((f) => normalTitle(f.name)))
  const byName = new Map<string, MatchGuess>()
  for (const m of matches) {
    const key = normalTitle(m.name)
    if (m.relation !== "duplicate" && fileNames.has(key)) continue
    const had = byName.get(key)
    if (!had) {
      byName.set(key, { ...m })
      continue
    }
    const copies = new Set([...(had.copies ?? []), m.id, ...(m.copies ?? [])])
    copies.delete(had.id)
    const relation = had.relation === "duplicate" || m.relation === "duplicate" ? "duplicate" : "similar"
    byName.set(key, { ...had, relation, why: relation === "duplicate" ? `Same title, ${copies.size + 1} copies.` : `${copies.size + 1} items with this name.`, copies: [...copies] })
  }
  return [...byName.values()]
}

const SPLIT = /\s*(?:[,;\n]|\s-\s|\band then\b|\bthen\b|\band\b|\balso\b|\+)\s*/i

/** The pieces of a capture that holds several tasks: three or more short clauses. */
export function splitParts(text: string): string[] {
  const parts = text
    .split(SPLIT)
    .map((p) => p.replace(/^(?:i need to|need to|to)\s+/i, "").trim())
    .filter((p) => p.length >= 3)
  if (parts.length < 3) return []
  if (parts.some((p) => p.split(/\s+/).length > 10)) return []
  return parts.slice(0, 12)
}

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
const asDate = (v: unknown): Date | null => {
  const d = v instanceof Date ? v : typeof v === "string" || typeof v === "number" ? new Date(v) : null
  return d && !Number.isNaN(d.getTime()) ? d : null
}

/** Split and Done when they fit the capture. Pure; `now` is the clock. */
export function nextSteps(task: Task, now: Date): NextStep[] {
  const out: NextStep[] = []
  const parts = splitParts([nameOf(task), task.notes ?? ""].filter(Boolean).join(", "))
  if (parts.length) out.push({ kind: "split", parts })
  const today = dayStart(now)
  const due = asDate(task.deadline) ?? asDate(task.scheduledDate)
  const made = asDate(task.createdAt)
  if (due && dayStart(due) < today) out.push({ kind: "done", why: `Its day, ${due.toLocaleDateString()}, has passed.` })
  else if (/^\s*(?:reminder|remember)\b|\b(?:tonight|today|this morning|this evening)\b/i.test(nameOf(task)) && made && dayStart(made) < today) {
    out.push({ kind: "done", why: `A reminder from ${made.toLocaleDateString()}.` })
  }
  return out
}

/**
 * Lists sent to the embedding model per idea, best word score first. Items are not embedded: they are
 * ranked by rare shared words. Measured 2026-12-02 on a shared GPU: embedding every list cost the first idea
 * ~20 s, and a fresh slice of items cost 3–9 s an idea. The store warms list vectors once per pass in the
 * background and passes no `embed` until they are ready, so an idea never waits on embeddings.
 */
export const EMBED_LISTS = 160

/** The text each list is embedded by. The store warms these once per pass. */
export function listEmbedTexts(tasks: readonly Task[], lists: readonly List[]): string[] {
  const none = { id: "__none__", title: "", description: "", stage: "inbox", lists: [], completed: false } as unknown as Task
  return buildPool(none, tasks, lists, "").lists.map((c) => `${c.name}. ${c.context}`)
}

export interface HelpInput {
  task: Task
  tasks: readonly Task[]
  lists: readonly List[]
  call: ModelCall | null
  ladder: string[]
  embed?: (query: string, texts: string[]) => Promise<number[] | null>
  now?: Date
  /** Word matches only, no model and no embeddings: the instant first pass. */
  rulesOnly?: boolean
}

export async function helpTask(input: HelpInput): Promise<HelperSuggestion> {
  const { task } = input
  const query = ideaText(task)
  const full = buildPool(task, input.tasks, input.lists, query)
  const items = full.items
  const lists = full.lists
    .map((c, i) => ({ c, i }))
    .sort((a, b) => b.c.score - a.c.score || a.i - b.i)
    .slice(0, EMBED_LISTS)
    .map((x) => x.c)
  const pool = { lists, items }
  let embedded: { lists: number[] | null; items: number[] | null } = { lists: null, items: null }
  if (input.embed && query.trim()) {
    const l = await input.embed(query, pool.lists.map((c) => `${c.name}. ${c.context}`)).catch(() => null)
    embedded = { lists: l, items: null }
  }
  const cands = shortlist(pool, embedded)
  const exact = exactMatches(task, input.tasks)
  const now = input.now ?? new Date()
  const next = nextSteps(task, now)
  const rare = rarityOf(input.tasks, input.lists)
  const base = { taskId: task.id, title: nameOf(task), at: now.toISOString(), ...(next.length ? { next } : {}) }
  const rules = (fallback: string): HelperSuggestion => {
    const r = helpByRules(task, query, cands, rare)
    return { ...base, ...r, matches: tidyMatches(withExact(r.matches, exact), r.files), by: "rules", fallback }
  }
  if (!cands.length) return rules("nothing in Brain2 to match yet")
  if (input.rulesOnly) return rules("word match")
  if (!input.call || !input.ladder.length) return rules(input.call ? "no model installed" : "no model reachable")
  const listNames = new Map(input.lists.map((l) => [l.id, l.name]))
  const { out, hops } = await escalate<unknown>(
    input.call,
    input.ladder,
    { system: HELP_SYSTEM, user: helpPrompt(task, cands, listNames), schema: HELP_SCHEMA, maxTokens: 320 },
    (o) => {
      const c = cleanHelp(o, cands, task)
      return c.files.length || c.matches.length || c.questions.length ? null : "nothing on the shortlist"
    },
  )
  const read = cleanHelp(out, cands, task)
  if (!read.files.length && !read.matches.length && !read.questions.length && !exact.length) return rules("the model found nothing")
  return { ...base, ...read, matches: tidyMatches(withExact(read.matches, exact), read.files), by: "model", model: hops[hops.length - 1]?.model }
}
