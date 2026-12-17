/**
 * lib/follow-through/live-cues.ts — The day facts a held guess cannot read from the ledger
 *
 * Calendar minutes (only while that source is on), location blocks, Health sleep, and the
 * current episodes. Pure counting stays in `predict.ts`. A throw in a store leaves the
 * caller with an empty bag, and the known flags stay off.
 */
"use client"

import { formatLocalDateKey } from "@/lib/date-utils"
import { addDays } from "@/lib/episodes/detect"
import { currentEpisodes, episodeThreshold, useEpisodesStore } from "@/lib/episodes/store"
import { useHealthImportStore } from "@/lib/phone-sync/health-store"
import { liveStreamRange } from "@/lib/stream/read"
import { useStreamSourcesStore } from "@/lib/stream/sources-store"
import type { PlaceSpan, PredictCues } from "./predict"

const LOOKBACK_DAYS = 120
/** Same class rule as `isPlace` in `lib/episodes/signals.ts`. */
const PLACE = /location|gps|place/i
const MAX_SLEEP = 20 * 60

/** Cues for a hold or a nightly fit. Empty when a store cannot be read. */
export function livePredictCues(now = new Date()): PredictCues {
  const to = formatLocalDateKey(now)
  const from = addDays(to, -(LOOKBACK_DAYS - 1))
  const range = liveStreamRange(from, to)
  const cues: PredictCues = {}
  if (useStreamSourcesStore.getState().calendar) {
    const minutes: Record<string, number> = {}
    for (const [day, rows] of range) {
      let n = 0
      for (const r of rows) {
        if (r.source !== "calendar" || r.startMin == null || r.endMin == null) continue
        n += Math.max(0, r.endMin - r.startMin)
      }
      minutes[day] = n
    }
    cues.calendar = { minutes }
  }
  const places: PlaceSpan[] = []
  for (const [, rows] of range) {
    for (const r of rows) {
      if (r.source !== "block" || r.machine || r.startMin == null) continue
      if (!PLACE.test(r.kind ?? "")) continue
      const name = r.text.split(" · ")[0]?.trim() ?? ""
      if (!name) continue
      places.push({ day: r.day, startMin: r.startMin, endMin: r.endMin ?? r.startMin, name })
    }
  }
  if (places.length) cues.places = places
  const sleepMin: Record<string, number> = {}
  for (const [date, night] of Object.entries(useHealthImportStore.getState().nights)) {
    if (typeof night?.sleptMin !== "number" || typeof night.wokeMin !== "number") continue
    const span = night.wokeMin - night.sleptMin
    if (span >= 1 && span <= MAX_SLEEP) sleepMin[date] = span
  }
  if (Object.keys(sleepMin).length) cues.sleepMin = sleepMin
  const episodes = useEpisodesStore.getState()
  if (episodes.enabled && episodes.lastRunDay) {
    cues.episode = {
      episodes: currentEpisodes(episodes),
      lastLooked: episodes.lastRunDay,
      scores: episodes.scores,
      threshold: episodeThreshold(),
    }
  }
  return cues
}
