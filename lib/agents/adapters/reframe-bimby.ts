/**
 * lib/agents/adapters/reframe-bimby.ts — The Reframe BIMBY, seen as a Blueprint
 *
 * One built pipeline, "Reframe a stuck thing": GOAL → DESIGN OR GRAVITY → ROUTES or CHANGE, all code, the
 * person's own words. Code: `lib/reframe-bimby/`. It runs in BIM chat (the `reframe` lane) and behind the
 * Night rite's Anchor key. Plan: `docs/LIFE_DESIGN_PLAN.md` section 3.
 */

import type { Blueprint, NamedPipeline, PipelineStage } from "../blueprint"

export const REFRAME_BIMBY_ID = "reframe-bimby"

export const REFRAME_BIMBY_STAGES: PipelineStage[] = [
  { id: "goal", label: "Real goal", cost: "code", does: "Asks what the stuck thing is really for: what having it would give you." },
  { id: "kind", label: "Design or gravity", cost: "code", does: "Asks whether you can act on it (design) or it is a circumstance you accept and steer around (gravity)." },
  { id: "routes", label: "Routes or change", cost: "code", does: "Design: two other routes to the same goal, asked once more if only one came. Gravity: the part you can still change. Each one is a tap to put it on today's To Do." },
]

export const REFRAME_BIMBY_PIPELINES: NamedPipeline[] = [
  { id: "reframe", name: "Reframe a stuck thing", does: "Turns an anchor problem or a gravity problem into a better question, and keeps it (`brain2-reframe-bimby`).", status: "built", stages: REFRAME_BIMBY_STAGES },
  { id: "suggest-routes", name: "Suggest a third route", does: "A local model offers one more route from your goal, marked as a suggestion.", status: "planned", stages: [] },
]

export function reframeBimbyBlueprint(): Blueprint {
  return {
    id: REFRAME_BIMBY_ID,
    name: "Reframe BIMBY",
    owner: "house",
    rev: "1",
    purpose: "Asks the three Designing Your Life reframing questions about something you are stuck on: the real goal, design or gravity, and other routes to it.",
    senses: ["message"],
    memory: { reads: ["semantic"], writes: ["semantic"] },
    tools: [],
    skills: [],
    models: { ladders: {}, pinned: {}, localOnly: true },
    limits: {},
    door: { proposes: [], surface: "bim-chat" },
    checks: [],
    mind: { kind: "pipeline", stages: REFRAME_BIMBY_STAGES, pipelines: REFRAME_BIMBY_PIPELINES },
  }
}
