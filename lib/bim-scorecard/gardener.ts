/**
 * lib/bim-scorecard/gardener.ts — The Gardener's accept rates, per job
 *
 * Each tidy-up the person decides on (accept, dismiss) or that a job applied by itself is one verdict row. The
 * rate per job is accepts over decisions, auto-applied rows left out: a job you always accept is the one worth
 * letting run alone (`docs/BRAIN_MODEL_PLAN.md` section 12). Rows live in `localStorage` (capped), next to the
 * BIM scorecard's other counts. Pure helpers plus a tiny load and append.
 */
import type { GardenerJob } from "@/lib/gardener/types"
import { GARDENER_JOBS } from "@/lib/gardener/types"

export type GardenerVerdict = "accept" | "dismiss" | "auto"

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
  /** Accepted over decided, or null with nothing decided yet. */
  rate: number | null
}

export const GARDENER_VERDICTS_KEY = "brain2-gardener-verdicts-v1"
const CAP = 2000

export function gardenerRates(rows: readonly GardenerVerdictRow[], since?: string): GardenerRate[] {
  return GARDENER_JOBS.map((job) => {
    const mine = rows.filter((r) => r.job === job && (!since || r.at >= since))
    const accepted = mine.filter((r) => r.verdict === "accept").length
    const dismissed = mine.filter((r) => r.verdict === "dismiss").length
    const auto = mine.filter((r) => r.verdict === "auto").length
    const decided = accepted + dismissed
    return { job, accepted, dismissed, auto, rate: decided ? accepted / decided : null }
  })
}

export function formatGardenerRates(rates: readonly GardenerRate[]): string {
  return rates
    .map((r) => `${r.job}: ${r.rate === null ? "none decided" : `${Math.round(r.rate * 100)}% of ${r.accepted + r.dismissed}`}${r.auto ? `, ${r.auto} auto` : ""}`)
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

export function recordGardenerVerdicts(rows: readonly GardenerVerdictRow[]): void {
  if (!rows.length) return
  try {
    const next = [...loadGardenerVerdicts(), ...rows].slice(-CAP)
    localStorage.setItem(GARDENER_VERDICTS_KEY, JSON.stringify(next))
  } catch {}
}
