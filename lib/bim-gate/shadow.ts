/**
 * lib/bim-gate/shadow.ts — The learned gate on a live turn, in shadow
 *
 * C2 of `docs/AGENT_COST_PLAN.md`. On a real turn `pickKind` runs and the Trace gets a `gate` decision
 * (`trace-gate.ts`). The lanes stay the full list unless `BRAIN2_LEARNED_GATE=1` and the kind is sure
 * (`DEFAULT_TAKE`, `DEFAULT_GAP`). `prefix` mode stays off. The shared weights are the committed
 * famous-name fixtures, trained once per process. A person's lines stay out of this file.
 */

import { FIXTURE_LINES } from "@/lib/bim-scorecard/fixture"
import { S1_FIXTURE_LINES } from "@/lib/bim-scorecard/fixture-s1"
import type { ChatLaneId } from "@/lib/ingest/bim-lanes"
import { dedupe, rowsOf } from "./data"
import { trainGate } from "./score"
import type { GateModel } from "./model"
import { twoLevelPlan, type KindPick } from "./two-level"

const UNSET = Symbol("shared-gate-unset")
let cached: GateModel | null | typeof UNSET = UNSET

/** The fixture-trained gate. `setSharedGate(null)` is no model; `undefined` loads the fixtures again. */
export function sharedGate(): GateModel | null {
  if (cached !== UNSET) return cached
  const rows = dedupe([...rowsOf(FIXTURE_LINES, "fixture"), ...rowsOf(S1_FIXTURE_LINES, "fixture-s1")])
  cached = rows.length ? trainGate(rows, { target: "lane" }) : null
  return cached
}

export function setSharedGate(model: GateModel | null | undefined): void {
  cached = model === undefined ? UNSET : model
}

export interface ShadowTurn {
  pick: KindPick
  /** Lanes to offer, or null for every lane. Null unless `on` and the kind is sure. */
  allow: ((lane: ChatLaneId) => boolean) | null
}

/**
 * What this turn would narrow to. `on` is the flag (`learnedGateOn` in `lib/ingest/bim-chat.ts`).
 * Off, or no model, a real turn offers every lane. The mode is `filter` when on, never `prefix`.
 */
export function shadowTurn(text: string, hour: number | undefined, on: boolean): ShadowTurn | null {
  const model = sharedGate()
  if (!model) return null
  const plan = twoLevelPlan(model, text, hour, on ? "filter" : "order")
  return { pick: plan.pick, allow: on ? plan.allow : null }
}
