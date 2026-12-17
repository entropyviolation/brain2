/**
 * lib/rule-ladder/reach.ts — Correction reach: after a correction, does any room still stand on the old belief?
 *
 * Slice R4 of `docs/RULE_LADDER_PLAN.md`, the law behind "one correction changes every room". The Correct BIMBY
 * (`lib/correct/`) rewrites the claims a correction touches and the claims that stand on them (`standsOn`). Any other
 * record a reader made from a claim names it in the write's `derivedFrom` on the item ledger (law 2): a Mirror To Do
 * backed from a claim, a thread line, a placed answer. This walks out from the corrected claims along both edges,
 * at any depth, and says, for every record it reaches, whether the correction reached it too.
 *
 * Handled: a claim that no longer holds or waits on `recheck`; an item gone or done; an item with a ledger row from
 * the Correct BIMBY at or after the correction. Anything else still **holds** the belief: a finding.
 *
 * Pure: the caller passes items, the ledger and the corrections. Item titles stay in the caller's report, which is
 * written only under gitignored `data/`.
 */

import { claimHolds, readClaim, type ClaimItemLike, type SelfClaim } from "@/lib/modas/claim"

/** The Correct BIMBY's writer name (`CORRECT_WRITER` in `lib/correct/apply.ts`), kept here so this file stays pure. */
export const CORRECT_WRITER_NAME = "Correct BIMBY"

export interface ReachItem extends ClaimItemLike {
  completed?: boolean
}

export interface ReachRow {
  at: string
  derivedFrom?: readonly string[]
  attribution?: { name?: string }
}

export interface Correction {
  /** The told claim that keeps what was said, when there is one. */
  id: string
  /** The claims it corrected. */
  corrects: readonly string[]
  /** ISO time of the correction. Correct BIMBY rows at or after it count as reaching an item. */
  at: string
}

export interface Reached {
  id: string
  title: string
  /** `claim`, or the item's type id, or `item`. */
  room: string
  /** The id it stands on that led here, and how: a claim's `standsOn` or a ledger row's `derivedFrom`. */
  via: string
  edge: "stands-on" | "derived-from"
  depth: number
  holds: boolean
  why: string
}

export interface ReachReport {
  correction: Correction
  reached: Reached[]
  holding: Reached[]
}

/** Whether a `derivedFrom` entry names `id`: as itself, or as the last part of a prefixed address (`person:<id>`). */
export function names(entry: string, id: string): boolean {
  if (entry === id) return true
  const tail = entry.split("@")[0]!
  return tail === id || tail.slice(tail.lastIndexOf(":") + 1) === id
}

/** What one correction reached, and what still holds the belief. */
export function correctionReach(correction: Correction, items: readonly ReachItem[], ledger: Readonly<Record<string, readonly ReachRow[]>>, today: string): ReachReport {
  const byId = new Map(items.map((i) => [i.id, i]))
  const claims = new Map<string, SelfClaim>()
  for (const i of items) {
    const c = readClaim(i)
    if (c) claims.set(c.id, c)
  }
  const reached = new Map<string, Reached>()
  const seen = new Set<string>([correction.id, ...correction.corrects])
  let frontier = [...correction.corrects]

  for (let depth = 1; frontier.length; depth++) {
    const next: string[] = []
    const visit = (id: string, via: string, edge: Reached["edge"]) => {
      if (seen.has(id)) return
      seen.add(id)
      const r: Reached = { id, via, edge, depth, ...judge(id) }
      reached.set(id, r)
      // A claim that no longer holds and was not corrected here was already dead: what stands on it stood on a dead
      // belief before this correction, which is the orphan law's business (`graph-laws.ts`), not this reach.
      // Found by the R6 exhaustive check (`core.test.ts`), 2026-12-16.
      const c = claims.get(id)
      if (c && !claimHolds(c, today)) return
      next.push(id)
    }
    for (const c of claims.values()) for (const s of c.standsOn) if (frontier.includes(s)) visit(c.id, s, "stands-on")
    for (const [itemId, rows] of Object.entries(ledger))
      for (const r of rows) for (const e of r.derivedFrom ?? []) for (const f of frontier) if (names(e, f)) visit(itemId, f, "derived-from")
    frontier = next
  }

  function judge(id: string): Pick<Reached, "title" | "room" | "holds" | "why"> {
    const item = byId.get(id)
    if (!item) return { title: id, room: "gone", holds: false, why: "no longer in the vault" }
    const title = (item.title ?? item.description ?? "").trim() || id
    const claim = claims.get(id)
    if (claim) {
      if (!claimHolds(claim, today)) return { title, room: "claim", holds: false, why: claim.status === "rejected" ? "a tombstone" : `closed ${claim.until}` }
      if (claim.recheck) return { title, room: "claim", holds: false, why: "waits on recheck" }
      return { title, room: "claim", holds: true, why: `still ${claim.status}, no recheck` }
    }
    const room = item.type || "item"
    if (item.completed) return { title, room, holds: false, why: "done" }
    const touched = (ledger[id] ?? []).some((r) => r.attribution?.name === CORRECT_WRITER_NAME && r.at >= correction.at)
    if (touched) return { title, room, holds: false, why: "the Correct BIMBY wrote to it" }
    return { title, room, holds: true, why: "nothing changed it after the correction" }
  }

  const list = [...reached.values()].sort((a, b) => a.depth - b.depth || a.id.localeCompare(b.id))
  return { correction, reached: list, holding: list.filter((r) => r.holds) }
}

/** Every correction said so far: told claims with `correction` set that name what they corrected. */
export function correctionsIn(items: readonly ReachItem[], ledger: Readonly<Record<string, readonly ReachRow[]>>): Correction[] {
  const out: Correction[] = []
  for (const i of items) {
    const c = readClaim(i)
    if (!c?.correction || !c.corrects.length) continue
    const made = (ledger[c.id] ?? []).map((r) => r.at).sort()[0]
    out.push({ id: c.id, corrects: c.corrects, at: made ?? `${c.seenFirst ?? "1970-01-01"}T00:00:00.000Z` })
  }
  return out.sort((a, b) => a.at.localeCompare(b.at))
}

/** The reports as markdown. Titles are the person's words: write it only under gitignored `data/`. */
export function formatReach(reports: readonly ReachReport[], exposure?: { claims: number; records: number }): string {
  const holding = reports.flatMap((r) => r.holding.map((h) => ({ r, h })))
  const rooms = new Map<string, number>()
  for (const { h } of holding) rooms.set(h.room, (rooms.get(h.room) ?? 0) + 1)
  return [
    "## Correction reach (R4)",
    "",
    `${reports.length} corrections, ${reports.reduce((n, r) => n + r.reached.length, 0)} records reached, ${holding.length} still hold the old belief.`,
    ...(exposure ? [`${exposure.claims} claims; ${exposure.records} other records stand on one (what a correction would have to reach).`] : []),
    "",
    ...(rooms.size ? ["| Room | Still holding |", "|---|---:|", ...[...rooms].sort((a, b) => b[1] - a[1]).map(([room, n]) => `| ${room} | ${n} |`), ""] : []),
    ...(holding.length
      ? ["| Correction | Record | Room | Via | Why |", "|---|---|---|---|---|", ...holding.map(({ r, h }) => `| ${r.correction.id} | ${h.title.replace(/\|/g, "\\|").slice(0, 60)} | ${h.room} | ${h.edge} ${h.via} (depth ${h.depth}) | ${h.why} |`), ""]
      : ["Every reached record changed with its correction.", ""]),
  ].join("\n")
}

/** Records that stand on any claim at all: what a correction would have to reach. Claims themselves left out. */
export function claimExposure(items: readonly ReachItem[], ledger: Readonly<Record<string, readonly ReachRow[]>>, today: string): Reached[] {
  const claimIds = items.filter((i) => readClaim(i)).map((i) => i.id)
  if (!claimIds.length) return []
  return correctionReach({ id: "", corrects: claimIds, at: "9999" }, items, ledger, today).reached.filter((r) => r.room !== "claim")
}
