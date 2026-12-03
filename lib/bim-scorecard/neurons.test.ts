import { describe, expect, it } from "vitest"
import type { Neuron } from "./card"
import { lineChanges, neuronMap, neuronTree, type CardRow } from "./neurons"

const n = (id: string, actor: string, t0: number, t1: number, status = "ok", extra: Partial<Neuron> = {}): Neuron => ({ id, actor, kind: "decision", t0, t1, status, ...extra })
const row = (id: string, laneRight: boolean, neurons: Neuron[]): CardRow =>
  ({ id, text: id, expected: "todo", observed: laneRight ? "todo" : "log", laneRight, actionRight: laneRight, invented: [], reply: "", ms: 10, stages: {} as CardRow["stages"], neurons }) as CardRow

describe("neuronMap", () => {
  it("adds up firings, takes, model calls and misses per actor", () => {
    const rows = [
      row("a", true, [n("1", "hello", 0, 1, "pass"), n("2", "ladder", 1, 9), n("3", "switchboard:router", 2, 8, "ok", { parent: "2", kind: "model-reply" })]),
      row("b", false, [n("1", "hello", 0, 2, "pass"), n("2", "rename", 0, 0, "skip"), n("3", "ladder", 2, 5)]),
    ]
    const m = new Map(neuronMap(rows).map((s) => [s.actor, s]))
    expect(m.get("hello")).toMatchObject({ fired: 2, pass: 2, ms: 3, onMisses: 1 })
    expect(m.get("rename")).toMatchObject({ fired: 0, skip: 1 })
    expect(m.get("ladder")!.took).toEqual(["a", "b"])
    expect(m.get("switchboard:router")).toMatchObject({ calls: 1, took: [] })
  })
})

describe("lineChanges", () => {
  it("names gained, lost, same and new lines", () => {
    const c = lineChanges([row("a", false, []), row("b", true, []), row("c", true, [])], [row("a", true, []), row("b", false, []), row("d", true, [])])
    expect(Object.fromEntries(c)).toEqual({ a: "gained", b: "lost", d: "new", c: "gone" })
  })
})

describe("neuronTree", () => {
  it("nests children under parents in time order", () => {
    const t = neuronTree([n("2", "ladder", 5, 9), n("1", "hello", 0, 1), n("3", "router", 6, 7, "ok", { parent: "2" })])
    expect(t.map((x) => `${x.depth}:${x.n.actor}`)).toEqual(["0:hello", "0:ladder", "1:router"])
  })
})
