/**
 * lib/modas/activation/types.ts — Shapes shared by activation, fan-out and the trace (pure)
 */
import type { StreamRow } from "@/lib/stream/stream"
import type { Moda, ModaKind } from "@/lib/modas/moda-type"
import type { ClaimKind, ClaimOrder } from "@/lib/modas/claim-type"
import type { Sensor, SensorPolarity } from "@/lib/modas/sensors/sensor-type"

export type ActivationMode = "off" | "shadow" | "on"

export interface ActivationSettings {
  mode: ActivationMode
  /** Below: nothing. At or above: the moda's code readers run. */
  notice: number
  /** At or above: a small-model reader may run, if the budget allows. */
  escalate: number
  /** Modas past `notice` compete; the top `k` by score are woken. */
  topK: number
  /** `specificity = 1 - min(1, firedRate / baseRateCap)`. */
  baseRateCap: number
  /** Re-entry depth cap. The row itself is depth 0. */
  reentryDepth: number
  modelReadsPerDay: number
  modelReadsPerSourcePerDay: number
  /** Per-moda threshold overrides. */
  byModa: Record<string, { notice?: number; escalate?: number }>
}

/** The row a sensor reads. A re-entered cue is a row too, `machine` and at depth > 0. */
export type ActivationRow = Pick<StreamRow, "address" | "source" | "order" | "day" | "at" | "text"> &
  Partial<Pick<StreamRow, "kind" | "itemIds" | "with" | "cents" | "startMin" | "endMin" | "machine">>

/** One sensor that fired on the row, for one target moda. */
export interface FiredVote {
  sensorId: string
  version: number
  title: string
  family: string
  polarity: SensorPolarity
  /** What the sensor returned, 0 to 1. */
  strength: number
  /** The target's weight on this moda. */
  weight: number
  /** Share of rows in scope it fired on over the last 30 days. Unknown reads 0. */
  firedRate: number
  /** `1 - min(1, firedRate / baseRateCap)`. Inhibitors take 1. */
  specificity: number
  /** `weight x strength x specificity` (excite), or `weight x strength` (inhibit). */
  term: number
}

export interface FamilyTerm {
  family: string
  /** The strongest term in the family. */
  term: number
  /** The sensor that gave it. */
  sensorId: string
  /** Every sensor in the family that fired, for the math sheet. */
  members: string[]
}

export interface ModaScore {
  modaId: string
  /** `1 - product(1 - term_f)` over excite families. */
  excite: number
  /** `product(1 - term_k)` over inhibitors. */
  damp: number
  /** `excite x damp`. */
  score: number
  families: FamilyTerm[]
  inhibitors: FiredVote[]
  votes: FiredVote[]
  /** The formula with this moda's numbers in it. */
  line: string
}

export type ModaFate = "woken" | "outranked" | "below"

export interface ModaActivation extends ModaScore {
  fate: ModaFate
  notice: number
  escalate: number
  /** True when woken and the score is at or above `escalate`. */
  escalated: boolean
}

export interface SensorFiring {
  sensor: Sensor
  strength: number
}

export interface ActivationResult {
  address: string
  source: string
  depth: number
  /** Every moda with at least one vote, best first. */
  modas: ModaActivation[]
  woken: string[]
  outranked: string[]
  /** Sensors that fired at all, with their strength. */
  fired: { sensorId: string; version: number; strength: number }[]
  /** Sensors that could not run (bad pattern, `learned` not built yet), so nothing is silently dropped. */
  notRun: { sensorId: string; why: string }[]
}

/** What a reader proposes. Code places it; a reader never writes. */
export interface ModaProposal {
  modaId: string
  readerId: string
  kind: ClaimKind
  order: ClaimOrder
  text: string
  /** The original row's address. A re-entered cue is never evidence (law 11). */
  supportedBy: string[]
  /** A cue to offer back to `activate()`: a subject this proposal points at. */
  cue?: { text: string; itemIds?: string[] }
}

export interface ReaderContext {
  /** Item id to its names and aliases, lower-cased. The identity code fills it. */
  names: Readonly<Record<string, readonly string[]>>
}

export interface ModaReader {
  id: string
  /** Moda kinds it reads for. */
  kinds: readonly ModaKind[] | "non-self"
  /** A small-model reader runs only past `escalate` and under the budget. None is registered at day time yet. */
  model: boolean
  read: (row: ActivationRow, moda: Moda, ctx: ReaderContext) => ModaProposal[]
}
