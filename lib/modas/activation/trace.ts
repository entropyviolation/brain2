/**
 * lib/modas/activation/trace.ts — One trace row per activation run, retention, and base rates
 *
 * M5. A run that woke something or hit a cap keeps its full trace for 30 days. A run that woke nothing keeps a
 * one-line summary (address, top score, top moda) for 30 days, which the recall sample (M6) and the base rates read.
 * Per-day counts per source and sensor are kept for the base rates and survive compaction. Sleep's Prune stage
 * compacts older traces (**Planned**: the stage call; `compactTrace` is the pure step it will run). Keeping traces
 * behind a claim that still exists waits for placement through activation (mode `on`).
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { keepPersisted } from "@/lib/persist-keep"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import type { ActivationMode, FiredVote } from "./types"
import type { ActivationRun, CapHit } from "./run"

export const TRACE_DAYS = 30

export interface TraceEntry {
  address: string
  source: string
  day: string
  at: string
  mode: ActivationMode
  topModa: string
  topScore: number
  /** Full detail; absent on a summary line. */
  full?: {
    woken: string[]
    outranked: string[]
    escalated: string[]
    fired: { sensorId: string; version: number; strength: number }[]
    scores: { modaId: string; score: number; line: string }[]
    /** The votes behind each woken moda's score, so an outcome can blame the sensors it needed (M6). */
    votes?: { modaId: string; votes: FiredVote[] }[]
    readers: { modaId: string; readerId: string; depth: number; proposals: number }[]
    proposals: { modaId: string; readerId: string; kind: string; text: string }[]
    caps: CapHit[]
    notRun: { sensorId: string; why: string }[]
    depth: number
  }
}

/** Rows read and sensors fired, per day and source. */
export type DailyCounts = Record<string, Record<string, { rows: number; fired: Record<string, number> }>>

/** The trace line for one run. Summary only when nothing woke and no cap hit. */
export function traceEntryOf(run: ActivationRun, row: { source: string; day: string; at: string }, mode: ActivationMode): TraceEntry {
  const first = run.results[0]
  const top = first?.modas[0]
  const base = { address: run.address, source: row.source, day: row.day, at: row.at, mode, topModa: top?.modaId ?? "", topScore: top?.score ?? 0 }
  const woken = run.results.flatMap((r) => r.woken)
  if (!woken.length && !run.caps.length) return base
  return {
    ...base,
    full: {
      woken,
      outranked: run.results.flatMap((r) => r.outranked),
      escalated: run.results.flatMap((r) => r.modas.filter((m) => m.escalated).map((m) => m.modaId)),
      fired: run.results.flatMap((r) => r.fired),
      scores: run.results.flatMap((r) => r.modas.map((m) => ({ modaId: m.modaId, score: m.score, line: m.line }))),
      votes: run.results.filter((r) => r.depth === 0).flatMap((r) => r.modas.filter((m) => m.fate === "woken").map((m) => ({ modaId: m.modaId, votes: m.votes }))),
      readers: run.readers,
      proposals: run.proposals.map((p) => ({ modaId: p.modaId, readerId: p.readerId, kind: p.kind, text: p.text })),
      caps: run.caps,
      notRun: run.results.flatMap((r) => r.notRun),
      depth: run.depth,
    },
  }
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Drops trace lines older than the window. Same address and day keeps the last line (idempotent re-runs). */
export function compactTrace(entries: readonly TraceEntry[], today: string, days = TRACE_DAYS): TraceEntry[] {
  const from = addDays(today, -(days - 1))
  const byKey = new Map<string, TraceEntry>()
  for (const e of entries) if (e.day >= from) byKey.set(`${e.address}|${e.day}`, e)
  return [...byKey.values()]
}

export function compactDaily(daily: DailyCounts, today: string, days = TRACE_DAYS): DailyCounts {
  const from = addDays(today, -(days - 1))
  return Object.fromEntries(Object.entries(daily).filter(([d]) => d >= from))
}

/**
 * Each sensor's fired rate: rows it fired on over rows in its scope, over the window. A sensor with an empty scope
 * reads every source.
 */
export function baseRates(
  daily: DailyCounts,
  sensors: readonly { id: string; scope: readonly string[] }[],
  today: string,
  days = TRACE_DAYS,
): Map<string, number> {
  const from = addDays(today, -(days - 1))
  const out = new Map<string, number>()
  const inWindow = Object.entries(daily).filter(([d]) => d >= from && d <= today)
  for (const s of sensors) {
    let rows = 0
    let fired = 0
    for (const [, bySource] of inWindow) {
      for (const [source, c] of Object.entries(bySource)) {
        if (s.scope.length && !s.scope.includes(source)) continue
        rows += c.rows
        fired += c.fired[s.id] ?? 0
      }
    }
    if (rows > 0) out.set(s.id, fired / rows)
  }
  return out
}

interface TraceState {
  entries: TraceEntry[]
  daily: DailyCounts
  /** Address plus day already counted, so the same row twice is counted once. */
  counted: Record<string, true>
  record: (entry: TraceEntry, fired: readonly string[]) => void
  compact: (today: string) => void
  clear: () => void
}

export const useActivationTraceStore = create<TraceState>()(
  persist(
    (set) => ({
      entries: [],
      daily: {},
      counted: {},
      record: (entry, fired) =>
        set((s) => {
          const key = `${entry.address}|${entry.day}`
          const entries = [...s.entries.filter((e) => `${e.address}|${e.day}` !== key), entry]
          if (s.counted[key]) return { entries }
          const day = { ...(s.daily[entry.day] ?? {}) }
          const was = day[entry.source] ?? { rows: 0, fired: {} }
          const nextFired = { ...was.fired }
          for (const id of new Set(fired)) nextFired[id] = (nextFired[id] ?? 0) + 1
          day[entry.source] = { rows: was.rows + 1, fired: nextFired }
          return { entries, daily: { ...s.daily, [entry.day]: day }, counted: { ...s.counted, [key]: true } }
        }),
      compact: (today) =>
        set((s) => {
          const entries = compactTrace(s.entries, today)
          const daily = compactDaily(s.daily, today)
          const from = Object.keys(daily).sort()[0] ?? today
          const counted = Object.fromEntries(Object.entries(s.counted).filter(([k]) => k.slice(k.lastIndexOf("|") + 1) >= from))
          return { entries, daily, counted }
        }),
      clear: () => set({ entries: [], daily: {}, counted: {} }),
    }),
    { name: persistKey("modas-activation-trace"), storage: createCogsJSONStorage(), version: 1, migrate: keepPersisted<TraceState> },
  ),
)
