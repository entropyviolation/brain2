/**
 * lib/rule-ladder/laws.ts — Laws of the rule system, checked in code (slice R5 of `docs/RULE_LADDER_PLAN.md`)
 *
 * Exhaustive checks over small finite things, before any proof (R6). Each law returns its breaks; an empty list is a
 * pass. Pure: the caller passes the lane table, the scorecard rows or the cards. Holds no line text beyond what the
 * caller passes in.
 *
 * - Lane table: the catch-all is last, so every line reaches it; ids are unique; every lane says what it does.
 * - Outcome: every line ends filed, asked or logged. "Declined" (a question dropped with no key) and an error are
 *   breaks. On 2026-12-16 "what was i just about to do?" ended "That reads as a question, so I did not log it."
 * - Earned rungs: a card on Trusted or Code with no replay case for or against it stands on its kind alone. It is
 *   not wrong, but it has not earned the rung; the door (R2) has nothing to move it on.
 */

import { CHAT_LANES, type LaneDef } from "@/lib/ingest/bim-lanes"
import { CATCH_ALL } from "@/lib/bim-scorecard/shadow"
import type { RuleCard } from "./card"

export interface LawBreak {
  law: "catch-all-last" | "unique-ids" | "says-what-it-does" | "one-outcome"
  /** A lane id, or a scorecard row id. */
  at: string
  why: string
}

/** The lane table's own laws. */
export function laneTableLaws(lanes: readonly LaneDef[] = CHAT_LANES): LawBreak[] {
  const out: LawBreak[] = []
  const last = lanes[lanes.length - 1]
  if (!last || last.id !== CATCH_ALL) out.push({ law: "catch-all-last", at: last?.id ?? "(none)", why: `the last lane must be \`${CATCH_ALL}\`, which always answers` })
  lanes.forEach((l, i) => {
    if (l.id === CATCH_ALL && i !== lanes.length - 1) out.push({ law: "catch-all-last", at: l.id, why: `lanes after place ${i} can never be reached` })
  })
  const seen = new Set<string>()
  for (const l of lanes) {
    if (seen.has(l.id)) out.push({ law: "unique-ids", at: l.id, why: "two lanes share this id" })
    seen.add(l.id)
    if (!l.does.trim()) out.push({ law: "says-what-it-does", at: l.id, why: "no `does` sentence" })
  }
  return out
}

/** What the outcome law reads from a scorecard row. */
export interface OutcomeRow {
  id: string
  observed: string
  status?: string
  reply: string
}

/** Observed outcomes that are not filed, asked or logged on purpose. */
const NOT_AN_OUTCOME = new Set(["declined", "error"])

/** Every line ends filed, asked or logged: each declined, errored or silent row is a break. */
export function outcomeLaw(rows: readonly OutcomeRow[]): LawBreak[] {
  const out: LawBreak[] = []
  for (const r of rows) {
    if (NOT_AN_OUTCOME.has(r.observed) || r.status === "error") out.push({ law: "one-outcome", at: r.id, why: `ended ${r.observed === "declined" ? "declined" : "in an error"}, not filed, asked or logged` })
    else if (!r.reply.trim()) out.push({ law: "one-outcome", at: r.id, why: "no reply" })
  }
  return out
}

/** Cards on Trusted or Code with no case for or against them: their rung comes from their kind, not from evidence. */
export function unearned(cards: readonly RuleCard[]): RuleCard[] {
  return cards.filter((c) => c.state === "on" && c.rung >= 2 && c.rung < 4 && !c.evidence.length && !c.counterexamples.length)
}

/** One line for a report: how many running cards have earned their rung. */
export function earnedLine(cards: readonly RuleCard[]): string {
  const running = cards.filter((c) => c.state === "on" && c.rung >= 2 && c.rung < 4)
  const bare = unearned(cards).length
  return `${running.length - bare} of ${running.length} Trusted and Code cards have a replay case behind them; ${bare} stand on their kind alone.`
}
