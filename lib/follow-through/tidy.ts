/**
 * lib/follow-through/tidy.ts — Tidy up: old open steps, gathered by night, away from the chat
 *
 * A step still open after its window used to be proposed as dropped on whatever message came next: a dose line
 * got 19 LINK cards about a gift list. Now `sweepTidy` gathers those steps into one Tidy up plan per night
 * (`tidy-YYYY-MM-DD` in the report store, `ReportPlan.tidy`), and the BIM console's TIDY UP key shows them
 * in one place. The window is 1 day for "today" or "asap", 2 for maybe, 4 for will, 7 for must.
 *
 * Before a card (2026-12-19, `tidy-read.ts`): a step that was never a plan (a question, a report, someone else's
 * plan, a thought) is let go as a rejected reading, not a dropped plan. A standing want ("every week") is never
 * proposed as dropped. A day plan nobody answered for 3 days lapses. A later line that says it happened, or a
 * record named for it, turns the card into "done". The same thing said again shares one card (`Effect.also`).
 *
 * Few drops (2026-12-21): a step you already keep as an open to-do is let go as `tracked`, since the to-do carries
 * it, and at most `MAX_DROPS` "did you drop this?" cards wait at once, newest plans first. The board leads with the
 * Gardener's tidy-ups (`components/Bim/gardener-cards.tsx`).
 *
 * Accept confirms the verdict on the card. Reject keeps the step open and off this board for
 * `TIDY_KEEP_OPEN_DAYS`. A step that a later action fulfils leaves the board by itself.
 *
 * The sweep also re-splits a plan the old rules cut at every comma ("gifts for ada, carl, marilyn" was three
 * steps), but only into fewer steps and only while none of them is linked or decided. A second run changes nothing.
 */
"use client"

import { useEffect } from "react"
import { useReportStore } from "@/lib/report-bimby/store"
import type { Effect, ReportPlan } from "@/lib/report-bimby/types"
import { fieldValue } from "@/lib/report-bimby/types"
import { useTaskStore } from "@/lib/task-store"
import { itemTitle } from "@/lib/item-utils"
import { comparePair, isPlainTodo } from "@/lib/gardener/same"
import { staleSteps, type StaleStep } from "./link"
import { contentWords, newStep, planWorthy, splitSteps } from "./read"
import { verdictEffect } from "./run"
import { followLedger, useFollowStore } from "./store"
import { dayBound, doneLater, LAPSE_AFTER_DAYS, madeExists, sameThread, standingRule, stepNoise } from "./tidy-read"
import type { Intention, Ledger, Step } from "./types"

/** Reject on a Tidy up card keeps the step open, and off the board, this long. */
export const TIDY_KEEP_OPEN_DAYS = 7
/** How often the console sweeps while it is open. The first sweep runs a few seconds after it opens. */
export const TIDY_SWEEP_MS = 30 * 60_000

/** "Did you drop this?" cards waiting at once. The rest wait their turn. */
export const MAX_DROPS = 3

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
    // Also when the new read cuts a "what I need to do …:" lead-in off a step (the new step is the old one's tail).
    const cleaner = parts.length === i.steps.length && i.steps.some((st, n) => parts[n]?.what !== st.what && (/^[\s:;\-–—]/.test(st.what) || (parts[n]!.what.length < st.what.length && st.what.endsWith(parts[n]!.what))))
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
      `Plans still open after their window (1 day for today or asap, 2 for maybe, 4 for will, 7 for must), gathered the night of ${label}.`,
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
  return stepNoise(step.what) !== null
}

/** Why Tidy up lets a stale step go without a card, or null to ask about it. */
export function retireReason(step: Step, intention: Intention | undefined, now: Date): NonNullable<Step["retired"]> | null {
  if (tidyNoise(step, intention?.said ?? step.what, intention?.steps ?? [step])) return "noise"
  if (standingRule(step.what)) return "standing"
  const ageDays = intention ? (now.getTime() - new Date(intention.at).getTime()) / 86_400_000 : 0
  if (dayBound(step.what, intention?.said, intention?.steps.length) && ageDays >= LAPSE_AFTER_DAYS) return "lapsed"
  return null
}

const RETIRE_PATCH: Record<NonNullable<Step["retired"]>, Partial<Step>> = {
  // Never a plan: the reading was wrong, so it is rejected, not a dropped plan in your findings.
  noise: { retired: "noise", standing: "rejected", verdict: "open" },
  standing: { retired: "standing", verdict: "open" },
  lapsed: { retired: "lapsed" },
  tracked: { retired: "tracked", verdict: "open" },
}

const when = (iso: string) => new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
const dayWhen = (iso: string) => new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" })

/** Names of the records you keep (to-dos, operations, lists), for `madeExists`. */
function recordTitles(): string[] {
  const { tasks, lists } = useTaskStore.getState()
  return [...tasks.map((t) => itemTitle(t)), ...lists.map((l) => l.name)].filter(Boolean)
}

/** Titles of the to-dos still open. A stale step that is one of these is not dropped: it is on your list. */
function openTodoTitles(): string[] {
  return useTaskStore.getState().tasks.filter(isPlainTodo).map((t) => itemTitle(t)).filter(Boolean)
}

/** The open to-do that already holds this step, by its title, or null. */
export function trackedBy(what: string, todos: readonly string[]): string | null {
  const said = what.toLowerCase().trim()
  return todos.find((t) => t.toLowerCase().trim() === said || comparePair(t, what).reading === "same" || sameThread(t, what)) ?? null
}

interface Wanted {
  id: string
  night: string
  effect: Effect
}

/**
 * The cards the board should hold now, one per thread. A step a later line or a record settles is proposed done;
 * every other step is proposed dropped, and the same thing said again shares one card with the newest saying.
 */
function wantedCards(stale: StaleStep[], ledger: Ledger, titles: readonly string[]): Wanted[] {
  const intentionOf = (stepId: string) => ledger.intentions.find((i) => i.steps.some((st) => st.id === stepId))
  const out: Wanted[] = []
  const drops: StaleStep[] = []
  for (const s of stale) {
    const intention = intentionOf(s.step.id)
    const said = intention?.said ?? s.step.what
    const saidLine = said.trim() !== s.step.what.trim() ? [`“${said.length > 220 ? `${said.slice(0, 220)}…` : said}”`] : []
    const made = madeExists(s.step.what, titles)
    const later = made ? null : doneLater(s.step, s.plannedAt, ledger)
    if (made || later) {
      const id = `${tidyPlanId(s.night)}-${s.step.id}-done`
      const why = made ? `You keep a record named “${made}”, so it looks done.` : `On ${dayWhen(later!.at)} you said it happened.`
      const effect = verdictEffect(id, s.step, { stepId: s.step.id, verdict: "done", why })
      out.push({
        id,
        night: s.night,
        effect: { ...effect, reasoning: [why, "Accept marks it done. Keep open asks again in a week."], evidence: [...(later ? [`“${later.quote}”`] : []), `Said ${when(s.plannedAt)}.`, ...saidLine] },
      })
      continue
    }
    drops.push(s)
  }
  // Newest first: each thread's card sits on its newest saying.
  drops.sort((a, b) => b.plannedAt.localeCompare(a.plannedAt))
  const taken = new Set<string>()
  for (const s of drops) {
    if (taken.has(s.step.id)) continue
    const thread = drops.filter((o) => o !== s && !taken.has(o.step.id) && sameThread(o.step.what, s.step.what))
    for (const o of [s, ...thread]) taken.add(o.step.id)
    const intention = intentionOf(s.step.id)
    const said = intention?.said ?? s.step.what
    const id = `${tidyPlanId(s.night)}-${s.step.id}`
    const step = { ...s.step, verdict: "dropped" as const }
    const why = thread.length
      ? `Said ${thread.length + 1} times since ${dayWhen(thread[thread.length - 1]!.plannedAt)}, and nothing since matches it.`
      : `Planned ${s.ageDays} days ago and nothing since matches it.`
    const effect = verdictEffect(id, step, { stepId: s.step.id, verdict: "dropped", why })
    out.push({
      id,
      night: s.night,
      effect: {
        ...effect,
        reasoning: [why, thread.length ? "One card for every time you said it: Accept or Keep open decides them all." : "Accept counts it as dropped in your findings. Keep open asks again in a week."],
        evidence: [
          `Said ${when(s.plannedAt)}.`,
          ...(said.trim() !== s.step.what.trim() ? [`“${said.length > 220 ? `${said.slice(0, 220)}…` : said}”`] : []),
          ...thread.map((o) => `Also said ${dayWhen(o.plannedAt)}: “${o.step.what}”`),
        ],
        ...(thread.length ? { also: thread.map((o) => o.step.id) } : {}),
      },
    })
  }
  return out
}

/**
 * Bring the Tidy up board in line with the ledger. Returns how many cards were added. Safe to run often: a card
 * already on the board stays (with its comments), and a second run changes nothing.
 *
 * In order: re-split over-split plans; let go of steps that were never plans, standing wants and lapsed day plans;
 * take old "dropped" cards off chat messages; then hold one card per thread, proposing done where a later line or
 * a record you keep says so, and dropped otherwise.
 */
export function sweepTidy(now = new Date(), opts: { titles?: readonly string[]; todos?: readonly string[] } = {}): number {
  const follow = useFollowStore.getState()
  for (const r of resplitPlans(followLedger())) follow.setSteps(r.intentionId, r.steps)

  const todos = opts.todos ?? openTodoTitles()
  // Let go without a card. An older build confirmed noise as dropped; that was never a plan, so it is undone.
  for (const i of followLedger().intentions) {
    for (const step of i.steps) {
      if (step.retired) continue
      const autoConfirmedNoise = step.standing === "confirmed" && step.verdict === "dropped" && tidyNoise(step, i.said, i.steps)
      if (step.standing !== "proposed" && !autoConfirmedNoise) continue
      if (step.verdict !== "open" && step.verdict !== "dropped") continue
      const ageDays = (now.getTime() - new Date(i.at).getTime()) / 86_400_000
      if (ageDays < 1) continue
      const reason = retireReason(step, i, now) ?? (trackedBy(step.what, todos) ? "tracked" : null)
      if (reason) follow.setStep(step.id, RETIRE_PATCH[reason])
    }
  }

  const ledger = followLedger()
  const stale = staleSteps(ledger, now)
  const staleIds = new Set(stale.map((s) => s.step.id))
  const steps = new Map(ledger.intentions.flatMap((i) => i.steps).map((s) => [s.id, s]))
  const reports = useReportStore.getState()

  // Old builds put "dropped" on a chat message's card. Those cards move here; a card for a step a re-split removed goes.
  for (const plan of Object.values(reports.plans)) {
    if (plan.tidy) continue
    const moving = plan.effects.filter((e) => isTidyDrop(e) && e.ref && (staleIds.has(e.ref) || !steps.has(e.ref))).map((e) => e.id)
    if (moving.length) reports.removeEffects(plan.id, moving)
  }

  const all = wantedCards(stale, ledger, opts.titles ?? recordTitles())
  // Drop cards are rationed. One already waiting keeps its place, so the board does not shuffle under you.
  const waiting = new Set(Object.values(useReportStore.getState().plans).filter((p) => p.tidy).flatMap((p) => p.effects.filter((e) => e.status === "pending").map((e) => e.id)))
  const isDrop = (w: Wanted) => fieldValue(w.effect, "verdict") === "dropped"
  const drops = all.filter(isDrop)
  const keep = new Set([...drops.filter((w) => waiting.has(w.id)), ...drops.filter((w) => !waiting.has(w.id))].slice(0, MAX_DROPS))
  const wanted = all.filter((w) => !isDrop(w) || keep.has(w))
  const wantedIds = new Set(wanted.map((w) => w.id))

  // A waiting card that is no longer wanted leaves: its step was let go, decided, folded into a newer saying, or settled.
  for (const plan of Object.values(useReportStore.getState().plans)) {
    if (!plan.tidy) continue
    const gone = plan.effects.filter((e) => e.status === "pending" && !wantedIds.has(e.id)).map((e) => e.id)
    if (gone.length) useReportStore.getState().removeEffects(plan.id, gone)
  }

  const onBoard = new Map<string, { planId: string; effect: Effect }>()
  for (const plan of Object.values(useReportStore.getState().plans)) if (plan.tidy) for (const e of plan.effects) onBoard.set(e.id, { planId: plan.id, effect: e })

  let added = 0
  const byNight = new Map<string, Wanted[]>()
  for (const w of wanted) {
    const held = onBoard.get(w.id)
    if (held) {
      // Same card; a thread may have grown. Keep the comments and any edit.
      const growing = held.effect.status === "pending" && (held.effect.also ?? []).join() !== (w.effect.also ?? []).join()
      if (growing) {
        const plan = useReportStore.getState().plans[held.planId]!
        useReportStore.getState().put({ ...plan, effects: plan.effects.map((e) => (e.id === w.id ? { ...w.effect, fields: e.fields, ...(e.comments ? { comments: e.comments } : {}) } : e)) })
      }
      continue
    }
    byNight.set(w.night, [...(byNight.get(w.night) ?? []), w])
  }
  for (const [night, list] of byNight) {
    const plan = nightPlan(night, now)
    for (const w of list) {
      const step = steps.get(w.effect.ref ?? "")
      if (step && fieldValue(w.effect, "verdict") === "dropped" && step.verdict !== "dropped") follow.setStep(step.id, { verdict: "dropped" })
    }
    useReportStore.getState().put({ ...plan, effects: [...plan.effects, ...list.map((w) => w.effect)] })
    added += list.length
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
