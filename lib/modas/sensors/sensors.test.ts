// @vitest-environment jsdom
/**
 * Sensor type, counters store, and the edits through the item door. Demo fiction: classes of line only.
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetLocalStorage } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { withSelfImageTypes } from "@/lib/modas/claim-type"
import { MODA_TYPE_ID, withModaTypes } from "@/lib/modas/moda-type"
import {
  formatTarget,
  listSensors,
  parseTarget,
  readSensor,
  sensorEdit,
  sensorFields,
  sensorReads,
  SENSOR_ATTR,
  SENSOR_TYPE_ID,
  withSensorTypes,
} from "./sensor-type"
import { counterKey, countsOf, EMPTY_COUNTS, targetMath, useSensorCountsStore } from "./counters"
import { currentSensors, setSensorOn, setTargetWeight } from "./sensor-run"

const ALWAYS = sensorFields({
  kind: "pattern",
  spec: String.raw`^i (always|usually|never)\s+(.+)$`,
  flags: "i",
  targets: [{ modaId: "self" }],
  family: "always-shape",
  scope: ["chat"],
  by: "seed",
  createdOn: "2026-12-14",
})

function sensorTask(id: string, title: string, attributes: Task["attributes"]): Task {
  return {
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
    createdAt: new Date(2026, 11, 14),
    attributes,
    links: [],
  } as Task
}

describe("sensor type", () => {
  it("is seeded once with the moda type, and appends fields a saved one lacks", () => {
    const once = withSelfImageTypes([])
    expect(once.filter((t) => t.id === SENSOR_TYPE_ID)).toHaveLength(1)
    expect(once.some((t) => t.id === MODA_TYPE_ID)).toBe(true)
    expect(withSelfImageTypes(once)).toEqual(once)
    expect(withModaTypes(once)).toBe(once)
    const thin = once.map((t) => (t.id === SENSOR_TYPE_ID ? { ...t, name: "Kept", attributes: t.attributes!.slice(0, 2) } : t))
    const grown = withSensorTypes(thin).find((t) => t.id === SENSOR_TYPE_ID)!
    expect(grown.name).toBe("Kept")
    expect(grown.attributes!.map((a) => a.id)).toContain(SENSOR_ATTR.version)
  })

  it("a seed sensor reads back live, version 1, with the seed prior on its target", () => {
    const s = readSensor({ id: "s1", title: "Always shape", type: SENSOR_TYPE_ID, attributes: ALWAYS })!
    expect(s).toMatchObject({ kind: "pattern", flags: "i", family: "always-shape", by: "seed", status: "live", version: 1, machine: false, layer: "pattern" })
    expect(s.targets).toEqual([{ modaId: "self", weight: 0.8, a: 4, b: 1 }])
    expect(new RegExp(s.spec, s.flags).test("I always walk after lunch")).toBe(true)
    expect(sensorReads(s, "chat")).toBe(true)
    expect(sensorReads(s, "spend")).toBe(false)
    expect(readSensor({ id: "x", type: "task" })).toBeNull()
  })

  it("a proposed sensor is machine-written, proposed, and starts neutral", () => {
    const f = sensorFields({ kind: "words", spec: "guitar\nstrings", targets: [{ modaId: "moda-guitar" }], by: "proposed", createdOn: "2026-12-14" })
    const s = readSensor({ id: "s2", type: SENSOR_TYPE_ID, attributes: f })!
    expect(s).toMatchObject({ status: "proposed", machine: true })
    expect(s.targets[0]).toEqual({ modaId: "moda-guitar", weight: 0.5, a: 2, b: 2 })
  })

  it("targets round-trip, clamp, and drop a duplicate moda", () => {
    expect(parseTarget("self|1.4|4|1", { a: 2, b: 2 })).toEqual({ modaId: "self", weight: 1, a: 4, b: 1 })
    expect(parseTarget("|0.5", { a: 2, b: 2 })).toBeNull()
    expect(formatTarget({ modaId: "self", weight: 0.75, a: 4, b: 1 })).toBe("self|0.75|4|1")
    const s = readSensor({ id: "s3", type: SENSOR_TYPE_ID, attributes: { ...ALWAYS, [SENSOR_ATTR.targets]: ["self|0.9", "self|0.1"] } })!
    expect(s.targets).toHaveLength(1)
    expect(s.targets[0]!.weight).toBe(0.9)
  })

  it("an edit to spec, targets or polarity bumps the version; status and family do not", () => {
    const s = readSensor({ id: "s1", type: SENSOR_TYPE_ID, attributes: ALWAYS })!
    expect(sensorEdit(s, { status: "retired" })).toEqual({ [SENSOR_ATTR.status]: "retired" })
    expect(sensorEdit(s, { family: "other" })[SENSOR_ATTR.version]).toBeUndefined()
    expect(sensorEdit(s, { polarity: "inhibit" })[SENSOR_ATTR.version]).toBe(2)
    expect(sensorEdit(s, { targets: [{ ...s.targets[0]!, weight: 0.6 }] })[SENSOR_ATTR.version]).toBe(2)
    expect(sensorEdit(s, { targets: s.targets })).toEqual({})
  })

  it("lists live first, then proposed, then retired", () => {
    const items = [
      { id: "r", title: "B", type: SENSOR_TYPE_ID, attributes: { ...ALWAYS, [SENSOR_ATTR.status]: "retired" } },
      { id: "p", title: "C", type: SENSOR_TYPE_ID, attributes: { ...ALWAYS, [SENSOR_ATTR.status]: "proposed" } },
      { id: "l", title: "A", type: SENSOR_TYPE_ID, attributes: ALWAYS },
      { id: "t", title: "Task", type: "task" },
    ]
    expect(listSensors(items).map((s) => s.id)).toEqual(["l", "p", "r"])
  })
})

describe("sensor counters", () => {
  beforeEach(() => {
    resetLocalStorage()
    useSensorCountsStore.setState(useSensorCountsStore.getInitialState(), true)
  })

  it("counts per sensor, target and version", () => {
    const sensor = { id: "s1", version: 1, targets: [{ modaId: "self", weight: 0.8, a: 4, b: 1 }, { modaId: "moda-ada", weight: 0.5, a: 2, b: 2 }] }
    const { countFired, countOutcome } = useSensorCountsStore.getState()
    countFired(sensor, "2026-12-14T09:00:00")
    countFired(sensor, "2026-12-13T09:00:00")
    countOutcome("s1", "self", 1, "hit")
    countOutcome("s1", "moda-ada", 1, "miss", 0.5)
    countOutcome("s1", "self", 1, "accepted", 0)
    const counts = useSensorCountsStore.getState().counts
    expect(countsOf(counts, sensor, "self")).toEqual({ ...EMPTY_COUNTS, fired: 2, hits: 1, firedLast: "2026-12-14T09:00:00" })
    expect(countsOf(counts, sensor, "moda-ada").misses).toBe(0.5)
    // A new version starts fresh.
    expect(countsOf(counts, { id: "s1", version: 2 }, "self")).toEqual(EMPTY_COUNTS)
    expect(Object.keys(counts)).toContain(counterKey("s1", "self", 1))
    useSensorCountsStore.getState().clearSensor("s1")
    expect(useSensorCountsStore.getState().counts).toEqual({})
  })

  it("the store is versioned with a migrate that keeps saved counts", () => {
    const opts = useSensorCountsStore.persist.getOptions()
    expect(opts.version).toBe(1)
    expect(opts.migrate?.({ counts: { k: EMPTY_COUNTS } }, 0)).toEqual({ counts: { k: EMPTY_COUNTS } })
  })

  it("the update rule holds the prior below the trial floor", () => {
    const few = targetMath({ a: 4, b: 1 }, { ...EMPTY_COUNTS, hits: 1, misses: 1 })
    expect(few.prior).toBe(0.8)
    expect(few.enough).toBe(false)
    expect(few.counted).toBeCloseTo(5 / 7)
    expect(few.line).toBe("(1 + 4) / (1 + 1 + 4 + 1) = 0.714")
    expect(targetMath({ a: 2, b: 2 }, { ...EMPTY_COUNTS, hits: 4, misses: 1 }).enough).toBe(true)
  })
})

describe("edits go through the item door", () => {
  beforeEach(() => {
    resetLocalStorage()
    useTaskStore.setState({ tasks: [sensorTask("s1", "Always shape", ALWAYS)] })
  })

  it("switches a sensor off and on, without a version bump", () => {
    expect(setSensorOn("s1", false)).toBe(true)
    expect(currentSensors()[0]).toMatchObject({ status: "retired", version: 1 })
    expect(setSensorOn("s1", true)).toBe(true)
    expect(currentSensors()[0]!.status).toBe("live")
    expect(setSensorOn("none", true)).toBe(false)
  })

  it("accepting a proposed sensor clears machine", () => {
    const f = sensorFields({ kind: "words", spec: "chord", targets: [{ modaId: "self" }], by: "proposed", createdOn: "2026-12-14" })
    useTaskStore.setState({ tasks: [sensorTask("p1", "Chord words", f)] })
    setSensorOn("p1", true)
    expect(currentSensors()[0]).toMatchObject({ status: "live", machine: false })
  })

  it("sets a target weight, clamped, and bumps the version", () => {
    expect(setTargetWeight("s1", "self", 1.7)).toBe(true)
    expect(currentSensors()[0]).toMatchObject({ version: 2, targets: [{ modaId: "self", weight: 1, a: 4, b: 1 }] })
    expect(setTargetWeight("s1", "self", 1)).toBe(false)
  })
})
