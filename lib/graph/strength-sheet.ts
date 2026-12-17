/**
 * lib/graph/strength-sheet.ts — Strength you can open (idea 5, idea 2)
 *
 * The number on a formulation is this sheet: which addresses, which stance,
 * what weight each line carried and where that weight came from, and which
 * dates. Keep and undo are counts of other sentences that still cite a source
 * and sentences that ended while citing it. Keep and undo are shown as counts,
 * never folded into a score.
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

/**
 * Sentences that cite `address`, split into ones that still hold and ones that ended.
 * `selfId`: the sentence being read. It cites its own sources, so it is left out of its own record.
 */
export function sourceRecord(items: readonly FormulationItem[], address: string, today: string, selfId?: string): SourceRecord {
  const kept: KeepRow[] = []
  const undone: KeepRow[] = []
  for (const item of items) {
    if (selfId && item.id === selfId) continue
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

const FROM: Record<string, string> = {
  source: "source's trust",
  default: "default trust",
  observation: "observation",
  "what-if": "what-if",
}

/**
 * Lines for the open sheet. Each evidence line shows its stance, the weight it
 * carried, and where that weight came from (the source's own trust attribute,
 * the default, or an observation). Keep and undo are counts with dates, one
 * pair per address, and never a score.
 */
export function strengthSheetLines(explained: BeliefStrengthExplained, records: readonly SourceRecord[]): string[] {
  const lines: string[] = []
  for (const term of explained.terms) {
    if (term.skipped) {
      if (term.skipReason === "not-evidence") continue
      const why = term.skipReason === "ended" ? "ended, not counted" : "unknown address, not counted"
      lines.push(`${term.relation} ${term.targetId} — ${why}`)
      continue
    }
    const from = term.trustFrom ? FROM[term.trustFrom] ?? term.trustFrom : "no weight"
    lines.push(`${term.relation} ${term.targetId} · ${term.stance} · weight ${term.trust.toFixed(2)} (${from}) · ${term.signed >= 0 ? "+" : ""}${term.signed.toFixed(2)}`)
  }
  if (!explained.contributingLinks && !lines.length) lines.push("No evidence links.")
  for (const record of records) {
    if (!record.kept.length && !record.undone.length) continue
    lines.push(`${record.address}: other sentences citing it · kept ${record.kept.length} (${dates(record.kept)}) · ended ${record.undone.length} (${dates(record.undone)})`)
  }
  lines.push(`Strength ${explained.strength.toFixed(2)} from ${explained.contributingLinks} link${explained.contributingLinks === 1 ? "" : "s"}.`)
  return lines
}
