/**
 * lib/open-loops/run.ts — Loops from the live stores, the Loop keeper, and cues on send
 *
 * `liveLoops` reads `LOOP_WINDOW_DAYS` of the Stream in one pass and your decisions, and keeps the answer for a
 * minute so a chat turn, a cue and an answer share one read. The keeper runs at most once a day, on the first
 * read. `cueOnSend` is called by `useBimChatStore.send` after BIM's reply. Never throws into a chat turn.
 */
"use client"

import { formatLocalDateKey } from "@/lib/date-utils"
import { questionShaped } from "@/lib/self-ask/read"
import { liveStreamRange } from "@/lib/stream/read"
import { cueLine, cuesFor } from "./cues"
import { keepLoops, liveDecisions, useLoopReadersStore } from "./keep"
import { readLoops, type OpenLoop } from "./loops"

/** Days of Stream the loops read. Long enough for a "need to" to fade (90 days) and a want to close (120). */
export const LOOP_WINDOW_DAYS = 120
const DAY_MS = 86_400_000

let cache: { at: number; loops: OpenLoop[] } | null = null
let keptOn = ""

/** Drop the minute's cache, after a decision. */
export function forgetLoopCache() {
  cache = null
}

export function liveLoops(now = new Date()): OpenLoop[] {
  if (cache && Math.abs(now.getTime() - cache.at) < 60_000) return cache.loops
  try {
    const from = formatLocalDateKey(new Date(now.getTime() - LOOP_WINDOW_DAYS * DAY_MS))
    const loops = readLoops([...liveStreamRange(from, formatLocalDateKey(now)).values()].flat(), now, liveDecisions())
    cache = { at: now.getTime(), loops }
    const today = formatLocalDateKey(now)
    if (keptOn !== today) {
      keptOn = today
      keepLoops(loops, now)
    }
    return loops
  } catch (e) {
    console.warn("[open-loops] read", e)
    return []
  }
}

/**
 * One line you just sent in BIM chat. Returns what BIM adds (its text and the lines that opened the loop), or null.
 * Questions are left alone: the answer already reads loops. Marks the loop brought back today.
 */
export function cueOnSend(line: { id: string; text: string }, now = new Date()): { text: string; evidence: string[] } | null {
  try {
    const readers = useLoopReadersStore.getState()
    if (!readers.cues || !line.text.trim() || questionShaped(line.text)) return null
    const today = formatLocalDateKey(now)
    const seen = new Set(Object.entries(readers.cued).filter(([, d]) => d === today).map(([k]) => k))
    const [cue] = cuesFor(liveLoops(now), { text: line.text, address: `message:bim:${line.id}` }, seen)
    if (!cue) return null
    readers.markCued([cue.loop.key], today)
    return { text: cueLine(cue, now), evidence: cue.loop.mentions.map((m) => m.address) }
  } catch (e) {
    console.warn("[open-loops] cue", e)
    return null
  }
}
