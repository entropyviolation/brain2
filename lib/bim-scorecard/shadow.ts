/**
 * lib/bim-scorecard/shadow.ts — Lane shadow check: every lane that would take a line, not only the first
 *
 * BIM chat offers a line to 69 lanes in order and the first that answers takes it (`runLanes`,
 * `lib/ingest/bim-lanes.ts`). So an earlier lane can quietly take a line a later lane was built for. This finds
 * those. Slice R1 of `docs/RULE_LADDER_PLAN.md`.
 *
 * How: replay a line, note the lane that took it, keep that lane out (`setEvalLaneFilter`), replay again from the
 * same store state, and repeat until the ladder answers. The lanes met, in order, are the line's claim chain. The
 * replay itself is the caller's (`shadow.live.test.ts`); everything here is pure, so it is tested without stores.
 */

import { CHAT_LANES } from "@/lib/ingest/bim-lanes"

/** The last lane, which always answers. A chain stops when it takes the line. */
export const CATCH_ALL = "ladder"

/** Most lanes asked about one line. The ladder ends a chain long before this in practice. */
export const MAX_CHAIN = 6

const ORDER = new Map<string, number>(CHAT_LANES.map((l, i) => [l.id, i]))

/** A lane's place in `CHAT_LANES`, 0 first; -1 when it is not a lane. */
export const laneIndex = (lane: string): number => ORDER.get(lane) ?? -1

/**
 * The lanes that would take one line, in order. `take(blocked)` replays the line with those lanes kept out and
 * says which lane took it (undefined when the trace names none). Stops at the ladder, at an empty answer, at a
 * lane met twice (a filter that did not hold), or after `max` lanes.
 */
export async function claimChain(take: (blocked: ReadonlySet<string>) => Promise<string | undefined>, max = MAX_CHAIN): Promise<string[]> {
  const chain: string[] = []
  const blocked = new Set<string>()
  while (chain.length < max) {
    const lane = await take(blocked)
    if (!lane || blocked.has(lane)) break
    chain.push(lane)
    if (lane === CATCH_ALL) break
    blocked.add(lane)
  }
  return chain
}

/**
 * - `right`: the labelled lane took it first.
 * - `shadowed`: the labelled lane would take it, but an earlier lane got there first. A miss the order causes.
 * - `unclaimed`: the labelled lane never takes it, whatever is kept out. A miss in that lane's own reading.
 */
export type ShadowVerdict = "right" | "shadowed" | "unclaimed"

export interface ShadowLine {
  id: string
  text: string
  expected: string
  chain: string[]
}

export interface ShadowRow extends ShadowLine {
  verdict: ShadowVerdict
  /** The lanes ahead of the labelled one in the chain (shadowed only). */
  stolenBy: string[]
  /** More than one lane besides the ladder would take it: its lane depends on the order, right or not. */
  contested: boolean
}

/** Lanes in a chain that are real claims, not the catch-all. */
const claims = (chain: readonly string[]) => chain.filter((l) => l !== CATCH_ALL)

export function judgeLine(line: ShadowLine): ShadowRow {
  const at = line.chain.indexOf(line.expected)
  const verdict: ShadowVerdict = at === 0 ? "right" : at > 0 ? "shadowed" : "unclaimed"
  return { ...line, verdict, stolenBy: at > 0 ? line.chain.slice(0, at) : [], contested: claims(line.chain).length > 1 }
}

/** One directed edge: `over` sits earlier and takes lines `under` would also take. */
export interface ShadowEdge {
  over: string
  under: string
  /** Lines `under` was labelled for and `over` took: misses. */
  stolen: string[]
  /** Lines both would take where the labelled lane is first or not either: the order decides, today rightly. */
  held: string[]
}

export interface ShadowReport {
  rows: ShadowRow[]
  counts: Record<ShadowVerdict, number> & { contested: number; lines: number }
  /** Sorted: most stolen first, then most held. */
  edges: ShadowEdge[]
}

export function shadowReport(lines: readonly ShadowLine[]): ShadowReport {
  const rows = lines.map(judgeLine)
  const edges = new Map<string, ShadowEdge>()
  const edge = (over: string, under: string) => {
    const k = `${over}\u0000${under}`
    let e = edges.get(k)
    if (!e) edges.set(k, (e = { over, under, stolen: [], held: [] }))
    return e
  }
  for (const r of rows) {
    // A shadowed line: the first lane stole it from the labelled one. Lanes between them only stand in the way.
    if (r.verdict === "shadowed") edge(r.chain[0], r.expected).stolen.push(r.id)
    // Any contested line: the first claim holds it over the second. Kept to show where order alone decides.
    else if (r.contested) {
      const [first, second] = claims(r.chain)
      edge(first, second).held.push(r.id)
    }
  }
  const counts = {
    right: rows.filter((r) => r.verdict === "right").length,
    shadowed: rows.filter((r) => r.verdict === "shadowed").length,
    unclaimed: rows.filter((r) => r.verdict === "unclaimed").length,
    contested: rows.filter((r) => r.contested).length,
    lines: rows.length,
  }
  const sorted = [...edges.values()].sort((a, b) => b.stolen.length - a.stolen.length || b.held.length - a.held.length || laneIndex(a.over) - laneIndex(b.over))
  return { rows, counts, edges: sorted }
}

const clip = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1)}…` : s).replace(/\|/g, "\\|").replace(/\n/g, " ")

/** The report as markdown. Holds line text, so it is written only under gitignored `data/`. */
export function formatShadowReport(rep: ShadowReport, head: string[] = []): string {
  const { counts: c } = rep
  const pct = (n: number) => (c.lines ? `${Math.round((n / c.lines) * 100)}%` : "–")
  const byId = new Map(rep.rows.map((r) => [r.id, r]))
  const pos = (l: string) => `${l} (${laneIndex(l)})`
  const out = [
    "# BIM chat lane shadow check",
    "",
    ...head,
    "",
    "Each line is replayed, the lane that took it is kept out, and it is replayed again until the ladder answers.",
    "The lanes met are its claim chain. Numbers in brackets are places in `CHAT_LANES`.",
    "",
    "| Lines | Right | Shadowed | Unclaimed | Contested |",
    "|---:|---:|---:|---:|---:|",
    `| ${c.lines} | ${c.right} (${pct(c.right)}) | ${c.shadowed} (${pct(c.shadowed)}) | ${c.unclaimed} (${pct(c.unclaimed)}) | ${c.contested} (${pct(c.contested)}) |`,
    "",
    "- **Shadowed:** the labelled lane would take the line, but an earlier lane got it first. Fix by order or by narrowing the earlier lane.",
    "- **Unclaimed:** the labelled lane never takes the line. Fix in that lane's own reading, not the order.",
    "- **Contested:** two or more lanes besides the ladder would take it. The order decides, rightly or not.",
    "",
    "## Edges: who shadows whom",
    "",
    "| Earlier lane | Later lane | Stolen | Held by order |",
    "|---|---|---:|---:|",
    ...rep.edges.map((e) => `| ${pos(e.over)} | ${pos(e.under)} | ${e.stolen.length} | ${e.held.length} |`),
  ]
  const shadowed = rep.rows.filter((r) => r.verdict === "shadowed")
  if (shadowed.length) {
    out.push("", "## Shadowed lines", "", "| Line | Labelled | Chain |", "|---|---|---|")
    for (const r of shadowed) out.push(`| ${clip(r.text)} | ${r.expected} | ${r.chain.join(" → ")} |`)
  }
  const unclaimed = rep.rows.filter((r) => r.verdict === "unclaimed")
  if (unclaimed.length) {
    out.push("", "## Unclaimed lines", "", "| Line | Labelled | Chain |", "|---|---|---|")
    for (const r of unclaimed) out.push(`| ${clip(r.text)} | ${r.expected} | ${r.chain.join(" → ")} |`)
  }
  const held = rep.edges.filter((e) => e.held.length)
  if (held.length) {
    out.push("", "## Held by order (right today, fragile if either lane moves)", "")
    for (const e of held) {
      out.push(`- **${e.over} over ${e.under}** (${e.held.length}): ${e.held.slice(0, 3).map((id) => `“${clip(byId.get(id)?.text ?? id, 60)}”`).join(", ")}`)
    }
  }
  return out.join("\n") + "\n"
}
