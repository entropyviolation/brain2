// @vitest-environment jsdom
/**
 * The Told reader's patterns as seed sensors (M4, second part). Golden turns use approved example names only.
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetLocalStorage } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import { CLAIM_TYPE_ID } from "@/lib/modas/claim-type"
import { SELF } from "@/lib/modas/moda-type"
import { readSensor, SENSOR_ATTR, SENSOR_TYPE_ID } from "@/lib/modas/sensors/sensor-type"
import { countsOf, useSensorCountsStore } from "@/lib/modas/sensors/counters"
import { currentSensors, setSensorOn } from "@/lib/modas/sensors/sensor-run"
import { readToldLine, readToldSentence, TOLD_PATTERNS } from "./told"
import { ensureToldSensors, toldPatternsFrom, toldSeedId, toldSeeds } from "./told-sensors"
import { placeToldFromLines, readToldOnSend, useSelfImageReadersStore } from "./told-run"

const at = new Date(2026, 11, 14, 9).toISOString()
const tasks = () => useTaskStore.getState().tasks
const claims = () => tasks().filter((t) => t.type === CLAIM_TYPE_ID)

/** One golden turn per seed, with an approved example name, and a second phrasing. */
const GOLDEN: { key: string; kind: string; lines: [string, string] }[] = [
  { key: "dislikes", kind: "dislikes", lines: ["I can't stand waiting in line with Carl Jung", "I really hate cold coffee"] },
  { key: "likes", kind: "likes", lines: ["I love reading Ada Lovelace's notes", "I'm into long walks after dinner"] },
  { key: "wants", kind: "wants", lines: ["I want a signed print of Marilyn Monroe", "I'm saving up for a film camera"] },
  { key: "values", kind: "values", lines: ["I care deeply about what Ada Lovelace started", "I believe in second chances"] },
  { key: "values-matters", kind: "values", lines: ["Writing letters like Carl Jung matters to me", "Keeping promises really matters a lot to me"] },
  { key: "values-what-matters", kind: "values", lines: ["What matters most to me is a quiet morning with Marilyn Monroe films", "what matters to me is a calm home"] },
  { key: "pattern", kind: "pattern", lines: ["I always quote Marilyn Monroe at parties", "I tend to walk to work"] },
]

/** Lines the code patterns read or refuse, to check the sensors give the same answer. */
const CORPUS = [
  ...GOLDEN.flatMap((g) => g.lines),
  "I don't really like coffee",
  "i'd love to visit Lisbon",
  "I want you to remind me at 5",
  "I love that",
  "do I like coffee?",
  "I want to go to bed",
  "I love the font in the chat",
  "I want the blue one instead",
  "logged coffee. Honestly I love oat milk! I hate mornings",
]

beforeEach(() => {
  resetLocalStorage()
  useTaskStore.setState({ tasks: [] })
  useSelfImageReadersStore.setState({ told: true })
  useSensorCountsStore.setState(useSensorCountsStore.getInitialState(), true)
})

describe("Told seed sensors", () => {
  it("are the code patterns, in order, with the same source and flags", () => {
    const seeds = toldSeeds("2026-12-14").map((s) => readSensor({ ...s, type: SENSOR_TYPE_ID })!)
    expect(seeds.map((s) => s.id)).toEqual(TOLD_PATTERNS.map((p) => toldSeedId(p.key)))
    seeds.forEach((s, i) => {
      expect(s.spec).toBe(TOLD_PATTERNS[i]!.re.source)
      expect(s.flags).toBe("i")
      expect(s).toMatchObject({ kind: "pattern", family: TOLD_PATTERNS[i]!.kind, scope: ["chat"], by: "seed", status: "live", machine: false })
      expect(s.targets).toEqual([{ modaId: SELF, weight: 0.8, a: 4, b: 1 }])
    })
  })

  it("are written once per person; a deleted seed stays gone", () => {
    expect(toldPatternsFrom(tasks())).toBeNull()
    expect(ensureToldSensors()).toBe(TOLD_PATTERNS.length)
    expect(ensureToldSensors()).toBe(0)
    useTaskStore.setState({ tasks: tasks().filter((t) => t.id !== toldSeedId("likes")) })
    expect(ensureToldSensors()).toBe(0)
    expect(toldPatternsFrom(tasks())!.map((p) => p.sensorId)).not.toContain(toldSeedId("likes"))
  })

  it("read every line exactly as the code patterns do", () => {
    ensureToldSensors()
    const patterns = toldPatternsFrom(tasks())!
    for (const line of CORPUS) {
      const viaCode = readToldLine(line)
      const viaSensors = readToldLine(line, patterns).map(({ sensorId: _drop, ...r }) => r)
      expect(viaSensors).toEqual(viaCode)
    }
  })

  it.each(GOLDEN)("golden turn: $key", ({ key, kind, lines }) => {
    ensureToldSensors()
    const patterns = toldPatternsFrom(tasks())!
    for (const line of lines) {
      if (key === "values-what-matters") {
        // The seed matches, but the question guard runs first: a line opening with "what" is never read, by the
        // code patterns or the sensors. Kept as it was; see the lib/modas README.
        expect(patterns.find((p) => p.sensorId === toldSeedId(key))!.re.test(line)).toBe(true)
        expect(readToldSentence(line, patterns)).toBeNull()
        expect(readToldSentence(line)).toBeNull()
      } else expect(readToldSentence(line, patterns)).toMatchObject({ kind, sensorId: toldSeedId(key) })
    }
  })

  it("a switched-off sensor stops its pattern; the others still read", () => {
    ensureToldSensors()
    setSensorOn(toldSeedId("likes"), false)
    const patterns = toldPatternsFrom(tasks())!
    expect(readToldSentence("I love reading Ada Lovelace's notes", patterns)).toBeNull()
    expect(readToldSentence("I really hate cold coffee", patterns)?.kind).toBe("dislikes")
    placeToldFromLines([{ id: "l1", at, who: "you", text: "I love oat milk. I hate mornings" }])
    expect(claims().map((c) => c.title)).toEqual(["I hate mornings"])
  })

  it("an edited spec reads with the new pattern; one that does not compile reads nothing", () => {
    ensureToldSensors()
    const id = toldSeedId("pattern")
    const item = tasks().find((t) => t.id === id)!
    useTaskStore.setState({ tasks: tasks().map((t) => (t.id === id ? { ...item, attributes: { ...item.attributes, [SENSOR_ATTR.spec]: "^i (always|daily)\\s+(.+)$" } } : t)) })
    expect(readToldSentence("I daily stretch at noon", toldPatternsFrom(tasks())!)?.kind).toBe("pattern")
    useTaskStore.setState({ tasks: tasks().map((t) => (t.id === id ? { ...item, attributes: { ...item.attributes, [SENSOR_ATTR.spec]: "^i (always" } } : t)) })
    expect(toldPatternsFrom(tasks())!.map((p) => p.sensorId)).not.toContain(id)
  })
})

describe("the Told run counts fired sensors", () => {
  it("a line just sent counts one fired on the sensor that matched", () => {
    readToldOnSend({ id: "l1", at, who: "you", text: "I always quote Marilyn Monroe at parties" })
    const s = currentSensors().find((x) => x.id === toldSeedId("pattern"))!
    expect(countsOf(useSensorCountsStore.getState().counts, s, SELF)).toMatchObject({ fired: 1, firedLast: at, hits: 0 })
    expect(claims()).toHaveLength(1)
  })

  it("the view's replay of chat lines counts nothing", () => {
    placeToldFromLines([{ id: "l1", at, who: "you", text: "I always quote Marilyn Monroe at parties" }])
    expect(useSensorCountsStore.getState().counts).toEqual({})
    expect(claims()).toHaveLength(1)
  })
})
