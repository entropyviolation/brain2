/**
 * lib/sleep/types.ts — The sleep stages and the one record a night of sleep leaves
 *
 * M7 of `docs/MODELS_AND_SENSORS_PLAN.md` (§32 of the plan). Sleep runs the night jobs that already exist, in a
 * fixed order of stages, and writes one `SleepRun`: per stage, start, end, rows read, claims written, model calls,
 * a cost estimate, and why it was skipped or how it failed.
 */

/** In the order they run. */
export const SLEEP_STAGES = ["settle", "consolidate", "prune", "replay", "clean", "dream", "wake"] as const
export type SleepStage = (typeof SLEEP_STAGES)[number]

export const STAGE_LABEL: Record<SleepStage, string> = {
  settle: "Settle",
  consolidate: "Consolidate",
  prune: "Prune",
  replay: "Replay",
  clean: "Clean",
  dream: "Dream",
  wake: "Wake",
}

/** What each stage does, in one line, for the stage list. */
export const STAGE_DOES: Record<SleepStage, string> = {
  settle: "Close the day: which sources were live, quiet, or dark.",
  consolidate: "The day's rows into longer runs (Episodes).",
  prune: "Count claims nobody fed, fading toward 0.5.",
  replay: "Backtest new sensors and score held step predictions.",
  clean: "Integrity check, then the Gardener: merge, file, link, retire.",
  dream: "The Running self: self-sheets and the day's story.",
  wake: "One line for the morning card.",
}

/** What started a night: the Night ritual, the nightly loop after 3, or a person's Run now key. */
export type SleepBy = "night-ritual" | "nightly-loop" | "run-now"

export type StageStatus = "ran" | "skipped" | "failed"

export interface StageReport {
  stage: SleepStage
  startedAt: string
  endedAt: string
  status: StageStatus
  /** Plain reason, when skipped ("Switched off", "The Gardener is off", "Not built yet: …"). */
  skippedWhy?: string
  /** The error message, when failed. The other stages still ran. */
  error?: string
  /** The existing jobs this stage called. */
  jobs: string[]
  rowsRead: number
  /** Items or claims written to the vault. Machine records kept apart (sheets, cards) are not counted here. */
  claimsWritten: number
  modelCalls: number
  /** `modelCalls x costPerModelCall` (a setting; 0 for a local model). */
  costEstimate: number
  /** Named counts for the line and the stage list ("tidyUps": 6, "almostFaded": 3). */
  counts: Record<string, number>
}

export interface SleepRun {
  /** The night slept: the local day key of the day being closed. */
  night: string
  by: SleepBy
  startedAt: string
  endedAt: string
  stages: StageReport[]
}

/** What a stage's job returns; the runner adds times, status, and cost. */
export interface StageOutcome {
  jobs: string[]
  rowsRead?: number
  claimsWritten?: number
  modelCalls?: number
  counts?: Record<string, number>
  /** Set when the stage had nothing it could run (its job is switched off or not built). */
  skippedWhy?: string
}

export interface StageContext {
  night: string
  now: Date
  by: SleepBy
}

export type StageJob = (ctx: StageContext) => StageOutcome | Promise<StageOutcome>
