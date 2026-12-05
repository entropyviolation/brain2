/**
 * lib/ingest/bim-chat-observe.ts — the Observe step, run off the turn (impure)
 *
 * `sendToBim` starts this in its `finally`, after the reply is made, on a timer so it never slows the turn (the same
 * place `learnQuietly` starts). It reads the line with every code reader (`observeLine`), keeps one row per line
 * (`bim-observations.ts`), and adds one `observe` event to the turn's Trace on this device, so the Trace shows what
 * was read besides what the lane filed. It never writes the vault and never calls a model. Never throws.
 */

import { amendTrace } from "@/lib/agents/trace-store"
import { clip, type TraceEvent } from "@/lib/agents/trace"
import { linkText } from "@/lib/bim-flow/entity-link"
import { snapshotFromStores } from "@/lib/bim-flow/store-snapshot"
import { stripSecretSpans } from "@/lib/secrets"
import { observationNote, observeLine, type LineObservation, type ObservedLink } from "./bim-observe"
import { saveObservation } from "./bim-observations"

export interface ObserveTurn {
  /** The line as you typed it; secret spans are cut here, always, before any reader sees it. */
  raw: string
  lineId: string
  traceId: string
  at: Date
  route?: string
}

let pending: Promise<LineObservation | null> = Promise.resolve(null)

/** Vault people and items the line names. Linked names only: a NIL or ambiguous mention is not kept. */
function vaultLinks(text: string): ObservedLink[] {
  const snap = snapshotFromStores()
  return linkText(snap, text)
    .filter((m) => m.status === "linked" && m.best)
    .map((m) => ({ label: m.best!.label, id: m.best!.id, sub: m.best!.sub }))
}

/** Reads one turn's line now. Saves the row and adds the Trace event; returns the row. */
export function observeTurnNow(turn: ObserveTurn): LineObservation | null {
  try {
    const t0 = Date.now()
    const row = observeLine({ text: stripSecretSpans(turn.raw), lineId: turn.lineId, traceId: turn.traceId, at: turn.at, ...(turn.route ? { route: turn.route } : {}), link: vaultLinks })
    saveObservation(row)
    const event: TraceEvent = {
      id: `${turn.traceId}.observe`,
      kind: "sense",
      actor: "observe",
      t0: 0,
      t1: Date.now() - t0,
      status: row.readers.length ? "ok" : "pass",
      note: `after the reply: ${observationNote(row)}`,
      data: clip(row),
    }
    amendTrace(turn.traceId, [event])
    return row
  } catch {
    return null
  }
}

/** Starts the read off the turn. The turn never waits on it. */
export function observeQuietly(turn: ObserveTurn): void {
  pending = pending.then(
    () =>
      new Promise<LineObservation | null>((done) => {
        setTimeout(() => done(observeTurnNow(turn)), 0)
      }),
  )
}

/** Tests: waits for every read started so far. */
export function observationsSettled(): Promise<LineObservation | null> {
  return pending
}
