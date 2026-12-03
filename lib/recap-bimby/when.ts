/**
 * lib/recap-bimby/when.ts — Where a told beat could sit in the day's tracking
 *
 * "Stopped at Carl's bank" has no clock. `seekWhen` looks through Location stays and Activity
 * blocks in a window: a stay whose name says bank, then the short stops away from home. A long
 * stay (home all morning) is not a candidate. A pen that is only the tail of a different noun
 * ("dry cleaning" against Cleaning) is not a match. Pure.
 */

import { clock } from "@/lib/day-log-bimby/gather"
import type { Evidence } from "@/lib/day-log-bimby/types"
import { buriedPen } from "./read"
import type { Recap } from "./types"

export interface WhenHit {
  ref: string
  startMin: number
  endMin?: number
  label: string
  /** 2: the words are in the place or the pen. 1: a short stop in the window, not named. */
  rank: 1 | 2
}

const STOP = new Set("that this with from then they them were went just into over home after before about least until late night morning together long".split(" "))
const stem = (w: string) => w.toLowerCase().replace(/(?:ing|ed|es|s)$/, "")

/** Words worth matching: "carl's bank" → bank, carl. */
export function seekWords(phrase: string): string[] {
  const out: string[] = []
  for (const w of phrase.toLowerCase().split(/[^a-z0-9]+/)) {
    const s = stem(w)
    if (s.length > 3 && !STOP.has(w) && !STOP.has(s) && !out.includes(s)) out.push(s)
  }
  return out
}

export function hitSpan(h: WhenHit): string {
  return h.endMin !== undefined ? `${clock(h.startMin)}–${clock(h.endMin)}` : clock(h.startMin)
}

/** Wake, when the day recorded one, else 05:00. The morning window starts here. */
export function wokeMin(r: Recap): number {
  const woke = r.evidence.find((e) => e.source === "sleep" && e.startMin !== null && /woke/i.test(e.what))
  return woke?.startMin ?? 5 * 60
}

function overlaps(start: number, end: number, fromMin: number, toMin: number): boolean {
  return start < toMin && end > fromMin
}

interface Row {
  ref: string
  startMin: number
  endMin?: number
  label: string
  blob: string
  kind: "place" | "activity"
}

function rowsOf(r: Recap): Row[] {
  const out: Row[] = []
  const places = r.places
  if (places) {
    for (const s of places.stops) {
      if (s.kind !== "stay") continue
      const place = places.places[s.key]
      const label = (place?.name || s.pen || "").trim()
      if (!label || place?.home || /^home$/i.test(label)) continue
      const ref = s.refs[0]
      if (ref === undefined) continue
      out.push({ ref: `E${ref}`, startMin: s.startMin, ...(s.endMin !== undefined ? { endMin: s.endMin } : {}), label, blob: `${label} ${place?.address ?? ""} ${s.pen}`, kind: "place" })
    }
  } else {
    for (const e of r.evidence) if (e.source === "place") out.push(rowFrom(e, "place"))
  }
  for (const e of r.evidence) if (e.source === "activity") out.push(rowFrom(e, "activity"))
  return out.filter((x) => x.label)
}

function rowFrom(e: Evidence, kind: "place" | "activity"): Row {
  const label = (e.pen || e.what.split(" · ")[0] || "").trim()
  return { ref: `E${e.n}`, startMin: e.startMin ?? 0, ...(e.endMin !== undefined ? { endMin: e.endMin } : {}), label, blob: `${label} ${e.what} ${e.penAddress ?? ""}`, kind }
}

function named(blob: string, want: string[]): boolean {
  const words = blob.toLowerCase().split(/[^a-z0-9]+/).map(stem).filter(Boolean)
  return want.some((w) => words.includes(w))
}

/**
 * Stays and activity in `[fromMin, toMin)` that the phrase could be.
 * Named matches first. With no words to match, only the short stops away from home.
 */
export function seekWhen(r: Recap, fromMin: number, toMin: number, phrase: string): WhenHit[] {
  const want = seekWords(phrase)
  const hits: WhenHit[] = []
  const seen = new Set<string>()
  for (const row of rowsOf(r)) {
    const end = row.endMin ?? row.startMin
    if (!overlaps(row.startMin, end, fromMin, toMin)) continue
    if (/^home$/i.test(row.label)) continue
    const len = end - row.startMin
    const hit = want.length > 0 && named(row.blob, want)
    if (hit && row.kind === "activity" && buriedPen(row.label, phrase)) continue
    if (!hit && (row.kind !== "place" || len > 90 || len < 5)) continue
    const key = `${row.label.toLowerCase()}:${row.startMin}`
    if (seen.has(key)) continue
    seen.add(key)
    hits.push({ ref: row.ref, startMin: row.startMin, ...(row.endMin !== undefined && row.endMin > row.startMin ? { endMin: row.endMin } : {}), label: row.label, rank: hit ? 2 : 1 })
  }
  return hits.sort((a, b) => b.rank - a.rank || a.startMin - b.startMin)
}

/** The short stops away from home in a window, for a beat nothing was named for. */
export function stopsIn(r: Recap, fromMin: number, toMin: number): WhenHit[] {
  return seekWhen(r, fromMin, toMin, "")
}

/** A stop, as a line in a question. */
export function hitLine(h: WhenHit): string {
  return `${h.label} ${hitSpan(h)} (${h.ref})`
}
