/**
 * lib/list-view-features/semantic-search.ts — Rank a list's rows by how closely one attribute means the words typed
 *
 * An attribute value is split into **terms** (a multi-text value is its entries; a text is split on ; , | and new
 * lines). Each distinct term is scored once against the query: by meaning through the local embedding model
 * (`embedScores`, nomic-embed-text), and always by words, so "math" hits "Mathematics" with the model off too.
 *
 * Raw cosine is not a hit by itself: nomic puts unrelated short phrases near 0.45. A term **hits** when it clears the
 * query's own background (the 90th percentile of every term's score, plus a margin, never under 0.58). Its strength
 * (0–1) blends how far past the bar it is against an absolute ceiling and against the best term for this query.
 * A row's score combines its hits as a noisy-or (1 − Π(1 − s)), so two middling hits beat one, and more hits
 * always mean more match. Rows with no hit keep their order at the bottom. Pure except `scoreTermsByMeaning`.
 */

import type { AttributeValue, Task } from "@/lib/types"

export interface TermHit {
  term: string
  /** 0–1. Zero is no hit. */
  strength: number
}

export interface RankedRow {
  task: Task
  /** 0–1, noisy-or of the hits. */
  score: number
  /** Every term of the attribute, in its stored order, with its strength. */
  terms: TermHit[]
  hits: number
}

export type ScoreMode = "meaning" | "words"

export interface Ranking {
  rows: RankedRow[]
  /** How the terms were scored: "meaning" when the model answered, else "words". */
  mode: ScoreMode
}

/** Calibrated on the Books I Own Dewey subjects (302 terms, Dec 1 2026). */
export const SEMANTIC_CALIBRATION = {
  /** A hit never needs less raw cosine than this. */
  minBar: 0.58,
  /** Added to the query's 90th-percentile term score. */
  margin: 0.06,
  /** Cosine that counts as full strength. */
  ceiling: 0.85,
} as const

/** The terms of one attribute value, trimmed and in order, without repeats. */
export function termsOf(value: AttributeValue | undefined): string[] {
  if (value == null) return []
  const raw: string[] = Array.isArray(value)
    ? (value as unknown[]).map((v) => (typeof v === "string" || typeof v === "number" ? String(v) : ""))
    : typeof value === "string"
      ? value.split(/\s*(?:;|\||\n|,(?!\d))\s*/)
      : typeof value === "number" || typeof value === "boolean"
        ? [String(value)]
        : []
  const seen = new Set<string>()
  const out: string[] = []
  for (const r of raw) {
    const t = r.trim()
    const k = t.toLowerCase()
    if (!t || seen.has(k)) continue
    seen.add(k)
    out.push(t)
  }
  return out
}

const STOP = new Set(["a", "an", "and", "the", "of", "in", "on", "for", "to", "or", "with", "about", "by", "books", "book"])

function words(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !STOP.has(w))
}

/**
 * "math" ~ "mathematics" (one word starts the other), "psychology" ~ "psychological" (they share all but the last
 * two letters of the shorter). "psychedelics" is not "psychology": five shared letters is not a root.
 */
function sameRoot(a: string, b: string): boolean {
  if (a === b) return true
  const n = Math.min(a.length, b.length)
  if (n >= 4 && (a.startsWith(b) || b.startsWith(a))) return true
  let k = 0
  while (k < n && a[k] === b[k]) k++
  return k >= 5 && k >= n - 2
}

/** Word strength of one term for the query: the share of query words found in it; 1 for the phrase whole. */
export function wordStrength(query: string, term: string): number {
  const q = query.trim().toLowerCase()
  if (!q) return 0
  if (term.toLowerCase().includes(q) && q.length >= 3) return 1
  const qw = words(q)
  if (!qw.length) return 0
  const tw = words(term)
  const found = qw.filter((w) => tw.some((t) => sameRoot(w, t))).length
  return found / qw.length
}

/** Strengths from raw cosine scores for one query, calibrated against that query's own spread. */
export function strengthsFromCosines(sims: readonly number[], cal = SEMANTIC_CALIBRATION): number[] {
  if (!sims.length) return []
  const sorted = [...sims].sort((a, b) => a - b)
  const p90 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))]!
  const top = sorted[sorted.length - 1]!
  const bar = Math.max(cal.minBar, p90 + cal.margin)
  const span = Math.max(top - bar, 0.05)
  return sims.map((s) => {
    if (s < bar) return 0
    const abs = (s - bar) / Math.max(cal.ceiling - bar, 0.05)
    const rel = (s - bar) / span
    // A term just over the bar still reads as a hit.
    return Math.min(1, Math.max(0.12, 0.5 * Math.min(1, abs) + 0.5 * Math.min(1, rel)))
  })
}

/** 1 − Π(1 − s): every extra hit adds, none can pass 1. */
export function combineHits(strengths: readonly number[]): number {
  let miss = 1
  for (const s of strengths) if (s > 0) miss *= 1 - Math.min(1, s)
  return 1 - miss
}

/**
 * Rank rows by their terms. `strengthOf` gives each distinct term's strength for the query (lower-cased key).
 * Sorted by score, then by number of hits; rows without a hit keep their order after the rest.
 */
export function rankRows(
  tasks: readonly Task[],
  attributeId: string,
  strengthOf: ReadonlyMap<string, number>,
): RankedRow[] {
  const rows = tasks.map((task, i) => {
    const terms = termsOf(task.attributes?.[attributeId]).map((term) => ({ term, strength: strengthOf.get(term.toLowerCase()) ?? 0 }))
    const hitStrengths = terms.filter((t) => t.strength > 0).map((t) => t.strength)
    return { row: { task, score: combineHits(hitStrengths), terms, hits: hitStrengths.length }, i }
  })
  rows.sort((a, b) => b.row.score - a.row.score || b.row.hits - a.row.hits || a.i - b.i)
  return rows.map((r) => r.row)
}

/** Every distinct term on these rows, in first-seen order. */
export function distinctTerms(tasks: readonly Task[], attributeId: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const t of tasks) {
    for (const term of termsOf(t.attributes?.[attributeId])) {
      const k = term.toLowerCase()
      if (seen.has(k)) continue
      seen.add(k)
      out.push(term)
    }
  }
  return out
}

/** Word strengths only: what ranking falls back to when the model is off. */
export function strengthsByWords(query: string, terms: readonly string[]): Map<string, number> {
  return new Map(terms.map((t) => [t.toLowerCase(), wordStrength(query, t)]))
}

/** Meaning strengths, each raised to its word strength so a literal hit is never lost. */
export function mergeStrengths(terms: readonly string[], meaning: readonly number[], query: string): Map<string, number> {
  const strengths = strengthsFromCosines(meaning)
  return new Map(terms.map((t, i) => [t.toLowerCase(), Math.max(strengths[i] ?? 0, wordStrength(query, t))]))
}

export type CosineScorer = (query: string, texts: string[], signal?: AbortSignal) => Promise<number[] | null>

/**
 * Strength of every term for the query, by meaning when the scorer answers, else by words. The scorer defaults to
 * the local embedding model (`lib/bim-flow/ollama.ts` `embedScores`), which caches vectors for the page's life.
 */
export async function scoreTermsByMeaning(
  query: string,
  terms: readonly string[],
  opts: { scorer?: CosineScorer; signal?: AbortSignal } = {},
): Promise<{ strengths: Map<string, number>; mode: ScoreMode }> {
  const q = query.trim()
  if (!q || !terms.length) return { strengths: new Map(), mode: "words" }
  let scorer = opts.scorer
  if (!scorer) {
    const { embedScores } = await import("@/lib/bim-flow/ollama")
    scorer = embedScores
  }
  const sims = await scorer(q, [...terms], opts.signal).catch(() => null)
  if (!sims || sims.length !== terms.length) return { strengths: strengthsByWords(q, terms), mode: "words" }
  return { strengths: mergeStrengths(terms, sims, q), mode: "meaning" }
}
