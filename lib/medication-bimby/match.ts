/**
 * lib/medication-bimby/match.ts — Which medication a dose log or a sentence names (pure)
 *
 * Names come only from the person's Medication items (title plus `medNames`) and from the titles of their own
 * drug-class dose logs. A name matches as whole words, case ignored, with a plural "s" allowed. The longest name
 * that fits wins, so "Brand XR" beats "Brand".
 */
import { itemTitle } from "@/lib/item-utils"
import { splitDoseTitle } from "@/lib/pharmacy-math"
import type { TimeEntry } from "@/lib/time-entries"
import type { Task } from "@/lib/types"
import { MEDICATION_TYPE_ID, MED_ATTR } from "./type"

export interface MedRef {
  id: string
  title: string
  /** Title first, then the other names. */
  names: string[]
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim()

/** The Medication items as refs. */
export function medicationRefs(tasks: readonly Task[]): MedRef[] {
  return tasks
    .filter((t) => t.type === MEDICATION_TYPE_ID && itemTitle(t))
    .map((t) => {
      const extra = t.attributes?.[MED_ATTR.names]
      const more = Array.isArray(extra) ? extra.filter((n): n is string => typeof n === "string" && n.trim().length > 0) : []
      const title = itemTitle(t)
      return { id: t.id, title, names: [...new Set([title, ...more].map((n) => n.trim()))] }
    })
}

/** The name pattern for one medication: whole words, any name, an optional plural. */
function nameRe(med: MedRef): RegExp {
  const alts = [...med.names].sort((a, b) => b.length - a.length).map((n) => esc(norm(n)).replace(/ /g, "\\s+"))
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts.join("|")})(?:'?s)?(?![\\p{L}\\p{N}])`, "iu")
}

/** The medication a text names, longest name first, or null. */
export function medIn(text: string, meds: readonly MedRef[]): MedRef | null {
  if (!text) return null
  let best: { med: MedRef; len: number } | null = null
  for (const med of meds) {
    const m = nameRe(med).exec(text)
    if (m && (!best || m[0].length > best.len)) best = { med, len: m[0].length }
  }
  return best?.med ?? null
}

/** Every medication a text names. */
export function medsIn(text: string, meds: readonly MedRef[]): MedRef[] {
  return text ? meds.filter((m) => nameRe(m).test(text)) : []
}

/** A logged intake: an instant on the Intake shelf (any class, or none). */
export function isIntakeEntry(e: Pick<TimeEntry, "kind" | "eventKind" | "intakeClass" | "title">): boolean {
  return e.kind === "instant" && !!e.title?.trim() && (e.intakeClass != null || e.eventKind?.startsWith("intake") === true)
}

/** A logged dose of a drug: the class was said. Only these may make a new Medication item. */
export const isDrugEntry = (e: Pick<TimeEntry, "kind" | "eventKind" | "intakeClass" | "title">): boolean => isIntakeEntry(e) && e.intakeClass === "drug"

/**
 * The medicine a dose title names, as its own words: "2 brandname 10 mg tablets from Ada" → "Brandname".
 * The count, strength, form, giver and clock are cut. Null when nothing is left.
 */
export function doseNameFromTitle(title: string): string | null {
  const { rest } = splitDoseTitle(title)
  const cut = rest.split(/\s+(?:from|at|with|for|given|by|around|about)\b|\(|,|\s+\d|\s+(?:tablets?|pills?|caps?|capsules?|doses?|mg|mcg|ml|units?)\b/i)[0] ?? ""
  const words = cut.replace(/[^\p{L}\p{N}\s'-]/gu, " ").trim().split(/\s+/).filter(Boolean).slice(0, 3)
  if (!words.length || /^(?:a|an|one|the|my|some|tablets?|pills?)$/i.test(words.join(" "))) return null
  return words.map((w) => w[0]!.toUpperCase() + w.slice(1).toLowerCase()).join(" ")
}

/** How many units a dose title says: "2 x name" → 2, "name 1 tablet" → 1. */
export function doseCount(title: string): number {
  const front = splitDoseTitle(title).doses
  if (front !== 1) return front
  const after = /\b(\d+(?:\.\d+)?|half)\s+(?:tablets?|pills?|caps?|capsules?|doses?)\b/i.exec(title)
  if (!after) return 1
  return after[1]!.toLowerCase() === "half" ? 0.5 : Number(after[1])
}

/** The medication a dose entry belongs to: its stamp when that item still exists, else the name in its title. */
export function doseMed(e: Pick<TimeEntry, "title" | "medicationId">, meds: readonly MedRef[]): MedRef | null {
  if (e.medicationId) {
    const stamped = meds.find((m) => m.id === e.medicationId)
    if (stamped) return stamped
  }
  return medIn(e.title ?? "", meds)
}
