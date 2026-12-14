/**
 * lib/running-self/run.ts — Compile the Running self from the live stores, nightly, and hand BIMBIES the sheet
 *
 * `runRunningSelfNight` runs once a night after `NIGHT_HOUR`, beside the Gardener's loop
 * (`hooks/use-running-self-night.ts`): it compiles a self-sheet per Me (one model call per changed Me when BIM's
 * LLM mode is on) and tells last night's day. `selfSheetContext(me?)` is the seam every BIMBY reads first,
 * instead of a dump of the vault. Never throws into a caller.
 */
"use client"

import { formatLocalDateKey } from "@/lib/date-utils"
import { offLimitTopics } from "@/lib/correct/plan"
import { liveClaims } from "@/lib/correct/apply"
import { cachedDayNarrative, inOneWindow, logModelFor } from "@/lib/day-log-bimby/run"
import { liveLoops } from "@/lib/open-loops/run"
import { liveStreamRange } from "@/lib/stream/read"
import { heartbeat } from "@/lib/stream/stream"
import { useTaskStore } from "@/lib/task-store"
import type { ModelCall } from "@/lib/bim-flow/ollama"
import { narrateDay } from "./narrate"
import { codeSentences, compileSheets, makeSheet, pickSheets, sheetContextText } from "./sheet"
import { useRunningSelfStore, type RunningSelfNight } from "./store"
import type { Narration, SelfSheet } from "./types"

/** The night's compile runs on the first open at or after this local hour; the night before counts as that day. */
export const NIGHT_HOUR = 3
const DAY_MS = 86_400_000
/** Days of Stream behind the heartbeat a story's "not seen" line reads. */
const BEAT_WINDOW_DAYS = 30

export interface RunOpts {
  /** Force LLM mode on or off; omitted = BIM's LLM switch. */
  llm?: boolean
  /** A model call to use (tests), or null for code only. */
  call?: ModelCall | null
}

const dayBefore = (day: string) => {
  const [y, m, d] = day.split("-").map(Number)
  return formatLocalDateKey(new Date(y!, m! - 1, d! - 1))
}

/** Past `NIGHT_HOUR`, and last night not compiled yet. */
export function nightDue(lastNight: string | null | undefined, now: Date): boolean {
  return now.getHours() >= NIGHT_HOUR && (!lastNight || lastNight < dayBefore(formatLocalDateKey(now)))
}

function offTopics(): string[] {
  try {
    return offLimitTopics(liveClaims()).map((t) => t.topic)
  } catch {
    return []
  }
}

/** Every Me's sheet, compiled now. Writes the store. */
export async function compileSelfSheets(now = new Date(), opts: RunOpts & { day?: string } = {}): Promise<{ sheets: Record<string, SelfSheet>; calls: number; changed: string[] }> {
  const tasks = useTaskStore.getState().tasks
  const picked = pickSheets(tasks, now, { sources: tasks, offTopics: offTopics() })
  const model = await logModelFor(opts)
  const done = await compileSheets(picked, useRunningSelfStore.getState().sheets, opts.day ?? formatLocalDateKey(now), now, model)
  useRunningSelfStore.getState().putSheets(done.sheets)
  forgetSheetCache()
  return done
}

/** Tell one day from the live Stream and loops. Writes the store. */
export async function narrateLiveDay(day: string, now = new Date(), opts: RunOpts = {}): Promise<Narration> {
  const [y, m, d] = day.split("-").map(Number)
  const end = new Date(y!, m! - 1, d!)
  const range = liveStreamRange(formatLocalDateKey(new Date(end.getTime() - BEAT_WINDOW_DAYS * DAY_MS)), day)
  const loops = liveLoops(now)
  const model = await logModelFor(opts)
  const brief = cachedDayNarrative(day)?.brief?.trim()
  const n = await narrateDay(day, range.get(day) ?? [], now, { loops, sourceBeats: heartbeat(range), model, ...(brief ? { dayLogBrief: brief } : {}) })
  useRunningSelfStore.getState().putNarration(n)
  return n
}

let running = false

/** The nightly hook. Null when off, not due, already running, or another window has it. */
export async function runRunningSelfNight(now = new Date(), opts: RunOpts = {}): Promise<RunningSelfNight | null> {
  const s = useRunningSelfStore.getState()
  if (!s.enabled || running || !nightDue(s.lastNight?.night, now)) return null
  running = true
  try {
    return await inOneWindow("brain2-running-self-night", () => compileNight(dayBefore(formatLocalDateKey(now)), now, opts))
  } catch (e) {
    console.warn("[running-self] night", e)
    return null
  } finally {
    running = false
  }
}

/** Compile one night: sheets, then the day's story. Also the lab's Compile now (which does not count as a night). */
export async function compileNight(night: string, now = new Date(), opts: RunOpts & { record?: boolean } = {}): Promise<RunningSelfNight> {
  const sheets = await compileSelfSheets(now, { ...opts, day: night })
  let narrated = false
  try {
    await narrateLiveDay(night, now, opts)
    narrated = true
  } catch (e) {
    console.warn("[running-self] narrate", e)
  }
  const out: RunningSelfNight = { night, at: now.toISOString(), sheets: Object.keys(sheets.sheets).length, changed: sheets.changed, calls: sheets.calls, narrated }
  if (opts.record !== false) useRunningSelfStore.getState().setLastNight(out)
  return out
}

// ── The seam BIMBIES read first ─────────────────────────────────────────────────────────────────────────────────

let cache: { at: number; sheets: SelfSheet[] } | null = null

export function forgetSheetCache(): void {
  cache = null
}

/**
 * The sheets to read: the night's compiled ones, or, before the first night (or with the switch off), a code
 * compile from the live claims, kept for a minute. Never calls a model.
 */
export function liveSheets(now = new Date()): SelfSheet[] {
  const s = useRunningSelfStore.getState()
  const stored = Object.values(s.sheets).filter((x) => x.sentences.length)
  if (s.enabled && stored.length) return stored
  if (cache && Math.abs(now.getTime() - cache.at) < 60_000) return cache.sheets
  try {
    const tasks = useTaskStore.getState().tasks
    const picked = pickSheets(tasks, now, { sources: tasks, offTopics: offTopics() })
    const day = formatLocalDateKey(now)
    // Code sentences only: no model on a read.
    const sheets = picked.map((p) => makeSheet(p, day, now, codeSentences(p), "code"))
    cache = { at: now.getTime(), sheets }
    return sheets.filter((x) => x.sentences.length)
  } catch (e) {
    console.warn("[running-self] sheets", e)
    return []
  }
}

/**
 * The self-sheet as prompt lines, for one Me (`material`, `social`, `social:Ada Lovelace`, a person's name) or all.
 * Empty string when there is nothing to say. Machine-marked: a reader may lean on it, never cite it.
 */
export function selfSheetContext(me?: string, opts: { now?: Date; maxChars?: number } = {}): string {
  try {
    return sheetContextText(liveSheets(opts.now ?? new Date()), { ...(me ? { me } : {}), ...(opts.maxChars ? { maxChars: opts.maxChars } : {}) })
  } catch {
    return ""
  }
}

