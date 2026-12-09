/**
 * lib/bim-scorecard/coverage.ts — The coverage map: how many test lines each area has, against how much it is used (pure)
 *
 * Tests follow whoever labelled last. A new user who lives in money or kitchen lines gets scored on the owner's mix,
 * and their areas stay at two lines while track has eighty. This map puts the two side by side, per area:
 *
 * - **tests**: labelled lines in every set (`expectedLane`), and conversation turns per skill (`convo:<skill>`)
 * - **usage**: the users' recent lines (the nightly drafts), per user. An unlabelled draft counts under the lane its
 *   proposed label names, else the lane of what BIM did with it (`laneOfWrite` on the reply's kind) — a guess that is
 *   wrong exactly on the misses, so labelled lines take over as they come in
 * - **score**: the newest card's right share for the area
 *
 * `need` ranks the areas to label next: used a lot, tested little, missed often. `labelOrder` sorts a night's drafts
 * by it, after the lines a person undid, corrected or resent. `leans` names the users whose use differs most from
 * what the sets hold. Written by the loop to `data/bim-loop/coverage.json` and shown on `/lab/bim-tests` → Coverage.
 */

import { CONVO_SKILLS, type Conversation } from "./convo"
import type { DraftLine } from "./new-lines"
import { laneOfWrite } from "./score"
import type { SavedCard } from "./card"
import { areaCases } from "./areas"

/** An area with fewer test lines than this is thin. */
export const THIN = 8

export interface AreaCoverage {
  area: string
  /** Labelled lines (or conversation turns) that test it. */
  tests: number
  /** Recent lines in it, all users. */
  usage: number
  /** Its share of all recent lines, 0–1. */
  usageShare: number
  byUser: Record<string, number>
  /** The newest card's right share, when the card scored it. */
  score?: { right: number; of: number }
  thin: boolean
  /** Higher = label this area sooner. */
  need: number
}

export interface UserLean {
  user: string
  lines: number
  /** The areas this user uses far more than the sets test, most first. */
  areas: { area: string; userShare: number; testShare: number }[]
}

export interface CoverageMap {
  at: string
  areas: AreaCoverage[]
  leans: UserLean[]
  totals: { tests: number; convoTurns: number; usage: number; users: number; thin: number }
}

export interface CoverageInput {
  /** Every labelled line, from every set. */
  lines: readonly { expectedLane: string; user?: string }[]
  convos?: readonly Conversation[]
  /** Recent lines, labelled or not (the nightly drafts). */
  drafts?: readonly (Pick<DraftLine, "text" | "user" | "replyKind"> & { proposed?: { expectedLane?: string; skip?: boolean } })[]
  /** The newest line card and conversation card, for the score column. */
  cards?: readonly Pick<SavedCard, "rows" | "kind">[]
  /** Areas to always list even at zero (the label lanes). */
  lanes?: readonly string[]
  at?: string
}

/** The area an unlabelled recent line most likely belongs to. Pure. */
export function usageArea(d: Pick<DraftLine, "text" | "replyKind"> & { proposed?: { expectedLane?: string; skip?: boolean } }): string | null {
  if (d.proposed?.skip) return null
  if (d.proposed?.expectedLane) return d.proposed.expectedLane
  if (!d.replyKind) return "unread"
  return laneOfWrite({ kind: d.replyKind as Parameters<typeof laneOfWrite>[0]["kind"], raw: d.text, summary: "" })
}

export function coverageMap(x: CoverageInput): CoverageMap {
  const tests = new Map<string, number>()
  const bump = (m: Map<string, number>, k: string, n = 1) => m.set(k, (m.get(k) ?? 0) + n)
  // A set row with no lane (a line-check row, a half-made draft) tests no area; counting it made an `undefined` area.
  for (const l of x.lines) if (typeof l.expectedLane === "string" && l.expectedLane) bump(tests, l.expectedLane)
  let convoTurns = 0
  for (const c of x.convos ?? [])
    for (const t of c.turns) {
      if (!t.expect) continue
      convoTurns++
      for (const s of new Set([...(t.tags ?? []), ...(c.tags ?? [])])) bump(tests, `convo:${s}`)
    }
  const usage = new Map<string, Map<string, number>>()
  let used = 0
  const users = new Set<string>()
  for (const d of x.drafts ?? []) {
    const area = usageArea(d)
    if (!area) continue
    const u = d.user ?? "1"
    users.add(u)
    used++
    const m = usage.get(area) ?? new Map<string, number>()
    bump(m, u)
    usage.set(area, m)
  }
  const scores = new Map<string, { right: number; of: number }>()
  for (const card of x.cards ?? [])
    for (const [area, c] of Object.entries(areaCases(card))) {
      const key = area.startsWith("lane:") ? area.slice(5) : area
      if (!key.startsWith("convo:") && !(area.startsWith("lane:"))) continue
      scores.set(key, { right: c.pass.length, of: c.pass.length + c.fail.length })
    }
  const names = new Set<string>([...(x.lanes ?? []), ...Object.keys(CONVO_SKILLS).map((s) => `convo:${s}`), ...tests.keys(), ...usage.keys()])
  names.delete("unread")
  const areas: AreaCoverage[] = [...names].map((area) => {
    const n = tests.get(area) ?? 0
    const byUser = Object.fromEntries(usage.get(area) ?? [])
    const u = Object.values(byUser).reduce((a, b) => a + b, 0)
    const usageShare = used ? u / used : 0
    const score = scores.get(area)
    const miss = score?.of ? 1 - score.right / score.of : 0.5
    // Used a lot, tested little, missed often. A conversation skill nobody's usage names still needs a few turns.
    const need = Math.round(((usageShare + (area.startsWith("convo:") ? 0.02 : 0.005)) * (1 + miss) * 1000) / Math.sqrt(1 + n)) / 1000
    return { area, tests: n, usage: u, usageShare: Math.round(usageShare * 1000) / 1000, byUser, ...(score ? { score } : {}), thin: n < THIN, need }
  })
  areas.sort((a, b) => b.need - a.need || a.area.localeCompare(b.area))
  const totalTests = x.lines.length
  const leans: UserLean[] = [...users]
    .map((user) => {
      const mine = [...usage.entries()].map(([area, m]) => [area, m.get(user) ?? 0] as const).filter(([area, n]) => n > 0 && area !== "unread")
      const lines = mine.reduce((a, [, n]) => a + n, 0)
      const out = mine
        .map(([area, n]) => ({ area, userShare: Math.round((n / lines) * 1000) / 1000, testShare: totalTests ? Math.round(((tests.get(area) ?? 0) / totalTests) * 1000) / 1000 : 0 }))
        .filter((a) => a.userShare >= 0.05 && a.userShare > a.testShare * 2)
        .sort((a, b) => b.userShare - b.testShare - (a.userShare - a.testShare))
      return { user, lines, areas: out }
    })
    .filter((l) => l.areas.length)
  return { at: x.at ?? new Date().toISOString(), areas, leans, totals: { tests: totalTests, convoTurns, usage: used, users: users.size, thin: areas.filter((a) => a.thin).length } }
}

/**
 * A night's drafts in the order to label them: lines a person undid, corrected or resent; then other flagged lines;
 * then by the need of their area. Pure; keeps every draft.
 */
export function labelOrder<T extends Pick<DraftLine, "text" | "replyKind" | "flags" | "ts"> & { proposed?: { expectedLane?: string; skip?: boolean } }>(drafts: readonly T[], map: CoverageMap): T[] {
  const need = new Map(map.areas.map((a) => [a.area, a.need]))
  const told = (d: T) => (d.flags ?? []).some((f) => f === "undone" || f === "corrected" || f === "resent")
  const rank = (d: T) => (told(d) ? 0 : d.flags?.length ? 1 : 2)
  const areaNeed = (d: T) => need.get(usageArea(d) ?? "") ?? 0
  return [...drafts].sort((a, b) => rank(a) - rank(b) || areaNeed(b) - areaNeed(a) || a.ts.localeCompare(b.ts))
}

/** The map as Markdown, for the nightly report. Pure. */
export function formatCoverage(map: CoverageMap, top = 12): string {
  const pc = (n: number) => `${Math.round(n * 100)}%`
  const rows = map.areas
    .filter((a) => a.usage || a.thin)
    .slice(0, top)
    .map((a) => `| ${a.area} | ${a.tests}${a.thin ? " (thin)" : ""} | ${a.usage} (${pc(a.usageShare)}) | ${a.score ? `${a.score.right}/${a.score.of}` : "–"} | ${a.need} |`)
  const leans = map.leans.map((l) => `- user ${l.user} (${l.lines} lines): ${l.areas.slice(0, 4).map((a) => `${a.area} ${pc(a.userShare)} of their lines, ${pc(a.testShare)} of tests`).join("; ")}`)
  return [
    `## Coverage: label these areas next`,
    ``,
    `${map.totals.tests} labelled lines, ${map.totals.convoTurns} conversation turns, ${map.totals.usage} recent lines from ${map.totals.users} users. ${map.totals.thin} areas are thin (under ${THIN} tests).`,
    ``,
    `| area | tests | recent use | score | need |`,
    `|---|---|---|---|---|`,
    ...rows,
    ...(leans.length ? [``, `Users whose use differs from the tests:`, ...leans] : []),
  ].join("\n")
}
