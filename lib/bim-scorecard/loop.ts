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
import type { ConvoDraft, DraftLine } from "./new-lines"
import { CONVO_SKILLS, type Conversation, type ConvoSkill, type TurnExpect } from "./convo"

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

/**
 * A proposal as the loop reads it. A labeller may write one `expectWrites` as a bare string (`"none"`) instead of a
 * list; it is read as a list of one, so the report and confirm never see a string.
 */
export function tidyProposal(p: Proposal): Proposal {
  const w = (p as { expectWrites?: unknown }).expectWrites
  if (w === undefined || Array.isArray(w)) return p
  return { ...p, expectWrites: typeof w === "string" && w.trim() ? [w] : [] }
}

/** Numbers the drafts (1-based, file order) and fills a proposal from an earlier night's file for the same line. */
export function carryProposals(today: readonly LoopDraft[], earlier: readonly LoopDraft[]): LoopDraft[] {
  const before = new Map<string, LoopDraft>()
  for (const d of earlier) if (d.proposed) before.set(draftKey(d), d)
  return today.map((d, i) => {
    const old = d.proposed ? undefined : before.get(draftKey(d))
    const proposed = d.proposed ?? old?.proposed
    return { ...d, n: i + 1, ...(old ? { proposedBy: old.proposedBy } : {}), ...(proposed ? { proposed: tidyProposal(proposed) } : {}) }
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
  /** The waiting proposals replayed on today's code (code only), when the check ran. */
  now?: readonly CardRow[] | null
}

/**
 * What today's code does with a waiting proposal's line: "right now" (fixed since the line was said, or never
 * broken in code), "model" when code passes it to the model (`ladder`), so only a model run can judge it, or
 * "misses → <lane>". Empty when the check did not run or did not hold the line.
 */
export function nowCell(d: Pick<LoopDraft, "text">, now: readonly CardRow[] | null | undefined): string {
  const r = now?.find((x) => x.text === d.text)
  if (!r) return ""
  if (rowRight(r)) return "right now"
  if (r.chatLane === "ladder") return "model"
  return `misses → ${r.observed}${r.chatLane ? ` (${r.chatLane})` : ""}`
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
  if (x.now?.length) {
    const cells = waiting.filter((d) => d.proposed && !d.proposed.skip).map((d) => nowCell(d, x.now))
    const n = (c: string) => cells.filter((s) => s === c).length
    out.push(`Today's code (no model) on the ${cells.filter(Boolean).length} proposed lines: ${n("right now")} right now (fixed since, or the miss was the model or a slow turn), ${cells.filter((s) => s.startsWith("misses")).length} still miss in code, ${n("model")} left to the model.`, "")
  }
  if (waiting.length) {
    out.push("| # | user | flags | line | BIM did | proposed | now | problem |", "|---|---|---|---|---|---|---|---|")
    for (const d of waiting) {
      const p = d.proposed
      const label = p?.skip
        ? "skip: not a test line"
        : p
        ? [p.expectedLane, p.expectedChatLane && `chat ${p.expectedChatLane}`, p.expectWrites?.length && `writes ${p.expectWrites.join("; ")}`, p.expectedAction && `“${p.expectedAction}”`].filter(Boolean).join(" · ")
        : "(none yet)"
      const problems = proposalProblems(d).join(" ")
      out.push(`| ${d.n} | ${d.user ?? "1"} | ${(d.flags ?? []).join(", ")} | ${cut(d.text, 90)} | ${cut(d.reply, 70)} | ${cut(label, 110)}${p?.why ? ` (${cut(p.why, 80)})` : ""} | ${nowCell(d, x.now)} | ${problems} |`)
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

// ── Conversations ────────────────────────────────────────────────────────────────────────────────────────────────
// A night's conversation drafts (`convoDrafts`) take the same road as lines: a labeller proposes each turn's
// `expect` (or `skip`), the person confirms by number, and confirmed ones join `CONVO_SET`.

export const CONVO_SET = "data/bim-test-sets/convos/loop.jsonl"

export type LoopConvoDraft = ConvoDraft & {
  n?: number
  /** One entry per turn: what it should do, or null for a context turn. `skip`: not a test. */
  proposed?: { turns?: (TurnExpect | null)[]; skip?: boolean; why?: string }
  proposedBy?: string
  confirmedAt?: string
}

/** Numbers tonight's conversation drafts and carries an earlier night's proposal for the same one. Pure. */
export function carryConvoProposals(today: readonly LoopConvoDraft[], earlier: readonly LoopConvoDraft[]): LoopConvoDraft[] {
  const before = new Map(earlier.filter((d) => d.proposed).map((d) => [d.id, d]))
  return today.map((d, i) => {
    const old = d.proposed ? undefined : before.get(d.id)
    return { ...d, n: i + 1, ...(old ? { proposed: old.proposed, proposedBy: old.proposedBy } : {}) }
  })
}

/** What stops a conversation proposal from being saved; empty when it can be confirmed. Pure. */
export function convoProblems(d: LoopConvoDraft): string[] {
  if (!d.proposed) return ["No expectations proposed yet."]
  if (d.proposed.skip) return []
  const turns = d.proposed.turns ?? []
  if (turns.length !== d.turns.length) return [`Proposed ${turns.length} turn expectations for ${d.turns.length} turns.`]
  if (!turns.some((t) => t && Object.keys(t).length)) return ["No turn says what it should do."]
  const bad = turns.flatMap((t, i) => (t?.route && !isRegex(t.route.replace(/^!/, "")) ? [`Turn ${i + 1}: route is not a pattern.`] : []))
  return bad
}

const isRegex = (s: string) => {
  try {
    new RegExp(s)
    return true
  } catch {
    return false
  }
}

/** The conversations to add for the numbers picked (`"all"` = every proposed, unconfirmed one). Pure. */
export function confirmConvos(drafts: readonly LoopConvoDraft[], pick: "all" | readonly number[], confirmedAt: string) {
  const want = pick === "all" ? drafts.filter((d) => d.proposed && !d.confirmedAt) : drafts.filter((d) => pick.includes(d.n ?? 0))
  const convos: (Conversation & { confirmedAt: string })[] = []
  const refused: { n: number; problems: string[] }[] = []
  const skipped: number[] = []
  for (const d of want) {
    const problems = convoProblems(d)
    if (problems.length) {
      refused.push({ n: d.n ?? 0, problems })
      continue
    }
    if (d.proposed!.skip) {
      skipped.push(d.n ?? 0)
      continue
    }
    convos.push({
      id: d.id,
      title: d.title,
      start: d.start,
      source: d.source,
      ...(d.user ? { user: d.user } : {}),
      tags: d.tags.filter((t): t is ConvoSkill => t in CONVO_SKILLS),
      turns: d.turns.map((t, i) => ({ text: t.text, at: t.at, ...(d.proposed!.turns![i] ? { expect: d.proposed!.turns![i]! } : {}) })),
      confirmedAt,
    })
  }
  return { convos, refused, skipped }
}

/** The report's conversation section, as Markdown. Pure. */
export function convoSection(drafts: readonly LoopConvoDraft[], file: string, setSize: number): string {
  const waiting = drafts.filter((d) => !d.confirmedAt)
  const out = [`## 5. Conversations to confirm`, ``, `${drafts.length} drafted from lines that lean on the line before (\`${file}\`), ${waiting.filter((d) => d.proposed).length} with proposed expectations waiting. ${setSize} conversations in \`${CONVO_SET}\`.`, ``]
  if (waiting.length) {
    out.push("| # | user | skills | turns | proposed | problem |", "|---|---|---|---|---|---|")
    for (const d of waiting.slice(0, 40)) {
      const turns = d.turns.map((t) => `“${cut(t.text, 40)}” → ${cut(t.was, 30)}`).join(" / ")
      const p = d.proposed?.skip ? "skip" : d.proposed?.turns ? d.proposed.turns.map((t) => (t ? Object.keys(t).join("+") : "ctx")).join(", ") : "(none yet)"
      out.push(`| ${d.n} | ${d.user ?? "1"} | ${d.tags.join(", ")} | ${cut(turns, 160)} | ${p} | ${convoProblems(d).join(" ")} |`)
    }
    const day = /(\d{4}-\d{2}-\d{2})-convos/.exec(file)?.[1] ?? ""
    out.push(``, "```bash", `npm run bim:loop -- --confirm-convos all${day ? ` --drafts ${day}` : ""}`, "```", ``)
  }
  return out.join("\n")
}
