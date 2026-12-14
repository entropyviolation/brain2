/**
 * lib/modas/self-image/told-sensors.ts — The Told reader's patterns as seed sensors, and back again
 *
 * M4, second part (`docs/MODELS_AND_SENSORS_PLAN.md`). Each pattern in `TOLD_PATTERNS` is a seed sensor per person:
 * kind `pattern`, the same regex source and flags, family the claim kind, scope `chat`, one target (`self`). The
 * reader then tries the person's live seed sensors in seed order, first match wins, and builds the claim as before.
 * A sensor switched off stops its pattern; an edited spec reads with the new pattern (a spec that does not compile is
 * skipped). With no seed sensor in the vault, the reader uses `TOLD_PATTERNS` as before.
 *
 * Seeding is once per person: when any Told seed exists, none is written again, so a seed a person deleted stays gone.
 * The guards in `told.ts` stay code. Sensors a person makes for the Told reader are **Planned**.
 */
"use client"

import { formatLocalDateKey } from "@/lib/date-utils"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { SELF } from "@/lib/modas/moda-type"
import { readSensor, sensorFields, sensorReads, SENSOR_TYPE_ID, type SensorItemLike } from "@/lib/modas/sensors/sensor-type"
import { addSensor } from "@/lib/modas/sensors/sensor-run"
import { TOLD_PATTERNS, type ToldPattern } from "./told"

export const TOLD_SEED_PREFIX = "sensor-told-"

export const toldSeedId = (key: string): string => `${TOLD_SEED_PREFIX}${key}`

const TITLE: Record<string, string> = {
  dislikes: "Told: I dislike …",
  likes: "Told: I like …",
  wants: "Told: I want …",
  values: "Told: I value …",
  "values-matters": "Told: … matters to me",
  "values-what-matters": "Told: what matters to me is …",
  pattern: "Told: I always / usually / never …",
}

/** The seed sensors, in reader order. Pure. */
export function toldSeeds(createdOn: string): { id: string; title: string; attributes: NonNullable<Task["attributes"]> }[] {
  return TOLD_PATTERNS.map((p) => ({
    id: toldSeedId(p.key),
    title: TITLE[p.key] ?? `Told: ${p.key}`,
    attributes: sensorFields({
      kind: "pattern",
      spec: p.re.source,
      flags: p.re.flags,
      targets: [{ modaId: SELF }],
      family: p.kind,
      scope: ["chat"],
      by: "seed",
      createdOn,
    }),
  }))
}

const isToldSeed = (t: SensorItemLike): boolean => t.type === SENSOR_TYPE_ID && t.id.startsWith(TOLD_SEED_PREFIX)

/** Writes the Told seed sensors once per person. Returns how many were written. */
export function ensureToldSensors(now = new Date()): number {
  if (useTaskStore.getState().tasks.some(isToldSeed)) return 0
  let n = 0
  for (const seed of toldSeeds(formatLocalDateKey(now))) if (addSensor(seed.id, seed.title, seed.attributes, now)) n += 1
  return n
}

/**
 * The patterns the reader should try, from the person's seed sensors, in seed order. `null` when no Told seed
 * exists (the reader falls back to `TOLD_PATTERNS`). Pure.
 */
export function toldPatternsFrom(items: readonly SensorItemLike[]): ToldPattern[] | null {
  const seeds = new Map(items.filter(isToldSeed).map((t) => [t.id, t]))
  if (!seeds.size) return null
  const out: ToldPattern[] = []
  for (const p of TOLD_PATTERNS) {
    const item = seeds.get(toldSeedId(p.key))
    const s = item ? readSensor(item) : null
    if (!s || s.status !== "live" || s.kind !== "pattern" || !sensorReads(s, "chat")) continue
    try {
      out.push({ kind: p.kind, re: new RegExp(s.spec, s.flags.replace(/[gy]/g, "")), sensorId: s.id })
    } catch {
      // A spec that does not compile reads nothing; the sheet still shows it.
    }
  }
  return out
}
