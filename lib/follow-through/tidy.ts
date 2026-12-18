/**
 * lib/follow-through/tidy.ts — Tidy up: old open steps, gathered by night, away from the chat
 *
 * A step still open after its window used to be proposed as dropped on whatever message came next: a dose line
 * got 19 LINK cards about a gift list. Now `sweepTidy` gathers those steps into one Tidy up plan per night
 * (`tidy-YYYY-MM-DD` in the report store, `ReportPlan.tidy`), and the BIM console's TIDY UP key shows them
 * in one place. The window is 2 days for maybe, 4 for will, 7 for must (`dropAfterDays`). Narration and
 * scraps never enter the ledger (`planWorthy`); stale noise is retired on sweep without a card.
 *
 * Accept confirms the verdict on the card (dropped, unless you change it). Reject keeps the step open and off
 * this board for `TIDY_KEEP_OPEN_DAYS`. A step that a later action fulfils leaves the board by itself.
 *
 * The sweep also re-splits a plan the old rules cut at every comma ("gifts for ada, carl, marilyn" was three
 * steps), but only into fewer steps and only while none of them is linked or decided. A second run changes nothing.
 * A one-step plan the new rules read as a state ("about to have hit limit") is removed.
 */
"use client"

import { useEffect } from "react"
import { useReportStore } from "@/lib/report-bimby/store"
import type { Effect, ReportPlan } from "@/lib/report-bimby/types"
import { fieldValue } from "@/lib/report-bimby/types"
import { DROP_AFTER_DAYS, staleSteps, type StaleStep } from "./link"
import { contentWords, planWorthy } from "./read"
import { newStep, splitSteps } from "./read"
import { verdictEffect } from "./run"
import { followLedger, useFollowStore } from "./store"
import type { Ledger } from "./types"

/** Reject on a Tidy up card keeps the step open, and off the board, this long. */
export const TIDY_KEEP_OPEN_DAYS = 7
/** How often the console sweeps while it is open. The first sweep runs a few seconds after it opens. */
export const TIDY_SWEEP_MS = 30 * 60_000

export const tidyPlanId = (night: string) => `tidy-${night}`

/** A plan the old rules over-split, re-read into fewer steps. Only while every step is still open and only proposed. */
export function resplitPlans(ledger: Ledger): { intentionId: string; steps: ReturnType<typeof newStep>[] }[] {
  const out: { intentionId: string; steps: ReturnType<typeof newStep>[] }[] = []
  const tied = new Set(ledger.feelings.map((f) => f.stepId).filter(Boolean))
  for (const i of ledger.intentions) {
    if (i.source !== "chat" && i.source !== "stream" && i.source !== "mined") continue
    // One step stays unless it is a state ("have hit limit"); a to-do's single step is never re-read.
    if (i.steps.length < 2 && !(i.steps.length === 1 && /^(?:have|has|had\s|[\s:;\-–—])/i.test(i.steps[0]!.what))) continue
    if (i.steps.some((s) => s.standing !== "proposed" || (s.verdict !== "open" && s.verdict !== "dropped") || s.actionId || tied.has(s.id))) continue
    const parts = splitSteps(i.said)
    // Same count is left alone, unless an old step kept a stray ": " from the old cut and the new read drops it.
    const cleaner = parts.length === i.steps.length && i.steps.some((st, n) => /^[\s:;\-–—]/.test(st.what) && parts[n]?.what !== st.what)
    if (parts.length > i.steps.length || (parts.length === i.steps.length && !cleaner)) continue
    out.push({ intentionId: i.id, steps: parts.map((p, n) => newStep(i.id, n, p.what, p.hedge)) })
  }
  return out
}

/** The night's batch, new or as kept. */
function nightPlan(night: string, now: Date): ReportPlan {
  const kept = useReportStore.getState().plans[tidyPlanId(night)]
  if (kept) return kept
  const label = new Date(`${night}T12:00:00`).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })
  return {
    id: tidyPlanId(night),
    text: `Tidy up · ${label}`,
    at: now.toISOString(),
    tidy: true,
    trace: [
      `Plans still open after their window (2 days for maybe, 4 for will, 7 for must), gathered the night of ${label}.`,
      "Accept says it was dropped, or pick what happened. Reject keeps it open and asks again in a week.",
    ],
    effects: [],
  }
}

const isTidyDrop = (e: Effect) => e.kind === "verdict" && e.status === "pending" && fieldValue(e, "verdict") === "dropped"

/** A stale step that was never a real plan: retire it without asking on the board. */
export function tidyNoise(step: { what: string }, said: string, intentionSteps: { what: string }[]): boolean {
  if (!planWorthy(said, intentionSteps)) return true
  if (contentWords(step.what).length < 2 && intentionSteps.length === 1) return true
  return false
}

/**
 * Gather every stale step into its night's Tidy up batch. Returns how many steps were added. Safe to run often:
 * a step already on the board is left alone. Also takes old "dropped" cards off chat messages (they live here now)
 * and takes a card off the board once its step was fulfilled or decided elsewhere.
 */
export function sweepTidy(now = new Date()): number {
  const follow = useFollowStore.getState()
  for (const r of resplitPlans(followLedger())) follow.setSteps(r.intentionId, r.steps)

  const ledger = followLedger()
  const reports = useReportStore.getState()
  const intentionOf = (stepId: string) => ledger.intentions.find((i) => i.steps.some((st) => st.id === stepId))
  // Drop stale noise already sitting on the board from before the filters.
  for (const plan of Object.values(reports.plans)) {
    if (!plan.tidy) continue
    const dropIds: string[] = []
    for (const e of plan.effects) {
      if (e.status !== "pending" || !e.ref) continue
      const step = ledger.intentions.flatMap((i) => i.steps).find((st) => st.id === e.ref)
      const intention = step ? intentionOf(step.id) : undefined
      if (step && intention && tidyNoise(step, intention.said, intention.steps)) {
        follow.setStep(step.id, { verdict: "dropped", standing: "confirmed" })
        dropIds.push(e.id)
      }
    }
    if (dropIds.length) reports.removeEffects(plan.id, dropIds)
  }

  const stale = staleSteps(followLedger(), now)
  const staleIds = new Set(stale.map((s) => s.step.id))
  const steps = new Map(followLedger().intentions.flatMap((i) => i.steps).map((s) => [s.id, s]))

  // Old builds put "dropped" on a chat message's card. Those cards move here; a card for a step a re-split removed goes.
  for (const plan of Object.values(reports.plans)) {
    if (plan.tidy) continue
    const moving = plan.effects.filter((e) => isTidyDrop(e) && e.ref && (staleIds.has(e.ref) || !steps.has(e.ref))).map((e) => e.id)
    if (moving.length) reports.removeEffects(plan.id, moving)
  }

  // A card whose step is gone, fulfilled, or kept open leaves the board.
  for (const plan of Object.values(useReportStore.getState().plans)) {
    if (!plan.tidy) continue
    const gone = plan.effects.filter((e) => e.status === "pending" && (!e.ref || !staleIds.has(e.ref) || steps.get(e.ref)?.standing !== "proposed")).map((e) => e.id)
    if (gone.length) useReportStore.getState().removeEffects(plan.id, gone)
  }

  const onBoard = new Set(Object.values(useReportStore.getState().plans).filter((p) => p.tidy).flatMap((p) => p.effects.map((e) => e.ref)))
  const byNight = new Map<string, StaleStep[]>()
  for (const s of stale) {
    if (onBoard.has(s.step.id)) continue
    byNight.set(s.night, [...(byNight.get(s.night) ?? []), s])
  }
  let added = 0
  for (const [night, list] of byNight) {
    const plan = nightPlan(night, now)
    const effects = [...plan.effects]
    for (const s of list) {
      const intention = intentionOf(s.step.id)
      const said = intention?.said ?? s.step.what
      if (tidyNoise(s.step, said, intention?.steps ?? [{ what: s.step.what }])) {
        follow.setStep(s.step.id, { verdict: "dropped", standing: "confirmed" })
        continue
      }
      if (s.step.verdict !== "dropped") follow.setStep(s.step.id, { verdict: "dropped" })
      const step = { ...s.step, verdict: "dropped" as const }
      const effect = verdictEffect(`${plan.id}-${s.step.id}`, step, { stepId: s.step.id, verdict: "dropped", why: `Planned ${s.ageDays} days ago and nothing since matches it.` })
      effects.push({ ...effect, evidence: [...effect.evidence, `Said ${new Date(s.plannedAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}.`] })
      added++
    }
    useReportStore.getState().put({ ...plan, effects })
  }
  return added
}

/** Changes waiting in Tidy up and in Approve (every other plan), for the keys' counts. */
export function waitingCounts(plans: Record<string, ReportPlan>): { tidy: number; approve: number } {
  let tidy = 0
  let approve = 0
  for (const plan of Object.values(plans)) {
    const n = plan.effects.filter((e) => e.status === "pending").length
    if (plan.tidy) tidy += n
    else approve += n
  }
  return { tidy, approve }
}

/** Sweep a few seconds after mount (the ledger loads from the vault first), then every `TIDY_SWEEP_MS`. */
export function useTidySweep(): void {
  useEffect(() => {
    const run = () => {
      try {
        sweepTidy()
      } catch (err) {
        console.warn("[tidy] sweep failed", err)
      }
    }
    const first = setTimeout(run, 4000)
    const every = setInterval(run, TIDY_SWEEP_MS)
    return () => {
      clearTimeout(first)
      clearInterval(every)
    }
  }, [])
}
