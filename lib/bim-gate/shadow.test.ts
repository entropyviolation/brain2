/**
 * lib/bim-gate/shadow.test.ts — C2: the learned gate in shadow, flag off
 *
 * A real turn records the kind and still offers every lane. The flag (`BRAIN2_LEARNED_GATE=1`)
 * narrows only when the kind is sure. An unsure line, and a turn with no model, list every lane they do today.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { getTrace } from "@/lib/agents/trace-store"
import { takenBy, type Trace } from "@/lib/agents/trace"
import { formatCard, type SavedCard } from "@/lib/bim-scorecard/card"
import { scoreLine, type LabelledLine, type Observed } from "@/lib/bim-scorecard/score"
import { learnedGateOn, sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { useBimThread } from "@/lib/ingest/bim-thread"
import { CHAT_LANES } from "@/lib/ingest/bim-lanes"
import { resetAllStores } from "@/tests/test-utils"
import { featuresOf } from "./features"
import { train } from "./model"
import { setSharedGate, shadowTurn } from "./shadow"
import { gateNote, gateTraceOf } from "./trace-gate"

const AT = new Date(2026, 10, 10, 18)
const LANES = new Set<string>(CHAT_LANES.map((l) => l.id))

const TOY: [string, string][] = [
  ["add oat milk to grocery list", "shopping"],
  ["grocery list: maple syrup", "shopping"],
  ["add cinnamon to the grocery list", "shopping"],
  ["need more coffee filters on grocery", "shopping"],
  ["add tahini to the grocery list", "shopping"],
  ["what time is Carl coming over?", "ask"],
  ["when did I last see Ada?", "ask"],
  ["how many walks this week?", "ask"],
  ["what did Marilyn say yesterday?", "ask"],
  ["need to call the bank", "todo"],
  ["need to book train tickets", "todo"],
  ["need to renew passport", "todo"],
  ["to do: plant the basil", "todo"],
]

const toy = () => train(TOY.map(([text, label]) => ({ features: featuresOf(text), label, weight: 1 })))

const laneMarks = (trace: Trace) =>
  trace.events.filter((e) => e.kind === "decision" && LANES.has(e.actor)).map((e) => `${e.actor} ${e.status} ${e.note ?? ""}`)

async function marks(text: string): Promise<{ marks: string[]; trace: Trace; taken: string | null }> {
  resetAllStores()
  useBimChatStore.setState({ lines: [], busy: false, queued: 0 })
  useBimThread.getState().setFocus(null)
  const line = await sendToBim(text, AT, { llm: false })
  const trace = getTrace(line.traceId!)!
  return { marks: laneMarks(trace), trace, taken: takenBy(trace) }
}

beforeEach(() => {
  delete process.env.BRAIN2_LEARNED_GATE
  setSharedGate(toy())
  resetAllStores()
  useBimChatStore.setState({ lines: [], busy: false, queued: 0 })
})

afterEach(() => {
  delete process.env.BRAIN2_LEARNED_GATE
  setSharedGate(undefined)
})

describe("shadow plan", () => {
  it("leaves the flag off unless BRAIN2_LEARNED_GATE is 1", () => {
    expect(learnedGateOn()).toBe(false)
    process.env.BRAIN2_LEARNED_GATE = "1"
    expect(learnedGateOn()).toBe(true)
    process.env.BRAIN2_LEARNED_GATE = "0"
    expect(learnedGateOn()).toBe(false)
  })

  it("offers every lane when the flag is off, even when the kind is sure", () => {
    const turn = shadowTurn("add tahini to grocery list", 18, false)
    expect(turn?.pick).toMatchObject({ kind: "shopping", acted: true })
    expect(turn?.allow).toBeNull()
    expect(gateNote(turn!.pick, false)).toMatch(/shopping p \d\.\d\d lead \d\.\d\d would-act/)
  })

  it("narrows only when the flag is on and the kind is sure", () => {
    const sure = shadowTurn("add tahini to grocery list", 18, true)
    expect(sure?.allow?.("kitchen")).toBe(true)
    expect(sure?.allow?.("food")).toBe(false)
    expect(sure?.allow?.("ladder")).toBe(true)
    expect(gateNote(sure!.pick, true)).toContain(" act")
    const unsure = shadowTurn("zebra quartz", 18, true)
    expect(unsure?.pick.acted).toBe(false)
    expect(unsure?.allow).toBeNull()
    expect(gateNote(unsure!.pick, false)).toContain(" shadow")
  })

  it("records nothing when there is no model", () => {
    setSharedGate(null)
    expect(shadowTurn("add tahini to grocery list", 18, true)).toBeNull()
  })
})

describe("a real turn", () => {
  it("records the gate and offers every lane while the flag is off", async () => {
    setSharedGate(null)
    const bare = await marks("add tahini to grocery list")
    setSharedGate(toy())
    const shadowed = await marks("add tahini to grocery list")
    expect(shadowed.marks).toEqual(bare.marks)
    expect(shadowed.marks.some((m) => m.endsWith(" gate"))).toBe(false)
    const gate = shadowed.trace.events.find((e) => e.actor === "gate")
    expect(gate).toMatchObject({ kind: "decision", status: "pass" })
    expect(gate?.note).toContain("would-act")
    expect(gateTraceOf(shadowed.trace)).toMatchObject({ kind: "shopping", acted: true, narrowed: false })
    expect(shadowed.taken).not.toBe("gate")
  })

  it("lists every lane for an unsure line, flag on", async () => {
    setSharedGate(null)
    const bare = await marks("zebra quartz")
    setSharedGate(toy())
    process.env.BRAIN2_LEARNED_GATE = "1"
    const on = await marks("zebra quartz")
    expect(on.marks).toEqual(bare.marks)
    expect(on.trace.events.find((e) => e.actor === "gate")?.note).toContain("shadow")
    expect(gateTraceOf(on.trace)?.narrowed).toBe(false)
  })

  it("offers every lane when the flag is on and there is no model", async () => {
    setSharedGate(null)
    process.env.BRAIN2_LEARNED_GATE = "1"
    const on = await marks("set a timer for 20 minutes")
    expect(on.trace.events.some((e) => e.actor === "gate")).toBe(false)
    expect(on.marks.some((m) => m.endsWith(" gate"))).toBe(false)
    expect(on.taken).not.toBe("gate")
  })

  it("skips other kinds when the flag is on and the kind is sure", async () => {
    process.env.BRAIN2_LEARNED_GATE = "1"
    const turn = await marks("add tahini to grocery list")
    expect(turn.marks).toContain("graph-tell skip gate")
    // A core lane is never hidden by the gate (L3, `lib/ingest/bim-lane-tiers.ts`).
    expect(turn.marks).not.toContain("hello skip gate")
    expect(turn.marks.find((m) => m.startsWith("kitchen "))).not.toContain("gate")
    expect(gateTraceOf(turn.trace)?.narrowed).toBe(true)
    expect(turn.taken).not.toBe("gate")
  })
})

describe("the scorecard column", () => {
  it("prints first-come and the gate side by side when a turn recorded a pick", () => {
    const want = { text: "add oat milk", ts: "", source: "test", expectedLane: "shopping", expectedAction: "", labelConfidence: 1 } as LabelledLine
    const observed = {
      text: "Added oat milk",
      status: "ok",
      cards: [],
      writes: [],
      ms: 1,
      trace: { events: [{ kind: "decision", actor: "gate", data: { kind: "shopping", p: 0.82, lead: 0.31, acted: true, narrowed: false } }] },
    } as Observed
    expect(scoreLine(want, observed).gate).toMatchObject({ kind: "shopping", right: true, acted: true, narrowed: false })
    const card = {
      variant: "code",
      at: "2026-12-16T00:00:00.000Z",
      source: "fixture",
      llm: false,
      n: 1,
      skipped: 0,
      totals: { lane: 1, action: 1, clean: 1, gate: { right: 1, of: 1, acted: 1, actedRight: 1 } },
      rows: [],
      byLane: { shopping: { n: 1, lane: 1, action: 1, clean: 1, wentTo: {}, gateRight: 1, gateOf: 1 } },
      stages: {},
      modelCalls: { total: 0, perTurn: 0, byStage: {} },
    } as unknown as SavedCard
    const printed = formatCard(card)
    expect(printed).toContain("gate kind    1/1 (100%) · would act 1, right 1")
    expect(printed).toContain("lane          n   lane  action  clean    gate  misses went to")
    expect(printed).toContain("1/1")
  })
})
