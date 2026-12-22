/**
 * lib/ingest/apply-tracking.ts — Location, activity, mood, sleep, working now
 */
import { formatLocalDateKey } from "@/lib/date-utils"
import { isOperation } from "@/lib/operations"
import { applyLinkedEffects } from "@/lib/commit-item-edit"
import { startWorkingOnOperation } from "@/lib/operation-work-session"
import { useWorkSessionStore } from "@/lib/work-session-store"
import { useSleepStore } from "@/lib/sleep-store"
import { PEN_PALETTE, useTimeTrackingStore, type TrackPen } from "@/lib/time-tracking-store"
import { useTaskStore } from "@/lib/task-store"
import { applyCurrently } from "./apply-activity-span"
import { applyNowCapture } from "./apply-now"
import { formatClock } from "./clock-pen"
import { resolveName, splitNameAndRest, type Named } from "./name-resolve"
import { paintActivityWindow, switchScopePen } from "./switch-scope"
import {
  addLocalDays,
  minutesPastMidnight,
  parseSleepRange,
  parseTrackWindow,
  sleepMorningKey,
} from "./times"
import type { ApplyResult, PendingClarifyKind } from "./types"
import { itemTitleOrUntitled } from "@/lib/item-utils"

export function pensInScope(scopeId: string): TrackPen[] {
  const scope = useTimeTrackingStore.getState().scopes.find((s) => s.id === scopeId)
  return scope?.pens ?? []
}

function namedPens(scopeId: string): Named[] {
  return pensInScope(scopeId).map((p) => ({ id: p.id, name: p.name }))
}

function createPen(scopeId: string, name: string): string {
  const existing = pensInScope(scopeId).length
  return useTimeTrackingStore.getState().addPen(scopeId, {
    name,
    color: PEN_PALETTE[existing % PEN_PALETTE.length],
  })
}

function clarifyPen(
  kind: PendingClarifyKind,
  scopeId: string,
  query: string,
  remainder: string,
  now: Date,
  extraLines: string[] = [],
): ApplyResult {
  const resolved = resolveName(query, namedPens(scopeId))
  if (resolved.status === "match") {
    return applyResolvedPen(kind, scopeId, resolved.candidate.id, remainder, now)
  }
  const candidates = resolved.status === "ambiguous" ? resolved.candidates : namedPens(scopeId).map((p) => ({
    id: p.id,
    name: p.name,
    score: 0,
  })).slice(0, 6)
  const list = candidates.map((c, i) => `${i + 1}. ${c.name}`).join("\n")
  const createHint = query ? `\nOr reply new to create “${query}”, or skip.` : "\nOr skip."
  const extra = extraLines.length ? `\n${extraLines.join("\n")}` : ""
  return {
    status: "needs_clarify",
    kind: kind === "start" ? "start" : kind === "mood" ? "mood" : kind === "track" ? "track" : "location",
    reply: (query ? `Which ${scopeId} for “${query}”?` : `Which ${scopeId}?`) + `\n${list}${createHint}${extra}`,
    pending: {
      kind,
      query,
      candidates,
      createName: query || undefined,
      remainder,
      scopeId,
      createdAt: now.toISOString(),
    },
  }
}

function applyResolvedPen(
  kind: PendingClarifyKind,
  scopeId: string,
  penId: string,
  remainder: string,
  now: Date,
): ApplyResult {
  const pen = pensInScope(scopeId).find((p) => p.id === penId)
  const name = pen?.name ?? "pen"
  const date = formatLocalDateKey(now)
  const nowMin = minutesPastMidnight(now)

  if (kind === "track") {
    const window = parseTrackWindow(remainder, now)
    if (window?.previousDay) {
      const prev = formatLocalDateKey(addLocalDays(now, -1))
      paintActivityWindow(prev, window.startMin, window.endMin, penId)
      if (nowMin > 0) paintActivityWindow(date, 0, nowMin || 1, penId)
    } else if (window) {
      paintActivityWindow(date, window.startMin, window.endMin, penId)
    } else {
      switchScopePen(date, "activity", nowMin, penId)
    }
    applyLinkedEffects({ kind: "habit" })
    const when = window
      ? `${formatClock(window.startMin)}–${formatClock(window.previousDay ? nowMin : window.endMin)}`
      : `from ${formatClock(nowMin)}`
    return {
      status: "ok",
      kind: "track",
      reply: `Activity: ${name} ${when}`,
      summary: `Tracked ${name}`,
    }
  }

  switchScopePen(date, scopeId, nowMin, penId)
  applyLinkedEffects({ kind: "habit" })
  const label = kind === "mood" ? "Mood" : kind === "start" ? "Activity" : "Location"
  return {
    status: "ok",
    kind: kind === "mood" ? "mood" : kind === "start" ? "start" : "location",
    reply: `${label}: ${name} from ${formatClock(nowMin)}`,
    summary: `${label} → ${name}`,
  }
}

export function applyLocation(payload: string, now = new Date()): ApplyResult {
  const query = payload.trim()
  if (!query) return { status: "error", kind: "location", reply: "Where? Example: at: home" }
  return clarifyOrApply("location", "location", query, "", now)
}

/**
 * True when a line said as bare "at …" (no colon) names a Location pen. Said aloud, "at the show, hungry" is a
 * status, not the location command: with no pen it is logged, not asked "Which location?"
 * (`docs/AGENT_LAB_TEST_PROPOSAL.md` S3, F17).
 */
export function spokenAtMatches(payload: string): boolean {
  const place = payload.split(",")[0]!.trim()
  return !!place && resolveName(place, namedPens("location")).status === "match"
}

export function applyMood(payload: string, now = new Date()): ApplyResult {
  const query = payload.trim()
  if (!query) return { status: "error", kind: "mood", reply: "Which mood? Example: mood: good" }
  return clarifyOrApply("mood", "mood", query, "", now)
}

/**
 * "just took a shower" answers what you did. The adverb is not an activity,
 * and a pen that only shares the word "just" is not a candidate.
 */
const SPOKEN_LEAD = /^(?:(?:i'm|im|i am|i)\s+)?(?:(?:just|really|actually|currently|simply|kinda|literally|still)\s+)*/i
const SPOKEN_DONE = /^(?:took|taken|finished|did|done|had|went|ate|drank|smoked|showered|cleaned|washed|brushed|left|stopped|watched|danced)\b/i

function spokenActivity(payload: string): { phrase: string; name: string; finished: boolean } {
  const phrase = payload.replace(SPOKEN_LEAD, "").trim()
  const name = phrase
    .replace(/^(?:taking|doing|having|going on|going for)\s+(?:a|an|the|some|my)?\s*/i, "")
    .replace(/^(?:a|an|the|my)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim()
  return { phrase, name: name || phrase, finished: SPOKEN_DONE.test(phrase) }
}

export function applyTrack(payload: string, now = new Date()): ApplyResult {
  const rest = payload.trim()
  if (!rest) return { status: "error", kind: "track", reply: "What to track? Example: track: exercise 30m" }
  const pens = namedPens("activity")
  const split = splitNameAndRest(rest, pens)
  // "exercise 30m" and "work 9-11" stay a pen plus a window.
  if (split.rest && parseTrackWindow(split.rest, now)) {
    return clarifyOrApply("track", "activity", split.query || rest, split.rest, now)
  }

  const spoken = spokenActivity(rest)
  if (!spoken.phrase) {
    return { status: "error", kind: "track", reply: "What to track? Example: track: exercise 30m" }
  }
  // Already finished: log it. Do not open a pen, and do not ask which one.
  if (spoken.finished) return applyNowCapture(`| ${spoken.phrase}`, now)

  const resolved = resolveName(spoken.name, pens)
  if (resolved.status === "match") {
    return applyResolvedPen("track", "activity", resolved.candidate.id, "", now)
  }
  if (resolved.status === "ambiguous") {
    return clarifyPen("track", "activity", spoken.name, "", now)
  }
  // A sentence that names no pen is the activity ("taking a shower" → shower).
  // One unknown word still asks.
  if (rest.split(/\s+/).filter(Boolean).length >= 2) {
    return applyCurrently(spoken.name, now)
  }
  return clarifyOrApply("track", "activity", spoken.name, "", now)
}

function clarifyOrApply(
  kind: PendingClarifyKind,
  scopeId: string,
  query: string,
  remainder: string,
  now: Date,
): ApplyResult {
  const resolved = resolveName(query, namedPens(scopeId))
  if (resolved.status === "match") {
    return applyResolvedPen(kind, scopeId, resolved.candidate.id, remainder, now)
  }
  return clarifyPen(kind, scopeId, query, remainder, now)
}

export function applySleep(payload: string, now = new Date()): ApplyResult {
  const range = parseSleepRange(payload)
  if (!range) {
    return { status: "error", kind: "sleep", reply: "Sleep needs a range, e.g. sleep: 11:30-7:00" }
  }
  const morning = sleepMorningKey(now)
  const date = formatLocalDateKey(morning)
  const sleep = useSleepStore.getState()
  sleep.setBedtime(date, range.sleptMin, "estimated")
  sleep.setWakeTime(date, range.wokeMin, "estimated")
  applyLinkedEffects({ kind: "night", date, now })
  return {
    status: "ok",
    kind: "sleep",
    reply: `Sleep ${formatClock(range.sleptMin)}–${formatClock(range.wokeMin)} (${date})`,
    summary: `Sleep logged for ${date}`,
  }
}

export function applyStart(payload: string, now = new Date()): ApplyResult {
  const query = payload.trim()
  if (!query) {
    return { status: "error", kind: "start", reply: "Start what? Example: start: write paper" }
  }

  const operations = useTaskStore
    .getState()
    .tasks.filter(isOperation)
    .map((t) => ({ id: t.id, name: itemTitleOrUntitled(t, "operation") }))
  const op = resolveName(query, operations)
  if (op.status === "match") {
    const session = startWorkingOnOperation(op.candidate.id, now)
    if (!session) {
      return { status: "error", kind: "start", reply: `Could not start “${op.candidate.name}”.` }
    }
    return {
      status: "ok",
      kind: "start",
      reply: `Working on ${op.candidate.name}`,
      summary: `Started ${op.candidate.name}`,
      itemIds: [op.candidate.id],
    }
  }

  const activity = resolveName(query, namedPens("activity"))
  if (activity.status === "match") {
    return applyResolvedPen("start", "activity", activity.candidate.id, "", now)
  }

  const extras: string[] = []
  if (op.status === "ambiguous") {
    extras.push("Operations: " + op.candidates.map((c) => c.name).join(", "))
  }
  return clarifyPen("start", "activity", query, "", now, extras)
}

export function applyStop(now = new Date()): ApplyResult {
  const current = useWorkSessionStore.getState().session
  if (current) {
    applyLinkedEffects({ kind: "session", now })
    return {
      status: "ok",
      kind: "stop",
      reply: `Stopped working on ${current.title}`,
      summary: `Stopped ${current.title}`,
    }
  }
  return {
    status: "ok",
    kind: "stop",
    reply: "Nothing was running.",
    summary: "Stop with no live session",
  }
}

export function createAndApplyPen(
  kind: PendingClarifyKind,
  scopeId: string,
  name: string,
  remainder: string,
  now: Date,
): ApplyResult {
  const id = createPen(scopeId, name)
  if (!id) return { status: "error", kind: "location", reply: "Could not create that pen." }
  return applyResolvedPen(kind, scopeId, id, remainder, now)
}

export function applyPenById(
  kind: PendingClarifyKind,
  scopeId: string,
  penId: string,
  remainder: string,
  now: Date,
): ApplyResult {
  return applyResolvedPen(kind, scopeId, penId, remainder, now)
}
