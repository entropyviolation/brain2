// @vitest-environment jsdom
/**
 * Propose from distill, and the pause. Demo fiction only.
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetLocalStorage } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import { useItemTypeStore } from "@/lib/item-type-store"
import { useActivationTraceStore, type TraceEntry } from "@/lib/modas/activation/trace"
import { useSensorCountsStore } from "@/lib/modas/sensors/counters"
import { currentSensors } from "@/lib/modas/sensors/sensor-run"
import { recallCard, runPropose, useSensorLearnStore } from "./learn-run"

const night = "2026-12-16"
const now = new Date(2026, 11, 16, 3)

function line(address: string): TraceEntry {
  return {
    address,
    source: "chat",
    day: "2026-12-14",
    at: "2026-12-14T10:00:00.000Z",
    mode: "shadow",
    topModa: "",
    topScore: 0,
    full: {
      woken: [],
      outranked: [],
      escalated: [],
      fired: [],
      scores: [],
      readers: [],
      proposals: [{ modaId: "self", readerId: "reader", kind: "wants", text: "an oboe rehearsal weekly" }],
      caps: [],
      notRun: [],
      depth: 0,
    },
  }
}

beforeEach(() => {
  resetLocalStorage()
  useTaskStore.setState({ tasks: [] })
  useItemTypeStore.getState().seedSelfImageTypes()
  useSensorCountsStore.setState(useSensorCountsStore.getInitialState(), true)
  useActivationTraceStore.setState(useActivationTraceStore.getInitialState(), true)
  useSensorLearnStore.setState(useSensorLearnStore.getInitialState(), true)
})

describe("runPropose", () => {
  it("places one proposed sensor from three accepted repeats, and none while paused", async () => {
    useActivationTraceStore.setState({ entries: [line("message:bim:a"), line("message:bim:b"), line("message:bim:c")] })
    useSensorCountsStore.setState({
      seen: {
        "message:bim:a|self|accepted": true,
        "message:bim:b|self|accepted": true,
        "message:bim:c|self|accepted": true,
      },
    })
    const first = await runPropose(night, now)
    expect(first.proposed).toBe(1)
    expect(first.modelCalls).toBe(0)
    const sensor = currentSensors().find((s) => s.by === "proposed")
    expect(sensor).toMatchObject({ status: "proposed", machine: true, kind: "words", scope: ["chat"] })
    expect(sensor!.spec.split("\n")).toEqual(["oboe", "rehearsal", "weekly"])
    const again = await runPropose(night, now)
    expect(again.proposed).toBe(0)
    useSensorLearnStore.setState({ paused: true })
    useSensorCountsStore.setState({ seen: {} })
    useActivationTraceStore.setState({
      entries: [line("message:bim:d"), line("message:bim:e"), line("message:bim:f")],
    })
    useSensorCountsStore.setState({
      seen: {
        "message:bim:d|self|accepted": true,
        "message:bim:e|self|accepted": true,
        "message:bim:f|self|accepted": true,
      },
    })
    // A different spec would be a second sensor; the pause has to be what stops it. Same words, so change the text.
    useActivationTraceStore.setState({
      entries: [line("message:bim:d"), line("message:bim:e"), line("message:bim:f")].map((e) => ({
        ...e,
        full: { ...e.full!, proposals: [{ modaId: "self", readerId: "reader", kind: "wants", text: "a xylophone encore tonight" }] },
      })),
    })
    expect(await runPropose(night, now)).toMatchObject({ proposed: 0 })
    expect(currentSensors().filter((s) => s.by === "proposed")).toHaveLength(1)
  })

  it("drops a confirmed recall row off the card", () => {
    useSensorLearnStore.getState().setSample(night, [{ address: "message:bim:z", source: "chat", day: night, text: "a quiet line" }], {})
    expect(recallCard()).toHaveLength(1)
    useSensorLearnStore.getState().confirm("message:bim:z", ["self"])
    expect(recallCard()).toEqual([])
    expect(useSensorLearnStore.getState().confirmed["message:bim:z"]).toEqual(["self"])
  })
})
