/**
 * lib/graph/strength-sheet.ts — Strength you can open (idea 5, idea 2)
 *
 * The number on a formulation is this sheet: which addresses, which stance,
 * which dates. Keep and undo are counts of sentences that still cite a source
 * and sentences that ended while citing it. There is no trust score.
 */
import type { BeliefStrengthExplained } from "@/lib/belief-strength"
import { FORMULATION_ATTR, sentenceHolds, type FormulationItem } from "@/lib/graph/formulation"
import { sameSource } from "@/lib/graph/source-node"

export interface KeepRow {
  id: string
  title: string
  date: string
}

export interface SourceRecord {
  address: string
  kept: KeepRow[]
  undone: KeepRow[]
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function titleOf(item: FormulationItem): string {
  return item.title?.trim() || text(item.attributes?.[FORMULATION_ATTR.statement]) || item.id
}

function dateOf(item: FormulationItem, ended: boolean): string {
  const attrs = item.attributes ?? {}
  if (ended) return text(attrs[FORMULATION_ATTR.until]) || text(attrs.seenLast)
  return text(attrs[FORMULATION_ATTR.stated]) || text(attrs.seenFirst) || text(attrs.seenLast)
}

/** Sentences that cite `address`, split into ones that still hold and ones that ended. */
export function sourceRecord(items: readonly FormulationItem[], address: string, today: string): SourceRecord {
  const kept: KeepRow[] = []
  const undone: KeepRow[] = []
  for (const item of items) {
    const cites = (item.links ?? []).some((link) => sameSource(link.targetId, address) || link.targetId === address)
    if (!cites) continue
    const row = { id: item.id, title: titleOf(item), date: dateOf(item, !sentenceHolds(item, today)) }
    if (sentenceHolds(item, today)) kept.push(row)
    else undone.push(row)
  }
  const byDate = (a: KeepRow, b: KeepRow) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)
  kept.sort(byDate)
  undone.sort(byDate)
  return { address, kept, undone }
}

function dates(rows: readonly KeepRow[]): string {
  const unique = [...new Set(rows.map((row) => row.date).filter(Boolean))]
  return unique.length ? unique.join(", ") : "no date"
}

/**
 * Lines for the open sheet. Stance and address are shown. The source's trust
 * attribute is not. Keep and undo are counts with dates.
 */
export function strengthSheetLines(explained: BeliefStrengthExplained, records: readonly SourceRecord[]): string[] {
  const lines: string[] = []
  for (const term of explained.terms) {
    if (term.skipped) {
      const why = term.skipReason === "ended" ? "ended" : term.skipReason === "unknown-source" ? "unknown address" : "not evidence"
      lines.push(`${term.relation} ${term.targetId} — ${why}`)
      continue
    }
    lines.push(`${term.relation} ${term.targetId} · ${term.stance}`)
  }
  if (!explained.terms.length) lines.push("No evidence links.")
  for (const record of records) {
    lines.push(`Kept ${record.kept.length} · ${dates(record.kept)}`)
    lines.push(`Undone ${record.undone.length} · ${dates(record.undone)}`)
  }
  lines.push(`Strength ${explained.strength.toFixed(2)} from ${explained.contributingLinks} links. No trust score.`)
  return lines
}
