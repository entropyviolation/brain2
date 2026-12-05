/**
 * lib/bim-gate/two-level.ts — G1.5: the gate picks the kind, the lanes of that kind keep their order
 *
 * Pure. G1 found the gate reads a line's coarse kind well and its exact chat lane poorly (too few labels), so the
 * gate only narrows: when it is sure of the kind, lanes of other kinds are skipped (`lane-kinds.ts`), and the rest
 * meet the line in their usual first-come order. With `prefix`, a sure line of a kind that has a prefix
 * (`brain2:`, `todo:`, `groc:`, `log:`, `plan:`) is sent with it, so the ladder, which files most lines, files it as
 * that kind too. When the gate is unsure, nothing changes.
 */

import type { ChatLaneId } from "@/lib/ingest/bim-lanes"
import { featuresOf } from "./features"
import { laneAllowed, withKindPrefix } from "./lane-kinds"
import { predict, type GateModel } from "./model"
import { DEFAULT_GAP, DEFAULT_TAKE } from "./score"

export type TwoLevelMode = "order" | "filter" | "prefix"

export interface KindPick {
  kind: string | null
  p: number
  lead: number
  /** Sure enough to narrow the lanes. */
  acted: boolean
}

export interface TwoLevelPlan {
  pick: KindPick
  /** The words to send: the line, or the line with its kind's prefix. */
  text: string
  /** Lanes to offer, or null for every lane. */
  allow: ((lane: ChatLaneId) => boolean) | null
}

export function pickKind(model: GateModel, text: string, hour: number | undefined, take = DEFAULT_TAKE, gap = DEFAULT_GAP): KindPick {
  const top = predict(model, featuresOf(text, { hour }))
  if (!top.length) return { kind: null, p: 0, lead: 0, acted: false }
  const lead = top[0].p - (top[1]?.p ?? 0)
  return { kind: top[0].lane, p: top[0].p, lead, acted: top[0].p >= take && lead >= gap }
}

/** What to send and which lanes to offer, for one line under one mode. */
export function twoLevelPlan(model: GateModel, text: string, hour: number | undefined, mode: TwoLevelMode, take = DEFAULT_TAKE, gap = DEFAULT_GAP): TwoLevelPlan {
  const pick = pickKind(model, text, hour, take, gap)
  if (mode === "order" || !pick.acted || !pick.kind) return { pick, text, allow: null }
  const kind = pick.kind
  return { pick, text: mode === "prefix" ? withKindPrefix(text, kind) : text, allow: (lane) => laneAllowed(lane, kind) }
}
