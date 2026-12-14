/**
 * lib/blind-map/live.ts — The blind map from the live stores, for answers that say when they lean on a blind area
 *
 * Reads every item (non-claims are skipped) and `BLIND_WINDOW_DAYS` of the Stream for the heartbeat, and keeps the
 * map for a minute so one chat turn reads once. Never throws into a chat turn: a failed read is null.
 */
"use client"

import { formatLocalDateKey } from "@/lib/date-utils"
import { liveStreamRange } from "@/lib/stream/read"
import { heartbeat } from "@/lib/stream/stream"
import { useTaskStore } from "@/lib/task-store"
import { blindMap, type BlindMap } from "./map"

/** Days of Stream behind the gaps. The same window the open loops read, so a loop answer and its gap note agree. */
export const BLIND_WINDOW_DAYS = 120
const DAY_MS = 86_400_000

let cache: { at: number; map: BlindMap } | null = null

/** Drop the minute's cache (tests, or after a bulk write). */
export function forgetBlindMapCache() {
  cache = null
}

export function liveBlindMap(now = new Date()): BlindMap | null {
  if (cache && Math.abs(now.getTime() - cache.at) < 60_000) return cache.map
  try {
    const tasks = useTaskStore.getState().tasks
    const from = formatLocalDateKey(new Date(now.getTime() - BLIND_WINDOW_DAYS * DAY_MS))
    const beats = heartbeat(liveStreamRange(from, formatLocalDateKey(now)))
    const map = blindMap(tasks, now, { sources: tasks, beats })
    cache = { at: now.getTime(), map }
    return map
  } catch (e) {
    console.warn("[blind-map] read", e)
    return null
  }
}
