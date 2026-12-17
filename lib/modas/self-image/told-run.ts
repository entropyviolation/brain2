/**
 * lib/modas/self-image/told-run.ts — Run the Told reader on BIM chat lines and place what it finds
 *
 * Called by `useBimChatStore.send` for each line you send, and by the Self-image view for every chat line on the
 * device. Placing is idempotent: a sentence already held is fed (new reason, wider seen span), a rejected one stays
 * a tombstone. Off in `useSelfImageReadersStore` writes nothing.
 *
 * Since M4 the reader seeds its patterns as sensors once per person and reads with the live ones
 * (`told-sensors.ts`). A sensor that matched counts one `fired` in `lib/modas/sensors/counters.ts`, only for a line
 * just sent: the view's replay of every chat line would count the same row again on each open.
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { stripSecretsDeep } from "@/lib/secrets"
import { placeClaim } from "@/lib/modas/self-image/place"
import { toldProposal, toldReads, type ToldChatLine } from "@/lib/modas/self-image/told"
import { ensureToldSensors, toldPatternsFrom } from "@/lib/modas/self-image/told-sensors"
import { useSensorCountsStore } from "@/lib/modas/sensors/counters"
import { currentSensors } from "@/lib/modas/sensors/sensor-run"
import { useTaskStore } from "@/lib/task-store"
import { activateLiveRow, chatLineRow } from "@/lib/modas/activation/live"

interface ReadersState {
  /** The Told reader: lines you say about yourself in BIM chat become told claims. */
  told: boolean
  setTold: (on: boolean) => void
}

export const useSelfImageReadersStore = create<ReadersState>()(
  persist(
    (set) => ({
      told: true,
      setTold: (on) => set({ told: on }),
    }),
    { name: persistKey("self-image-readers"), storage: createCogsJSONStorage(), version: 1 },
  ),
)

export interface ToldRunCount {
  read: number
  placed: number
  fed: number
  same: number
  refused: number
  tombstone: number
}

/** Place every told claim in these lines. Secrets are stripped first. `count` marks fired sensors (a line just sent). */
export function placeToldFromLines(lines: readonly ToldChatLine[], now = new Date(), opts: { count?: boolean } = {}): ToldRunCount {
  const count: ToldRunCount = { read: 0, placed: 0, fed: 0, same: 0, refused: 0, tombstone: 0 }
  ensureToldSensors(now)
  const patterns = toldPatternsFrom(useTaskStore.getState().tasks) ?? undefined
  const reads = toldReads(stripSecretsDeep([...lines]), patterns)
  const sensors = new Map(currentSensors().map((s) => [s.id, s]))
  if (opts.count && reads.some((r) => r.read.sensorId)) {
    for (const { line, read } of reads) {
      const s = read.sensorId ? sensors.get(read.sensorId) : undefined
      if (s) useSensorCountsStore.getState().countFired(s, line.at)
    }
  }
  for (const r of reads) {
    count.read += 1
    const sensor = r.read.sensorId ? sensors.get(r.read.sensorId) : undefined
    const proposal = toldProposal(r)
    const done = placeClaim(sensor ? { ...proposal, viaSensors: [{ sensorId: sensor.id, version: sensor.version }] } : proposal, now)
    if (done.kind === "new") count.placed += 1
    else if (done.kind === "feed") count.fed += 1
    else if (done.kind === "same") count.same += 1
    else if (done.kind === "tombstone") count.tombstone += 1
    else count.refused += 1
  }
  return count
}

/** One line just sent. Never throws into the chat turn. */
export function readToldOnSend(line: ToldChatLine): void {
  try {
    if (useSelfImageReadersStore.getState().told) placeToldFromLines([line], new Date(), { count: true })
  } catch (e) {
    console.warn("[self-image] told reader", e)
  }
  // M5 shadow: activation sees the line after the seeds exist and writes only its trace. Off by default; it never
  // changes what Told places, and the Told path above is what counts fired sensors.
  const row = chatLineRow(stripSecretsDeep(line))
  if (row) activateLiveRow(row)
}
