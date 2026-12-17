/**
 * lib/rule-ladder/door.ts — The ladder door: one nightly step that moves rules between rungs on evidence
 *
 * Slice R2 of `docs/RULE_LADDER_PLAN.md`. The cards (`card.ts`) say what each store holds tonight. The door keeps
 * what it held last night (`LadderState`) and compares:
 * - a new counterexample drops a rule one rung;
 * - a guess (rung 0) with a clean replay climbs to Survived (1), and waits there for a judge;
 * - Survived stays until `judgeSurvived` (a person, or a stronger model whose move is marked `model`);
 * - the store raising a rule (a person made a skill active) is the judge: it climbs to the store's rung;
 * - a rule that dropped and is clean again climbs back one rung a night, from Trusted up, never past its store's rung, and never from Survived;
 * - Trusted (2), clean and with evidence for `stableDays`, is offered as code once: a proposal, never a rewrite;
 * - a card that left its store is kept as a tombstone.
 *
 * Every move is returned with its reason and cases, so the person sees it. The door changes no store: a rung here
 * is the ladder's opinion, and a store's own state (skill status, a lane's place) moves only by the person.
 * Pure: the caller loads and saves the state.
 */

import type { Case, RuleCard, Rung } from "./card"
import { judgeSurvived as judgeRaw } from "./judge.mjs"

/** Days a Trusted rule must stay clean before it is offered as code. The plan's open question; a count, for now. */
export const STABLE_DAYS = 28

export interface HeldCard {
  id: string
  name: string
  /** The ladder's rung. */
  rung: Rung
  /** The rung its store gave it last night, to see a store move. */
  storeRung: Rung
  state: RuleCard["state"]
  /** Counterexample keys (`source:id`) seen last night. One not in here is new. */
  known: string[]
  /** ISO time it has had no counterexample since. Unset while it has any. */
  cleanSince?: string
  /** ISO time it was offered as code, so the offer is made once per clean stretch. */
  offeredCodeAt?: string
  /** ISO time its store stopped listing it. A tombstone: kept, never moved again. */
  goneAt?: string
}

export interface LadderState {
  at?: string
  cards: Record<string, HeldCard>
}

/**
 * - `climb`, `drop`: the ladder moved it.
 * - `judged`: its store raised it (a person accepted it), and the ladder followed.
 * - `offer-code`: Trusted and stable; a proposal to write it as code.
 * - `retired`, `gone`: its store retired it, or no longer lists it.
 */
export type MoveKind = "climb" | "drop" | "judged" | "offer-code" | "retired" | "gone"

export interface Move {
  id: string
  name: string
  kind: MoveKind
  from: Rung
  to: Rung
  why: string
  /** Set when a person or a stronger model promoted Survived. A model is never stored as a person. */
  by?: "person" | "model"
  cases: Case[]
}

export interface DoorResult {
  state: LadderState
  moves: Move[]
  /** Cards seen for the first time tonight (no move unless they came with counterexamples). */
  added: number
  /** Survived cards that wait for a person or a stronger model. */
  waiting: string[]
  /** Running Trusted or Code cards with no case for or against them. The door does not move them. */
  unproven: string[]
}

const key = (c: Case) => `${c.source}:${c.id}`
const DAY = 86_400_000

/** The highest rung the ladder may give a card: its store's rung, or Survived for a guess. */
const ceiling = (c: RuleCard): Rung => (c.rung === 0 ? 1 : c.rung)

const down = (r: Rung): Rung => (r > 0 ? ((r - 1) as Rung) : 0)
const up = (r: Rung): Rung => (r < 4 ? ((r + 1) as Rung) : 4)

export function door(prev: LadderState, cards: readonly RuleCard[], now: Date, stableDays = STABLE_DAYS): DoorResult {
  const at = now.toISOString()
  const out: Record<string, HeldCard> = {}
  const moves: Move[] = []
  let added = 0
  const move = (h: HeldCard, kind: MoveKind, to: Rung, why: string, cases: Case[] = []) => {
    moves.push({ id: h.id, name: h.name, kind, from: h.rung, to, why, cases })
    h.rung = to
  }

  for (const c of cards) {
    const old = prev.cards[c.id]
    if (!old) added++
    const h: HeldCard = old && !old.goneAt ? { ...old, name: c.name } : { id: c.id, name: c.name, rung: c.rung, storeRung: c.rung, state: c.state, known: [] }
    out[c.id] = h

    if (c.state === "retired") {
      if (old && h.state !== "retired") move(h, "retired", c.rung, "Its room retired it. Kept as a tombstone.")
      Object.assign(h, { rung: c.rung, storeRung: c.rung, state: c.state, known: [], cleanSince: undefined, offeredCodeAt: undefined })
      continue
    }

    // The store moved it since last night: a person accepted it, or its room lowered it.
    if (old && c.rung !== h.storeRung) {
      if (c.rung > h.storeRung) move(h, "judged", c.rung, "Its room raised it: a person accepted it.")
      else if (h.rung > c.rung) move(h, "drop", c.rung, "Its room lowered it.")
    }
    h.storeRung = c.rung
    h.state = c.state

    const fresh = c.counterexamples.filter((x) => !h.known.includes(key(x)))
    h.known = c.counterexamples.map(key)
    if (h.rung > ceiling(c)) h.rung = ceiling(c)

    if (fresh.length) {
      move(h, "drop", down(h.rung), `${fresh.length} new counterexample${fresh.length === 1 ? "" : "s"}.`, fresh)
      h.cleanSince = undefined
      h.offeredCodeAt = undefined
      continue
    }
    if (c.counterexamples.length) continue

    h.cleanSince ??= at
    const replayed = c.evidence.filter((x) => x.source === "shadow" || x.source === "scorecard" || x.source === "verdict-replay")
    // Survived (1) does not climb. A person or a marked model promotes it (`judgeSurvived`).
    if (h.rung === 0 && (replayed.length || (old && c.rung >= 1)))
      move(h, "climb", 1, replayed.length ? `Replayed on ${replayed.length} line${replayed.length === 1 ? "" : "s"} with no counterexample. Waits for a judge.` : "Clean again: no counterexample tonight. Waits for a judge.", replayed)
    else if (h.rung < ceiling(c) && h.rung >= 2 && old) move(h, "climb", up(h.rung), "Clean again: no counterexample tonight.")
    else if (
      h.rung === 2 &&
      c.rung === 2 &&
      c.state === "on" &&
      c.evidence.length &&
      !h.offeredCodeAt &&
      now.getTime() - Date.parse(h.cleanSince) >= stableDays * DAY
    ) {
      moves.push({ id: h.id, name: h.name, kind: "offer-code", from: 2, to: 2, why: `Trusted and clean for ${stableDays} days on ${c.evidence.length} cases. Offered as plain code; nothing is rewritten.`, cases: c.evidence })
      h.offeredCodeAt = at
    }
  }

  // Cards their store no longer lists: tombstones, moved once.
  for (const [id, h] of Object.entries(prev.cards)) {
    if (out[id]) continue
    if (h.goneAt) {
      out[id] = h
      continue
    }
    const t: HeldCard = { ...h, goneAt: at }
    moves.push({ id, name: h.name, kind: "gone", from: h.rung, to: h.rung, why: "Its room no longer lists it. Kept as a tombstone.", cases: [] })
    out[id] = t
  }

  const waiting = Object.values(out)
    .filter((h) => !h.goneAt && h.state !== "retired" && h.rung === 1)
    .map((h) => h.id)
    .sort()
  const unproven = cards
    .filter((c) => c.state === "on" && c.rung >= 2 && c.rung < 4 && !c.evidence.length && !c.counterexamples.length)
    .map((c) => c.id)
    .sort()
  return { state: { at, cards: out }, moves, added, waiting, unproven }
}

/** A person, or a stronger model, promotes Survived to Trusted. The model move carries `by: "model"`. */
export function judgeSurvived(state: LadderState, picks: { id: string; by?: "person" | "model" }[], now: Date): { state: LadderState; moves: Move[] } {
  return judgeRaw(state, picks, now.toISOString())
}

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ")

/** Tonight's moves as markdown, for the person. Case ids only, never line text. */
export function formatMoves(res: DoorResult, rungName: (r: Rung) => string): string {
  const rows = res.moves.map(
    (m) => `| ${cell(m.id)} | ${m.kind} | ${m.from === m.to ? rungName(m.to) : `${rungName(m.from)} → ${rungName(m.to)}`} | ${cell(m.why)} | ${cell(m.cases.slice(0, 3).map((c) => c.id).join(", "))}${m.cases.length > 3 ? ` +${m.cases.length - 3}` : ""} |`,
  )
  return [
    "## Tonight's moves",
    "",
    `${res.moves.length} moves, ${res.added} new cards, ${res.waiting.length} waiting for a judge, ${res.unproven.length} unproven.`,
    "",
    rows.length ? "| Card | Move | Rung | Why | Cases |\n|---|---|---|---|---|" : "No moves.",
    ...rows,
    "",
    ...(res.waiting.length ? ["## Waiting for a judge", "", ...res.waiting.map((id) => `- ${id}`), ""] : []),
    ...(res.unproven.length
      ? ["## Unproven", "", `${res.unproven.length} running Trusted or Code cards have no replay case. The door leaves them on the rung their room gave them.`, "", ...res.unproven.map((id) => `- ${id}`), ""]
      : []),
  ].join("\n")
}
