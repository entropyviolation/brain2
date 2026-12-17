/**
 * lib/rule-ladder/graph-laws.ts — Graph laws (slice R5 of `docs/RULE_LADDER_PLAN.md`)
 *
 * Exhaustive checks on the graphs the rule system runs on, before any proof (R6). Each returns its breaks; an empty
 * list is a pass. Pure: the caller passes the flows, items and ledger. Holds ids, never line text.
 *
 * - **Gate graph** (each BIM flow in `lib/bim-flow/flows.ts`): it has a start, every edge names real nodes, every edge
 *   leaves on a port its node can fire, no cycles, every node is reachable from a start, a node reads only from nodes
 *   upstream of it, and a handoff names a flow that exists. Across flows, handoffs never loop.
 *   `runMessage` would survive a cycle (it runs a node once), but the node after the loop would read a stale output.
 * - **Claims** (`lib/modas/claim.ts`): no claim holds when every claim it stands on is gone or retired, unless it
 *   already waits on `recheck`.
 * - **Structure** (`lib/graph-integrity/probation.ts`): a list, link or type on an item that the ledger tracks has a
 *   row that placed it. Items whose history starts before `since` are left out: their rows carry no ids (`legacy`).
 */

import type { Flow, FlowNode, FlowPort } from "@/lib/bim-flow/types"
import type { ItemActivityEntry } from "@/lib/item-activity"
import { chronological, itemStructure, placingIndex } from "@/lib/graph-integrity/probation"
import { claimHolds, readClaim, type ClaimItemLike } from "@/lib/modas/claim"
import type { Task } from "@/lib/types"

export type GraphLaw =
  | "flow-start"
  | "edge-resolves"
  | "port-fits"
  | "acyclic"
  | "reachable"
  | "reads-upstream"
  | "handoff-resolves"
  | "handoff-loop"
  | "claim-reasons-retired"
  | "structure-has-source"

export interface GraphBreak {
  law: GraphLaw
  /** `<flow>/<node or edge id>`, a claim id, or `<item id>:<kind>:<target>`. */
  at: string
  why: string
}

/** The ports a node can fire, given its kind. `null` means any `r:<key>` its routes name. */
function portsOf(node: FlowNode): Set<FlowPort> {
  if (node.kind === "gate" || node.kind === "guard" || node.kind === "clarify") return new Set(["yes", "no"])
  // A route with no pick fires no port at all (`runMessage` follows `step.ports`), so a `no` edge never runs.
  if (node.kind === "route") return new Set((node.config.routes ?? []).map((r) => `r:${r.key}` as FlowPort))
  return new Set(["out"])
}

/** Every cycle's nodes, once each (one per strongly tied loop found by depth-first search). */
function cycles(ids: readonly string[], next: (id: string) => readonly string[]): string[][] {
  const out: string[][] = []
  const state = new Map<string, 1 | 2>()
  const stack: string[] = []
  const visit = (id: string) => {
    state.set(id, 1)
    stack.push(id)
    for (const to of next(id)) {
      const s = state.get(to)
      if (s === 1) out.push([...stack.slice(stack.indexOf(to)), to])
      else if (!s) visit(to)
    }
    stack.pop()
    state.set(id, 2)
  }
  for (const id of ids) if (!state.has(id)) visit(id)
  return out
}

/** One flow's laws. `flowIds` are the flows a handoff may name; leave it out to skip that law. */
export function flowLaws(name: string, flow: Flow, flowIds?: ReadonlySet<string>): GraphBreak[] {
  const out: GraphBreak[] = []
  const at = (id: string) => `${name}/${id}`
  const byId = new Map(flow.nodes.map((n) => [n.id, n]))
  const starts = flow.nodes.filter((n) => n.kind === "message")
  if (!starts.length) out.push({ law: "flow-start", at: at("(flow)"), why: "no `message` node, so nothing runs" })

  const fwd = new Map<string, string[]>()
  const back = new Map<string, string[]>()
  for (const e of flow.edges) {
    const from = byId.get(e.from)
    if (!from || !byId.has(e.to)) {
      out.push({ law: "edge-resolves", at: at(e.id), why: `names ${!from ? e.from : e.to}, which is not a node` })
      continue
    }
    if (!portsOf(from).has(e.port)) out.push({ law: "port-fits", at: at(e.id), why: `a ${from.kind} never fires \`${e.port}\`, so this edge never runs` })
    fwd.set(e.from, [...(fwd.get(e.from) ?? []), e.to])
    back.set(e.to, [...(back.get(e.to) ?? []), e.from])
  }

  for (const c of cycles(flow.nodes.map((n) => n.id), (id) => fwd.get(id) ?? [])) out.push({ law: "acyclic", at: at(c[0]!), why: `loops: ${c.join(" > ")}` })

  const walk = (from: readonly string[], step: Map<string, string[]>) => {
    const seen = new Set(from)
    const queue = [...from]
    while (queue.length) for (const to of step.get(queue.shift()!) ?? []) if (!seen.has(to)) (seen.add(to), queue.push(to))
    return seen
  }
  if (starts.length) {
    const reached = walk(starts.map((n) => n.id), fwd)
    for (const n of flow.nodes) if (!reached.has(n.id)) out.push({ law: "reachable", at: at(n.id), why: "no path from a start reaches it" })
  }

  for (const n of flow.nodes) {
    const reads = [n.config.fromNodeId, ...(n.config.fromNodeIds ?? [])].filter((x): x is string => !!x)
    if (!reads.length) continue
    const up = walk([n.id], back)
    for (const r of reads) if (r === n.id || !up.has(r)) out.push({ law: "reads-upstream", at: at(n.id), why: `reads \`${r}\`, which ${byId.has(r) ? "does not run before it" : "is not a node"}` })
  }

  if (flowIds)
    for (const n of flow.nodes)
      if (n.kind === "handoff" && (!n.config.flowId || !flowIds.has(n.config.flowId)))
        out.push({ law: "handoff-resolves", at: at(n.id), why: n.config.flowId ? `hands to \`${n.config.flowId}\`, which is not a flow` : "hands to no flow" })
  return out
}

/** Every named flow's laws, and handoff loops across them. */
export function allFlowLaws(defs: readonly { id: string; build: () => Flow }[]): GraphBreak[] {
  const ids = new Set(defs.map((d) => d.id))
  const built = new Map(defs.map((d) => [d.id, d.build()]))
  const out = [...built].flatMap(([id, flow]) => flowLaws(id, flow, ids))
  const hands = (id: string) => (built.get(id)?.nodes ?? []).filter((n) => n.kind === "handoff" && n.config.flowId && ids.has(n.config.flowId)).map((n) => n.config.flowId!)
  for (const c of cycles([...ids], hands)) out.push({ law: "handoff-loop", at: c[0]!, why: `flows hand to each other: ${c.join(" > ")}` })
  return out
}

/** Claims that still hold though every claim they stand on is gone or retired, and no recheck is waiting. */
export function orphanClaims(items: readonly ClaimItemLike[], today: string): GraphBreak[] {
  const claims = new Map(items.map(readClaim).filter((c) => !!c).map((c) => [c!.id, c!]))
  const out: GraphBreak[] = []
  for (const c of claims.values()) {
    if (!c.standsOn.length || !claimHolds(c, today) || c.recheck) continue
    const live = c.standsOn.filter((s) => {
      const r = claims.get(s)
      return r && claimHolds(r, today)
    })
    if (!live.length) out.push({ law: "claim-reasons-retired", at: c.id, why: `still ${c.status}; all ${c.standsOn.length} claim${c.standsOn.length === 1 ? "" : "s"} it stands on are gone or retired` })
  }
  return out
}

/** The day item writes began to carry structure ids (G1 and G3 of `GRAPH_INTEGRITY_PLAN.md`). History before it is legacy. */
export const STRUCTURE_IDS_SINCE = "2026-12-16"

/**
 * Structure no ledger row placed, on items whose history starts at or after `since` (ISO). Items with no rows, or
 * with rows from before `since`, are legacy and left out.
 */
export function sourcelessStructure(
  items: readonly Pick<Task, "id" | "lists" | "links" | "type">[],
  ledger: Readonly<Record<string, readonly ItemActivityEntry[]>>,
  since: string,
): GraphBreak[] {
  const out: GraphBreak[] = []
  for (const item of items) {
    const rows = ledger[item.id]
    if (!Array.isArray(rows) || !rows.length) continue
    const ordered = chronological(rows)
    if (ordered[0]!.at < since) continue
    for (const fact of itemStructure(item))
      if (placingIndex(ordered, fact) < 0) out.push({ law: "structure-has-source", at: `${item.id}:${fact.kind}:${fact.target}`, why: `a ${fact.kind} no ledger row placed` })
  }
  return out
}

/** The breaks as markdown, counted per law. Ids only. */
export function formatGraphLaws(breaks: readonly { law: string; at: string; why: string }[], heading = "## Graph laws (R5)"): string {
  if (!breaks.length) return `${heading}\n\nEvery law holds.\n`
  const per = new Map<string, number>()
  for (const b of breaks) per.set(b.law, (per.get(b.law) ?? 0) + 1)
  return [
    heading,
    "",
    "| Law | Breaks |",
    "|---|---:|",
    ...[...per].map(([law, n]) => `| ${law} | ${n} |`),
    "",
    "| Law | At | Why |",
    "|---|---|---|",
    ...breaks.slice(0, 200).map((b) => `| ${b.law} | ${b.at} | ${b.why.replace(/\|/g, "\\|")} |`),
    ...(breaks.length > 200 ? [`| | | and ${breaks.length - 200} more |`] : []),
    "",
  ].join("\n")
}
