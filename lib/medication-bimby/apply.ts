/**
 * lib/medication-bimby/apply.ts — The Medication BIMBY's writes, its sync and its backfill
 *
 * `linkMedications` runs the pure planner (`link.ts`) over the live stores and writes what it says: new Medication
 * items, `medicationId` on dose logs (one store write for all of them), and `mentioned-by` links on each
 * medication. Every item write names the Medication BIMBY (G1), so the graph marks it machine-made until confirmed.
 *
 * `startMedicationSync` runs it once over everything when the stores are ready (the backfill), then on each change:
 * only the entries and items that changed are read. `medContextFromStores` is what the chat lane answers from.
 */
"use client"

import { isRestoring } from "@/lib/action-history"
import { withItemWriteSource } from "@/lib/item-write-source"
import { useReviewerStore } from "@/lib/reviewer-bimby/store"
import { stripSecretsDeep, withoutSecrets } from "@/lib/secrets"
import { secretsShown } from "@/lib/secrets-store"
import { startHydratedStoreSync, type HydratedStoreSyncSlot } from "@/lib/start-hydrated-store-sync"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import type { TimeEntry } from "@/lib/time-entries"
import type { Task } from "@/lib/types"
import type { MedContext } from "./ask"
import { buildMedContext } from "./context"
import { planMedicationLinks, withMentionLinks } from "./link"
import { MEDICATION_TYPE_ID } from "./type"

/** G1: every write this BIMBY makes names it. */
const SOURCE = { surface: "bim", name: "Medication BIMBY" } as const

export interface MedLinkResult {
  created: string[]
  stamped: number
  linked: number
}

/** Plan and write. `scan` / `entries` narrow what is read; left off, everything is (the backfill). */
export function linkMedications(opts: { scan?: readonly Task[]; entries?: readonly TimeEntry[]; now?: Date } = {}): MedLinkResult {
  const now = opts.now ?? new Date()
  const tasks = useTaskStore.getState().tasks
  const entries = opts.entries ?? useTimeTrackingStore.getState().entries
  const plan = planMedicationLinks({ tasks, entries, now, ...(opts.scan ? { scan: opts.scan } : {}) })
  const out: MedLinkResult = { created: plan.create.map((t) => t.title ?? t.description), stamped: plan.stamp.length, linked: 0 }
  if (!plan.create.length && !plan.stamp.length && !plan.link.size) return out
  writing++
  try {
    write(plan, now, out)
  } finally {
    writing--
  }
  // A new medication may already be named by older items and logs the narrow run did not read.
  if (plan.create.length && (opts.scan || opts.entries)) {
    const more = linkMedications({ now })
    out.stamped += more.stamped
    out.linked += more.linked
  }
  return out
}

/** Our own writes, so the sync does not read them back as news. */
let writing = 0

function write(plan: ReturnType<typeof planMedicationLinks>, now: Date, out: MedLinkResult): void {
  withItemWriteSource(SOURCE, () => {
    const store = useTaskStore.getState()
    for (const item of plan.create) store.addTask(item, SOURCE)
    for (const [medId, ids] of plan.link) {
      const med = useTaskStore.getState().tasks.find((t) => t.id === medId)
      if (!med) continue
      const next = withMentionLinks(med, ids, now)
      if (next === med) continue
      out.linked += (next.links?.length ?? 0) - (med.links?.length ?? 0)
      useTaskStore.getState().updateTask(next)
    }
  })
  if (plan.stamp.length) {
    const want = new Map(plan.stamp.map((s) => [s.entryId, s.medId]))
    useTimeTrackingStore.setState((state) => ({
      entries: state.entries.map((e) => (want.has(e.id) && e.medicationId !== want.get(e.id) ? { ...e, medicationId: want.get(e.id)! } : e)),
    }))
  }
}

/** The backfill: every dose log and every item, once. Idempotent. */
export const backfillMedications = (now = new Date()): MedLinkResult => linkMedications({ now })

/** What the chat lane answers from. Secret items, entries and spans stay out unless shown in chat. */
export function medContextFromStores(includeSecrets: boolean = secretsShown("chat")): MedContext {
  const reviewer = useReviewerStore.getState()
  const ctx = buildMedContext({
    tasks: withoutSecrets(useTaskStore.getState().tasks, includeSecrets),
    entries: withoutSecrets(useTimeTrackingStore.getState().entries, includeSecrets),
    hunches: reviewer.hunches,
    questions: reviewer.questions,
  })
  return includeSecrets ? ctx : stripSecretsDeep(ctx)
}

const slot: HydratedStoreSyncSlot = { stopper: null }

export function startMedicationSync(): () => void {
  return startHydratedStoreSync({
    slot,
    persists: [useTaskStore.persist, useTimeTrackingStore.persist],
    onReady: () => {
      let timer: ReturnType<typeof setTimeout> | null = null
      let scan = new Map<string, Task>()
      let fresh = new Map<string, TimeEntry>()
      const flush = () => {
        timer = null
        const s = [...scan.values()]
        const e = [...fresh.values()]
        scan = new Map()
        fresh = new Map()
        if (!s.length && !e.length) return
        try {
          // A Medication item made or renamed by hand: read everything for its name.
          if (s.some((t) => t.type === MEDICATION_TYPE_ID)) backfillMedications()
          else linkMedications({ scan: s, entries: e })
        } catch (error) {
          console.error("Medication BIMBY sync failed", error)
        }
      }
      const later = () => {
        if (!timer) timer = setTimeout(flush, 1500)
      }
      const unTasks = useTaskStore.subscribe((state, prev) => {
        if (writing || isRestoring() || state.tasks === prev.tasks) return
        const before = new Set(prev.tasks)
        for (const t of state.tasks) if (!before.has(t)) scan.set(t.id, t)
        if (scan.size) later()
      })
      const unEntries = useTimeTrackingStore.subscribe((state, prev) => {
        if (writing || isRestoring() || state.entries === prev.entries) return
        const before = new Set(prev.entries)
        for (const e of state.entries) if (!before.has(e)) fresh.set(e.id, e)
        if (fresh.size) later()
      })
      try {
        backfillMedications()
      } catch (error) {
        console.error("Medication BIMBY backfill failed", error)
      }
      return () => {
        if (timer) clearTimeout(timer)
        unTasks()
        unEntries()
      }
    },
  })
}
