/**
 * lib/bim-gate/lane-kinds.ts — Which kinds of line each BIM chat lane files
 *
 * Pure. G1.5 of `docs/BIM_LEARNED_GATE_PLAN.md`: the learned gate picks a line's kind (the scorecard's coarse lane:
 * `todo`, `ask`, `shopping`…), then only the lanes of that kind are offered the line, in their first-come order.
 *
 * Each lane names the kinds it files, read from its `does` in `lib/ingest/bim-lanes.ts` and from what it filed and
 * was labelled with on the scorecards (2026-12-05). `any` is a lane that is never skipped: one that owns a thread
 * (an open card, a question BIM asked, a recap), reads every kind (`filing`, `fanout`, `grammar`, `yield`), or always
 * answers (`ladder`). The compiler refuses a lane missing from the map.
 */

import { ACCEPTS } from "@/lib/bim-scorecard/score"
import type { ChatLaneId } from "@/lib/ingest/bim-lanes"
import { isCoreLane } from "@/lib/ingest/bim-lane-tiers"

export type LaneKinds = readonly string[] | "any"

export const LANE_KINDS: Record<ChatLaneId, LaneKinds> = {
  hello: ["chat"],
  rename: ["command"],
  "quick-keys": ["command", "build"],
  handoff: "any",
  "habit-purge": ["command", "habit"],
  reframe: "any",
  "graph-tell": ["tell", "social"],
  commands: ["command", "ask"],
  notes: ["paste", "ask", "list"],
  // A pasted set ranked against one list, or the bare "which of these…" question right after the paste.
  "which-of": ["paste", "ask", "list"],
  ops: ["build", "list", "todo", "plan-day", "command"],
  // A "<things> to <verb>:" list, and the lines about it after: "make operations for those", "goal: … before …", a bare day.
  "head-list": "any",
  "ops-ask": ["ask", "todo", "list", "command"],
  // Owns the setup card: the next line may be "yes set it up", a tap key, or a dismiss.
  "ops-setup": "any",
  // A pasted day snapshot, or the short reply to the card it just showed ("for X, Y is the task").
  "ops-snapshot": ["paste", "command"],
  "list-actions": ["build", "command", "list"],
  song: "any",
  "link-back": "any",
  "social-follow": "any",
  "web-home": "any",
  "ask-back": "any",
  // Owns the reviewer's question: the next line is a tap or the words that answer it.
  review: "any",
  // "Summarize <record>" is an ask; the lane itself returns null for every other line.
  "record-summary": "any",
  // A question about a group or a person, a membership line, or "keep them as a band".
  "thread-ask": ["ask", "tell", "social", "command"],
  today: ["ask", "plan-day", "command"],
  "self-ask": ["ask", "todo", "plan-day"],
  // Only answers when the line touches a self-claim, so it may see any kind of line.
  "self-correct": "any",
  "day-ask": ["ask", "plan-day"],
  "recap-reply": "any",
  "fill-day": ["track", "command"],
  recap: ["ask"],
  "screen-time": ["ask", "track"],
  // Also "Marie's house is 12 Elm St", the answer to its own "what's the address?".
  "place-visit": ["ask", "tell", "social"],
  // "I was on Photoshop yesterday working on that": app time painted on the to-do just closed.
  "work-span": ["track", "log", "tell"],
  heard: ["ask"],
  stats: ["ask"],
  // A dose count, last dose, dose times, or what is known about one Medication item: always a question.
  medication: ["ask"],
  nutrients: ["ask"],
  habits: ["ask", "habit"],
  "follow-through": "any",
  timer: ["command", "track"],
  recall: ["ask"],
  "list-about": ["ask"],
  wants: ["ask"],
  "list-show": ["ask", "list", "shopping", "command"],
  // "where's my want list", "what's left for X": a question that finds a list.
  "list-find": ["ask", "list", "shopping"],
  // Told work spans, deadlines and story cards, and the replies to the card it shows.
  told: "any",
  // Owns a thread (the list card just shown): any kind of line may be its add.
  "list-add-shown": "any",
  "item-show": ["ask", "command"],
  "item-attrs": ["ask"],
  kitchen: ["shopping", "list", "ask"],
  "list-build": ["build", "list", "command"],
  // Long prose holds every kind at once, and a bare "yes" may answer its card.
  "long-read": "any",
  filing: "any",
  fanout: "any",
  keys: ["ask"],
  "brain2-idea": ["meta"],
  "list-add": ["list", "todo", "shopping"],
  "flight-file": ["paste", "track"],
  room: ["todo", "list"],
  before: ["todo", "ask"],
  clock: ["ask"],
  duration: ["ask"],
  "notes-ask": ["ask"],
  dump: ["todo", "plan-day", "meta", "thought", "log"],
  owed: ["ask", "texts", "command"],
  "flight-ask": ["ask"],
  food: ["intake"],
  "day-log": ["command", "log"],
  self: ["ask", "chat"],
  remind: ["todo", "command"],
  coach: ["chat", "tell", "ask"],
  keep: ["todo", "list"],
  mark: ["log", "list"],
  money: ["money"],
  day: "any",
  stream: "any",
  "person-tell": ["tell", "social"],
  social: ["social"],
  texts: ["texts", "ask"],
  web: ["web", "ask"],
  fact: ["tell", "ask"],
  tell: ["tell", "ask", "command"],
  wire: ["build"],
  "habit-auto": ["habit"],
  cycle: ["track", "log", "tell"],
  report: ["track", "log"],
  "resistance-outcome": "any",
  resistance: ["chat", "log", "thought", "mood"],
  yield: "any",
  short: "any",
  grammar: "any",
  ladder: "any",
}

/** The kind and its near kinds (the scorecard's `ACCEPTS`: a Brain2 idea kept on To Do is fine). */
export function nearKinds(kind: string): Set<string> {
  return new Set([kind, ...(ACCEPTS[kind] ?? [])])
}

/**
 * Whether a lane may be offered a line the gate read as `kind`. A core lane (`lib/ingest/bim-lane-tiers.ts`) is
 * always offered: shared grammar never depends on a learned guess (L3 of `docs/LEARN_AND_PRUNE_PLAN.md`).
 */
export function laneAllowed(lane: ChatLaneId, kind: string): boolean {
  if (isCoreLane(lane)) return true
  const kinds = LANE_KINDS[lane]
  if (kinds === "any") return true
  const near = nearKinds(kind)
  return kinds.some((k) => near.has(k))
}

/**
 * The prefix BIM already reads (`lib/ingest/bim-chat-prefix.ts`) that files a line as this kind, for the kinds
 * that have one. The ladder files most lines, and it takes a prefix as the person's own word for where it goes.
 */
export const KIND_PREFIX: Partial<Record<string, string>> = {
  meta: "brain2",
  todo: "todo",
  shopping: "groc",
  log: "log",
  dream: "log",
  "plan-day": "plan",
}

/** The line with its kind's prefix, unless it already carries a prefix or a `verb:` header. */
export function withKindPrefix(text: string, kind: string): string {
  const prefix = KIND_PREFIX[kind]
  if (!prefix) return text
  if (/^[a-z0-9][a-z0-9 '&-]{0,24}:\s*\S/i.test(text.trim())) return text
  return `${prefix}: ${text.trim()}`
}
