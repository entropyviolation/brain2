/**
 * lib/sleep/run.ts — Run the night as named stages and write one `SleepRun`
 *
 * M7 of `docs/MODELS_AND_SENSORS_PLAN.md`. `runSleep` calls the stage jobs in order (`stages.ts`), catches a failure
 * per stage so the rest still run, and records per stage the times, rows read, claims written, model calls and a cost
 * estimate. Triggers are the ones the night jobs already had: the Night ritual submit, the nightly loop after
 * `NIGHT_HOUR` when Night was skipped, and a person's Run now key. Nothing here runs while sleep is off.
 */
"use client"

import { formatLocalDateKey } from "@/lib/date-utils"
import { useReviewsStore } from "@/lib/reviews-store"
import { nightsSubmitted } from "@/lib/gardener/ritual"
import { worseCounts, worseLine } from "@/lib/graph-integrity/check"
import { STAGE_JOBS } from "./stages"
import { lastNightSlept, useSleepStore } from "./store"
import { SLEEP_STAGES, STAGE_LABEL, type SleepBy, type SleepRun, type SleepStage, type StageContext, type StageJob, type StageReport } from "./types"

/** The nightly loop runs on the first open at or after this local hour; the night before counts. */
export const SLEEP_NIGHT_HOUR = 3

const dayBefore = (day: string) => {
  const [y, m, d] = day.split("-").map(Number)
  return formatLocalDateKey(new Date(y!, m! - 1, d! - 1))
}

export interface SleepOptions {
  /** Stage jobs to use in place of the real ones (tests). */
  jobs?: Partial<Record<SleepStage, StageJob>>
  /** Per-stage switches; defaults to the stored ones. */
  stages?: Record<SleepStage, boolean>
  costPerModelCall?: number
  /** Record the run in the store. Default true. */
  record?: boolean
}

/** One stage: time it, catch its failure, and price its model calls. Never throws. */
export async function runStage(stage: SleepStage, ctx: StageContext, job: StageJob, on: boolean, costPerModelCall: number): Promise<StageReport> {
  const startedAt = new Date().toISOString()
  const blank = { stage, startedAt, jobs: [], rowsRead: 0, claimsWritten: 0, modelCalls: 0, costEstimate: 0, counts: {} }
  if (!on) return { ...blank, endedAt: startedAt, status: "skipped", skippedWhy: "Switched off." }
  try {
    const out = await job(ctx)
    const modelCalls = out.modelCalls ?? 0
    return {
      ...blank,
      endedAt: new Date().toISOString(),
      status: out.skippedWhy ? "skipped" : "ran",
      ...(out.skippedWhy ? { skippedWhy: out.skippedWhy } : {}),
      jobs: out.jobs,
      rowsRead: out.rowsRead ?? 0,
      claimsWritten: out.claimsWritten ?? 0,
      modelCalls,
      costEstimate: modelCalls * costPerModelCall,
      counts: out.counts ?? {},
    }
  } catch (e) {
    console.warn("[sleep]", stage, e)
    return { ...blank, endedAt: new Date().toISOString(), status: "failed", error: e instanceof Error ? e.message : String(e) }
  }
}

/** Run every stage in order for one night. Records the run unless told not to. Never throws. */
export async function runSleep(night: string, by: SleepBy, now = new Date(), opts: SleepOptions = {}): Promise<SleepRun> {
  const store = useSleepStore.getState()
  const stages = opts.stages ?? store.stages
  const cost = opts.costPerModelCall ?? store.costPerModelCall
  const startedAt = new Date().toISOString()
  const ctx: StageContext = { night, now, by }
  const reports: StageReport[] = []
  for (const stage of SLEEP_STAGES) {
    reports.push(await runStage(stage, ctx, opts.jobs?.[stage] ?? STAGE_JOBS[stage], stages[stage] !== false, cost))
  }
  const run: SleepRun = { night, by, startedAt, endedAt: new Date().toISOString(), stages: reports }
  if (opts.record !== false) useSleepStore.getState().addRun(run)
  return run
}

/** Totals over a run, for the scorecard and the line. */
export function runTotals(run: SleepRun): { modelCalls: number; costEstimate: number; rowsRead: number; claimsWritten: number } {
  return run.stages.reduce(
    (t, s) => ({ modelCalls: t.modelCalls + s.modelCalls, costEstimate: t.costEstimate + s.costEstimate, rowsRead: t.rowsRead + s.rowsRead, claimsWritten: t.claimsWritten + s.claimsWritten }),
    { modelCalls: 0, costEstimate: 0, rowsRead: 0, claimsWritten: 0 },
  )
}

const count = (run: SleepRun, stage: SleepStage, key: string) => run.stages.find((s) => s.stage === stage)?.counts[key] ?? 0
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** The morning card's one line: "Slept 5 stages: 3 tidy-ups, 2 faded, 4 self-sheets changed". */
export function sleepLine(run: SleepRun): string {
  const ran = run.stages.filter((s) => s.status === "ran" && s.stage !== "wake").length
  const failed = run.stages.filter((s) => s.status === "failed").length
  const parts = [
    [count(run, "clean", "tidyUps"), "tidy-up", "tidy-ups"],
    [count(run, "prune", "faded"), "claim faded", "claims faded"],
    [count(run, "dream", "sheetsChanged"), "self-sheet changed", "self-sheets changed"],
    [count(run, "consolidate", "episodes"), "episode", "episodes"],
    [count(run, "replay", "predictionsScored"), "prediction scored", "predictions scored"],
  ] as const
  const said = parts.filter(([n]) => n > 0).map(([n, one, many]) => plural(n, one, many))
  const head = `Slept ${plural(ran, "stage", "stages")}`
  const tail = failed ? `${plural(failed, "stage", "stages")} failed` : ""
  return [said.length ? `${head}: ${said.join(", ")}` : head, tail].filter(Boolean).join(". ")
}

/** One line per stage for the stage list. */
export function stageLine(s: StageReport): string {
  const what = s.status === "ran" ? Object.entries(s.counts).map(([k, n]) => `${n} ${k}`).join(", ") || "done" : s.status === "skipped" ? (s.skippedWhy ?? "skipped") : `failed: ${s.error ?? "unknown"}`
  const calls = s.modelCalls ? ` · ${plural(s.modelCalls, "model call", "model calls")}` : ""
  return `${STAGE_LABEL[s.stage]}: ${what}${calls}`
}

/** Past `SLEEP_NIGHT_HOUR`, sleep on, and last night not slept by any trigger yet. */
export function sleepDue(now: Date, runs: readonly SleepRun[] = useSleepStore.getState().runs): boolean {
  if (!useSleepStore.getState().enabled || now.getHours() < SLEEP_NIGHT_HOUR) return false
  const night = dayBefore(formatLocalDateKey(now))
  return !runs.some((r) => r.by !== "run-now" && r.night >= night)
}

let running = false

/** The nightly loop. Null when off, not due, or already running. Never throws. */
export async function runSleepNight(now = new Date()): Promise<SleepRun | null> {
  if (running || !sleepDue(now)) return null
  running = true
  try {
    return await runSleep(dayBefore(formatLocalDateKey(now)), "nightly-loop", now)
  } finally {
    running = false
  }
}

/** Sleep each night the Night ritual is submitted. Returns the unsubscribe. Nothing runs while sleep is off. */
export function watchSleepRitual(): () => void {
  return useReviewsStore.subscribe((state, prev) => {
    if (state.reviews === prev.reviews) return
    for (const night of nightsSubmitted(prev.reviews, state.reviews)) {
      setTimeout(() => {
        if (useSleepStore.getState().enabled) void runSleep(night, "night-ritual")
      }, 0)
    }
  })
}

/** The clean stage's counts on a run, when the stage ran. */
function cleanCounts(run: SleepRun): Record<string, number> | undefined {
  const s = run.stages.find((x) => x.stage === "clean")
  return s?.status === "ran" ? s.counts : undefined
}

/**
 * G8: the integrity counts that got worse than the night slept before `run` (a first night compares against zero).
 * Null when nothing got worse or the check did not run.
 */
export function integrityWorseLine(run: SleepRun, runs: readonly SleepRun[]): string | null {
  const now = cleanCounts(run)
  if (!now) return null
  const i = runs.indexOf(run)
  const earlier = (i >= 0 ? runs.slice(0, i) : runs.filter((r) => r.night < run.night)).filter((r) => r.by !== "run-now" && cleanCounts(r))
  const before = earlier.length ? cleanCounts(earlier[earlier.length - 1]!) : undefined
  return worseLine(worseCounts(now, before))
}

/** The morning line for the newest night slept, or null. A count the integrity check saw get worse follows it. */
export function morningSleepLine(runs: readonly SleepRun[] = useSleepStore.getState().runs): string | null {
  const run = lastNightSlept(runs)
  if (!run) return null
  return [sleepLine(run), integrityWorseLine(run, runs)].filter(Boolean).join(". ")
}
