/**
 * lib/medication-bimby/context.ts — What the medication answers read, built from rows (pure)
 *
 * Doses: every Intake instant that belongs to a Medication item (its stamp, else the name in its title, so a dose
 * logged a second ago counts before the sync stamps it). About: the items each medication links `mentioned-by`,
 * plus told claims and answered review questions, open hunches and notes that name it, read by kind.
 */
import { itemTitle } from "@/lib/item-utils"
import { CLAIM_ATTR, CLAIM_TYPE_ID } from "@/lib/modas/claim-type"
import type { Hunch, ReviewQuestion } from "@/lib/reviewer-bimby/types"
import type { TimeEntry } from "@/lib/time-entries"
import type { Task } from "@/lib/types"
import type { AboutRow, DoseRow, MedContext } from "./ask"
import { itemWords, MENTION_RELATION } from "./link"
import { doseCount, doseMed, isIntakeEntry, medicationRefs, medsIn } from "./match"
import { MEDICATION_TYPE_ID } from "./type"

const pad = (n: number) => String(n).padStart(2, "0")
const day = (v: unknown): string | undefined => {
  const d = v instanceof Date ? v : typeof v === "string" || typeof v === "number" ? new Date(v) : null
  return d && !Number.isNaN(d.getTime()) ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : undefined
}

export function buildMedContext(input: {
  tasks: readonly Task[]
  entries: readonly TimeEntry[]
  hunches?: readonly Hunch[]
  questions?: readonly ReviewQuestion[]
}): MedContext {
  const meds = medicationRefs(input.tasks)
  if (!meds.length) return { meds, doses: [], about: [] }

  const doses: DoseRow[] = []
  for (const e of input.entries) {
    if (!isIntakeEntry(e)) continue
    const med = doseMed(e, meds)
    if (!med) continue
    doses.push({
      id: e.id,
      medId: med.id,
      date: e.date,
      min: e.startMin,
      title: e.title ?? med.title,
      count: doseCount(e.title ?? ""),
      ...(e.precision === "estimated" || e.clockCertainty === "estimated" || e.clockCertainty === "unknown" ? { estimated: true } : {}),
    })
  }

  const byId = new Map(input.tasks.map((t) => [t.id, t]))
  const about: AboutRow[] = []
  const have = new Set<string>()
  const add = (row: AboutRow) => {
    const key = `${row.medId}|${row.id}`
    if (have.has(key)) return
    have.add(key)
    about.push(row)
  }
  const fromItem = (t: Task, medId: string) => {
    if (t.type === MEDICATION_TYPE_ID) return
    const isClaim = t.type === CLAIM_TYPE_ID
    const status = isClaim ? t.attributes?.[CLAIM_ATTR.status] : undefined
    const text = isClaim ? String(t.attributes?.[CLAIM_ATTR.text] ?? itemTitle(t)) : itemTitle(t)
    if (!text.trim()) return
    const date = day(isClaim ? (t.attributes?.[CLAIM_ATTR.seenLast] ?? t.createdAt) : t.createdAt)
    add({ id: t.id, medId, kind: isClaim ? "claim" : "note", text, ...(date ? { date } : {}), ...(typeof status === "string" ? { status } : {}) })
  }

  for (const t of input.tasks) {
    if (t.type !== MEDICATION_TYPE_ID) continue
    for (const l of t.links ?? []) {
      if (l.relation !== MENTION_RELATION) continue
      const target = byId.get(l.targetId)
      if (target) fromItem(target, t.id)
    }
  }
  // Rows the sync has not linked yet, and claims, are read by name too.
  for (const t of input.tasks) {
    if (t.type !== CLAIM_TYPE_ID) continue
    for (const m of medsIn(itemWords(t), meds)) fromItem(t, m.id)
  }
  for (const q of input.questions ?? []) {
    if (!q.answer || q.dismissed) continue
    for (const m of medsIn(`${q.text} ${q.answer.text}`, meds)) {
      add({ id: `review:${q.id}`, medId: m.id, kind: "review", text: `${q.text} → ${q.answer.text}`, date: day(q.answer.at) })
    }
  }
  for (const h of input.hunches ?? []) {
    for (const m of medsIn(h.text, meds)) add({ id: `hunch:${h.id}`, medId: m.id, kind: "hunch", text: h.text, date: h.lastSeen, status: h.status })
  }
  return { meds, doses, about }
}
