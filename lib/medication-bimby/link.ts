/**
 * lib/medication-bimby/link.ts — What to link to each Medication item, planned in code (pure)
 *
 * One planner serves both a dose that just came in and the backfill: it reads every entry and item and returns
 * only what is missing, so running it twice changes nothing.
 * - A dose log (an Intake instant) that names a medication, or any drug-class dose, is stamped with its
 *   `medicationId`. A drug-class dose whose medicine has no item yet makes one, named from the log's own words.
 * - Any other item whose words name a medication (a note, a told claim, a review answer's claim, a log item) is
 *   linked `mentioned-by` from the medication. An id in `medLinkSeen` is never linked again, so a link the
 *   person removed stays removed.
 * Nothing is ever unlinked here. Type rules suggest; this never blocks a save.
 */
import { itemTitle } from "@/lib/item-utils"
import { BELIEF_ATTR } from "@/lib/second-brain-types"
import type { TimeEntry } from "@/lib/time-entries"
import type { ItemLink, Task } from "@/lib/types"
import { doseMed, doseNameFromTitle, isDrugEntry, isIntakeEntry, medicationRefs, medsIn, type MedRef } from "./match"
import { MEDICATION_TYPE_ID, MED_ATTR } from "./type"

export const MENTION_RELATION = "mentioned-by"

export interface MedLinkPlan {
  /** New Medication items. */
  create: Task[]
  /** Entry id → medication id. */
  stamp: { entryId: string; medId: string }[]
  /** Medication id → item ids to link `mentioned-by`. */
  link: Map<string, string[]>
}

/** The words of an item a mention is read from: title, a belief's statement, a note's body (first 2000 chars). */
export function itemWords(t: Task): string {
  const statement = t.attributes?.[BELIEF_ATTR.statement]
  return [itemTitle(t), typeof statement === "string" ? statement : "", typeof t.body === "string" ? t.body.slice(0, 2000) : ""].filter(Boolean).join(" \n ")
}

const seenOf = (t: Task): Set<string> => {
  const v = t.attributes?.[MED_ATTR.seen]
  return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [])
}

let seq = 0
const newMedId = (now: Date) => `med-${now.getTime().toString(36)}-${(seq++).toString(36)}`

/** A new Medication item. Pure. */
export function newMedicationItem(name: string, now: Date): Task {
  return {
    id: newMedId(now),
    description: name,
    title: name,
    type: MEDICATION_TYPE_ID,
    stage: "list",
    createdAt: now,
    completed: false,
    lists: [],
    body: "",
    attributes: { [MED_ATTR.names]: [], [MED_ATTR.seen]: [] },
    links: [],
    tags: ["medication"],
  } as unknown as Task
}

/**
 * `tasks` is every item (the medications are read from it). `scan` is the items to read for mentions, all of them
 * when left off; `entries` is the dose logs to check.
 */
export function planMedicationLinks(input: { tasks: readonly Task[]; entries: readonly TimeEntry[]; now: Date; scan?: readonly Task[] }): MedLinkPlan {
  const meds: MedRef[] = medicationRefs(input.tasks)
  const create: Task[] = []
  const stamp: MedLinkPlan["stamp"] = []
  const known = new Set(meds.map((m) => m.id))

  for (const e of input.entries) {
    if (!isIntakeEntry(e)) continue
    if (e.medicationId && known.has(e.medicationId)) continue
    let med = doseMed(e, meds)
    if (!med && isDrugEntry(e)) {
      const name = doseNameFromTitle(e.title ?? "")
      if (!name) continue
      const item = newMedicationItem(name, input.now)
      create.push(item)
      med = { id: item.id, title: name, names: [name] }
      meds.push(med)
      known.add(med.id)
    }
    if (med && e.medicationId !== med.id) stamp.push({ entryId: e.id, medId: med.id })
  }

  const link = new Map<string, string[]>()
  if (meds.length) {
    const medItems = new Map(input.tasks.filter((t) => t.type === MEDICATION_TYPE_ID).map((t) => [t.id, t]))
    const done = new Map<string, Set<string>>()
    for (const m of meds) {
      const t = medItems.get(m.id)
      done.set(m.id, new Set([...(t?.links ?? []).map((l) => l.targetId), ...(t ? seenOf(t) : [])]))
    }
    for (const t of input.scan ?? input.tasks) {
      if (t.type === MEDICATION_TYPE_ID || t.type === "person") continue
      for (const m of medsIn(itemWords(t), meds)) {
        const have = done.get(m.id)!
        if (have.has(t.id)) continue
        have.add(t.id)
        link.set(m.id, [...(link.get(m.id) ?? []), t.id])
      }
    }
  }
  return { create, stamp, link }
}

/** The medication item with the new links added and remembered in `medLinkSeen`. Pure. */
export function withMentionLinks(med: Task, ids: readonly string[], now: Date): Task {
  const seen = seenOf(med)
  const fresh = ids.filter((id) => !seen.has(id) && !(med.links ?? []).some((l) => l.targetId === id))
  if (!fresh.length) return med
  const links: ItemLink[] = [...(med.links ?? []), ...fresh.map((id, i) => ({ id: `link-${now.getTime().toString(36)}-${i}-${id.slice(-6)}`, relation: MENTION_RELATION, targetId: id }))]
  return { ...med, links, attributes: { ...(med.attributes ?? {}), [MED_ATTR.seen]: [...seen, ...fresh] } }
}
