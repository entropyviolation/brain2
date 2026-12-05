/**
 * lib/bim-scorecard/loop.ts — The nightly BIM loop: flagged drafts → proposed labels → confirmed lines → slips (pure)
 *
 * Each night `npm run bim:loop` (`scripts/bim-loop.mjs`) pulls every user's flagged BIM turns and new lines, a
 * labeller proposes a label for each flagged draft (`proposed`, never `expectedLane`), the person confirms by number,
 * and confirmed rows go to `data/bim-test-sets/loop.jsonl`. The scorecard runs that set and `laneSlips` names the lanes
 * that still miss, one proposed fix branch each. Nothing here reads or writes a file; `loop.live.test.ts` does.
 */

import { labelProblems, type RegressionLabel } from "./regressions"
import type { LabelledLine } from "./score"
import type { DraftLine } from "./new-lines"

export const LOOP_SET = "data/bim-test-sets/loop.jsonl"
export const LOOP_DIR = "data/bim-loop"

/**
 * A label a labeller proposed. It is shown in the report and saved only when the person confirms it. `skip` proposes
 * that the line is not a test line (a fragment that needs the line before, a photo, dictation noise); confirmed, it
 * is marked done and not added.
 */
export type Proposal = RegressionLabel & { why?: string; skip?: boolean }

export type LoopDraft = DraftLine & { n?: number; proposed?: Proposal; proposedBy?: string; confirmedAt?: string }

/** A confirmed loop line: a labelled line plus who said it and why it was flagged. */
export type LoopLine = LabelledLine & { user?: string; missedAs: string; confirmedAt: string }

/** One flagged turn from `npm run bim:health -- --json`. */
export interface HealthTurn {
  user: string
  at: string
  reasons: string[]
}

export const draftKey = (d: Pick<DraftLine, "user" | "ts" | "text">) => `${d.user ?? "1"}|${d.ts}|${d.text}`

/** Numbers the drafts (1-based, file order) and fills a proposal from an earlier night's file for the same line. */
export function carryProposals(today: readonly LoopDraft[], earlier: readonly LoopDraft[]): LoopDraft[] {
  const before = new Map<string, LoopDraft>()
  for (const d of earlier) if (d.proposed) before.set(draftKey(d), d)
  return today.map((d, i) => {
    const old = d.proposed ? undefined : before.get(draftKey(d))
    return { ...d, n: i + 1, ...(old ? { proposed: old.proposed, proposedBy: old.proposedBy } : {}) }
  })
}

const asLabel = (p: Proposal): RegressionLabel => ({ ...p, expectedAction: p.expectedAction ?? "" })

/** What stops a proposal from being saved, in plain words; empty when it can be confirmed. */
export function proposalProblems(d: LoopDraft): string[] {
  if (!d.proposed) return ["No label proposed yet."]
  if (d.proposed.skip) return []
  return labelProblems(asLabel(d.proposed))
}

/**
 * The rows to add to the loop set for the numbers the person picked (`"all"` = every proposed, unconfirmed draft).
 * A pick with no proposal or a label problem is refused with the reason; nothing is guessed.
 */
export function confirmRows(drafts: readonly LoopDraft[], pick: "all" | readonly number[], confirmedAt: string) {
  const chosen = pick === "all" ? drafts.filter((d) => d.proposed && !d.confirmedAt) : drafts.filter((d) => d.n !== undefined && pick.includes(d.n))
  const lines: LoopLine[] = []
  const refused: { n: number; problems: string[] }[] = []
  const skipped: number[] = []
  for (const d of chosen) {
    const problems = d.confirmedAt ? ["Already confirmed."] : proposalProblems(d)
    if (problems.length || !d.proposed) {
      refused.push({ n: d.n ?? 0, problems })
      continue
    }
    const p = d.proposed
    if (p.skip) {
      skipped.push(d.n ?? 0)
      continue
    }
    const writes = (p.expectWrites ?? []).map((w) => w.trim()).filter(Boolean)
    lines.push({
      text: d.text,
      ts: d.ts,
      source: "loop",
      ...(d.user ? { user: d.user } : {}),
      expectedLane: p.expectedLane,
      expectedAction: p.expectedAction.trim(),
      ...(p.expectedChatLane ? { expectedChatLane: p.expectedChatLane as LabelledLine["expectedChatLane"] } : {}),
      ...(writes.length ? { expectWrites: writes } : {}),
      labelConfidence: 1,
      priority: true,
      missedAs: (d.flags ?? []).join(",") || "new",
      confirmedAt,
      notes: [p.notes?.trim(), `BIM did: ${d.reply.slice(0, 200)}`].filter(Boolean).join(" · "),
    })
  }
  return { lines, refused, skipped }
}

/** Adds confirmed lines to the set, no line twice (same words). */
export function mergeLoopSet<T extends { text: string }>(set: readonly T[], add: readonly T[]): T[] {
  const have = new Set(set.map((l) => l.text.trim().toLowerCase()))
  const out = [...set]
  for (const l of add) {
    const k = l.text.trim().toLowerCase()
    if (have.has(k)) continue
    have.add(k)
    out.push(l)
  }
  return out
}

/** The slice of a saved card row the loop reads. */
export interface CardRow {
  text: string
  expected: string
  expectedChatLane?: string
  laneRight: boolean
  actionRight: boolean
  chatLaneRight?: boolean
  writeRight?: boolean
  observed: string
  chatLane?: string
  reply: string
}

export const rowRight = (r: CardRow) => r.laneRight && r.actionRight && r.chatLaneRight !== false && r.writeRight !== false

export interface LaneSlip {
  lane: string
  n: number
  right: number
  /** Right on the card before, wrong now. */
  lost: string[]
  failing: CardRow[]
  branch: string
}

/**
 * The lanes that still miss on this card, grouped by the chat lane that should own the line (else the coarse lane).
 * Lost lines (right last card, wrong now) sort a lane first, then the most failing lines. One branch name per lane.
 */
export function laneSlips(rows: readonly CardRow[], prev: readonly CardRow[] | null, day: string): LaneSlip[] {
  const wasRight = new Set((prev ?? []).filter(rowRight).map((r) => r.text))
  const by = new Map<string, CardRow[]>()
  for (const r of rows) {
    const lane = r.expectedChatLane || r.expected
    by.set(lane, [...(by.get(lane) ?? []), r])
  }
  const out: LaneSlip[] = []
  for (const [lane, list] of by) {
    const failing = list.filter((r) => !rowRight(r))
    if (!failing.length) continue
    out.push({
      lane,
      n: list.length,
      right: list.length - failing.length,
      lost: failing.filter((r) => wasRight.has(r.text)).map((r) => r.text),
      failing,
      branch: `fix/bim-${lane.replace(/[^a-z0-9-]+/gi, "-").toLowerCase()}-${day}`,
    })
  }
  return out.sort((a, b) => b.lost.length - a.lost.length || b.failing.length - a.failing.length || a.lane.localeCompare(b.lane))
}

/** Flagged turns since a day, per user and reason. */
export function healthCounts(turns: readonly HealthTurn[], since: string) {
  const from = Date.parse(since)
  const by = new Map<string, { flagged: number; reasons: Record<string, number> }>()
  for (const t of turns) {
    if (Date.parse(t.at) < from) continue
    const u = by.get(t.user) ?? { flagged: 0, reasons: {} }
    u.flagged++
    for (const r of t.reasons) u.reasons[r] = (u.reasons[r] ?? 0) + 1
    by.set(t.user, u)
  }
  return [...by.entries()].sort((a, b) => b[1].flagged - a[1].flagged).map(([user, v]) => ({ user, ...v }))
}

const cut = (s: string, n: number) => {
  const one = String(s ?? "").replace(/\s+/g, " ").replace(/\|/g, "/").trim()
  return one.length > n ? `${one.slice(0, n - 1)}…` : one
}

export interface ReportInput {
  day: string
  since: string
  draftsFile: string
  drafts: readonly LoopDraft[]
  health: readonly HealthTurn[]
  /** The newest card of the loop set, if one ran. */
  card?: { path: string; at: string; n: number; rows: readonly CardRow[] } | null
  slips: readonly LaneSlip[]
  /** Lines in the loop set. */
  setSize: number
}

/** The morning report, as Markdown. It holds real lines: it is written only under gitignored `data/`. */
export function loopReport(x: ReportInput): string {
  const out: string[] = [`# BIM loop · ${x.day}`, "", `Lines since ${x.since}. Drafts: \`${x.draftsFile}\`. This file holds real chat lines; it stays in \`data/\`.`, ""]

  out.push("## 1. Flagged turns", "")
  const counts = healthCounts(x.health, x.since)
  if (!counts.length) out.push("No flagged turns since then.", "")
  for (const c of counts) {
    const reasons = Object.entries(c.reasons).sort((a, b) => b[1] - a[1]).map(([r, n]) => `${r} ${n}`).join(", ")
    out.push(`- user ${c.user}: ${c.flagged} flagged (${reasons})`)
  }
  if (counts.length) out.push("")

  const flagged = x.drafts.filter((d) => d.flags?.length)
  const waiting = flagged.filter((d) => !d.confirmedAt)
  out.push("## 2. Labels to confirm", "")
  out.push(`${x.drafts.length} new lines, ${flagged.length} flagged, ${waiting.filter((d) => d.proposed).length} with a proposed label waiting, ${flagged.filter((d) => d.confirmedAt).length} confirmed.`, "")
  if (waiting.length) {
    out.push("| # | user | flags | line | BIM did | proposed | problem |", "|---|---|---|---|---|---|---|")
    for (const d of waiting) {
      const p = d.proposed
      const label = p?.skip
        ? "skip: not a test line"
        : p
        ? [p.expectedLane, p.expectedChatLane && `chat ${p.expectedChatLane}`, p.expectWrites?.length && `writes ${p.expectWrites.join("; ")}`, p.expectedAction && `“${p.expectedAction}”`].filter(Boolean).join(" · ")
        : "(none yet)"
      const problems = proposalProblems(d).join(" ")
      out.push(`| ${d.n} | ${d.user ?? "1"} | ${(d.flags ?? []).join(", ")} | ${cut(d.text, 90)} | ${cut(d.reply, 70)} | ${cut(label, 110)}${p?.why ? ` (${cut(p.why, 80)})` : ""} | ${problems} |`)
    }
    out.push("")
    const fileDay = /(\d{4}-\d{2}-\d{2})-new-lines/.exec(x.draftsFile)?.[1] ?? x.day
    out.push("Confirm the ones that are right (the rest wait; change a label in the drafts file's `proposed` first):", "")
    out.push("```bash", `npm run bim:loop -- --confirm all --drafts ${fileDay}`, "```", "", "```bash", `npm run bim:loop -- --confirm 1,3,4 --drafts ${fileDay}`, "```", "")
  }

  out.push("## 3. Lanes that slip", "")
  if (!x.card) out.push(x.setSize ? "The loop set did not run tonight." : `No confirmed lines yet. Confirmed lines go to \`${LOOP_SET}\`; the next night scores them.`, "")
  else {
    const right = x.card.rows.filter(rowRight).length
    out.push(`Card \`${x.card.path}\`: ${right} of ${x.card.rows.length} lines right (lane, action, chat lane and store change).`, "")
    if (!x.slips.length) out.push("Every confirmed line passes. Nothing to fix.", "")
    for (const s of x.slips) {
      out.push(`### ${s.lane} · ${s.right}/${s.n} right${s.lost.length ? ` · ${s.lost.length} LOST since last card` : ""}`, "")
      out.push("Proposed fix branch:", "", "```bash", `git switch -c ${s.branch}`, "```", "")
      for (const r of s.failing.slice(0, 8)) {
        const got = [r.observed, r.chatLane && `chat ${r.chatLane}`].filter(Boolean).join(" · ")
        out.push(`- ${s.lost.includes(r.text) ? "LOST " : ""}“${cut(r.text, 100)}” → went to ${got}: ${cut(r.reply, 80)}`)
      }
      if (s.failing.length > 8) out.push(`- and ${s.failing.length - 8} more`)
      out.push("")
    }
  }
  return out.join("\n")
}
