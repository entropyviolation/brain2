/**
 * lib/graph/triple-sentence.ts — One template sentence per triple.
 *
 * The line Cmd-K already shows: subject · relation · object · order, and a
 * date when the triple has one. At most 12. Private items (KG-P7: cycle,
 * sleep, mood, intake, a person's notes) stay out, the way `graphSnapshot`
 * leaves them out. A derived edge says it is derived. Nothing here says
 * "you will" or "you should".
 */
import { isPrivateItem } from "@/lib/graph/graph-snapshot"
import type { ItemRecord } from "@/lib/types"

export const TRIPLE_SENTENCE_CAP = 12

/** A spine triple or a whole-vault edge. Only the words of the line are read. */
export interface SentenceTriple {
  s: string
  p: string
  o: string
  order: string
  at?: string
}

/** Enough of an item to know whether its subgraph stays home. */
export interface SentenceItem {
  id: string
  type?: string
  lists?: readonly string[]
  tags?: readonly string[]
}

export interface SentenceOptions {
  labels?: Record<string, string> | ((id: string) => string)
  items?: readonly SentenceItem[]
  /** Keep private items. Default: drop them. */
  includePrivate?: boolean
}

export interface SpokenTriple {
  line: string
  at?: string
}

/** `Ada · mother-of · Lio · recorded · 2026-10-27` */
export function tripleLine(triple: SentenceTriple, label: (id: string) => string): string {
  const when = triple.at ? ` · ${triple.at}` : ""
  return `${label(triple.s)} · ${triple.p} · ${label(triple.o)} · ${triple.order}${when}`
}

function labelOf(opts: SentenceOptions): (id: string) => string {
  const labels = opts.labels
  if (typeof labels === "function") return (id) => labels(id) || id
  return (id) => labels?.[id] || id
}

function privateIds(items: readonly SentenceItem[] | undefined): Set<string> {
  const ids = new Set<string>()
  for (const item of items ?? []) {
    if (!item?.id) continue
    const note = (item.type ?? "").toLowerCase() === "note"
    if (note || isPrivateItem(item as ItemRecord)) ids.add(item.id)
  }
  return ids
}

function touchesPrivate(address: string, ids: Set<string>): boolean {
  if (address.startsWith("item:")) return ids.has(address.slice("item:".length))
  return ids.has(address)
}

/** The kept triples, in order, capped. Private ends are dropped before the cap. */
export function speakTriples(triples: readonly SentenceTriple[], opts: SentenceOptions = {}): SpokenTriple[] {
  const label = labelOf(opts)
  const hidden = opts.includePrivate ? new Set<string>() : privateIds(opts.items)
  const out: SpokenTriple[] = []
  for (const triple of triples) {
    if (!triple?.s || !triple.p || !triple.o || !triple.order) continue
    if (hidden.size && (touchesPrivate(triple.s, hidden) || touchesPrivate(triple.o, hidden))) continue
    out.push({ line: tripleLine(triple, label), ...(triple.at ? { at: triple.at } : {}) })
    if (out.length >= TRIPLE_SENTENCE_CAP) break
  }
  return out
}

/** At most `TRIPLE_SENTENCE_CAP` sentences. An empty slice returns none. */
export function tripleSentences(triples: readonly SentenceTriple[], opts: SentenceOptions = {}): string[] {
  return speakTriples(triples, opts).map((row) => row.line)
}
