/**
 * lib/rule-ladder/bimby-rooms.ts — The rooms each BIMBY may write and the BIMBIES it may hand to
 *
 * Slice R3 of `docs/RULE_LADDER_PLAN.md`. One row per BIMBY folder under `lib/`. A room is a store module path under
 * `lib/`. `contracts.test.ts` reads every BIMBY's source (`arrows.ts`) and fails when one writes a room its row does
 * not name, hands to a BIMBY its row does not name, or a row names what the code no longer does.
 *
 * Seeded from the code on 2026-12-16, so today it says what is, not what was planned. From here it is a ratchet: a
 * new store write or handoff is a one-line change here, made on purpose and seen in review. Add `why` when a write
 * looks outside the BIMBY's job and is meant.
 */

import type { DeclaredRooms } from "./arrows"

export const BIMBY_ROOMS: Record<string, DeclaredRooms> = {
  "before-bimby": { writes: ["task-store"], handsTo: ["dump-bimby"] },
  "coach-bimby": { writes: ["coach-bimby/me-store"], handsTo: ["plan-bimby"] },
  "commands-bimby": { writes: ["commands-bimby/store"] },
  "context-bimby": { writes: [] },
  "critic-bimby": { writes: [], handsTo: ["plan-bimby"] },
  "cycle-bimby": { writes: ["report-bimby/store"], handsTo: ["report-bimby"] },
  "day-log-bimby": { writes: ["day-log-bimby/store", "task-store"], handsTo: ["plan-bimby", "week-log-bimby"] },
  "doc-ask-bimby": { writes: [] },
  "dump-bimby": { writes: ["report-bimby/store", "task-store", "thought-patterns/store"], handsTo: ["before-bimby", "kitchen-bimby", "plan-bimby", "report-bimby"] },
  "filing-bimby": { writes: ["event-store", "planned-action-store", "report-bimby/store", "task-store", "time-tracking-store"], handsTo: ["before-bimby", "food-bimby", "report-bimby", "stream-bimby"] },
  "finance-bimby": { writes: ["budget-store", "cues/store", "time-tracking-store"] },
  "flight-bimby": { writes: ["event-store", "task-store"] },
  "food-bimby": { writes: ["kitchen-store", "time-tracking-store"] },
  "graph-bimby": { writes: ["report-bimby/store", "task-store"], handsTo: ["dump-bimby", "report-bimby"] },
  "head-list-bimby": { writes: ["task-store"], handsTo: ["flight-bimby", "ops-bimby"] },
  "inbox-bimby": { writes: [], handsTo: ["link-bimby"] },
  "item-expert-bimby": { writes: ["task-store", "time-tracking-store"] },
  "item-show-bimby": { writes: [], handsTo: ["list-show-bimby"] },
  "kitchen-bimby": { writes: ["kitchen-store", "task-store"], handsTo: ["list-show-bimby"] },
  "learn-bimby": { writes: ["task-store"] },
  "link-bimby": { writes: [] },
  "list-actions-bimby": { writes: ["task-store"], handsTo: ["list-show-bimby"] },
  "list-add-bimby": { writes: ["task-store"], handsTo: ["dump-bimby", "list-show-bimby"] },
  "list-build-bimby": { writes: ["item-type-store", "task-store"], handsTo: ["list-show-bimby"] },
  "list-find-bimby": { writes: [], handsTo: ["list-show-bimby"] },
  "list-show-bimby": { writes: [], handsTo: ["before-bimby", "kitchen-bimby"], why: "reads a before-ask line with the Before BIMBY's parser" },
  "medication-bimby": { writes: ["task-store", "time-tracking-store"], handsTo: ["reviewer-bimby"], why: "reads the review answers and hunches; makes a Medication item from a dose log, stamps the dose with it, and links items that name it" },
  "notes-bimby": { writes: ["task-store"], handsTo: ["doc-ask-bimby", "item-show-bimby", "ops-bimby"] },
  "nutrient-bimby": { writes: [] },
  "onboard-bimby": { writes: ["bim-flow/web-ask", "coach-bimby/me-store", "goals-store", "habits-store", "task-store"], handsTo: ["coach-bimby"] },
  "operation-bimby": {
    writes: ["event-store", "task-store", "time-tracking-store"],
    handsTo: ["ops-bimby", "plan-paste-bimby"],
    why: "a pasted work log becomes sittings and ticked to-dos; turning panels on files a deadline as a calendar event, with the Ops BIMBY's status and sitting helpers",
  },
  "ops-bimby": { writes: ["task-store", "time-tracking-store"], handsTo: ["before-bimby", "notes-bimby", "operation-bimby"] },
  "overcome-bimby": { writes: ["overcome-bimby/store"] },
  "passing-bimby": { writes: ["time-tracking-store"], handsTo: ["before-bimby", "recap-bimby"] },
  "plan-bimby": { writes: ["follow-through/store", "plan-bimby/day/store", "plan-bimby/store", "report-bimby/store", "task-store"], handsTo: ["critic-bimby", "flight-bimby", "report-bimby", "stream-bimby", "timer-bimby"] },
  "plan-paste-bimby": { writes: ["event-store"] },
  "recall-bimby": { writes: [] },
  "recap-bimby": { writes: ["report-bimby/store", "time-tracking-store"], handsTo: ["day-log-bimby", "notes-bimby", "report-bimby"] },
  "reviewer-bimby": { writes: ["reviewer-bimby/store"], handsTo: ["day-log-bimby"], why: "keeps the review runs and reads a day's gathered sources" },
  "reframe-bimby": { writes: ["reframe-bimby/store"] },
  "report-bimby": { writes: ["report-bimby/store", "task-store"], handsTo: ["dump-bimby", "filing-bimby", "graph-bimby", "notes-bimby", "plan-bimby", "recap-bimby", "social-bimby", "stream-bimby"] },
  "room-bimby": { writes: ["modules-store", "task-store"] },
  "social-bimby": { writes: ["report-bimby/store", "task-store"], handsTo: ["flight-bimby", "report-bimby"] },
  "stats-bimby": { writes: [] },
  "stream-bimby": { writes: ["ingest/ingest-store", "report-bimby/store"], handsTo: ["dump-bimby", "link-bimby", "report-bimby"] },
  "texts-people-bimby": { writes: ["task-store"] },
  "timer-bimby": { writes: ["timer-bimby/store"] },
  "today-bimby": { writes: [], handsTo: ["plan-bimby"] },
  "told-bimby": { writes: ["report-bimby/store", "task-store"], handsTo: ["day-log-bimby", "flight-bimby", "head-list-bimby", "operation-bimby", "report-bimby"] },
  "topic-ask-bimby": { writes: ["task-store"], handsTo: ["item-expert-bimby"] },
  "wants-bimby": { writes: [], handsTo: ["list-show-bimby"] },
  "week-log-bimby": { writes: ["task-store", "week-log-bimby/store"], handsTo: ["day-log-bimby"] },
  "wire-bimby": { writes: ["habits-store", "time-tracking-store", "wire-bimby/store"] },
  "yield-bimby": { writes: ["follow-through/store", "habits-store", "task-store"], handsTo: ["dump-bimby"] },
}
