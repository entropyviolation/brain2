/**
 * lib/rule-ladder/card.ts — One rule card for every kind of rule, and the rung it stands on
 *
 * Slice R0 of `docs/RULE_LADDER_PLAN.md`. A rule is anything that decides for the person: a chat lane, a BIMBY
 * skill, a standing rule. Each kind keeps its own store. This file only reads them and gives back one shape, so the
 * nightly door (R2) and a view can treat them alike. A view, not a store: nothing here writes.
 *
 * Pure: the caller passes the lanes, banks, rules and the newest shadow report. No stores, no models.
 */

import { CHAT_LANES, type LaneDef } from "@/lib/ingest/bim-lanes"
import type { Rule } from "@/lib/rules/rule-types"
import type { Skill, SkillBank } from "@/lib/skills/types"
import { CATCH_ALL, type ShadowRow } from "@/lib/bim-scorecard/shadow"

/**
 * - 0 Guess: proposed, nothing runs it.
 * - 1 Survived: a replay found no counterexample.
 * - 2 Trusted: a person (or a stronger model) accepted it, seeing its evidence.
 * - 3 Code: plain code, no model call.
 * - 4 Proven: a law of the rule system, checked by a proof or an exhaustive check.
 */
export type Rung = 0 | 1 | 2 | 3 | 4

export const RUNG_NAMES: Record<Rung, string> = { 0: "Guess", 1: "Survived", 2: "Trusted", 3: "Code", 4: "Proven" }

/** The kinds a card can stand for. */
export type RuleKind = "lane" | "skill" | "standing-rule" | "gate-threshold" | "list-rule" | "relation-rule" | "claim-rule"

export const RULE_KINDS: readonly RuleKind[] = ["lane", "skill", "standing-rule", "gate-threshold", "list-rule", "relation-rule", "claim-rule"]

/** Who put the rule forward: the person, BIM, a named BIMBY, or a hand edit to the code. */
export type Proposer = "person" | "bim" | "code" | `bimby:${string}`

/** A case that speaks for or against a rule. `source` says which replay made it; `id` is that replay's case id. */
export interface Case {
  source: "shadow" | "skill-experience" | "scorecard" | "verdict-replay"
  id: string
  /** Short and free of line text: cards are safe to show and to keep beside code. */
  note?: string
}

export interface RuleCard {
  /** `<kind>:<id in its own store>`, unique across kinds. */
  id: string
  kind: RuleKind
  /** Short label, as the rule's own room shows it. */
  name: string
  rung: Rung
  /** Whether it runs today. A retired rule is a tombstone: kept, never running, with its reason in `why`. */
  state: "on" | "off" | "retired"
  evidence: Case[]
  counterexamples: Case[]
  proposedBy: Proposer
  /** ISO date it arrived, when its store keeps one. */
  since?: string
  /** One or two plain sentences: what it does and why it sits on this rung. */
  why: string
}

// ── Lanes ────────────────────────────────────────────────────────────────────

/**
 * Lanes are written by hand in `CHAT_LANES`. A `code` lane is rung 3. A `local-model` lane is rung 2: the person
 * put it there, but it may still ask a model. The catch-all ladder is never a counterexample to itself.
 *
 * Shadow rows (R1) count for and against lanes:
 * - evidence for the labelled lane when it took the line first (`right`);
 * - a counterexample to the first lane in the chain when it took a line labelled for another lane;
 * - a counterexample to the labelled lane when it never takes its own line (`unclaimed`).
 *
 * Scorecard rows and verdict-replay routes (`LaneReplay`) count the same way, under their own source.
 */
export interface LaneReplay {
  id: string
  source: "scorecard" | "verdict-replay"
  /** The lane the line was labelled for. */
  expected: string
  /** The lane that answered, when the replay names one. */
  took?: string
}

/** One saved scorecard row, cut to the chat-lane fields. No line text. */
export function replayFromScorecard(row: { id: string; expectedChatLane?: string; chatLane?: string; chatLaneRight?: boolean }): LaneReplay | null {
  if (!row.expectedChatLane || !row.id) return null
  if (row.chatLaneRight) return { id: row.id, source: "scorecard", expected: row.expectedChatLane, took: row.expectedChatLane }
  return { id: row.id, source: "scorecard", expected: row.expectedChatLane, ...(row.chatLane ? { took: row.chatLane } : {}) }
}

/**
 * A route correction counts only when both the lane it took and the lane it should have been are chat lanes.
 * A coarse lane name (`todo`, `ask`) is not a case for a chat lane.
 */
export function replayFromVerdict(row: { id: string; was?: string; shouldBe?: string }, laneIds: ReadonlySet<string>): LaneReplay | null {
  if (!row.id || !row.shouldBe || !row.was || !laneIds.has(row.shouldBe) || !laneIds.has(row.was) || row.was === row.shouldBe) return null
  return { id: row.id, source: "verdict-replay", expected: row.shouldBe, took: row.was }
}

export function laneCards(rows: readonly ShadowRow[] = [], lanes: readonly LaneDef[] = CHAT_LANES, replays: readonly LaneReplay[] = []): RuleCard[] {
  const forLane = new Map<string, Case[]>()
  const against = new Map<string, Case[]>()
  const push = (m: Map<string, Case[]>, lane: string, c: Case) => {
    const list = m.get(lane)
    if (list) list.push(c)
    else m.set(lane, [c])
  }
  for (const r of rows) {
    const first = r.chain[0]
    if (r.verdict === "right") push(forLane, r.expected, { source: "shadow", id: r.id })
    if (first && first !== r.expected && first !== CATCH_ALL) push(against, first, { source: "shadow", id: r.id, note: `took a line labelled ${r.expected}` })
    if (r.verdict === "unclaimed" && r.expected !== CATCH_ALL) push(against, r.expected, { source: "shadow", id: r.id, note: "never takes its own line" })
  }
  for (const r of replays) {
    const took = r.took
    const c: Case = { source: r.source, id: r.id }
    if (took && took === r.expected) push(forLane, r.expected, c)
    else if (took && took !== r.expected && took !== CATCH_ALL) push(against, took, { ...c, note: `took a line labelled ${r.expected}` })
    else if (r.expected !== CATCH_ALL) push(against, r.expected, { ...c, note: "never takes its own line" })
  }
  return lanes.map((l, i) => {
    const model = l.cost === "local-model"
    return {
      id: `lane:${l.id}`,
      kind: "lane",
      name: l.id,
      rung: model ? 2 : 3,
      state: "on",
      evidence: forLane.get(l.id) ?? [],
      counterexamples: against.get(l.id) ?? [],
      proposedBy: "code",
      why: `${l.does} Place ${i} in the chat lanes; ${model ? "may ask a model, so it stays Trusted" : "plain code, no model call"}.`,
    }
  })
}

// ── Skills ───────────────────────────────────────────────────────────────────

const SKILL_RUNG: Record<Skill["status"], Rung> = { proposed: 0, active: 2, retired: 0 }

/**
 * A skill arrives `proposed` (rung 0) and reaches a prompt only once a person makes it `active` (rung 2). A retired
 * skill is a tombstone. The experiences it was made from are its evidence. Its losses (`uses - wins`) have no case
 * ids in the bank, so they show in `why`, not as counterexamples.
 */
export function skillCards(bank: SkillBank): RuleCard[] {
  return bank.skills.map((s) => {
    const losses = s.uses - s.wins
    const tally = s.uses ? ` Used ${s.uses} times, ${s.wins} accepted${losses ? `, ${losses} not` : ""}.` : ""
    const where = s.status === "active" ? "Active: a person accepted it." : s.status === "proposed" ? "Proposed: waits for a person." : "Retired."
    return {
      id: `skill:${bank.agentId}:${s.id}`,
      kind: "skill",
      name: s.name,
      rung: SKILL_RUNG[s.status],
      state: s.status === "active" ? "on" : s.status === "retired" ? "retired" : "off",
      evidence: s.from.map((id) => ({ source: "skill-experience", id })),
      counterexamples: [],
      proposedBy: s.source === "hand" ? "person" : `bimby:${bank.agentId}`,
      why: `${s.principle} ${where}${tally}`,
    }
  })
}

// ── Standing rules ───────────────────────────────────────────────────────────

/**
 * A standing rule is data a model can only propose; it is in the store because the person kept it, so it is rung 2.
 * Turned off, it stays rung 2 and stops running.
 */
export function standingRuleCards(rules: readonly Rule[]): RuleCard[] {
  return rules.map((r) => ({
    id: `standing-rule:${r.id}`,
    kind: "standing-rule",
    name: r.name,
    rung: 2,
    state: r.on ? "on" : "off",
    evidence: [],
    counterexamples: [],
    proposedBy: "person",
    since: r.createdAt,
    why: `Typed text over ${r.trigger.overWords} words goes to “${r.sink.title}”. Kept by the person; ${r.seen.length} delivered so far.`,
  }))
}

// ── The other kinds ──────────────────────────────────────────────────────────

/** The learned gate's mixed-rule floor. Rung 2: it gates a model, and it has no replay until a gate score is passed in. */
export function gateCards(floor: { take: number; gap: number } = { take: 0.6, gap: 0.15 }): RuleCard[] {
  return [
    {
      id: "gate:mixed-floor",
      kind: "gate-threshold",
      name: "Mixed-rule floor",
      rung: 2,
      state: "on",
      evidence: [],
      counterexamples: [],
      proposedBy: "code",
      why: `The learned gate acts when its top lane is at least ${floor.take} sure and leads the next by ${floor.gap}. Otherwise today's order answers.`,
    },
  ]
}

/** A list membership rule the person kept. Live ones sit in the browser; the Mac runner passes what it can see. */
export function listRuleCards(rules: readonly { id: string; listId: string; listName: string; enabled?: boolean; match: "all" | "any"; conditions: number }[]): RuleCard[] {
  return rules.map((r) => ({
    id: `list-rule:${r.listId}:${r.id}`,
    kind: "list-rule",
    name: r.listName,
    rung: 2,
    state: r.enabled === false ? "off" : "on",
    evidence: [],
    counterexamples: [],
    proposedBy: "person",
    why: `Items matching ${r.match} of ${r.conditions} condition${r.conditions === 1 ? "" : "s"} join “${r.listName}”. Kept by the person.`,
  }))
}

/** A relation chain rule (`lib/graph/relation-rules.ts`). It derives on read and never writes a link. */
export function relationRuleCards(rules: readonly { id: string; label: string; chain: readonly string[]; head: string; enabled: boolean; origin?: string }[]): RuleCard[] {
  return rules.map((r) => ({
    id: `relation-rule:${r.id}`,
    kind: "relation-rule",
    name: r.label,
    rung: 2,
    state: r.enabled ? "on" : "off",
    evidence: [],
    counterexamples: [],
    proposedBy: r.origin?.startsWith("model:") ? "bim" : "person",
    why: `If ${r.chain.join(" then ")} then ${r.head}. A chain rule: it derives on read and writes no link.`,
  }))
}

/** The told-reader patterns, the claim rules the Mac runner can see. Live sensors in the browser are not read here. */
export function claimRuleCards(patterns: readonly { key: string; kind: string }[]): RuleCard[] {
  return patterns.map((p) => ({
    id: `claim-rule:${p.key}`,
    kind: "claim-rule",
    name: p.key,
    rung: 3,
    state: "on",
    evidence: [],
    counterexamples: [],
    proposedBy: "code",
    why: `A sentence matching “${p.key}” becomes a ${p.kind} claim. Plain code, the seed the told reader falls back to.`,
  }))
}

// ── The ladder ───────────────────────────────────────────────────────────────

export interface LadderSummary {
  cards: number
  byRung: Record<Rung, number>
  byKind: Record<RuleKind, number>
  retired: number
  /** Cards that run today and have at least one counterexample: what R2 would drop one rung. */
  contradicted: RuleCard[]
}

export function ladderSummary(cards: readonly RuleCard[]): LadderSummary {
  const byRung: Record<Rung, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 }
  const byKind = Object.fromEntries(RULE_KINDS.map((k) => [k, 0])) as Record<RuleKind, number>
  for (const c of cards) {
    if (c.state === "retired") continue
    byRung[c.rung]++
    byKind[c.kind]++
  }
  const contradicted = cards
    .filter((c) => c.state === "on" && c.counterexamples.length)
    .sort((a, b) => b.counterexamples.length - a.counterexamples.length || a.id.localeCompare(b.id))
  return { cards: cards.length, byRung, byKind, retired: cards.filter((c) => c.state === "retired").length, contradicted }
}

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ")

/** The ladder as markdown: counts per rung and kind, then the contradicted cards. Holds no line text. */
export function formatLadder(sum: LadderSummary, head: string[] = []): string {
  const rungs = ([0, 1, 2, 3, 4] as Rung[]).map((r) => `| ${r} ${RUNG_NAMES[r]} | ${sum.byRung[r]} |`)
  const kinds = (Object.keys(sum.byKind) as RuleKind[]).map((k) => `| ${k} | ${sum.byKind[k]} |`)
  const bad = sum.contradicted.map(
    (c) => `| ${cell(c.id)} | ${c.rung} ${RUNG_NAMES[c.rung]} | ${c.evidence.length} | ${c.counterexamples.length} | ${cell(c.counterexamples[0]?.note ?? "")} |`,
  )
  return [
    "# Rule ladder",
    "",
    ...head,
    "",
    `${sum.cards} cards, ${sum.retired} retired.`,
    "",
    "| Rung | Cards |",
    "|---|---:|",
    ...rungs,
    "",
    "| Kind | Cards |",
    "|---|---:|",
    ...kinds,
    "",
    "## Running with counterexamples",
    "",
    sum.contradicted.length ? "| Card | Rung | Evidence | Against | First reason |\n|---|---|---:|---:|---|" : "None.",
    ...bad,
    "",
  ].join("\n")
}
