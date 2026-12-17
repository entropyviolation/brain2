/**
 * lib/bim-scorecard/gardener.ts — The Gardener's accept rates, per job
 *
 * Each tidy-up the person decides on (accept, dismiss) or that a job applied by itself is one verdict row. The
 * rate per job is accepts over decisions, auto-applied rows left out: a job you always accept is the one worth
 * letting run alone (`docs/BRAIN_MODEL_PLAN.md` section 12). G4: when the person later undoes a Gardener write inside
 * the window, a `reverted` row follows (`lib/bim-scorecard/reversals.ts`). Reverted is a No: that tidy-up counts as
 * decided and not accepted, whether it was accepted or applied by itself. Rows live in `localStorage` (capped), next to the
 * BIM scorecard's other counts. Pure helpers plus a tiny load and append.
 */
import type { GardenerJob } from "@/lib/gardener/types"
import { backfillLedgerOnce, queueLedgerRows } from "@/lib/ledger-sync"
import { GARDENER_JOBS } from "@/lib/gardener/types"

export type GardenerVerdict = "accept" | "dismiss" | "auto" | "reverted"

export interface GardenerVerdictRow {
  at: string
  job: GardenerJob
  tidyUpId: string
  verdict: GardenerVerdict
}

export interface GardenerRate {
  job: GardenerJob
  accepted: number
  dismissed: number
  auto: number
  /** Accepted or auto-applied, then undone by the person (G4). Counted as a No. */
  reverted: number
  /** Accepted over decided, or null with nothing decided yet. */
  rate: number | null
}

export const GARDENER_VERDICTS_KEY = "brain2-gardener-verdicts-v1"
const CAP = 2000

export function gardenerRates(rows: readonly GardenerVerdictRow[], since?: string): GardenerRate[] {
  return GARDENER_JOBS.map((job) => {
    const mine = rows.filter((r) => r.job === job && (!since || r.at >= since))
    const undone = new Set(mine.filter((r) => r.verdict === "reverted").map((r) => r.tidyUpId))
    const accepted = mine.filter((r) => r.verdict === "accept" && !undone.has(r.tidyUpId)).length
    const dismissed = mine.filter((r) => r.verdict === "dismiss").length
    const auto = mine.filter((r) => r.verdict === "auto" && !undone.has(r.tidyUpId)).length
    const reverted = undone.size
    const decided = accepted + dismissed + reverted
    return { job, accepted, dismissed, auto, reverted, rate: decided ? accepted / decided : null }
  })
}

export function formatGardenerRates(rates: readonly GardenerRate[]): string {
  return rates
    .map(
      (r) =>
        `${r.job}: ${r.rate === null ? "none decided" : `${Math.round(r.rate * 100)}% of ${r.accepted + r.dismissed + r.reverted}`}${r.auto ? `, ${r.auto} auto` : ""}${r.reverted ? `, ${r.reverted} reverted` : ""}`,
    )
    .join("; ")
}

export function loadGardenerVerdicts(): GardenerVerdictRow[] {
  try {
    const rows = JSON.parse(localStorage.getItem(GARDENER_VERDICTS_KEY) ?? "[]") as GardenerVerdictRow[]
    return Array.isArray(rows) ? rows : []
  } catch {
    return []
  }
}

/** The vault row: the same fields plus an id, so a resend is written once. */
export const gardenerVerdictLedgerRow = (row: GardenerVerdictRow) => ({ id: `${row.at}|${row.job}|${row.tidyUpId}|${row.verdict}`, ...row })

export function recordGardenerVerdicts(rows: readonly GardenerVerdictRow[]): void {
  if (!rows.length) return
  // G2: this cache is capped at CAP; the vault keeps every verdict (`lib/ledger-sync.ts`). Older rows go once.
  backfillLedgerOnce("gardener-verdicts", () => loadGardenerVerdicts().map(gardenerVerdictLedgerRow))
  queueLedgerRows("gardener-verdicts", rows.map(gardenerVerdictLedgerRow))
  try {
    const next = [...loadGardenerVerdicts(), ...rows].slice(-CAP)
    localStorage.setItem(GARDENER_VERDICTS_KEY, JSON.stringify(next))
  } catch {}
}
