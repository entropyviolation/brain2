/**
 * lib/modas/sensors/sensor-run.ts — Read the person's sensors from the item store, and edit them through the item door
 *
 * M4. Every write goes through `commitItemEdit` as one undo step, so the ledger names who changed a sensor. A person
 * can switch any sensor off (law 10: see and switch off every reader) and set a target's weight. Accepting a
 * proposed sensor clears `machine`. No sensor is seeded here: the Told reader's patterns become seed sensors in a
 * follow-up (**Planned**, after M1b).
 */
"use client"

import { runAsAction } from "@/lib/action-history"
import { commitItemEdit } from "@/lib/commit-item-edit"
import type { ItemWriteAttribution } from "@/lib/item-write-source"
import { useTaskStore } from "@/lib/task-store"
import { listSensors, readSensor, sensorEdit, SENSOR_ATTR, type Sensor } from "./sensor-type"

export const SENSOR_WRITER: ItemWriteAttribution = { surface: "bim", name: "Sensors" }

export function currentSensors(): Sensor[] {
  return listSensors(useTaskStore.getState().tasks)
}

function write(id: string, label: string, patch: Record<string, unknown>): boolean {
  const item = useTaskStore.getState().tasks.find((t) => t.id === id)
  if (!item || !Object.keys(patch).length) return false
  runAsAction(label, () => commitItemEdit(id, { attributes: { ...(item.attributes ?? {}), ...patch } }, SENSOR_WRITER, "recorded"))
  return true
}

function sensorById(id: string): Sensor | null {
  const item = useTaskStore.getState().tasks.find((t) => t.id === id)
  return item ? readSensor(item) : null
}

/** On is `live`, off is `retired`. A proposed sensor switched on is accepted: `machine` clears. */
export function setSensorOn(id: string, on: boolean): boolean {
  const s = sensorById(id)
  if (!s) return false
  const patch: Record<string, unknown> = sensorEdit(s, { status: on ? "live" : "retired" })
  if (on && s.machine) patch[SENSOR_ATTR.machine] = false
  return write(id, `${on ? "Switch on" : "Switch off"}: ${s.title}`, patch)
}

/** Sets one target's weight (0 to 1). Bumps `version`, so counts start fresh for the new weight. */
export function setTargetWeight(id: string, modaId: string, weight: number): boolean {
  const s = sensorById(id)
  if (!s || !Number.isFinite(weight)) return false
  const w = Math.max(0, Math.min(1, weight))
  const targets = s.targets.map((t) => (t.modaId === modaId ? { ...t, weight: w } : t))
  return write(id, `Weight: ${s.title}`, sensorEdit(s, { targets }))
}
