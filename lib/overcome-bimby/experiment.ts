/**
 * lib/overcome-bimby/experiment.ts — Test different tactics, and read the scoreboard (pure)
 *
 * `pick.ts` exploits what worked. This swaps the last slot of a push for the tactic offered least often that still fits the
 * barrier, so every tactic gets tried and the person's Started / Still stuck marks can say which ones work for them.
 */
import { TACTICS } from "./tactics"
import type { Reading, ResistanceEntry, Tactic } from "./types"

export const offeredCount = (log: ResistanceEntry[], id: string): number => log.filter((e) => e.offered.includes(id)).length

/**
 * The one rotation: the least-tried arm in the pool, ties broken by catalog order.
 * `withExperiment` uses it for a push's last slot. The strategy picker uses it for the 20% explore.
 */
export function leastTried<T extends { id: string }>(pool: readonly T[], tries: (id: string) => number, order: (item: T) => number): T | undefined {
  if (!pool.length) return undefined
  return [...pool].sort((a, b) => tries(a.id) - tries(b.id) || order(a) - order(b))[0]
}

/** Keep the first two picks; the third is the least-tried tactic of a different kind that fits the barrier. */
export function withExperiment(picked: Tactic[], reading: Reading, log: ResistanceEntry[]): { tactics: Tactic[]; experiment?: string } {
  if (picked.length < 3) return { tactics: picked }
  const kept = picked.slice(0, 2)
  const kinds = new Set(kept.map((t) => t.kind))
  const fits = (t: Tactic) => !t.helps.length || t.helps.includes(reading.barrier)
  const pool = TACTICS.filter((t) => t.kind !== "restart" && !picked.includes(t) && !kinds.has(t.kind) && fits(t))
  const pickOne = leastTried(pool, (id) => offeredCount(log, id), (t) => TACTICS.indexOf(t))
  if (!pickOne) return { tactics: picked }
  return { tactics: [...kept, pickOne], experiment: pickOne.id }
}

export interface TacticRow {
  id: string
  name: string
  offered: number
  started: number
  stuck: number
  /** started / (started + stuck); null until something is marked. */
  rate: number | null
}

export function tacticScoreboard(log: ResistanceEntry[]): TacticRow[] {
  return TACTICS.map((t) => {
    const started = log.filter((e) => e.tried?.tacticId === t.id && e.tried.outcome === "started").length
    const stuck = log.filter((e) => e.tried?.tacticId === t.id && e.tried.outcome === "stuck").length
    return { id: t.id, name: t.name, offered: offeredCount(log, t.id), started, stuck, rate: started + stuck ? started / (started + stuck) : null }
  })
    .filter((r) => r.offered > 0)
    .sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1) || b.offered - a.offered)
}
