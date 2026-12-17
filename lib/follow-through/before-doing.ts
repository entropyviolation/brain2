/**
 * lib/follow-through/before-doing.ts — Done share after a thought cluster (P6)
 *
 * For each cluster, the share of confirmed settled steps said within two hours after a line
 * in that cluster. A step counts once per cluster. Below `BEFORE_MIN` the line names the
 * count and does not state a share. Nothing here is named for one life.
 *
 * Plan: `docs/PREDICT_AND_STEER_PLAN.md` (P6).
 */
import type { Ledger } from "./types"

/** A step said this soon after a clustered line counts for that cluster. */
export const BEFORE_HOURS = 2

/** Fewer steps than this and the line says the count, not a share. */
export const BEFORE_MIN = 3

const WINDOW_MS = BEFORE_HOURS * 3600_000

export interface BeforeMark {
  at: string
  cluster: number
  /** Display name. Falls back to "cluster N". */
  name?: string
}

export interface BeforeRow {
  cluster: number
  name: string
  steps: number
  done: number
  /** `done / steps`. Null only when nothing counted. The line still withholds a thin share. */
  share: number | null
}

/** One row per cluster that has at least one counted step, cluster index order. */
export function beforeDoing(steps: readonly { at: string; done: boolean }[], marks: readonly BeforeMark[]): BeforeRow[] {
  const by = new Map<number, { name: string; lines: number[] }>()
  for (const m of marks) {
    if (!Number.isInteger(m.cluster) || m.cluster < 0) continue
    const t = new Date(m.at).getTime()
    if (!Number.isFinite(t)) continue
    const row = by.get(m.cluster) ?? { name: `cluster ${m.cluster + 1}`, lines: [] }
    const name = m.name?.trim()
    if (name) row.name = name
    row.lines.push(t)
    by.set(m.cluster, row)
  }
  const parsed = steps.flatMap((s) => {
    const t = new Date(s.at).getTime()
    return Number.isFinite(t) ? [{ t, done: s.done }] : []
  })
  const out: BeforeRow[] = []
  for (const [cluster, row] of [...by.entries()].sort((a, b) => a[0] - b[0])) {
    let n = 0
    let done = 0
    for (const s of parsed) {
      if (!row.lines.some((line) => s.t >= line && s.t - line <= WINDOW_MS)) continue
      n += 1
      if (s.done) done += 1
    }
    if (!n) continue
    out.push({ cluster, name: row.name, steps: n, done, share: done / n })
  }
  return out
}

/** One compact line. A thin cluster names its count and does not state a share. */
export function beforeDoingLine(rows: readonly BeforeRow[]): string {
  if (!rows.length) return ""
  const parts = rows.map((r) => {
    if (r.steps < BEFORE_MIN) {
      const noun = r.steps === 1 ? "step" : "steps"
      return `${r.name}: ${r.steps} ${noun}, too few to say`
    }
    return `${r.name}: ${r.done} of ${r.steps} steps done`
  })
  return `Before doing — ${parts.join("; ")}.`
}

/** Confirmed settled steps only. Open and proposed steps are not a share. */
export function beforeDoingFrom(l: Ledger, marks: readonly BeforeMark[]): string {
  const steps: { at: string; done: boolean }[] = []
  for (const i of l.intentions) {
    for (const s of i.steps) {
      if (s.standing !== "confirmed" || s.verdict === "open") continue
      steps.push({ at: i.at, done: s.verdict === "done" || s.verdict === "late" })
    }
  }
  return beforeDoingLine(beforeDoing(steps, marks))
}
