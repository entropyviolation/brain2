/**
 * lib/ingest/bim-lane-tiers.ts — Which BIM chat lanes are shared language, and which hold one person's choices
 *
 * Pure. Slice L3 of `docs/LEARN_AND_PRUNE_PLAN.md`. Every lane in `CHAT_LANES` has one tier; the compiler refuses a
 * missing lane.
 *
 * - `core`: grammar that is true for every person (times, dates, timers, amounts, list grammar, undo, hello,
 *   answers to BIM's own open question). It stays code, and no learned filter ever hides it (`isCoreLane`, used by
 *   `laneAllowed` in `lib/bim-gate/lane-kinds.ts`).
 * - `mixed`: a shared shape with a personal choice inside (which operation, which list, which room). The shape
 *   stays code; the choice inside it may be learned.
 * - `personal`: the routing itself depends on the person's own lists, rooms, people or habits. These are the lanes
 *   a learned judge may re-order first, under the switch rule in the plan's §7.
 *
 * The tier is about the routing decision, not the data a lane reads: `recap` reads a person's day but is
 * triggered by grammar anyone uses, so it is core. Set 2026-12-18 from the code map; move a lane by evidence.
 */

import type { ChatLaneId } from "./bim-lanes"

export type LaneTier = "core" | "mixed" | "personal"

export const LANE_TIERS: Record<ChatLaneId, LaneTier> = {
  hello: "core",
  rename: "core",
  "quick-keys": "core",
  handoff: "core",
  "habit-purge": "core",
  reframe: "core",
  "graph-tell": "mixed",
  commands: "core",
  "head-list": "mixed",
  "ops-ask": "mixed",
  "ops-setup": "mixed",
  "ops-snapshot": "mixed",
  "which-of": "core",
  notes: "core",
  ops: "mixed",
  "list-actions": "core",
  song: "core",
  "link-back": "core",
  "social-follow": "core",
  "web-home": "core",
  "ask-back": "core",
  review: "core",
  told: "mixed",
  medication: "mixed",
  "record-summary": "core",
  "thread-ask": "personal",
  "self-ask": "core",
  "self-correct": "mixed",
  today: "core",
  "day-ask": "core",
  "recap-reply": "mixed",
  "fill-day": "core",
  recap: "core",
  "work-span": "mixed",
  "screen-time": "core",
  "place-visit": "mixed",
  heard: "core",
  stats: "core",
  nutrients: "core",
  habits: "core",
  "follow-through": "core",
  timer: "core",
  "list-find": "mixed",
  recall: "core",
  "list-about": "core",
  wants: "mixed",
  "list-show": "mixed",
  "list-add-shown": "core",
  "item-show": "core",
  "item-attrs": "core",
  kitchen: "personal",
  "list-build": "core",
  "long-read": "mixed",
  filing: "mixed",
  fanout: "mixed",
  keys: "core",
  "brain2-idea": "personal",
  "list-add": "personal",
  "flight-file": "core",
  room: "personal",
  before: "core",
  clock: "core",
  duration: "core",
  "notes-ask": "core",
  dump: "mixed",
  owed: "core",
  "flight-ask": "core",
  food: "mixed",
  "day-log": "core",
  self: "core",
  remind: "core",
  coach: "mixed",
  keep: "core",
  mark: "core",
  money: "mixed",
  day: "core",
  stream: "mixed",
  "person-tell": "personal",
  social: "personal",
  texts: "core",
  web: "core",
  fact: "core",
  tell: "mixed",
  wire: "core",
  "habit-auto": "personal",
  cycle: "core",
  report: "core",
  "resistance-outcome": "core",
  resistance: "core",
  yield: "mixed",
  short: "core",
  grammar: "core",
  ladder: "mixed",
}

/** Whether a lane is shared language that no learned filter may hide. Unknown ids are not core. */
export function isCoreLane(lane: string): boolean {
  return (LANE_TIERS as Record<string, LaneTier | undefined>)[lane] === "core"
}

/** Lane ids by tier, in `CHAT_LANES` order when given that order. */
export function lanesByTier(order: readonly string[] = Object.keys(LANE_TIERS)): Record<LaneTier, string[]> {
  const out: Record<LaneTier, string[]> = { core: [], mixed: [], personal: [] }
  for (const id of order) {
    const t = (LANE_TIERS as Record<string, LaneTier | undefined>)[id]
    if (t) out[t].push(id)
  }
  return out
}
