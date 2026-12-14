/**
 * lib/phone-sync/call-blocks.ts — Answered calls as Activity time blocks
 *
 * The call itself lands on iPhone Calls (`to-entries.ts`). This puts each
 * answered call on Activity too, as a block on the Phone call pen, titled with
 * the person, with the call's details in Notes. Like walks, a call takes only
 * free Activity minutes: anything already painted wins. Each call is painted
 * once: a block the person retimed, trimmed, or deleted is never written back.
 * The block's dialog opens the call in Data → Transcripts → Phone calls
 * (`callTranscriptFocus`). Pure.
 */
import type { TimeEntry } from "@/lib/time-entries"
import type { TrackPen, TrackScope } from "@/lib/time-tracking-store-parts/types"
import { freePieces } from "./walks"

export const CALL_PEN_ID = "act-phone-call"
const CALL_PEN: TrackPen = { id: CALL_PEN_ID, name: "Phone call", color: "#0891b2" }
/** A pen the person already made for calls on Activity is used instead of a new one. */
const CALL_PEN_NAME_RE = /^(phone )?calls?$/i
/** How far back a sync paints calls that have no Activity block yet. */
export const CALL_BLOCK_DAYS = 14
export const CALL_SOURCE_NOTE = "From the iPhone call history."
const ACTIVITY_SUFFIX = ":activity"

const SERVICE_WORD: Record<string, string> = {
  phone: "Phone",
  "facetime-audio": "FaceTime audio",
  "facetime-video": "FaceTime video",
}

/** `12 min 30 s`, `45 s`. */
export function callLength(sec: number): string {
  const s = Math.max(0, Math.round(sec))
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  const rest = s % 60
  if (m < 60) return rest ? `${m} min ${rest} s` : `${m} min`
  const h = Math.floor(m / 60)
  return `${h} h ${m % 60} min`
}

/** Notes for an iPhone Calls row: way, service, length, number, source. */
export function callNotes(c: { direction: "in" | "out"; answered: boolean; durationSec: number; service?: string; handle: string }): string {
  const way = c.direction === "out" ? "Outgoing" : "Incoming"
  const service = c.service ? (SERVICE_WORD[c.service] ?? c.service) : ""
  const length = c.answered && c.durationSec > 0 ? callLength(c.durationSec) : c.direction === "in" ? "missed" : "no answer"
  return [[way, service, length].filter(Boolean).join(" · "), c.handle.trim(), CALL_SOURCE_NOTE].filter(Boolean).join("\n")
}

/** True for an iPhone Calls row or the Activity block made from one. */
export function isCallEntry(e: Pick<TimeEntry, "generatedBy">): boolean {
  return e.generatedBy?.kind === "phone-sync" && e.generatedBy.id.startsWith("calls:")
}

/** The call's clock span, for opening its transcript. */
export function callTranscriptFocus(e: Pick<TimeEntry, "date" | "startMin" | "endMin">): { from: number; to: number } {
  const [y, m, d] = e.date.split("-").map(Number)
  const day = new Date(y!, m! - 1, d!).getTime()
  return { from: day + e.startMin * 60_000, to: day + Math.max(e.endMin, e.startMin + 1) * 60_000 }
}

/** Notes for a call row synced before rows carried them: the way from its arrow, the length from its minutes. */
function rowNotes(call: TimeEntry): string {
  const way = call.title?.startsWith("→") ? "Outgoing" : call.title?.startsWith("←") ? "Incoming" : ""
  return [[way, `about ${callLength((call.endMin - call.startMin) * 60)}`].filter(Boolean).join(" · "), CALL_SOURCE_NOTE].join("\n")
}

function findActivity(scopes: readonly TrackScope[]): TrackScope | undefined {
  return scopes.find((s) => s.id === "activity" || s.name.trim().toLowerCase() === "activity")
}

/** The Activity pen calls go on, made when missing. */
export function withCallPen(scopes: TrackScope[]): { scopes: TrackScope[]; scopeId: string; penId: string } | null {
  const scope = findActivity(scopes)
  if (!scope) return null
  const hit = scope.pens.find((p) => p.id === CALL_PEN_ID) ?? scope.pens.find((p) => CALL_PEN_NAME_RE.test(p.name.trim()))
  if (hit) return { scopes, scopeId: scope.id, penId: hit.id }
  const next = scopes.map((s) => (s.id === scope.id ? { ...s, pens: [...s.pens, CALL_PEN] } : s))
  return { scopes: next, scopeId: scope.id, penId: CALL_PEN_ID }
}

export interface CallBlockTargets {
  entries: readonly TimeEntry[]
  removedEntryIds: readonly string[]
  callsScopeId: string
  activityScopeId: string
  penId: string
  /** Who the call was with, from its iPhone Calls pen. */
  nameFor: (callPenId: string) => string
  /** Earliest `YYYY-MM-DD` to paint. */
  sinceDate: string
}

export interface CallLinkResult {
  /** The whole entry list after linking. Same array when nothing changed. */
  entries: TimeEntry[]
  /** Phone call blocks added plus blocks that now share a call. */
  added: number
}

/**
 * Link each answered call (one day slice at a time) that has no Activity side
 * yet. Free minutes get a Phone call block. Minutes an Activity block already
 * holds are shared: that block is cut at the call's edges (same pen, a seam
 * kept with `splitAfter`) and the piece inside the call gets the Phone call
 * pen as an extra pen and `callId`. The block's own pen, title and notes stay.
 * The call row is marked `activityLinked`, so this happens once per call.
 * A call whose Activity block was deleted (a tombstone) is left alone. Pure.
 */
export function linkCallsToActivity(t: CallBlockTargets): CallLinkResult {
  const gone = [...t.removedEntryIds]
  let entries = [...t.entries]
  let added = 0
  let changed = false
  const calls = t.entries.filter(
    (c) =>
      c.scopeId === t.callsScopeId &&
      isCallEntry(c) &&
      c.kind !== "instant" &&
      c.endMin > c.startMin &&
      c.date >= t.sinceDate &&
      !c.activityLinked,
  )
  for (const call of calls) {
    const callId = call.generatedBy!.id
    const stamp = `${callId}${ACTIVITY_SUFFIX}`
    // A midnight-crossing call links each day's slice under its own part id.
    const sliceStamp = call.spanId && call.spanId !== call.id ? `${stamp}:${call.id}` : stamp
    const prefix = `${call.id}-act`
    // Deleted on purpose: leave it. A call painted before links existed still shares its busy minutes once;
    // its Phone call blocks are hosts already, so nothing is painted twice.
    if (!gone.some((id) => id.startsWith(prefix))) {
      const name = t.nameFor(call.penId)
      const hosts = entries.filter(
        (e) =>
          e.scopeId === t.activityScopeId &&
          e.date === call.date &&
          e.kind !== "instant" &&
          e.endMin > call.startMin &&
          e.startMin < call.endMin,
      )
      for (const piece of freePieces(call.startMin, call.endMin, hosts, 1)) {
        entries.push({
          id: `${prefix}-${piece.startMin}`,
          date: call.date,
          scopeId: t.activityScopeId,
          penId: t.penId,
          startMin: piece.startMin,
          endMin: piece.endMin,
          title: name ? `Call with ${name}` : "Call",
          notes: call.notes ?? rowNotes(call),
          callId,
          generatedBy: { kind: "phone-sync", id: sliceStamp },
          logSource: "phone-sync",
        })
        added++
      }
      for (const host of hosts) {
        if (host.callId) continue
        // Cut once: pieces from an earlier pass are already here, so a stale whole copy is not cut again.
        if (entries.some((e) => e.id.startsWith(`${host.id}-call-`))) continue
        if (host.penId === t.penId || host.secondaryPenIds?.includes(t.penId)) continue
        const a = Math.max(host.startMin, call.startMin)
        const b = Math.min(host.endMin, call.endMin)
        const shared: TimeEntry = { ...host, startMin: a, endMin: b, secondaryPenIds: [...(host.secondaryPenIds ?? []), t.penId], callId }
        const pieces: TimeEntry[] = []
        if (host.startMin < a) pieces.push({ ...host, endMin: a, splitAfter: true })
        pieces.push({ ...shared, id: pieces.length ? `${host.id}-call-${a}` : host.id, ...(b < host.endMin ? { splitAfter: true } : {}) })
        if (b < host.endMin) pieces.push({ ...host, id: `${host.id}-call-${b}`, startMin: b })
        entries = entries.flatMap((e) => (e.id === host.id ? pieces : [e]))
        added++
      }
    }
    entries = entries.map((e) => (e.id === call.id ? { ...e, activityLinked: true } : e))
    changed = true
  }
  return { entries: changed ? entries : (t.entries as TimeEntry[]), added }
}
