/**
 * lib/swarm-lab/plan.ts — Turn a plan into jobs: one model call per copy per line per point
 */

import { VOTE_POINTS, pointSystem, type VotePoint } from "@/lib/swarm-vote/points"
import type { SwarmPlan, VoterGroup } from "./types"

/** Rewordings of the voters' prompt. Variant 0 is the point's own wording. */
export const VARIANTS: { id: number; name: string; wrap: (system: string) => string }[] = [
  { id: 0, name: "as written", wrap: (s) => s },
  { id: 1, name: "terse", wrap: (s) => `Pick from the list. Best first. Skip what does not fit.\n${s.split("\n").slice(1).join("\n")}` },
  { id: 2, name: "careful", wrap: (s) => `${s}\nRead the whole line before you choose. If two choices fit, put the more specific one first.` },
]

export interface Job {
  point: VotePoint
  caseIndex: number
  group: VoterGroup
  copy: number
  /** The temperature this copy runs at (`tempOf`). */
  temperature: number
  system: string
}

/** Temperature of copy `i` of `n`: evenly over `temperature ± tempSpread`, kept in 0 to 2. */
export function tempOf(g: Pick<VoterGroup, "temperature" | "tempSpread" | "copies">, i: number): number {
  const w = g.tempSpread ?? 0
  const t = w > 0 && g.copies > 1 ? g.temperature - w + (2 * w * i) / (g.copies - 1) : g.temperature
  return Math.round(Math.min(2, Math.max(0, t)) * 100) / 100
}

export const pointById = (id: string): VotePoint | undefined => VOTE_POINTS.find((p) => p.id === id)

export function jobsOf(plan: SwarmPlan, points: readonly VotePoint[] = VOTE_POINTS): Job[] {
  const jobs: Job[] = []
  for (const id of plan.points) {
    const point = points.find((p) => p.id === id)
    if (!point) continue
    const only = plan.lines?.[id]
    const idx = only?.length ? only.filter((i) => i >= 0 && i < point.cases.length) : point.cases.map((_, i) => i)
    for (const group of plan.groups) {
      const system = (VARIANTS[group.variant] ?? VARIANTS[0]!).wrap(pointSystem(point.intro, point.actions, point.outro))
      for (let copy = 0; copy < group.copies; copy++) for (const caseIndex of idx) jobs.push({ point, caseIndex, group, copy, temperature: tempOf(group, copy), system })
    }
  }
  // Interleave copies so a stopped run still has a few samples of every line.
  return jobs.sort((a, b) => a.copy - b.copy)
}

/** Copies at temperature 0 give one ballot again and again: say so before the run. */
export function planWarnings(plan: SwarmPlan): string[] {
  const out: string[] = []
  for (const g of plan.groups) {
    if (g.copies > 1 && g.temperature === 0 && !g.tempSpread) out.push(`${g.model}: ${g.copies} copies at temperature 0 answer the same; use 0.6 to 1.0.`)
    if (g.maxTokens < 200) out.push(`${g.model}: a ${g.maxTokens}-token cap cuts long rankings off mid-answer (bim-lane needs about 200).`)
  }
  return out
}
