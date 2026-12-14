/**
 * lib/modas/sensors/sensor-run.ts — Read the person's sensors from the item store, and edit them through the item door
 *
 * M4. Every write goes through `commitItemEdit` as one undo step, so the ledger names who changed a sensor. A person
 * can switch any sensor off (law 10: see and switch off every reader) and set a target's weight. Accepting a
 * proposed sensor clears `machine`. `addSensor` is the one door for a new sensor (seeds use it:
 * `lib/modas/self-image/told-sensors.ts`).
 */
"use client"

import { runAsAction } from "@/lib/action-history"
import { commitItemEdit } from "@/lib/commit-item-edit"
import { useItemTypeStore } from "@/lib/item-type-store"
import { withItemWriteSource, type ItemWriteAttribution } from "@/lib/item-write-source"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { useSensorCountsStore } from "./counters"
import { listSensors, readSensor, sensorEdit, SENSOR_ATTR, SENSOR_TYPE_ID, type Sensor, type SensorTarget } from "./sensor-type"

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
  // A weight a person sets is theirs: the nightly step leaves it alone until they unpin it (M6).
  useSensorCountsStore.getState().pin(id, modaId)
  return write(id, `Weight: ${s.title}`, sensorEdit(s, { targets }))
}

/** The nightly weight step's door (M6): new targets for one sensor, one undo step, `version` bumped. */
export function applyLearnedTargets(id: string, targets: SensorTarget[]): boolean {
  const s = sensorById(id)
  if (!s) return false
  return write(id, `Learned weights: ${s.title}`, sensorEdit(s, { targets }))
}

/** Writes a new sensor Item (the types are seeded first). Returns false when the id is taken. */
export function addSensor(id: string, title: string, attributes: Task["attributes"], now = new Date()): boolean {
  if (useTaskStore.getState().tasks.some((t) => t.id === id)) return false
  useItemTypeStore.getState().seedSelfImageTypes()
  const task = {
    id,
    title,
    description: "",
    type: SENSOR_TYPE_ID,
    stage: "list",
    estimatedDuration: 0,
    cognitiveLoad: 1,
    urgency: 1,
    importance: 1,
    dependencies: [],
    context: "@anywhere",
    entropy: 0,
    rewardValue: 0,
    completed: false,
    lists: [],
    allowPartialCompletion: false,
    minimumChunkSize: 0,
    createdAt: now,
    attributes,
    links: [],
  } as Task
  withItemWriteSource(SENSOR_WRITER, () => useTaskStore.getState().addTask(task, SENSOR_WRITER))
  return true
}
