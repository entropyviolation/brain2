import { describe, expect, it } from "vitest"
import { FLOWS } from "@/lib/bim-flow/flows"
import type { Flow, FlowEdge, FlowNode, FlowPort } from "@/lib/bim-flow/types"
import type { ItemActivityEntry } from "@/lib/item-activity"
import { CLAIM_ATTR } from "@/lib/modas/claim-type"
import { allFlowLaws, flowLaws, formatGraphLaws, orphanClaims, sourcelessStructure } from "./graph-laws"

const node = (id: string, kind: FlowNode["kind"], config: FlowNode["config"] = {}): FlowNode => ({ id, kind, label: id, x: 0, y: 0, config })
const edge = (from: string, to: string, port: FlowPort = "out"): FlowEdge => ({ id: `${from}>${to}:${port}`, from, to, port })
const flow = (nodes: FlowNode[], edges: FlowEdge[]): Flow => ({ version: 1, nodes, edges })

describe("gate graph laws", () => {
  it("hold on every shipped flow, and no flow hands back to itself", () => {
    expect(allFlowLaws(FLOWS)).toEqual([])
  })

  it("a sound flow passes", () => {
    const f = flow(
      [node("m", "message"), node("g", "gate"), node("s", "search"), node("c", "choose", { fromNodeId: "s" }), node("p", "propose")],
      [edge("m", "g"), edge("g", "s", "yes"), edge("s", "c"), edge("c", "p")],
    )
    expect(flowLaws("t", f)).toEqual([])
  })

  it("catches no start, a dangling edge, a wrong port, a loop, an island and a read from downstream", () => {
    const f = flow(
      [node("g", "gate"), node("a", "extract", { fromNodeIds: ["b"] }), node("b", "propose"), node("r", "route", { routes: [{ key: "k", label: "K" }] }), node("lone", "answer")],
      [edge("g", "a", "out"), edge("a", "b"), edge("b", "a"), edge("a", "ghost"), edge("r", "b", "no")],
    )
    const laws = flowLaws("t", f).map((b) => b.law).sort()
    expect(laws).toEqual(["acyclic", "edge-resolves", "flow-start", "port-fits", "port-fits"])
    const started = flow([node("m", "message"), ...f.nodes], [edge("m", "g"), ...f.edges.filter((e) => e.to !== "ghost" && e.from !== "b")])
    const got = flowLaws("t", started)
    expect(got.filter((b) => b.law === "reachable").map((b) => b.at).sort()).toEqual(["t/lone", "t/r"])
    expect(got.filter((b) => b.law === "reads-upstream").map((b) => b.at)).toEqual(["t/a"])
  })

  it("a handoff must name a flow, and flows must not hand in a loop", () => {
    const a = () => flow([node("m", "message"), node("h", "handoff", { flowId: "b" })], [edge("m", "h")])
    const b = () => flow([node("m", "message"), node("h", "handoff", { flowId: "a" })], [edge("m", "h")])
    const c = () => flow([node("m", "message"), node("h", "handoff", { flowId: "nope" })], [edge("m", "h")])
    const got = allFlowLaws([
      { id: "a", build: a },
      { id: "b", build: b },
      { id: "c", build: c },
    ])
    expect(got.map((g) => g.law).sort()).toEqual(["handoff-loop", "handoff-resolves"])
  })
})

const claim = (id: string, status: string, standsOn: string[] = [], extra: Record<string, unknown> = {}) => ({
  id,
  type: "claim",
  title: id,
  attributes: { [CLAIM_ATTR.status]: status, [CLAIM_ATTR.standsOn]: standsOn, [CLAIM_ATTR.text]: id, ...extra },
})

describe("claim law: no claim holds on retired reasons alone", () => {
  it("finds a held claim whose only reason is a tombstone or gone, not one with a live reason or a recheck", () => {
    const items = [
      claim("base-dead", "rejected"),
      claim("base-live", "held"),
      claim("orphan", "held", ["base-dead"]),
      claim("gone-reason", "held", ["missing"]),
      claim("one-live", "held", ["base-dead", "base-live"]),
      claim("waiting", "proposed", ["base-dead"], { [CLAIM_ATTR.recheck]: "its reason was corrected" }),
      claim("itself-dead", "rejected", ["base-dead"]),
    ]
    expect(orphanClaims(items as never, "2026-12-16").map((b) => b.at).sort()).toEqual(["gone-reason", "orphan"])
  })
})

const row = (at: string, extra: Partial<ItemActivityEntry> = {}): ItemActivityEntry => ({ at, changes: [], ...extra }) as ItemActivityEntry

describe("structure law: every list, link and type has a row that placed it", () => {
  it("finds structure no row placed, and leaves legacy items alone", () => {
    const items = [
      { id: "new", lists: ["L1", "L2"], type: "note" },
      { id: "old", lists: ["L1"] },
      { id: "untracked", lists: ["L1"] },
    ]
    const ledger = {
      new: [row("2026-12-16T10:00:00Z", { create: true, structure: { lists: ["L1"], type: "note" } } as never)],
      old: [row("2026-11-01T10:00:00Z")],
    }
    expect(sourcelessStructure(items as never, ledger, "2026-12-16").map((b) => b.at)).toEqual(["new:list:L2"])
  })
})

describe("formatGraphLaws", () => {
  it("says every law holds, or counts the breaks per law", () => {
    expect(formatGraphLaws([])).toMatch(/Every law holds/)
    expect(formatGraphLaws([{ law: "acyclic", at: "t/a", why: "loops: a > b > a" }])).toMatch(/\| acyclic \| 1 \|/)
  })
})
