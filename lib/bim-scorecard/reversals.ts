/**
 * lib/bim-scorecard/reversals.ts — Reverted verdicts, per writer (G4)
 *
 * Graph integrity G4 (`docs/GRAPH_INTEGRITY_PLAN.md`). Each time the person undoes a machine write inside the window
 * (`lib/graph-integrity/reversal.ts`), one `reverted` row lands here, filed under the writer (a BIMBY's name, the
 * Gardener) and its run. A Gardener write also gets a `reverted` row in the Gardener verdict log, so the same
 * accept-rate table counts it as a No. Rows live in `localStorage` (capped) and every row also goes to the vault
 * ledger `writer-verdicts`.
 */
import type { GardenerJob } from "@/lib/gardener/types"
import { backfillLedgerOnce, queueLedgerRows } from "@/lib/ledger-sync"
import type { ReversalRow } from "@/lib/graph-integrity/reversal"
import { loadGardenerVerdicts, recordGardenerVerdicts, type GardenerVerdictRow } from "./gardener"

export const WRITER_REVERSALS_KEY = "brain2-writer-reversals-v1"
const CAP = 2000

export function loadReversals(): ReversalRow[] {
  try {
    const rows = JSON.parse(localStorage.getItem(WRITER_REVERSALS_KEY) ?? "[]") as ReversalRow[]
    return Array.isArray(rows) ? rows : []
  } catch {
    return []
  }
}

/** The Gardener job a tidy-up belongs to: from its own verdict rows, else from its id's prefix. */
export function gardenerJobOf(tidyUpId: string, rows: readonly GardenerVerdictRow[]): GardenerJob | null {
  const known = rows.find((r) => r.tidyUpId === tidyUpId)
  if (known) return known.job
  if (tidyUpId.startsWith("merge-")) return "merge"
  if (tidyUpId.startsWith("file:")) return "file"
  if (tidyUpId.startsWith("link:") || tidyUpId.startsWith("unlink:")) return "link"
  if (tidyUpId.startsWith("retire-")) return "retire"
  return null
}

export function recordReversals(rows: readonly ReversalRow[]): void {
  if (!rows.length || typeof localStorage === "undefined") return
  const prior = loadReversals()
  const seen = new Set(prior.map((r) => r.id))
  const fresh = rows.filter((r) => !seen.has(r.id))
  if (!fresh.length) return
  backfillLedgerOnce("writer-verdicts", () => prior)
  queueLedgerRows("writer-verdicts", fresh)
  try {
    localStorage.setItem(WRITER_REVERSALS_KEY, JSON.stringify([...prior, ...fresh].slice(-CAP)))
  } catch {}
  const verdicts = loadGardenerVerdicts()
  const gardener: GardenerVerdictRow[] = []
  for (const r of fresh) {
    if (!r.tidyUpId) continue
    const job = gardenerJobOf(r.tidyUpId, verdicts)
    if (job) gardener.push({ at: r.at, job, tidyUpId: r.tidyUpId, verdict: "reverted" })
  }
  recordGardenerVerdicts(gardener)
}

export interface WriterRate {
  writer: string
  /** Machine structural writes in the ledger (lists, links, types placed, items made). */
  written: number
  reverted: number
  /** Written and not reverted, over written; null with nothing written. */
  rate: number | null
}

/**
 * One row per writer: how many structural writes it made (counted by the caller from the ledger) and how many the
 * person reverted. G5 builds the weekly table and the tripwire on this.
 */
export function writerRates(written: ReadonlyMap<string, number>, reversals: readonly ReversalRow[], since?: string): WriterRate[] {
  const reverted = new Map<string, number>()
  for (const r of reversals) if (!since || r.at >= since) reverted.set(r.writer, (reverted.get(r.writer) ?? 0) + 1)
  const names = [...new Set([...written.keys(), ...reverted.keys()])].sort()
  return names.map((writer) => {
    const w = written.get(writer) ?? 0
    const n = reverted.get(writer) ?? 0
    const total = Math.max(w, n)
    return { writer, written: w, reverted: n, rate: total ? (total - n) / total : null }
  })
}
