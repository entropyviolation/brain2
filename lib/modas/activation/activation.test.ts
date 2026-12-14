// @vitest-environment jsdom
/**
 * M5 activation: combiner, competition, inhibitors, base rates, re-entry, caps, trace, shadow mode.
 * Demo fiction only: names from the approved example list, classes of line.
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetLocalStorage } from "@/tests/test-utils"
import type { Moda } from "@/lib/modas/moda-type"
import { readSensor, sensorFields, type Sensor, type SensorTarget } from "@/lib/modas/sensors/sensor-type"
import { activate, type ActivateContext } from "./activate"
import { combine, specificity, termsOf } from "./combine"
import { fireSensor } from "./fire"
import { DEFAULT_READERS, SUBJECT_READER } from "./readers"
import { emptyBudget, runActivation } from "./run"
import { ACTIVATION_DEFAULTS, useActivationSettingsStore } from "./settings"
import { baseRates, compactTrace, traceEntryOf, useActivationTraceStore } from "./trace"
import { activateLiveRow, chatLineRow, namesFor } from "./live"
import type { ActivationRow, ModaReader } from "./types"

let n = 0
type SensorInput = Omit<Parameters<typeof sensorFields>[0], "kind" | "spec" | "by" | "createdOn" | "targets"> &
  Partial<Pick<Parameters<typeof sensorFields>[0], "kind" | "spec" | "by">> & { targets: ({ modaId: string } & Partial<SensorTarget>)[] }

function sensor(s: SensorInput): Sensor {
  n += 1
  const prior = { a: 4, b: 1 }
  const targets: SensorTarget[] = s.targets.map((t) => ({ a: prior.a, b: prior.b, weight: prior.a / (prior.a + prior.b), ...t }))
  const fields = sensorFields({ kind: "pattern", spec: "x", by: "told", createdOn: "2026-12-14", ...s, targets })
  return readSensor({ id: `s-${n}`, title: `sensor ${n}`, type: "sensor", attributes: fields })!
}

const SELF_MODA: Moda = { id: "m-self", title: "You", kind: "self", status: "active", by: "seeded", machine: false }
const ADA: Moda = { id: "m-ada", title: "Ada Lovelace", kind: "person", subject: "item-ada", status: "active", by: "named", machine: false }
const CARL: Moda = { id: "m-carl", title: "Carl Jung", kind: "person", subject: "item-carl", status: "active", by: "named", machine: false }
const MODAS = [SELF_MODA, ADA, CARL]
const NAMES = { "item-ada": ["ada lovelace", "ada"], "item-carl": ["carl jung", "carl"] }

function row(text: string, extra: Partial<ActivationRow> = {}): ActivationRow {
  return { address: `message:bim:${text.length}-${text.slice(0, 6)}`, source: "chat", order: "said", day: "2026-12-14", at: "2026-12-14T10:00:00.000Z", text, ...extra }
}

function ctx(sensors: Sensor[], extra: Partial<ActivateContext> = {}): ActivateContext {
  return { sensors, modas: MODAS, settings: { ...ACTIVATION_DEFAULTS, mode: "shadow" }, names: NAMES, ...extra }
}

describe("fire", () => {
  it("runs each kind", () => {
    const words = sensor({ kind: "words", spec: "tea\ncoffee", targets: [{ modaId: "self" }] })
    expect(fireSensor(words, row("tea and coffee"), { names: {} })).toEqual({ strength: 0.75 })
    const ent = sensor({ kind: "entity", spec: "item-ada", targets: [{ modaId: "m-ada" }] })
    expect(fireSensor(ent, row("lunch with Ada today"), { names: NAMES })).toEqual({ strength: 1 })
    expect(fireSensor(ent, row("adage"), { names: NAMES })).toBeNull()
    const src = sensor({ kind: "source", spec: "source=spend; centsOver=5000", targets: [{ modaId: "self" }] })
    expect(fireSensor(src, row("shop", { source: "spend", cents: 9000 }), { names: {} })).toEqual({ strength: 1 })
    expect(fireSensor(src, row("shop", { source: "spend", cents: 100 }), { names: {} })).toBeNull()
    const bad = sensor({ kind: "pattern", spec: "(", targets: [{ modaId: "self" }] })
    expect(fireSensor(bad, row("x"), { names: {} })).toEqual({ notRun: "bad pattern" })
    const learned = sensor({ kind: "learned", spec: "m", targets: [{ modaId: "self" }] })
    expect(fireSensor(learned, row("x"), { names: {} })).toHaveProperty("notRun")
  })
})

describe("combine", () => {
  it("a family of correlated sensors scores as its strongest member", () => {
    const fam = [0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.6].map((w, i) => ({
      sensorId: `f${i}`, version: 1, title: "", family: "always", polarity: "excite" as const, strength: 1, weight: w, firedRate: 0,
    }))
    const c = combine("m", termsOf(fam, 0.5))
    expect(c.score).toBeCloseTo(0.6)
    expect(c.families).toHaveLength(1)
    expect(c.families[0]!.members).toHaveLength(10)
  })

  it("an inhibitor lowers a score", () => {
    const v = termsOf(
      [
        { sensorId: "a", version: 1, title: "", family: "", polarity: "excite", strength: 1, weight: 0.8, firedRate: 0 },
        { sensorId: "q", version: 1, title: "", family: "", polarity: "inhibit", strength: 1, weight: 0.5, firedRate: 0.9 },
      ],
      0.5,
    )
    expect(combine("m", v).score).toBeCloseTo(0.4)
  })

  it("a sensor that fires on every row scores near zero", () => {
    expect(specificity(1, 0.5)).toBe(0)
    expect(specificity(0.05, 0.5)).toBeCloseTo(0.9)
    const v = termsOf([{ sensorId: "i", version: 1, title: "", family: "", polarity: "excite", strength: 1, weight: 1, firedRate: 0.95 }], 0.5)
    expect(combine("m", v).score).toBe(0)
  })
})

describe("activate", () => {
  it("one row wakes two modas", () => {
    const ada = sensor({ kind: "entity", spec: "item-ada", targets: [{ modaId: "m-ada", weight: 0.9 }] })
    const carl = sensor({ kind: "entity", spec: "item-carl", targets: [{ modaId: "m-carl", weight: 0.9 }] })
    const r = activate(row("Ada and Carl came over"), ctx([ada, carl]))
    expect(r.woken.sort()).toEqual(["m-ada", "m-carl"])
  })

  it("a `self` target resolves to the person's self moda; below notice wakes nothing", () => {
    const weak = sensor({ kind: "pattern", spec: "^i ", flags: "i", targets: [{ modaId: "self", weight: 0.3 }] })
    const r = activate(row("I went out"), ctx([weak]))
    expect(r.modas[0]!.modaId).toBe("m-self")
    expect(r.modas[0]!.fate).toBe("below")
    expect(r.woken).toEqual([])
  })

  it("competition keeps the top k and records the rest", () => {
    const s = sensor({
      kind: "pattern",
      spec: "x",
      targets: [{ modaId: "m-self", weight: 0.9 }, { modaId: "m-ada", weight: 0.8 }, { modaId: "m-carl", weight: 0.7 }],
    })
    const r = activate(row("x"), ctx([s], { settings: { ...ACTIVATION_DEFAULTS, topK: 2 } }))
    expect(r.woken).toEqual(["m-self", "m-ada"])
    expect(r.outranked).toEqual(["m-carl"])
  })

  it("escalates past the escalate threshold, per-moda overrides win", () => {
    const s = sensor({ kind: "pattern", spec: "x", targets: [{ modaId: "m-ada", weight: 0.85 }] })
    expect(activate(row("x"), ctx([s])).modas[0]!.escalated).toBe(true)
    const settings = { ...ACTIVATION_DEFAULTS, byModa: { "m-ada": { escalate: 0.9 } } }
    expect(activate(row("x"), ctx([s], { settings })).modas[0]!.escalated).toBe(false)
  })

  it("a composite fires only when its members co-fire", () => {
    const a = sensor({ kind: "words", spec: "guitar", targets: [] })
    const b = sensor({ kind: "words", spec: "shop", targets: [] })
    const both = sensor({ kind: "composite", spec: `${a.id}\n${b.id}`, targets: [{ modaId: "m-self", weight: 1 }] })
    const r = activate(row("guitar shop"), ctx([a, b, both]))
    // Fires at its weakest member: one word each, 1 - 0.5^1.
    expect(r.fired.find((f) => f.sensorId === both.id)?.strength).toBe(0.5)
    expect(r.woken).toEqual(["m-self"])
    expect(activate(row("guitar only"), ctx([a, b, both])).fired.map((f) => f.sensorId)).not.toContain(both.id)
  })

  it("skips sensors out of scope and not live", () => {
    const off = sensor({ kind: "pattern", spec: "x", targets: [{ modaId: "m-ada", weight: 1 }], status: "retired" })
    const textOnly = sensor({ kind: "pattern", spec: "x", targets: [{ modaId: "m-ada", weight: 1 }], scope: ["text"] })
    expect(activate(row("x"), ctx([off, textOnly])).fired).toEqual([])
  })
})

describe("fan-out and re-entry", () => {
  it("the subject reader proposes on a non-self moda with the row as evidence", () => {
    const ada = sensor({ kind: "entity", spec: "item-ada", targets: [{ modaId: "m-ada", weight: 0.9 }] })
    const run = runActivation(row("tea with Ada"), ctx([ada]), { readers: DEFAULT_READERS })
    expect(run.proposals).toHaveLength(1)
    expect(run.proposals[0]).toMatchObject({ modaId: "m-ada", readerId: "subject", kind: "state", order: "said" })
    expect(run.proposals[0]!.supportedBy).toEqual([run.address])
  })

  it("re-entry stops at depth 2 and never reads a row twice for one moda", () => {
    const ada = sensor({ kind: "entity", spec: "item-ada", targets: [{ modaId: "m-ada", weight: 0.9 }] })
    const carl = sensor({ kind: "entity", spec: "item-carl", targets: [{ modaId: "m-carl", weight: 0.9 }] })
    // A ping-pong reader: Ada's reading cues Carl, Carl's cues Ada, forever if nothing stops it.
    const pingPong: ModaReader = {
      id: "ping",
      kinds: ["person"],
      model: false,
      read: (r, moda) => [
        { modaId: moda.id, readerId: "ping", kind: "state", order: "said", text: r.text, supportedBy: ["cue:fake"], cue: { text: moda.id === "m-ada" ? "Carl" : "Ada" } },
      ],
    }
    const run = runActivation(row("Ada"), ctx([ada, carl]), { readers: [pingPong] })
    expect(run.depth).toBeLessThanOrEqual(2)
    expect(run.readers.map((r) => r.modaId)).toEqual(["m-ada", "m-carl"])
    // Evidence is always the original row, never the cue.
    for (const p of run.proposals) expect(p.supportedBy).toEqual([run.address])
    expect(run.results[1]!.depth).toBe(1)
  })

  it("a depth cap records what it stopped", () => {
    const ada = sensor({ kind: "entity", spec: "item-ada", targets: [{ modaId: "m-ada", weight: 0.9 }] })
    const cue: ModaReader = { id: "cue", kinds: ["person"], model: false, read: (_r, m) => [{ modaId: m.id, readerId: "cue", kind: "state", order: "said", text: "t", supportedBy: [], cue: { text: "Ada" } }] }
    const run = runActivation(row("Ada"), ctx([ada], { settings: { ...ACTIVATION_DEFAULTS, reentryDepth: 0 } }), { readers: [cue] })
    expect(run.caps.some((c) => c.cap === "depth")).toBe(true)
  })

  it("model readers: skipped at day time, then capped by day and source budgets", () => {
    const s = sensor({ kind: "pattern", spec: "x", targets: [{ modaId: "m-ada", weight: 0.95 }] })
    const model: ModaReader = { id: "small", kinds: ["person"], model: true, read: (r, m) => [{ modaId: m.id, readerId: "small", kind: "state", order: "said", text: r.text, supportedBy: [] }] }
    const day = runActivation(row("x"), ctx([s]), { readers: [model] })
    expect(day.caps.map((c) => c.cap)).toEqual(["day-time"])
    expect(day.proposals).toEqual([])
    const settings = { ...ACTIVATION_DEFAULTS, modelReadsPerDay: 1 }
    const budget = emptyBudget()
    const first = runActivation(row("x"), ctx([s], { settings }), { readers: [model], allowModel: true, budget })
    expect(first.proposals).toHaveLength(1)
    const second = runActivation(row("x", { address: "message:bim:2" }), ctx([s], { settings }), { readers: [model], allowModel: true, budget })
    expect(second.caps.map((c) => c.cap)).toEqual(["model-day"])
    const perSource = runActivation(row("x"), ctx([s], { settings: { ...ACTIVATION_DEFAULTS, modelReadsPerSourcePerDay: 0 } }), { readers: [model], allowModel: true })
    expect(perSource.caps.map((c) => c.cap)).toEqual(["model-source"])
  })

  it("the subject reader stays off the self moda", () => {
    expect(SUBJECT_READER.read(row("Ada"), SELF_MODA, { names: NAMES })).toEqual([])
  })
})

describe("trace", () => {
  beforeEach(() => {
    resetLocalStorage()
    useActivationTraceStore.getState().clear()
    useActivationSettingsStore.setState({ overrides: {}, byModa: {} })
  })

  it("a row that woke nothing keeps only a summary line", () => {
    const s = sensor({ kind: "pattern", spec: "x", targets: [{ modaId: "m-ada", weight: 0.2 }] })
    const r = row("x")
    const e = traceEntryOf(runActivation(r, ctx([s]), { readers: [] }), r, "shadow")
    expect(e.full).toBeUndefined()
    expect(e.topModa).toBe("m-ada")
  })

  it("the same row twice is idempotent", () => {
    const s = sensor({ kind: "pattern", spec: "x", targets: [{ modaId: "m-ada", weight: 0.9 }] })
    const r = row("x")
    const store = useActivationTraceStore.getState()
    for (let i = 0; i < 2; i++) store.record(traceEntryOf(runActivation(r, ctx([s]), { readers: [] }), r, "shadow"), [s.id])
    const st = useActivationTraceStore.getState()
    expect(st.entries).toHaveLength(1)
    expect(st.daily["2026-12-14"]!.chat!.rows).toBe(1)
  })

  it("base rates come from daily counts within scope; old lines compact away", () => {
    const daily = { "2026-12-14": { chat: { rows: 10, fired: { a: 5 } }, text: { rows: 10, fired: {} } }, "2026-10-01": { chat: { rows: 100, fired: { a: 100 } } } }
    const rates = baseRates(daily, [{ id: "a", scope: ["chat"] }, { id: "b", scope: [] }], "2026-12-14")
    expect(rates.get("a")).toBe(0.5)
    expect(rates.get("b")).toBe(0)
    const kept = compactTrace([{ address: "a", source: "chat", day: "2026-10-01", at: "", mode: "shadow", topModa: "", topScore: 0 }], "2026-12-14")
    expect(kept).toEqual([])
  })

  it("off writes nothing; shadow writes only the trace", () => {
    const line = { id: "l1", at: "2026-12-14T10:00:00.000Z", who: "you", text: "x" }
    expect(activateLiveRow(chatLineRow(line)!)).toBeNull()
    useActivationSettingsStore.getState().setMode("shadow")
    // No sensors in a fresh vault: still nothing.
    expect(activateLiveRow(chatLineRow(line)!)).toBeNull()
    expect(useActivationTraceStore.getState().entries).toEqual([])
  })

  it("chat line rows match the Stream's chat address; bim lines are not rows", () => {
    expect(chatLineRow({ id: "z", at: "2026-12-14T10:00:00Z", who: "bim", text: "hi" })).toBeNull()
    expect(chatLineRow({ id: "z", at: "2026-12-14T10:00:00Z", who: "you", text: " a  b " })).toMatchObject({ address: "message:bim:z", source: "chat", text: "a b" })
  })

  it("namesFor reads titles of subjects and entity targets only", () => {
    const ent = sensor({ kind: "entity", spec: "item-x", targets: [] })
    const names = namesFor([{ id: "item-ada", title: "Ada Lovelace" }, { id: "item-x", title: "Marilyn Monroe" }, { id: "other", title: "Nope" }], MODAS, [ent])
    expect(names).toEqual({ "item-ada": ["ada lovelace"], "item-x": ["marilyn monroe"] })
  })
})
