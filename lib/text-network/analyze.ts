/**
 * lib/text-network/analyze.ts — Topics, gaps, gateways, and the diversity state
 *
 * The InfraNodus reading of a text network:
 * - **Main concepts**: highest betweenness (the junctions meaning passes through).
 * - **Topics**: Louvain clusters, named by their most influential concepts.
 * - **Gaps**: two influential topics with little between them. Each gap gets
 *   template questions that bridge it. No model.
 * - **Gateways**: concepts with high influence per use (InfraNodus calls them
 *   entrance points). A rare word that joins topics.
 * - **Diversity state**: biased, focused, diversified, or dispersed. The rule
 *   is the one in the open InfraNodus code (`PolysingularityLogic`), as read in
 *   `docs/TEXT_NETWORK_PLAN.md` §2.3: modularity, the share of words in the
 *   biggest topic, the entropy of the top 4 words' topics, and the giant
 *   component. Written fresh here; no code copied.
 */
import type { NetNode, Statement, TextNetwork } from "@/lib/text-network/build"
import { adjacency, betweennessOf, giantShare, louvain, weightedDegreeOf } from "@/lib/text-network/metrics"

export interface ConceptStat extends NetNode {
  degree: number
  /** Betweenness, 0..1. */
  bc: number
  community: number
}

export interface Topic {
  id: number
  /** Top concepts by betweenness, labels. */
  top: string[]
  nodeIds: string[]
  /** Share of all concepts. */
  share: number
  /** Share of all betweenness. */
  influence: number
}

export interface Gap {
  a: number
  b: number
  /** Each side as one prompt line: `[topic N]: words; relations; its top paragraph`. */
  aLine: string
  bLine: string
  /** Summed edge weight between the two topics. */
  cross: number
  score: number
  aTop: string[]
  bTop: string[]
  /** Concepts already touching both sides, strongest first. */
  bridges: string[]
  questions: string[]
}

export type DiversityState = "biased" | "focused" | "diversified" | "dispersed"

export interface Diversity {
  state: DiversityState
  /** InfraNodus's one-word caption: forming, developing, equalizing, restructuring. */
  caption: string
  modularity: number
  /** Percent of words in the biggest topic. */
  topPercent: number
  /** Shannon entropy (bits) of which topics the top 4 words sit in. 0 = one topic, 2 = four. */
  entropy: number
  /** Influence dispersal: entropy / 2, as a percent. */
  dispersal: number
  /** Percent of words in the largest connected piece. */
  giantPercent: number
  topics: number
  sentence: string
  advice: string
}

export interface TextNetworkAnalysis {
  concepts: ConceptStat[]
  byId: Map<string, ConceptStat>
  modularity: number
  topics: Topic[]
  main: ConceptStat[]
  gateways: ConceptStat[]
  gaps: Gap[]
  diversity: Diversity
  edgeCount: number
}

export const MAIN_COUNT = 10
/** How many top words the entropy reads. */
export const SPREAD_TOP = 4

const CAPTION: Record<DiversityState, string> = {
  biased: "forming",
  focused: "developing",
  diversified: "equalizing",
  dispersed: "restructuring",
}

const ADVICE: Record<DiversityState, string> = {
  biased: "One idea carries the text. Bring in the smallest topics, or write about what the main concept leaves out.",
  focused: "The text has a clear center. Grow the mid-sized topics so the center has company.",
  diversified: "Several topics hold together. Bridge the biggest gap to make something new.",
  dispersed: "Topics barely touch. Link the most influential ones first so there is a thread to follow.",
}

const STATE_LINE: Record<DiversityState, string> = {
  biased: "Biased: most meaning runs through one cluster.",
  focused: "Focused: one main topic, with others around it.",
  diversified: "Diversified: several distinct topics, still connected.",
  dispersed: "Dispersed: many topics, loosely connected.",
}

/**
 * The open-code rule, in order. `topPercent` and `giantPercent` are 0..100;
 * `entropy` is in bits over the top 4 words (0..2).
 */
export function diversityState(m: {
  modularity: number
  topPercent: number
  entropy: number
  giantPercent: number
  /** Betweenness of the most central word. 0 means no word sits between others. */
  topBc?: number
}): DiversityState {
  const { modularity: M, topPercent: top, entropy: E, giantPercent: giant } = m
  const spread = E >= 1.5 || (E === 0 && (m.topBc ?? 1) === 0) || (E === 0 && giant < 40)
  if (M > 0.65 && top < 50 && spread) return "dispersed"
  if (M > 0.4 && top < 50 && spread) return "diversified"
  if ((M > 0.2 && M < 0.4 && E >= 0.5) || (M > 0.4 && top >= 50 && E >= 0.5) || (M > 0.4 && top < 50 && E > 0.5)) return "focused"
  return "biased"
}

/** Shannon entropy in bits of a list of labels. */
export function entropyBits(labels: readonly (string | number)[]): number {
  if (labels.length === 0) return 0
  const counts = new Map<string | number, number>()
  for (const l of labels) counts.set(l, (counts.get(l) ?? 0) + 1)
  let h = 0
  for (const c of counts.values()) {
    const p = c / labels.length
    h -= p * Math.log2(p)
  }
  return h
}

export function topicLabel(topic: Topic, n = 2): string {
  return topic.top.slice(0, n).join(" · ") || `topic ${topic.id + 1}`
}

/** Plain bridging questions for a gap. Templates only. */
export function gapQuestions(aTop: readonly string[], bTop: readonly string[], bridges: readonly string[] = []): string[] {
  const a = aTop[0]
  const b = bTop[0]
  if (!a || !b) return []
  const out = [`How does ${a} relate to ${b}?`]
  if (aTop[1] && bTop[1]) out.push(`What would ${aTop[1]} change about ${bTop[1]}?`)
  if (bridges[0]) out.push(`Is ${bridges[0]} the link between ${a} and ${b}, or is there a better one?`)
  else out.push(`What is missing between ${a} and ${b}?`)
  return out
}

/**
 * One topic as a prompt line, in the shape the InfraNodus plugin sends:
 * `[topic N]: top words; word–word relations; its one top paragraph`.
 */
export function topicLine(net: TextNetwork, topic: Topic, byId: ReadonlyMap<string, ConceptStat>): string {
  const ids = new Set(topic.nodeIds)
  const relations = net.edges
    .filter((e) => ids.has(e.a) && ids.has(e.b))
    .slice(0, 5)
    .map((e) => `${byId.get(e.a)?.label ?? e.a}–${byId.get(e.b)?.label ?? e.b}`)
  // The paragraph that holds the most influence from this topic.
  let best: Statement | null = null
  let bestScore = 0
  for (const s of net.statements) {
    let score = 0
    for (const c of s.concepts) if (ids.has(c)) score += (byId.get(c)?.bc ?? 0) + 1e-6
    if (score > bestScore) {
      best = s
      bestScore = score
    }
  }
  const quote = best ? best.text.slice(0, 280) : ""
  return [`[topic ${topic.id + 1}]: ${topic.top.join(", ")}`, relations.join(", "), quote].filter(Boolean).join("; ")
}

/** A prompt for a local model to phrase one research question over a gap. */
export function gapPrompt(gap: Gap): string {
  return [
    "Two topics in my notes are each important but barely connected:",
    "",
    `${gap.aLine}\n\nand\n\n${gap.bLine}`,
    "",
    gap.bridges.length ? `Words that already touch both: ${gap.bridges.join(", ")}.` : "",
    "Write one short, specific question that would connect them. Name a word from each topic. One sentence. No preamble.",
  ]
    .filter((line, i, all) => line !== "" || (all[i - 1] ?? "") !== "")
    .join("\n")
    .trim()
}

export function analyzeTextNetwork(net: TextNetwork, opts: { mainCount?: number; maxGaps?: number } = {}): TextNetworkAnalysis {
  const adj = adjacency(net.nodes, net.edges)
  const bc = betweennessOf(adj)
  const degree = weightedDegreeOf(adj)
  const { community, modularity } = louvain(adj)

  const concepts: ConceptStat[] = net.nodes.map((node, i) => ({
    ...node,
    degree: degree[i] ?? 0,
    bc: bc[i] ?? 0,
    community: community[i] ?? 0,
  }))
  const byId = new Map(concepts.map((c) => [c.id, c]))
  const rank = (a: ConceptStat, b: ConceptStat) => b.bc - a.bc || b.degree - a.degree || b.count - a.count || (a.id < b.id ? -1 : 1)
  const ranked = [...concepts].sort(rank)
  const main = ranked.slice(0, opts.mainCount ?? MAIN_COUNT)

  // Topics. A lone concept with no edge is its own Louvain community; leave it out.
  const totalBc = concepts.reduce((s, c) => s + c.bc, 0) || 1
  const groups = new Map<number, ConceptStat[]>()
  for (const c of ranked) {
    if (c.degree === 0) continue
    const list = groups.get(c.community)
    if (list) list.push(c)
    else groups.set(c.community, [c])
  }
  const connected = [...groups.values()].reduce((s, g) => s + g.length, 0) || 1
  const topics: Topic[] = [...groups.entries()]
    .filter(([, members]) => members.length >= 2)
    .map(([id, members]) => ({
      id,
      top: members.slice(0, 4).map((c) => c.label),
      nodeIds: members.map((c) => c.id),
      share: members.length / connected,
      influence: members.reduce((s, c) => s + c.bc, 0) / totalBc,
    }))
    .sort((a, b) => b.influence - a.influence || b.share - a.share)

  // Gaps between the most influential topics.
  const crossWeight = new Map<string, number>()
  const bridgeScore = new Map<string, Map<string, number>>()
  for (const e of net.edges) {
    const ca = byId.get(e.a)?.community
    const cb = byId.get(e.b)?.community
    if (ca === undefined || cb === undefined || ca === cb) continue
    const key = ca < cb ? `${ca}:${cb}` : `${cb}:${ca}`
    crossWeight.set(key, (crossWeight.get(key) ?? 0) + e.weight)
    let m = bridgeScore.get(key)
    if (!m) bridgeScore.set(key, (m = new Map()))
    m.set(e.a, (m.get(e.a) ?? 0) + e.weight)
    m.set(e.b, (m.get(e.b) ?? 0) + e.weight)
  }
  const meanWeight = net.edges.length ? net.edges.reduce((s, e) => s + e.weight, 0) / net.edges.length : 1
  const pool = topics.slice(0, 6)
  const gaps: Gap[] = []
  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) {
      const A = pool[i]!
      const B = pool[j]!
      const key = A.id < B.id ? `${A.id}:${B.id}` : `${B.id}:${A.id}`
      const cross = crossWeight.get(key) ?? 0
      const density = cross / (meanWeight * Math.sqrt(A.nodeIds.length * B.nodeIds.length))
      const score = Math.sqrt(A.influence * B.influence + 1e-9) / (1 + density)
      // A bridge is a word that already touches both sides, other than the two names of the gap.
      const named = new Set([...A.top.slice(0, 2), ...B.top.slice(0, 2)])
      const bridges = [...(bridgeScore.get(key) ?? new Map<string, number>()).entries()]
        .sort((x, y) => y[1] - x[1])
        .map(([id]) => byId.get(id)?.label ?? id)
        .filter((label) => !named.has(label))
        .slice(0, 3)
      gaps.push({
        a: A.id,
        b: B.id,
        aLine: topicLine(net, A, byId),
        bLine: topicLine(net, B, byId),
        cross,
        score,
        aTop: A.top.slice(0, 3),
        bTop: B.top.slice(0, 3),
        bridges,
        questions: gapQuestions(A.top, B.top, bridges),
      })
    }
  }
  gaps.sort((x, y) => y.score - x.score)

  // Gateways: influence per use, among words seen at least twice, outside the main set.
  const mainIds = new Set(main.map((c) => c.id))
  const gateways = concepts
    .filter((c) => c.bc > 0 && c.count >= 2 && !mainIds.has(c.id))
    .sort((a, b) => b.bc / b.count - a.bc / a.count || (a.id < b.id ? -1 : 1))
    .slice(0, 6)

  // Diversity state.
  const sizes = new Map<number, number>()
  for (const c of concepts) sizes.set(c.community, (sizes.get(c.community) ?? 0) + 1)
  const topPercent = concepts.length ? (Math.max(0, ...sizes.values()) / concepts.length) * 100 : 100
  const entropy = entropyBits(ranked.slice(0, SPREAD_TOP).map((c) => c.community))
  const giantPercent = giantShare(adj) * 100
  const state = diversityState({ modularity, topPercent, entropy, giantPercent, topBc: ranked[0]?.bc ?? 0 })
  const diversity: Diversity = {
    state,
    caption: CAPTION[state],
    modularity,
    topPercent,
    entropy,
    dispersal: (entropy / 2) * 100,
    giantPercent,
    topics: topics.length,
    sentence: `${STATE_LINE[state]} Modularity ${Math.round(modularity * 100)} %, ${topics.length} topic${topics.length === 1 ? "" : "s"}, ${Math.round(topPercent)} % of words in the biggest one, influence dispersal ${Math.round((entropy / 2) * 100)} %.`,
    advice: ADVICE[state],
  }

  return {
    concepts,
    byId,
    modularity,
    topics,
    main,
    gateways,
    gaps: gaps.slice(0, opts.maxGaps ?? 3),
    diversity,
    edgeCount: net.edges.length,
  }
}

/** Statements that hold every one of these concepts, in source order. */
export function statementsWith(net: TextNetwork, conceptIds: readonly string[]): Statement[] {
  if (conceptIds.length === 0) return []
  return net.statements.filter((s) => conceptIds.every((id) => s.concepts.includes(id)))
}

/** Strongest neighbors of a concept. */
export function neighborsOf(net: TextNetwork, id: string, limit = 8): { id: string; weight: number }[] {
  const out: { id: string; weight: number }[] = []
  for (const e of net.edges) {
    if (e.a === id) out.push({ id: e.b, weight: e.weight })
    else if (e.b === id) out.push({ id: e.a, weight: e.weight })
  }
  return out.sort((x, y) => y.weight - x.weight).slice(0, limit)
}

/**
 * Two texts side by side: influential concepts both share, and the ones only
 * one of them has (InfraNodus "compare"). Reads the top `depth` of each.
 */
export function compareAnalyses(
  a: TextNetworkAnalysis,
  b: TextNetworkAnalysis,
  depth = 20,
): { shared: string[]; onlyA: string[]; onlyB: string[] } {
  const topA = [...a.concepts].sort((x, y) => y.bc - x.bc || y.count - x.count).slice(0, depth)
  const topB = [...b.concepts].sort((x, y) => y.bc - x.bc || y.count - x.count).slice(0, depth)
  const inA = new Set(a.concepts.map((c) => c.id))
  const inB = new Set(b.concepts.map((c) => c.id))
  const shared = topA.filter((c) => inB.has(c.id)).map((c) => c.label)
  const onlyA = topA.filter((c) => !inB.has(c.id)).map((c) => c.label)
  const onlyB = topB.filter((c) => !inA.has(c.id)).map((c) => c.label)
  return { shared, onlyA, onlyB }
}
