/**
 * lib/running-self/types.ts — The Running self's records: self-sheets and narrations (S6)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §4 (Running self) and §13 (Narration). Both records are written by code, phrased by a
 * small model when one is on, and carry `machine: true` (law 11): no reader counts them as evidence, and a claim
 * may never cite them (`isMachineAddress`, checked by `checkClaim`).
 */

import type { ClaimOrder } from "@/lib/self-image/claim-type"

/** Who wrote the words: code alone (model off, or the model gave nothing usable) or a model over code's picks. */
export type WrittenBy = "code" | "model"

/** One sentence of a self-sheet. It keeps the ids of the claims it came from; a sentence that cites none is dropped. */
export interface SheetSentence {
  text: string
  claimIds: string[]
  /** The weakest order among its claims: `said` only when every claim was your words. */
  order: ClaimOrder
}

/** Counts of claims the sheet left out, and why. The sheet says what it does not cover. */
export interface SheetLeftOut {
  /** Closed by a **changed** correction (`until`). */
  closed: number
  /** Tier `private`. */
  private: number
  /** On a topic you put off limits. */
  offLimits: number
  /** The unsaid face: shown only on request or in the mirror (§6), never in a sheet. */
  unsaid: number
  /** Live, but past the sheet's cap. */
  beyondCap: number
}

/** One Me's sheet. Compiled nightly; read first by every BIMBY that needs to know you. */
export interface SelfSheet {
  /** `material`, `spiritual`, `social`, or `social:<circle or person>`. */
  me: string
  /** The night it covers (`YYYY-MM-DD`, local). */
  day: string
  builtAt: string
  by: WrittenBy
  model?: string
  /** Law 11: a model or code wrote this. Never evidence, never a `supported-by` target. */
  machine: true
  sentences: SheetSentence[]
  /** The claims code picked, in code's order. */
  claimIds: string[]
  /** Hash of the picked claims. Same hash next night: the Me did not change and no model call is made. */
  hash: string
  leftOut: SheetLeftOut
}

export type BeatPart = "meant" | "did" | "turned" | "open"

/** One beat of a day, built by code from Stream rows. `rows` are the Stream addresses it stands on. */
export interface Beat {
  id: string
  part: BeatPart
  text: string
  rows: string[]
}

/** One sentence of the story. It keeps its beats and, through them, its rows. */
export interface StorySentence {
  text: string
  beatIds: string[]
  rows: string[]
}

/** The day, told. */
export interface Narration {
  day: string
  builtAt: string
  by: WrittenBy
  model?: string
  machine: true
  beats: Beat[]
  sentences: StorySentence[]
  /** What the story left out, in one line. Always present: the story is a map. */
  leftOut: string
  /** The Day Log's brief for the day, when this device has one (`lib/day-log-bimby/`), shown beside the story. */
  dayLogBrief?: string
}

/** Addresses of records a model or code wrote here. A claim citing one is refused (law 11). */
export const MACHINE_ADDRESS_PREFIXES = ["sheet:", "narration:"] as const

export function isMachineAddress(address: string): boolean {
  const a = address.trim().toLowerCase()
  return MACHINE_ADDRESS_PREFIXES.some((p) => a.startsWith(p))
}

export const sheetAddress = (me: string, day: string) => `sheet:${me}:${day}`
export const narrationAddress = (day: string) => `narration:${day}`
