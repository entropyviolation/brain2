/**
 * lib/lists-helper/lifecycle.ts — Words to attribute shapes for the check popup, logs and events (pure)
 *
 * "Once obtained, pop up asking where I got it, when, how much it cost and my satisfaction" names fields in
 * plain words. Each phrase is read into one attribute: a name and a kind (text, number, date). The words are a
 * class of phrase (a place, a day, a price, a rating, a count), never one person's sentence, so the same
 * request builds the same columns for anyone. A phrase that fits no class keeps its own words as a text column.
 */

import type { AttributeDefinition } from "@/lib/types"

export interface FieldShape {
  name: string
  type: "string" | "number" | "datetime"
  /** Display suffix, e.g. "/10" on a rating. */
  unit?: string
  /** Date-only input. */
  dateOnly?: boolean
}

const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s)

/** One phrase to an attribute shape. `checkName` names the date ("Obtained" → "Obtained on"). */
export function fieldShape(words: string, checkName?: string): FieldShape {
  const w = words.toLowerCase().replace(/[^a-z0-9$ ]+/g, " ").replace(/\s+/g, " ").trim()
  if (/\b(?:satisf\w*|rating|rate|rated|happy|happiness|score|stars?|enjoy\w*)\b/.test(w)) return { name: "Satisfaction", type: "number", unit: "/10" }
  if (/\b(?:cost|costs|price|priced|paid|pay|spent|spend|how much)\b|\$/.test(w)) return { name: "Cost", type: "number" }
  if (/\b(?:how many|quantity|qty|count|number of|amount)\b/.test(w)) return { name: "Quantity", type: "number" }
  if (/\b(?:where|from|store|shop|seller|vendor|place|bought it|got it)\b/.test(w) && !/\bwhen\b/.test(w)) return { name: "Where from", type: "string" }
  if (/\b(?:when|date|day|time)\b/.test(w)) return { name: checkName ? `${checkName} on` : "Checked on", type: "datetime", dateOnly: true }
  if (/\b(?:notes?|comments?|thoughts?)\b/.test(w)) return { name: "Notes", type: "string" }
  return { name: cap(w.replace(/^(?:the|a|an|my|its|their)\s+/, "")) || "Detail", type: "string" }
}

/** Split "where, when, how much it cost and satisfaction" into phrases. */
export function splitFields(raw: string): string[] {
  return raw
    .replace(/\b(?:and|or|plus|as well as|maybe even|maybe|even|also)\b/gi, ",")
    .split(/\s*[,;/]\s*/)
    .map((s) => s.trim().replace(/^(?:me|for|optionally|to input|to enter|to add|input|enter)\s+/i, "").replace(/[.!?]+$/, "").trim())
    .filter((s) => s.length > 1)
}

/** "Ran out" from "mark that it ran out" (kept as said, first letter capital). */
export const eventName = (words: string) => cap(words.trim().replace(/\s+/g, " ").replace(/[.!?,;]+$/, ""))

/** A local YYYY-MM-DD for a date-only value. */
export function dayKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** The date attribute a check popup fills, if it asks for one. */
export function promptDateId(defs: AttributeDefinition[], ids: string[] | undefined): string | undefined {
  return (ids ?? []).find((id) => defs.find((d) => d.id === id)?.type === "datetime")
}
