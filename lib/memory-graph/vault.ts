/**
 * lib/memory-graph/vault.ts — BIM GRAPH over the whole-vault knowledge graph
 *
 * Pure. The GRAPH tab's picture: one center and two hops of real links around it. The center is the item you
 * asked for, else you (the self person on People I Know), else the most linked item.
 *
 * - Hop 1 is `itemGraph` (parts, links both ways, needs, lists, dates, notes, files, and name matches offered as
 *   LINK IT suggestions).
 * - Hop 2 walks the knowledge graph (`buildKnowledgeGraph`, recorded and derived edges) plus parent / child and
 *   waits-on fields, from each hop-1 item, the most linked first.
 * - Cross edges: every relation between two items already drawn, so you see how the neighbors relate to each
 *   other, not only to the center.
 * - Identity: items joined by a recorded `same-as` are one node (`identity-walk.ts`). Two items with the same
 *   name and kind that are not joined get a dotted "same name?" line. Nothing is merged without a link.
 *
 * - Beliefs: a claim (`lib/modas/claim.ts`) is a node joined to what it is about (its moda's subject; the
 *   `self` moda's subject is you) and to the claims it stands on. Only claims that hold today, strongest first.
 *   Sized by strength after fade. A subject Brain2 keeps a page on (a moda) carries `page`.
 * - Machinery stays off the picture: moda and sensor items are never nodes, and a sensor is never evidence
 *   (`docs/MODELS_AND_SENSORS_PLAN.md`, non-goals).
 *
 * Never a lane, a chat route, or a bare word match outside hop 1's suggestions.
 */

import { buildKnowledgeGraph } from "@/lib/graph/knowledge-graph"
import { collapseId, sameAsPairs } from "@/lib/graph/identity-walk"
import type { RelationRule } from "@/lib/graph/relation-rules"
import { itemTitle } from "@/lib/item-utils"
import type { RelationDef } from "@/lib/links"
import { isSelfPerson } from "@/lib/people-self"
import { stripSecretsDeep } from "@/lib/secrets"
import type { BimLine } from "@/lib/ingest/bim-chat"
import type { ItemRecord, List } from "@/lib/types"
import { claimHolds, claimStrength, readClaim, type SelfClaim } from "@/lib/modas/claim"
import { claimModaKey, isModaItem, listModas, selfModa, SELF } from "@/lib/modas/moda-type"
import { askFor, itemFacts, itemGraph, kindOfItem, type EdgeLine, type GraphEdge, type GraphNode, type MemoryGraph } from "./build"

export const VAULT_CAP = { hop2PerNode: 5, nodes: 60, claimsPerSubject: 8 }

/** Item types that are Brain2's own machinery, not things in a life: never drawn as nodes. */
const MACHINERY_TYPES = new Set(["moda", "sensor"])

export interface VaultGraphInput {
  /** An item id, or null for the default center (you). */
  centerId: string | null
  items: readonly ItemRecord[]
  lists?: readonly Pick<List, "id" | "name">[]
  defs?: readonly RelationDef[]
  rules?: readonly RelationRule[]
  lines?: readonly BimLine[]
  now?: Date
}

export interface VaultGraph extends MemoryGraph {
  /** Why this center: asked for, you, or the most linked item. */
  centeredOn: "asked" | "you" | "hub" | "none"
}

const bare = (address: string) => (address.startsWith("item:") ? address.slice(5) : address)

type Hop = { other: string; label: string; line: EdgeLine; order: "recorded" | "derived"; proof?: string; from: string; to: string }

/** Relation label read forward, from the def when there is one. */
function forwardLabel(p: string, defs: readonly RelationDef[]): string {
  const def = defs.find((d) => d.id === p)
  return (def?.phrases?.forward?.[0] || def?.label || p).replace(/-/g, " ")
}

function lineFor(p: string, defs: readonly RelationDef[]): EdgeLine {
  if (p === "same-as") return "same"
  if (p === "depends-on" || p === "blocks" || p === "blocked-by") return "depends"
  if (p === "part-of" || p === "has-part") return "part"
  const family = defs.find((d) => d.id === p)?.family
  if (family === "evidence" || p === "supports" || p === "refutes") return "evidence"
  return "link"
}

/** The default center: you, else the item with the most links. Null for an empty vault. */
export function defaultCenter(items: readonly ItemRecord[], degree: (id: string) => number): { id: string; why: "you" | "hub" } | null {
  const self = items.find((t) => isSelfPerson(t))
  if (self) return { id: self.id, why: "you" }
  let best: ItemRecord | undefined
  let bestDegree = 0
  for (const t of items) {
    const d = degree(t.id)
    if (d > bestDegree || (d === bestDegree && best && d > 0 && t.id < best.id)) {
      best = t
      bestDegree = d
    }
  }
  return best && bestDegree > 0 ? { id: best.id, why: "hub" } : null
}

export function vaultGraph(input: VaultGraphInput): VaultGraph {
  const now = input.now ?? new Date()
  const defs = input.defs ?? []
  const raw = input.items
  // The knowledge graph reads the stored items (cached by identity); labels and facts read the secret-stripped copy.
  const kg = buildKnowledgeGraph({ items: raw as never, lists: input.lists as never, rules: input.rules, defs: defs as RelationDef[], withDerived: true })
  const stripped = stripSecretsDeep(raw)
  const modas = listModas(stripped)
  const items = stripped.filter((t) => !isModaItem(t) && !MACHINERY_TYPES.has(t.type ?? ""))
  const byId = new Map(items.map((t) => [t.id, t]))
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`

  // Beliefs: claims that hold today, the subject each is about, and its strength.
  const selfPerson = items.find((t) => isSelfPerson(t))?.id
  const me = selfModa(modas)
  const subjectOf = new Map<string, string>()
  for (const m of modas) if (m.subject) subjectOf.set(m.id, m.subject)
  if (me && !me.subject && selfPerson) subjectOf.set(me.id, selfPerson)
  const claims = new Map<string, SelfClaim & { strength: number; about?: string; modaKey: string }>()
  const claimsAbout = new Map<string, string[]>()
  for (const t of items) {
    const c = readClaim(t)
    if (!c || !claimHolds(c, today)) continue
    const modaKey = claimModaKey(c.modaId, modas)
    const about = modaKey === SELF ? (me ? subjectOf.get(me.id) : selfPerson) ?? selfPerson : subjectOf.get(modaKey)
    claims.set(t.id, { ...c, strength: claimStrength(c, now), about, modaKey })
    if (about && byId.has(about)) claimsAbout.set(about, [...(claimsAbout.get(about) ?? []), t.id])
  }
  for (const ids of claimsAbout.values()) ids.sort((a, b) => Math.abs(claims.get(b)!.strength - 0.5) - Math.abs(claims.get(a)!.strength - 0.5) || (a < b ? -1 : 1))
  /** The page (moda) on a subject, if Brain2 keeps one. */
  const pageOf = (id: string): GraphNode["page"] => {
    const m = modas.find((x) => (x.subject ?? (x.kind === "self" ? selfPerson : undefined)) === id)
    return m ? { modaId: m.id, claims: claimsAbout.get(id)?.length ?? 0 } : undefined
  }
  const pairs = sameAsPairs(items)
  const canon = (id: string) => (pairs.length ? collapseId(id, pairs) : id)

  const children = new Map<string, string[]>()
  for (const t of items) if (t.parentTaskId) children.set(t.parentTaskId, [...(children.get(t.parentTaskId) ?? []), t.id])

  /** Every real link of one item: knowledge-graph edges both ways, parent, children, waits on. Items only. */
  const hopsOf = (id: string): Hop[] => {
    const out: Hop[] = []
    const address = `item:${id}`
    for (const e of kg.out.get(address) ?? []) if (e.o.startsWith("item:")) out.push({ other: bare(e.o), label: forwardLabel(e.p, defs), line: lineFor(e.p, defs), order: e.order === "derived" ? "derived" : "recorded", proof: e.proof, from: id, to: bare(e.o) })
    for (const e of kg.in.get(address) ?? []) if (e.s.startsWith("item:")) out.push({ other: bare(e.s), label: forwardLabel(e.p, defs), line: lineFor(e.p, defs), order: e.order === "derived" ? "derived" : "recorded", proof: e.proof, from: bare(e.s), to: id })
    const t = byId.get(id)
    if (t?.parentTaskId) out.push({ other: t.parentTaskId, label: "part of", line: "part", order: "recorded", from: id, to: t.parentTaskId })
    for (const kid of children.get(id) ?? []) out.push({ other: kid, label: "part of", line: "part", order: "recorded", from: kid, to: id })
    for (const w of t?.awaitIds ?? []) out.push({ other: w, label: "waits on", line: "depends", order: "recorded", from: id, to: w })
    for (const c of (claimsAbout.get(id) ?? []).slice(0, VAULT_CAP.claimsPerSubject)) out.push({ other: c, label: "about", line: "about", order: "recorded", from: c, to: id })
    const claim = claims.get(id)
    if (claim?.about) out.push({ other: claim.about, label: "about", line: "about", order: "recorded", from: id, to: claim.about })
    for (const s of claim?.standsOn ?? []) if (claims.has(s)) out.push({ other: s, label: "stands on", line: "evidence", order: "recorded", from: id, to: s })
    return out.filter((h) => h.other !== id && byId.has(h.other))
  }
  const degree = (id: string) => (kg.out.get(`item:${id}`)?.length ?? 0) + (kg.in.get(`item:${id}`)?.length ?? 0) + (children.get(id)?.length ?? 0) + (byId.get(id)?.parentTaskId ? 1 : 0)

  let centeredOn: VaultGraph["centeredOn"] = "asked"
  let centerId = input.centerId && byId.has(input.centerId) ? canon(input.centerId) : null
  if (!centerId) {
    const pick = defaultCenter(items, degree)
    if (!pick) return { centerId: "", nodes: [], edges: [], centeredOn: "none" }
    centerId = canon(pick.id)
    centeredOn = pick.why
  }

  const itemNode = (item: ItemRecord, hop: number): GraphNode => {
    const claim = claims.get(item.id)
    if (claim) return claimNode(claim, hop)
    const kind = kindOfItem(item, items)
    const label = itemTitle(item) || "Untitled"
    const page = pageOf(item.id)
    const facts = itemFacts(item, items, now)
    return { id: item.id, kind, label, itemId: item.id, facts: page ? [`Brain2 keeps a page on this · ${page.claims} beliefs`, ...facts] : facts, dim: item.completed, ask: askFor(kind, label), hop, ...(page ? { page } : {}) }
  }
  function claimNode(c: SelfClaim & { strength: number; about?: string }, hop: number): GraphNode {
    const lean = Math.round(c.strength * 100)
    return {
      id: c.id,
      kind: "claim",
      label: c.text.length > 40 ? `${c.text.slice(0, 39)}…` : c.text,
      itemId: c.id,
      facts: [c.text, `${c.kind} · ${c.status} · ${c.order}`, `strength ${lean}%${c.seenLast ? ` · last fed ${c.seenLast}` : ""}`, `${c.evidence.length} evidence rows${c.standsOn.length ? ` · stands on ${c.standsOn.length}` : ""}`],
      dim: c.status === "proposed",
      ask: `Why do you think "${c.text.slice(0, 80)}"?`,
      hop,
      strength: c.strength,
    }
  }

  // Hop 1: the item's own page of links and details.
  const base = itemGraph(centerId, items, input.lists ?? [], now, input.lines ?? [])
  const nodes = new Map<string, GraphNode>(base.nodes.map((n) => [n.id, n.itemId && byId.has(n.itemId) ? itemNode(byId.get(n.itemId)!, n.id === centerId ? 0 : 1) : { ...n, hop: 1 }]))
  const edges: GraphEdge[] = [...base.edges]
  // The beliefs about the center sit on the first ring with everything else it touches.
  for (const h of hopsOf(centerId)) {
    if (h.line !== "about" && h.label !== "stands on") continue
    if (!nodes.has(h.other)) nodes.set(h.other, itemNode(byId.get(h.other)!, 1))
    edges.push({ a: h.from, b: h.to, label: h.label, line: h.line })
  }

  // Hop 2: from each hop-1 item, its best-linked neighbors not drawn yet.
  const ring1 = [...nodes.values()].filter((n) => n.hop === 1 && n.itemId).sort((a, b) => degree(b.id) - degree(a.id) || (a.id < b.id ? -1 : 1))
  for (const n of ring1) {
    if (nodes.size >= VAULT_CAP.nodes) break
    const fresh = hopsOf(n.id)
      .filter((h) => !nodes.has(h.other) && !byId.get(h.other)?.completed)
      .sort((a, b) => degree(b.other) - degree(a.other) || (a.other < b.other ? -1 : 1))
    const taken = new Set<string>()
    for (const h of fresh) {
      if (taken.size >= VAULT_CAP.hop2PerNode || nodes.size >= VAULT_CAP.nodes) break
      if (taken.has(h.other)) continue
      taken.add(h.other)
      nodes.set(h.other, itemNode(byId.get(h.other)!, 2))
    }
  }

  // Cross edges: how the drawn items relate to each other.
  const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)
  const drawn = new Set(edges.map((e) => key(e.a, e.b)))
  for (const n of nodes.values()) {
    if (!n.itemId) continue
    for (const h of hopsOf(n.id)) {
      if (!nodes.has(h.other) || drawn.has(key(h.from, h.to))) continue
      drawn.add(key(h.from, h.to))
      edges.push({ a: h.from, b: h.to, label: h.label, line: h.line, ...(h.order === "derived" ? { order: "derived" as const, proof: h.proof } : {}) })
    }
  }

  // Identity: fold recorded same-as into one node; flag same-name pairs that are not joined.
  if (pairs.length) {
    for (const n of [...nodes.values()]) {
      if (!n.itemId) continue
      const root = canon(n.id)
      if (root === n.id) continue
      const keep = nodes.get(root) ?? { ...itemNode(byId.get(root) ?? byId.get(n.id)!, n.hop ?? 1), id: root, itemId: root }
      keep.records = (keep.records ?? 1) + (n.records ?? 1)
      nodes.set(root, keep)
      nodes.delete(n.id)
      for (const e of edges) {
        if (e.a === n.id) e.a = root
        if (e.b === n.id) e.b = root
      }
    }
    for (const n of nodes.values()) if (n.records && n.records > 1) n.facts = [`${n.records} records joined by same as`, ...n.facts]
  }
  const byName = new Map<string, GraphNode[]>()
  for (const n of nodes.values()) {
    if (!n.itemId) continue
    const k = `${n.kind}|${n.label.trim().toLowerCase()}`
    byName.set(k, [...(byName.get(k) ?? []), n])
  }
  for (const group of byName.values())
    for (let i = 1; i < group.length; i++) edges.push({ a: group[0].id, b: group[i].id, label: "same name?", line: "maybe" })

  // One edge per pair, no loops.
  const seen = new Set<string>()
  const clean = edges.filter((e) => {
    if (e.a === e.b || !nodes.has(e.a) || !nodes.has(e.b)) return false
    const k = `${key(e.a, e.b)}|${e.label ?? ""}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  return { centerId, nodes: [...nodes.values()], edges: clean, centeredOn }
}
