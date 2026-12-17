/**
 * lib/gardener/store.ts — The Gardener's switches, its one morning card, and its run
 *
 * Off by default. When on, a pass runs once per night (`lib/gardener/ritual.ts`: on the Night ritual's submit, or
 * after `NIGHT_HOUR` when Night was skipped) and keeps one card, shown as a step of the next Morning ritual.
 * Each job can be set to apply by itself (`auto`, default off for every job): its tidy-ups are written that night
 * as their own Undo step and counted as `auto` on the scorecard. Everything else waits on the card for Accept all,
 * Accept one, or No. A No is a tombstone: the same tidy-up id is never proposed again.
 * G5: before it applies anything alone it runs the tripwire (`lib/graph-integrity/tripwire.ts`); while the Gardener
 * is on hold, its auto jobs wait on the card like the rest.
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { loadWhere } from "@/lib/ingest/bim-where"
import { useTaskStore } from "@/lib/task-store"
import { recordGardenerVerdicts, type GardenerVerdict } from "@/lib/bim-scorecard/gardener"
import { autoApplyAllowed, registerAutoApplier } from "@/lib/graph-integrity/settings"
import { GARDENER_WRITER } from "@/lib/graph-integrity/track-record"
import { checkTripwires } from "@/lib/graph-integrity/tripwire"
import { applyTidyUps } from "./apply"
import { runGardener, withoutTidyUps } from "./pass"
import { dayKey } from "./shared"
import { GARDENER_JOBS, type GardenerCard, type GardenerJob, type TidyUp } from "./types"

/** The pass for a day runs on the first open at or after this local hour (the night before counts as that day). */
export const NIGHT_HOUR = 3
const DISMISS_CAP = 3000

interface GardenerState {
  enabled: boolean
  /** Jobs that run. */
  jobs: Record<GardenerJob, boolean>
  /** Jobs that apply by themselves. All off until the person turns one on. */
  auto: Record<GardenerJob, boolean>
  card: GardenerCard | null
  /** Tidy-up ids said no to. */
  dismissed: string[]
  lastRunDay: string | null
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
      lastRunDay: null,
      setEnabled: (on) => set({ enabled: on }),
      setJob: (job, on) => set((s) => ({ jobs: { ...s.jobs, [job]: on } })),
      setAuto: (job, on) => set((s) => ({ auto: { ...s.auto, [job]: on } })),
    }),
    { name: persistKey("gardener"), storage: createCogsJSONStorage(), version: 1 },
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

/**
 * Run the pass now, whatever the hour. With `night` (a night pass, `lib/gardener/ritual.ts`) the card's `day` is
 * that night and the night counts as covered; without it (the lab's Run now key) the card is for today and the
 * nightly loop still runs. Writes only jobs set to auto; everything else lands on the card. Returns the card.
 */
export function runGardenerNow(now = new Date(), night?: string): GardenerCard {
  const g = useGardenerStore.getState()
  const vault = useTaskStore.getState()
  const jobs = GARDENER_JOBS.filter((j) => g.jobs[j])
  const card = {
    ...runGardener(
      { tasks: vault.tasks, lists: vault.lists, folders: vault.folders, whereVerdicts: loadWhere(), dismissed: g.dismissed, now },
      { jobs },
    ),
    day: night ?? dayKey(now),
  }
  let autoUps = card.tidyUps.filter((t) => g.auto[t.job])
  // G5: the tripwire looks first, counting tonight's writes against the cap. On hold, everything waits on the card.
  if (autoUps.length) checkTripwires(now, { [GARDENER_WRITER]: autoUps.length })
  if (!autoApplyAllowed(GARDENER_WRITER)) autoUps = []
  let kept = card
  if (autoUps.length) {
    const done = applyTidyUps(autoUps, "Gardener: applied by itself", now)
    recordGardenerVerdicts(verdictRows(autoUps.filter((t) => done.applied.includes(t.id)), "auto", now))
    kept = withoutTidyUps(card, new Set(autoUps.map((t) => t.id)))
  }
  useGardenerStore.setState((s) => ({ card: kept, lastRunDay: night && (!s.lastRunDay || night > s.lastRunDay) ? night : s.lastRunDay }))
  return kept
}

/** The card the next Morning ritual shows, or null: Gardener off, no pass yet, or nothing to tidy. */
export function morningTidyCard(): GardenerCard | null {
  const g = useGardenerStore.getState()
  return g.enabled && g.card?.tidyUps.length ? g.card : null
}

/** Accept these tidy-ups (all of the card, or one): one Undo step, scorecard rows, off the card. */
export function acceptTidyUps(ids: readonly string[], now = new Date()) {
  const g = useGardenerStore.getState()
  if (!g.card) return { applied: [], skipped: [] }
  const want = new Set(ids)
  const ups = g.card.tidyUps.filter((t) => want.has(t.id))
  const label = ups.length === 1 ? `Gardener: ${ups[0]!.line}` : `Gardener: ${ups.length} tidy-ups`
  const done = applyTidyUps(ups, label, now)
  recordGardenerVerdicts(verdictRows(ups.filter((t) => done.applied.includes(t.id)), "accept", now))
  useGardenerStore.setState((s) => ({ card: s.card ? withoutTidyUps(s.card, want) : s.card }))
  return done
}

/** Say no: off the card, never proposed again, counted on the scorecard. */
export function dismissTidyUps(ids: readonly string[], now = new Date()): void {
  const g = useGardenerStore.getState()
  const want = new Set(ids)
  const ups = g.card?.tidyUps.filter((t) => want.has(t.id)) ?? []
  recordGardenerVerdicts(verdictRows(ups, "dismiss", now))
  useGardenerStore.setState((s) => ({
    card: s.card ? withoutTidyUps(s.card, want) : s.card,
    dismissed: [...s.dismissed, ...ids.filter((id) => !s.dismissed.includes(id))].slice(-DISMISS_CAP),
  }))
}
