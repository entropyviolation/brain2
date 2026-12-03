/**
 * lib/lists-helper/profile.ts — `profileItems`: what a list's items are about, counted (pure, read-only)
 *
 * The Lists BIMBY's read for "what are they about?". It picks the attributes that say what an item is about
 * (genre, subject, Dewey subjects, category, topic, tags) and who made it (authors, artist, director), and counts
 * each term across the items. Nothing is written and no model is asked: the counts are the facts a summary may use.
 *
 * Terms are folded by case ("Science fiction" and "science fiction" are one), and junk is dropped: mangled
 * imports ("G?del"), bare year spans ("1900-1999"), and terms longer than 60 characters.
 */

import { termsOf } from "@/lib/list-view-features/semantic-search"
import type { AttributeDefinition, Task } from "@/lib/types"

/** Attribute names that say what an item is about. */
const ABOUT_NAME = /\b(?:genres?|subjects?|dewey|categor(?:y|ies)|topics?|themes?|tags?|shel(?:f|ves)|fields?|kinds?|styles?|cuisines?|moods?|keywords?)\b/i
/** Attribute names that say who made it. "Author roles" is not a maker. */
const MAKER_NAME = /\b(?:authors?|artists?|directors?|creators?|writers?|composers?|brands?|makers?)\b/i
const NOT_A_FACET = /\b(?:roles?|ids?|numbers?|call|isbns?|codes?)\b/i
/** Attribute names that hold the year an item came out. */
const YEAR_NAME = /^(?:date|year|published|publication year|release year|year published)$/i
/** Attribute types whose values are terms. */
const TERM_TYPES = new Set(["string", "multistring", "selection", "list", "link"])

const isJunk = (t: string) => /[?�]/.test(t) || /^\d{3,4}(?:\s*-\s*\d{2,4})?$/.test(t) || t.length > 60

export interface TermCount {
  term: string
  n: number
  /** Short titles of the first items that hold the term (four at most), so a summary can name real examples. */
  titles: string[]
}

export interface Facet {
  /** The attribute's name ("Dewey subjects"), or "Tags". */
  name: string
  attributeId: string
  /** Items that hold at least one term. */
  held: number
  /** Every term, most items first. */
  terms: TermCount[]
}

export interface ListProfile {
  count: number
  /** What the items are about, the attribute most items hold first. */
  about: Facet[]
  /** Who made them, when the list keeps that. */
  makers: Facet | null
  /** The span of years, when the list keeps one. */
  years: { from: number; to: number; held: number } | null
  /** Every item's short title ("Gödel, Escher, Bach"), in the store's order. */
  titles: string[]
}

/** "Gödel, Escher, Bach: An Eternal Golden Braid (20th Anniversary)" → "Gödel, Escher, Bach". */
export function shortTitle(title: string): string {
  const cut = title.replace(/\s*[([].*$/, "").replace(/:\s.*$/, "").trim()
  return cut.length >= 3 ? cut : title.trim()
}

function tally(items: readonly Task[], read: (t: Task) => string[], name: (t: Task) => string): { held: number; terms: TermCount[] } {
  const by = new Map<string, TermCount>()
  let held = 0
  for (const t of items) {
    const seen = new Set<string>()
    for (const raw of read(t)) {
      const term = raw.trim()
      const key = term.toLowerCase()
      if (!term || isJunk(term) || seen.has(key)) continue
      seen.add(key)
      const had = by.get(key)
      const title = name(t)
      if (had) {
        had.n++
        if (had.titles.length < 4 && title && !had.titles.includes(title)) had.titles.push(title)
        // The capitalized spelling reads better than the one typed first.
        if (/^[a-z]/.test(had.term) && /^[A-Z]/.test(term)) had.term = term
      } else by.set(key, { term, n: 1, titles: title ? [title] : [] })
    }
    if (seen.size) held++
  }
  return { held, terms: [...by.values()].sort((a, b) => b.n - a.n || a.term.localeCompare(b.term)) }
}

/** The items' facets, makers, years and titles. `defs` are every attribute the items can hold (`listAttributeDefs`). */
export function profileItems(items: readonly Task[], defs: readonly AttributeDefinition[], titleOf: (t: Task) => string = (t) => t.title ?? ""): ListProfile {
  const name = (t: Task) => shortTitle(titleOf(t))
  const about: Facet[] = []
  let makers: Facet | null = null
  let years: ListProfile["years"] = null
  for (const d of defs) {
    const label = (d.name ?? "").trim()
    if (!label) continue
    if (YEAR_NAME.test(label) && !years) {
      const ys = items.map((t) => Number(t.attributes?.[d.id])).filter((y) => Number.isInteger(y) && y > 1000 && y < 3000)
      if (ys.length) years = { from: Math.min(...ys), to: Math.max(...ys), held: ys.length }
      continue
    }
    if (!TERM_TYPES.has(d.type) || NOT_A_FACET.test(label)) continue
    const isAbout = ABOUT_NAME.test(label)
    const isMaker = !isAbout && MAKER_NAME.test(label)
    if (!isAbout && !isMaker) continue
    const { held, terms } = tally(items, (t) => termsOf(t.attributes?.[d.id]), name)
    if (!held) continue
    const facet: Facet = { name: label, attributeId: d.id, held, terms }
    if (isAbout) about.push(facet)
    else if (!makers || held > makers.held) makers = facet
  }
  const tags = tally(items, (t) => t.tags ?? [], name)
  if (tags.held) about.push({ name: "Tags", attributeId: "tags", held: tags.held, terms: tags.terms })
  about.sort((a, b) => b.held - a.held)
  return { count: items.length, about, makers, years, titles: items.map(name).filter(Boolean) }
}

/** The profile as plain lines: what the summary is grounded in, and what the chat folds under the answer. */
export function profileLines(p: ListProfile, perFacet = 12): string[] {
  const join = (f: Facet, n: number) => f.terms.slice(0, n).map((c) => `${c.term} ${c.n}`).join(", ")
  const out = [`${p.count} items`]
  for (const f of p.about) out.push(`${f.name} (on ${f.held}): ${join(f, perFacet)}`)
  if (p.makers) out.push(`${p.makers.name} (on ${p.makers.held}): ${join(p.makers, 8)}`)
  if (p.years) out.push(`Years: ${p.years.from} to ${p.years.to} (on ${p.years.held})`)
  return out
}
