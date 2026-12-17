/**
 * lib/sleep/stages.ts — Each sleep stage, as a call into night code that already exists
 *
 * Sleep does not rewrite a job. Each stage calls what the old night hooks called and returns what it did. A stage
 * whose job is off (the Gardener, Episodes, the Running self each keep their own switch) returns `skippedWhy`.
 * Replay runs the sensor weight step, backtest and review (M6), then scores held step predictions (P0, S9 for steps).
 */
"use client"

import { liveClaims } from "@/lib/correct/apply"
import { inOneWindow } from "@/lib/day-log-bimby/run"
import { runEpisodesNow, useEpisodesStore } from "@/lib/episodes/store"
import { addDays } from "@/lib/episodes/detect"
import { runGardenerForNight } from "@/lib/gardener/ritual"
import { runGardenerNow, useGardenerStore } from "@/lib/gardener/store"
import { compileNight } from "@/lib/running-self/run"
import { useRunningSelfStore } from "@/lib/running-self/store"
import { runWeightStep } from "@/lib/modas/learning/nightly"
import { runSensorReview } from "@/lib/modas/learning/review-run"
import { followLedger } from "@/lib/follow-through/store"
import { predictionScorecard, usePredictStore } from "@/lib/follow-through/predict-store"
import { claimHolds, explainClaimStrength, type ClaimMathSettings, type SelfClaim } from "@/lib/modas/claim"
import { useMathSettingsStore } from "@/lib/modas/math-settings"
import type { SourceLike } from "@/lib/belief-strength"
import { liveStreamRange } from "@/lib/stream/read"
import { heartbeat, type SourceBeat } from "@/lib/stream/stream"
import { useTaskStore } from "@/lib/task-store"
import { placeHunches } from "@/lib/hunches/run"
import { integrityCheck, integrityCounts } from "@/lib/graph-integrity/check"
import { graphQuality } from "@/lib/graph/graph-quality"
import { useGraphInboxStore } from "@/lib/graph/graph-inbox-store"
import { useLinksViewStore } from "@/lib/graph/links-view-store"
import { allItemActivity } from "@/lib/item-activity"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import type { SleepStage, StageContext, StageJob, StageOutcome } from "./types"

/** Days of Stream the Settle stage reads to know a source's usual count. */
export const SETTLE_LOOKBACK_DAYS = 30

/** A claim within this of 0.5 is "almost faded" (the math sheet's half-life table uses the same band). */
export const FADED_BAND = 0.05

// ── Pure parts, tested on their own ─────────────────────────────────────────────────────────────────────────────

/** Settle: the night's sources by state. */
export function settleCounts(beats: readonly SourceBeat[], night: string): Record<string, number> {
  const tonight = beats.filter((b) => b.day === night)
  return {
    live: tonight.filter((b) => b.state === "on").length,
    quiet: tonight.filter((b) => b.state === "quiet").length,
    dark: tonight.filter((b) => b.state === "off").length,
  }
}

/**
 * Prune: claims that hold, and how many of them fade has pulled into the band around 0.5 though their evidence
 * alone sits outside it. Fade is computed at read time, so nothing is written; this counts what fade did.
 */
export function pruneCounts(
  claims: readonly SelfClaim[],
  now: Date,
  sources: SourceLike[] = [],
  settings: ClaimMathSettings = {},
): Record<string, number> {
  const today = now.toISOString().slice(0, 10)
  let held = 0
  let faded = 0
  for (const c of claims) {
    if (!claimHolds(c, today) || c.correction) continue
    held += 1
    const e = explainClaimStrength(c, now, sources, settings)
    if (Math.abs(e.rawStrength - 0.5) > FADED_BAND && Math.abs(e.finalStrength - 0.5) <= FADED_BAND) faded += 1
  }
  return { claims: held, faded }
}

// ── The stage jobs ─────────────────────────────────────────────────────────────────────────────────────────────

function settle({ night }: StageContext): StageOutcome {
  const range = liveStreamRange(addDays(night, -(SETTLE_LOOKBACK_DAYS - 1)), night)
  const rowsRead = range.get(night)?.length ?? 0
  return { jobs: ["stream heartbeat"], rowsRead, counts: settleCounts(heartbeat(range), night) }
}

function consolidate({ now }: StageContext): StageOutcome {
  if (!useEpisodesStore.getState().enabled) return { jobs: [], skippedWhy: "Episodes are off." }
  const episodes = runEpisodesNow(now)
  return { jobs: ["episodes pass"], counts: { episodes: episodes.length } }
}

function prune({ now }: StageContext): StageOutcome {
  const m = useMathSettingsStore.getState()
  const settings: ClaimMathSettings = {
    halfLives: m.halfLives,
    evidenceHalfMass: m.evidenceHalfMass ?? undefined,
    observationTrust: m.observationTrust ?? undefined,
  }
  const sources = useTaskStore.getState().tasks as unknown as SourceLike[]
  return { jobs: ["claim fade (read only)"], counts: pruneCounts(liveClaims(), now, sources, settings) }
}

function replay({ night, now }: StageContext): StageOutcome {
  // M6: the weight step, then the backtest and the promote / retire calls.
  const w = runWeightStep()
  const r = runSensorReview(night, now)
  // P0: score yesterday's held step predictions against confirmed verdicts. Claims (S9 proper) are still Planned.
  const scored = usePredictStore.getState().score(followLedger(), now)
  const card = predictionScorecard()
  return {
    jobs: ["sensor weight step", "sensor backtest", "sensor review", "step predictions"],
    counts: {
      sensorsMoved: w.sensorsMoved,
      targetsMoved: w.targetsMoved,
      targetsHeld: w.fewTrials + w.pinned,
      backtested: r.backtested,
      toSwitchOn: r.promote,
      toSwitchOff: r.retire,
      predictionsScored: scored,
      predictionsWaiting: card.waiting,
      ...(card.brier !== null ? { predictionBrier: card.brier, overallRateBrier: card.brierBase ?? 0.25 } : {}),
    },
  }
}

/**
 * Clean: the integrity check always runs (G8, read only); its counts on this report are the night's snapshot.
 * The Gardener pass runs while the Gardener is on, and carries the fixes as tidy-ups.
 */
function clean({ night, now, by }: StageContext): StageOutcome {
  const { tasks, lists } = useTaskStore.getState()
  const history = allItemActivity()
  const titleById = new Map(tasks.map((t) => [t.id, itemTitleOrUntitled(t)]))
  const report = integrityCheck({ tasks, lists, history })
  const quality = graphQuality({
    tasks,
    title: (id) => titleById.get(id) ?? id,
    proposals: useGraphInboxStore.getState().proposals,
    muted: useLinksViewStore.getState().mutedSources,
  })
  const counts = integrityCounts(report, quality)
  const jobs = ["graph integrity check", "hunches"]
  // G9: thin patterns kept as weak claims. Never structure; a strong one reaches the Gardener's card as a link.
  const hunches = placeHunches(now)
  counts.hunches = hunches.seen
  counts.hunchesNew = hunches.placed
  if (useGardenerStore.getState().enabled) {
    // Run now does not cover a night, the same as the Gardener's own Run now key.
    const card = by === "run-now" ? runGardenerNow(now) : runGardenerForNight(night, by, now)
    if (!card) throw new Error("The Gardener pass did not finish.")
    jobs.unshift("gardener pass")
    counts.tidyUps = card.tidyUps.length
  }
  return { jobs, rowsRead: tasks.length, counts }
}

async function dream({ night, now, by }: StageContext): Promise<StageOutcome> {
  if (!useRunningSelfStore.getState().enabled) return { jobs: [], skippedWhy: "The Running self is off." }
  const out = await inOneWindow("brain2-running-self-night", () => compileNight(night, now, { record: by !== "run-now" }))
  if (!out) return { jobs: [], skippedWhy: "Another window is compiling the Running self." }
  return {
    jobs: ["running self: sheets", "running self: day story"],
    modelCalls: out.calls,
    counts: { sheets: out.sheets, sheetsChanged: out.changed.length, narrated: out.narrated ? 1 : 0 },
  }
}

/** Wake writes nothing; the runner composes the morning line from the other stages. */
function wake(): StageOutcome {
  return { jobs: ["morning card line"] }
}

export const STAGE_JOBS: Record<SleepStage, StageJob> = { settle, consolidate, prune, replay, clean, dream, wake }
