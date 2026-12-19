/**
 * lib/bim-scorecard/overlap.ts — How many lanes would claim each line (L1 of `docs/LEARN_AND_PRUNE_PLAN.md`)
 *
 * Pure. Reads the claim chains the lane shadow check already builds (`shadow.ts`, `npm run bim:shadow`) and counts,
 * per line, the lanes besides the ladder that would take it. That count decides where learning effort pays:
 *
 * - Mostly **one** claimer: lanes rarely compete, so learned weights barely change a pick. Put the work into
 *   coverage: lines no lane reads (unclaimed) and lanes that read too little.
 * - A **middle** share of contested lines: learned weights help most here.
 * - Mostly **many** claimers: a plain vote is already near its best.
 *
 * This is the label-density result of Ratner et al. 2017 (Snorkel, VLDB), read for lanes instead of labelling
 * functions. The cut points are ours, set 2026-12-18.
 */

import { isCoreLane, LANE_TIERS, type LaneTier } from "@/lib/ingest/bim-lane-tiers"
import { CATCH_ALL, type ShadowRow } from "./shadow"

/** Below this share of lines with two or more claimers, the verdict is coverage. */
export const COVERAGE_BELOW = 0.2
/** At or above this share, with at least `VOTE_MEAN` claimers on average, the verdict is a plain vote. */
export const VOTE_FROM = 0.6
export const VOTE_MEAN = 3

export type OverlapVerdict = "coverage" | "weights" | "vote"

export interface OverlapGroup {
  group: string
  lines: number
  /** Lines with 0, 1, 2 and 3 or more claimers. */
  claimers: [number, number, number, number]
  mean: number
  /** Share of lines with two or more claimers. */
  contested: number
  /** Contested lines the first claimer got wrong: what a better pick could win back. */
  contestedWrong: number
  unclaimed: number
}

export interface OverlapReport {
  all: OverlapGroup
  byTier: OverlapGroup[]
  byLane: OverlapGroup[]
  verdict: OverlapVerdict
  why: string
}

const claimersOf = (chain: readonly string[]) => chain.filter((l) => l !== CATCH_ALL).length

const tierOf = (lane: string): LaneTier | "unknown" => (LANE_TIERS as Record<string, LaneTier | undefined>)[lane] ?? "unknown"

function group(name: string, rows: readonly ShadowRow[]): OverlapGroup {
  const claimers: [number, number, number, number] = [0, 0, 0, 0]
  let sum = 0
  let contestedWrong = 0
  for (const r of rows) {
    const n = claimersOf(r.chain)
    claimers[Math.min(3, n)]++
    sum += n
    if (n >= 2 && r.verdict !== "right") contestedWrong++
  }
  const lines = rows.length
  return {
    group: name,
    lines,
    claimers,
    mean: lines ? sum / lines : 0,
    contested: lines ? (claimers[2] + claimers[3]) / lines : 0,
    contestedWrong,
    unclaimed: rows.filter((r) => r.verdict === "unclaimed").length,
  }
}

export function verdictOf(g: OverlapGroup): { verdict: OverlapVerdict; why: string } {
  const pct = `${Math.round(g.contested * 100)}%`
  if (g.contested < COVERAGE_BELOW) {
    return { verdict: "coverage", why: `${pct} of lines have two or more claimers: lanes rarely compete, so fix coverage (${g.unclaimed} unclaimed) before learning weights.` }
  }
  if (g.contested >= VOTE_FROM && g.mean >= VOTE_MEAN) {
    return { verdict: "vote", why: `${pct} contested with ${g.mean.toFixed(1)} claimers on average: a plain vote is near its best.` }
  }
  return { verdict: "weights", why: `${pct} contested: learned weights over lanes can pay (${g.contestedWrong} contested lines picked wrong today).` }
}

export function overlapReport(rows: readonly ShadowRow[]): OverlapReport {
  const all = group("all", rows)
  const tiers = new Map<string, ShadowRow[]>()
  const lanes = new Map<string, ShadowRow[]>()
  for (const r of rows) {
    const t = tierOf(r.expected)
    tiers.set(t, [...(tiers.get(t) ?? []), r])
    lanes.set(r.expected, [...(lanes.get(r.expected) ?? []), r])
  }
  const order: string[] = ["core", "mixed", "personal", "unknown"]
  const byTier = order.filter((t) => tiers.has(t)).map((t) => group(t, tiers.get(t)!))
  const byLane = [...lanes.entries()].map(([l, rs]) => group(l, rs)).sort((a, b) => b.contested - a.contested || b.lines - a.lines)
  return { all, byTier, byLane, ...verdictOf(all) }
}

function row(g: OverlapGroup, label = g.group): string {
  const [z, one, two, many] = g.claimers
  return `| ${label} | ${g.lines} | ${z} | ${one} | ${two} | ${many} | ${g.mean.toFixed(2)} | ${Math.round(g.contested * 100)}% | ${g.contestedWrong} | ${g.unclaimed} |`
}

/** Markdown. Holds lane ids only, no line text, but is still written under gitignored `data/`. */
export function formatOverlap(rep: OverlapReport, head: string[] = []): string {
  const header = ["| Group | Lines | 0 | 1 | 2 | 3+ | Mean | Contested | Contested, wrong | Unclaimed |", "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|"]
  const out = [
    "# BIM chat lane overlap (L1)",
    "",
    ...head,
    "",
    `**Verdict: ${rep.verdict}.** ${rep.why}`,
    "",
    "Columns 0–3+ count lines by how many lanes besides the ladder would take them. Tier is the labelled lane's (`lib/ingest/bim-lane-tiers.ts`).",
    "",
    ...header,
    row(rep.all),
    ...rep.byTier.map((g) => row(g, `tier: ${g.group}`)),
    "",
    "## By labelled lane",
    "",
    ...header,
    ...rep.byLane.map((g) => row(g, `${g.group}${isCoreLane(g.group) ? " (core)" : ""}`)),
  ]
  return out.join("\n") + "\n"
}
