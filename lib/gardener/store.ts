/**
 * lib/gardener/store.ts — The Gardener's switches, its one morning card, and its run
 *
 * Off by default. When on, a pass runs once per night (`lib/gardener/ritual.ts`: on the Night ritual's submit, or
 * after `NIGHT_HOUR` when Night was skipped) and keeps one card, shown as a step of the next Morning ritual.
 * Each job can be set to apply by itself (`auto`, default off for every job): its tidy-ups are written that night
 * as their own Undo step and counted as `auto` on the scorecard. Everything else waits on the card for Accept all,
 * Accept one, or No. A No is a tombstone, and so is an Accept that was written: that tidy-up id is never proposed again.
 * One that could not be written stays on the card.
 * G5: before it applies anything alone it runs the tripwire (`lib/graph-integrity/tripwire.ts`); while the Gardener
 * is on hold, its auto jobs wait on the card like the rest.
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { loadWhere } from "@/lib/ingest/bim-where"
import { useEventStore } from "@/lib/event-store"
import { judgePairs, pairsToJudge } from "./judge"
import type { PairVerdict } from "./same"
import { useTaskStore } from "@/lib/task-store"
import { recordGardenerVerdicts, type GardenerVerdict } from "@/lib/bim-scorecard/gardener"
import { autoApplyAllowed, hunchOptionsNow, registerAutoApplier } from "@/lib/graph-integrity/settings"
import { GARDENER_WRITER } from "@/lib/graph-integrity/track-record"
import { checkTripwires } from "@/lib/graph-integrity/tripwire"
import { applyTidyUps } from "./apply"
import { itemsOf, runGardener, withoutTidyUps, withTidyUps } from "./pass"
import { dayKey, isRealItem } from "./shared"
import { recordOutcome } from "@/lib/modas/learning/outcome"
import { GARDENER_JOBS, type GardenerCard, type GardenerJob, type TidyUp } from "./types"

/** Item ids a tidy-up touches. Sensor outcomes count only when a trace (or a claim) names them. */
function tidyAddresses(t: TidyUp): string[] {
  switch (t.kind) {
    case "merge-items":
    case "merge-lists":
      return [t.survivorId, ...t.discardedIds]
    case "to-project":
      return [t.projectId, ...t.itemIds]
    case "set-date":
    case "make-event":
    case "to-event":
    case "event-note":
    case "file":
    case "retire-project":
      return [t.itemId]
    case "link":
    case "unlink":
      return [t.sourceId, t.targetId]
    case "link-group":
      return [t.hubId, ...t.memberIds]
    case "retire-list":
      return [t.listId]
  }
}

/** The pass for a day runs on the first open at or after this local hour (the night before counts as that day). */
export const NIGHT_HOUR = 3
const DISMISS_CAP = 3000
const VERDICT_CAP = 2000

interface GardenerState {
  enabled: boolean
  /** Jobs that run. */
  jobs: Record<GardenerJob, boolean>
  /** Jobs that apply by themselves. All off until the person turns one on. */
  auto: Record<GardenerJob, boolean>
  card: GardenerCard | null
  /** Tidy-up ids said no to. */
  dismissed: string[]
  /** Tidy-up ids already carried out. A later pass does not ask again, in the lab or the morning. */
  accepted: string[]
  lastRunDay: string | null
  /** What the Same-thing BIMBY said about pairs of to-dos (`judge.ts`), so no pair is asked twice. */
  verdicts: Record<string, PairVerdict>
  setEnabled: (on: boolean) => void
  setJob: (job: GardenerJob, on: boolean) => void
  setAuto: (job: GardenerJob, on: boolean) => void
}

const all = (on: boolean) => Object.fromEntries(GARDENER_JOBS.map((j) => [j, on])) as Record<GardenerJob, boolean>

export const useGardenerStore = create<GardenerState>()(
  persist(
    (set) => ({
      enabled: false,
      jobs: all(true),
      auto: all(false),
      card: null,
      dismissed: [],
      accepted: [],
      lastRunDay: null,
      verdicts: {},
      setEnabled: (on) => set({ enabled: on }),
      setJob: (job, on) => set((s) => ({ jobs: { ...s.jobs, [job]: on } })),
      setAuto: (job, on) => set((s) => ({ auto: { ...s.auto, [job]: on } })),
    }),
    { name: persistKey("gardener"), storage: createCogsJSONStorage(), version: 1,
      // A job added since the switches were saved starts on, and never applies by itself.
      merge: (kept, now) => {
        const k = (kept ?? {}) as Partial<GardenerState>
        return { ...now, ...k, jobs: { ...now.jobs, ...k.jobs }, auto: { ...now.auto, ...k.auto } }
      },
    },
  ),
)

// G5: the Gardener applies by itself while any job is set to auto.
registerAutoApplier(GARDENER_WRITER, () => Object.values(useGardenerStore.getState().auto).some(Boolean))

function verdictRows(tidyUps: readonly TidyUp[], verdict: GardenerVerdict, now: Date) {
  return tidyUps.map((t) => ({ at: now.toISOString(), job: t.job, tidyUpId: t.id, verdict }))
}

/** The day before `key` ("2026-12-13" → "2026-12-12"). */
export function dayBefore(key: string): string {
  const [y, m, d] = key.split("-").map(Number)
  return dayKey(new Date(y!, m! - 1, d! - 1))
}

/**
 * True when the nightly loop should run the pass for last night: it is past `NIGHT_HOUR` and no pass covers last
 * night yet (neither a Night submit nor an earlier loop). `lastRunDay` is the night key of the last pass.
 */
export function nightDue(lastRunDay: string | null, now: Date): boolean {
  return now.getHours() >= NIGHT_HOUR && (!lastRunDay || lastRunDay < dayBefore(dayKey(now)))
}

/** One pure pass over the live stores. Writes nothing. */
function passNow(g: GardenerState, now: Date): GardenerCard {
  const vault = useTaskStore.getState()
  return runGardener(
    { tasks: vault.tasks, lists: vault.lists, folders: vault.folders, events: useEventStore.getState().events, verdicts: g.verdicts ?? {}, whereVerdicts: loadWhere(), dismissed: decidedIds(g), now },
    { jobs: GARDENER_JOBS.filter((j) => g.jobs[j]), hunches: hunchOptionsNow() },
  )
}

/**
 * Run the pass now, whatever the hour. With `night` (a night pass, `lib/gardener/ritual.ts`) the card's `day` is
 * that night and the night counts as covered; without it (the lab's Run now key) the card is for today and the
 * nightly loop still runs. Writes only jobs set to auto; everything else lands on the card. Returns the card.
 */
export function runGardenerNow(now = new Date(), night?: string): GardenerCard {
  const g = useGardenerStore.getState()
  const jobs = GARDENER_JOBS.filter((j) => g.jobs[j])
  const card = { ...passNow(g, now), day: night ?? dayKey(now) }
  let autoUps = card.tidyUps.filter((t) => g.auto[t.job])
  // G5: the tripwire looks first, counting tonight's writes against the cap. On hold, everything waits on the card.
  if (autoUps.length) checkTripwires(now, { [GARDENER_WRITER]: autoUps.length })
  if (!autoApplyAllowed(GARDENER_WRITER)) autoUps = []
  let kept = card
  let carried: string[] = []
  if (autoUps.length) {
    const done = applyTidyUps(autoUps, "Gardener: applied by itself", now)
    carried = done.applied
    const applied = autoUps.filter((t) => done.applied.includes(t.id))
    recordGardenerVerdicts(verdictRows(applied, "auto", now))
    for (const t of applied) recordOutcome({ addresses: tidyAddresses(t), decision: "accepted" })
    kept = withoutTidyUps(card, new Set(done.applied))
  }
  useGardenerStore.setState((s) => ({
    card: kept,
    lastRunDay: night && (!s.lastRunDay || night > s.lastRunDay) ? night : s.lastRunDay,
    ...(carried.length ? { accepted: [...(s.accepted ?? []), ...carried.filter((id) => !(s.accepted ?? []).includes(id))].slice(-DISMISS_CAP) } : {}),
  }))
  if (jobs.includes("merge")) void judgeAndRefresh(card.day)
  return kept
}

let judging: Promise<number> | null = null
/** True while the model reads pairs, for the board's "still looking" line. */
export const useGardenerJudging = create<{ on: boolean }>(() => ({ on: false }))

/**
 * After a pass, the Same-thing BIMBY reads the pairs code could not settle, and the merges and links it adds join the
 * card that is already there. Nothing already on the card is taken off or written. Never throws; one run at a time.
 */
export function judgeAndRefresh(day: string): Promise<number> {
  judging ??= (async () => {
    try {
      const pairs = pairsToJudge(useTaskStore.getState().tasks.filter(isRealItem), useGardenerStore.getState().verdicts)
      if (!pairs.length) return 0
      useGardenerJudging.setState({ on: true })
      const found = await judgePairs(pairs)
      if (!Object.keys(found).length) return 0
      useGardenerStore.setState((s) => ({ verdicts: Object.fromEntries([...Object.entries(s.verdicts), ...Object.entries(found)].slice(-VERDICT_CAP)) }))
      const g = useGardenerStore.getState()
      if (g.card?.day !== day) return 0
      const fresh = passNow(g, new Date())
      const have = new Set(g.card.tidyUps.map((t) => t.id))
      const busy = new Set(g.card.tidyUps.flatMap(itemsOf))
      const extra = fresh.tidyUps.filter((t) => (t.job === "merge" || t.job === "link") && !have.has(t.id) && !itemsOf(t).some((id) => busy.has(id)))
      if (extra.length) useGardenerStore.setState({ card: withTidyUps(g.card, extra) })
      return extra.length
    } catch (err) {
      console.warn("[gardener] judge pass", err)
      return 0
    } finally {
      judging = null
      useGardenerJudging.setState({ on: false })
    }
  })()
  return judging
}

/** The card the next Morning ritual shows, or null: Gardener off, no pass yet, or nothing to tidy. */
export function morningTidyCard(): GardenerCard | null {
  const g = useGardenerStore.getState()
  return g.enabled && g.card?.tidyUps.length ? g.card : null
}

/** No and Accept both keep a tidy-up from coming back on the next pass. */
function decidedIds(g: { dismissed?: readonly string[]; accepted?: readonly string[] }): string[] {
  return [...(g.dismissed ?? []), ...(g.accepted ?? [])]
}

/**
 * Accepting one unlink also takes the other card rows for that same missing item,
 * so one yes clears every copy of that dangling edge.
 */
function expandAccept(tidyUps: readonly TidyUp[], ids: readonly string[]): TidyUp[] {
  const want = new Set(ids)
  const targets = new Set(
    tidyUps.flatMap((t) => (want.has(t.id) && t.kind === "unlink" ? [`${t.sourceId}\0${t.targetId}`] : [])),
  )
  return tidyUps.filter((t) => want.has(t.id) || (t.kind === "unlink" && targets.has(`${t.sourceId}\0${t.targetId}`)))
}

/** Accept these tidy-ups (all of the card, or one): one Undo step, scorecard rows, off the card. A skipped one stays. */
export function acceptTidyUps(ids: readonly string[], now = new Date()) {
  const g = useGardenerStore.getState()
  if (!g.card) return { applied: [], skipped: [] }
  const ups = expandAccept(g.card.tidyUps, ids)
  const label = ups.length === 1 ? `Gardener: ${ups[0]!.line}` : `Gardener: ${ups.length} tidy-ups`
  const done = applyTidyUps(ups, label, now)
  const applied = new Set(done.applied)
  const accepted = ups.filter((t) => applied.has(t.id))
  recordGardenerVerdicts(verdictRows(accepted, "accept", now))
  for (const t of accepted) recordOutcome({ addresses: tidyAddresses(t), decision: "accepted" })
  useGardenerStore.setState((s) => ({
    card: s.card ? withoutTidyUps(s.card, applied) : s.card,
    accepted: [...(s.accepted ?? []), ...done.applied.filter((id) => !(s.accepted ?? []).includes(id))].slice(-DISMISS_CAP),
  }))
  return done
}

/** Say no: off the card, never proposed again, counted on the scorecard. */
export function dismissTidyUps(ids: readonly string[], now = new Date()): void {
  const g = useGardenerStore.getState()
  const want = new Set(ids)
  const ups = g.card?.tidyUps.filter((t) => want.has(t.id)) ?? []
  recordGardenerVerdicts(verdictRows(ups, "dismiss", now))
  for (const t of ups) recordOutcome({ addresses: tidyAddresses(t), decision: "rejected" })
  useGardenerStore.setState((s) => ({
    card: s.card ? withoutTidyUps(s.card, want) : s.card,
    dismissed: [...s.dismissed, ...ids.filter((id) => !s.dismissed.includes(id))].slice(-DISMISS_CAP),
  }))
}
