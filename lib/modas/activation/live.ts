/**
 * lib/modas/activation/live.ts — Run activation on a live row from the stores, behind the switch
 *
 * M5. `off` (the default) does nothing. `shadow` activates the row, runs the readers, and writes only the trace and
 * the sensors' `fired` counts; nothing is placed, and readers keep running on the old path. `on` behaves as shadow
 * until placement through activation is wired (**Planned**: after the Told port and the shadow report's exit
 * criteria). No model is called here: day time allows sensors and code readers only. Never throws into a caller.
 */
"use client"

import { useTaskStore } from "@/lib/task-store"
import { currentModas } from "@/lib/modas/moda-run"
import { useSensorCountsStore } from "@/lib/modas/sensors/counters"
import { currentSensors } from "@/lib/modas/sensors/sensor-run"
import type { Moda } from "@/lib/modas/moda-type"
import type { Sensor } from "@/lib/modas/sensors/sensor-type"
import { DEFAULT_READERS } from "./readers"
import { runActivation, type ActivationRun } from "./run"
import { currentActivationSettings } from "./settings"
import { baseRates, traceEntryOf, useActivationTraceStore } from "./trace"
import type { ActivationRow } from "./types"

/** Names for every moda subject and every entity sensor: the item's title, lower-cased. */
export function namesFor(
  items: readonly { id: string; title?: string }[],
  modas: readonly Moda[],
  sensors: readonly Sensor[],
): Record<string, string[]> {
  const want = new Set<string>()
  for (const m of modas) if (m.subject) want.add(m.subject)
  for (const s of sensors) if (s.kind === "entity" && s.spec.trim()) want.add(s.spec.trim())
  const out: Record<string, string[]> = {}
  for (const item of items) {
    if (!want.has(item.id)) continue
    const title = (item.title ?? "").trim().toLowerCase()
    if (title) out[item.id] = [title]
  }
  return out
}

export function activateLiveRow(row: ActivationRow): ActivationRun | null {
  try {
    const settings = currentActivationSettings()
    if (settings.mode === "off") return null
    const sensors = currentSensors()
    const modas = currentModas()
    if (!sensors.length) return null
    const trace = useActivationTraceStore.getState()
    const rates = baseRates(trace.daily, sensors, row.day)
    const names = namesFor(useTaskStore.getState().tasks, modas, sensors)
    const run = runActivation(row, { sensors, modas, settings, rates, names }, { readers: DEFAULT_READERS, allowModel: false })
    const fired = run.results[0]?.fired ?? []
    const firstTime = !trace.counted[`${row.address}|${row.day}`]
    trace.record(traceEntryOf(run, row, settings.mode), fired.map((f) => f.sensorId))
    if (firstTime) {
      const bySensor = new Map(sensors.map((s) => [s.id, s]))
      for (const f of fired) {
        const s = bySensor.get(f.sensorId)
        if (s) useSensorCountsStore.getState().countFired(s, row.at)
      }
    }
    return run
  } catch (e) {
    console.warn("[modas] activation", e)
    return null
  }
}

function localDay(iso: string): string | null {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

/** A BIM chat line you said, as the Stream's chat row (`lib/stream/stream.ts` `chatRows`). */
export function chatLineRow(line: { id: string; at: string; who: string; text: string; waiting?: boolean }): ActivationRow | null {
  if (line.who !== "you" || line.waiting || !line.text.trim()) return null
  const day = localDay(line.at)
  if (!day) return null
  return { address: `message:bim:${line.id}`, source: "chat", order: "said", day, at: new Date(line.at).toISOString(), text: line.text.replace(/\s+/g, " ").trim() }
}
