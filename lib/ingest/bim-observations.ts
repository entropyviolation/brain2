/**
 * lib/ingest/bim-observations.ts — where line observations are kept (the Observe step's store)
 *
 * One `LineObservation` (`bim-observe.ts`) per BIM chat line, newest first, on this device (`bim-observations-v1`,
 * outside the vault, like the Trace store). A line read twice replaces its row. If the device refuses the write,
 * fewer are kept until it fits. Saving never throws: an observation that cannot be kept never stops a turn.
 * Secret spans are cut before a line is read, so no row holds one.
 */

import type { LineObservation } from "./bim-observe"

const KEY = "bim-observations-v1"
export const OBSERVATION_KEEP = 500

/** Newest first. Empty where there is no `localStorage`. */
export function loadObservations(): LineObservation[] {
  try {
    const rows = JSON.parse(localStorage.getItem(KEY) ?? "[]") as LineObservation[]
    return Array.isArray(rows) ? rows : []
  } catch {
    return []
  }
}

function write(rows: LineObservation[]): void {
  for (let n = Math.min(rows.length, OBSERVATION_KEEP); n >= 1; n = Math.floor(n / 2)) {
    try {
      localStorage.setItem(KEY, JSON.stringify(rows.slice(0, n)))
      return
    } catch {}
  }
}

/** Keeps one row, newest first. A row for the same chat line replaces the old one. */
export function saveObservation(row: LineObservation): void {
  try {
    write([row, ...loadObservations().filter((o) => o.lineId !== row.lineId)])
  } catch {}
}

/** The observation of one chat line (`BimLine.id`), or of one turn by its Trace id. */
export function observationFor(lineOrTraceId: string): LineObservation | undefined {
  return loadObservations().find((o) => o.lineId === lineOrTraceId || o.traceId === lineOrTraceId)
}

/** Drops rows for chat lines that are gone (a line or a chat deleted). */
export function dropObservations(lineIds: readonly string[]): void {
  if (!lineIds.length) return
  const gone = new Set(lineIds)
  try {
    write(loadObservations().filter((o) => !gone.has(o.lineId)))
  } catch {}
}
