/**
 * lib/episodes/signals.ts — One day's Stream rows as Episode signals (pure)
 *
 * Reads sleep and wake from sleep blocks, places from Location blocks, spend from spend rows, people from texts and
 * calendar rows, and which pens hold the hours from the other time blocks. Law 12: each signal is read only when
 * its source was live that day by the heartbeat (`sourceLive`). A dead phone gives no values, never zero.
 * Which blocks are sleep, places, or sensors is a class rule on the block's generator or scope, never a pen name
 * from one life.
 */
import { sourceLive, type SourceBeat, type StreamRow } from "@/lib/stream/stream"
import type { DaySignals } from "./types"

const SLEEP = /sleep/i
const PLACE = /location|gps|place/i
/** Sensor blocks that say nothing about which pens hold the hours. */
const SENSOR = /sleep|screen|phone|location|gps|place|call/i

/** The pen part of a block row's text ("Work · Draft" → "Work"). */
export function penOf(row: Pick<StreamRow, "text">): string {
  return row.text.split(" · ")[0]!.trim()
}

const minutes = (row: StreamRow): number => Math.max(0, (row.endMin ?? row.startMin ?? 0) - (row.startMin ?? 0))

function isSleep(row: StreamRow): boolean {
  return SLEEP.test(row.kind ?? "") || SLEEP.test(penOf(row))
}

function isPlace(row: StreamRow): boolean {
  return PLACE.test(row.kind ?? "")
}

function add(map: Map<string, number>, key: string, n: number): void {
  if (key && n > 0) map.set(key, (map.get(key) ?? 0) + n)
}

/** Signals for one day. `beats` is the heartbeat over the range (`heartbeat(byDay)`). */
export function daySignals(day: string, rows: readonly StreamRow[], beats: readonly SourceBeat[]): DaySignals {
  const out: DaySignals = { day }
  const blocksLive = sourceLive(beats, "block", day)
  if (blocksLive) {
    const blocks = rows.filter((r) => r.source === "block" && !r.machine && r.startMin != null)
    const sleep = blocks.filter(isSleep)
    if (sleep.length) {
      out.sleep = sleep.reduce((n, r) => n + minutes(r), 0)
      const ends = sleep.map((r) => r.endMin ?? 0).filter((m) => m >= 180 && m <= 900)
      if (ends.length) out.wake = Math.max(...ends)
      const late = sleep.map((r) => r.startMin!).filter((m) => m >= 1080)
      const early = sleep.map((r) => r.startMin!).filter((m) => m < 360)
      if (late.length) out.bed = Math.max(...late)
      else if (early.length) out.bed = Math.min(...early) + 1440
    }
    const places = new Map<string, number>()
    for (const r of blocks) if (isPlace(r)) add(places, penOf(r), minutes(r))
    if (places.size) out.places = places
    const pens = new Map<string, number>()
    for (const r of blocks) if (!SENSOR.test(r.kind ?? "") && !isSleep(r)) add(pens, penOf(r), minutes(r))
    if (pens.size) out.pens = pens
  }
  if (sourceLive(beats, "spend", day)) {
    out.spend = rows.filter((r) => r.source === "spend").reduce((n, r) => n + (r.cents ?? 0), 0)
  }
  const textsLive = sourceLive(beats, "text", day)
  const calendarLive = sourceLive(beats, "calendar", day)
  if (textsLive || calendarLive) {
    const people = new Set<string>()
    for (const r of rows) {
      if ((r.source === "text" && textsLive) || (r.source === "calendar" && calendarLive)) {
        if (r.with?.trim()) people.add(r.with.trim())
      }
    }
    out.people = people
  }
  return out
}
