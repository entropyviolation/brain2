/**
 * lib/text-network/metrics.ts — Betweenness, degree, Louvain communities, modularity
 *
 * Pure graph math over `TextNetwork` nodes and edges. Betweenness is Brandes
 * on hops (edge weight does not shorten a path), normalized to 0..1. Communities
 * are Louvain (Blondel et al. 2008) on edge weight, with a fixed node order so
 * the same text always gives the same clusters.
 */
import type { NetEdge, NetNode } from "@/lib/text-network/build"

export interface Adjacency {
  ids: string[]
  index: Map<string, number>
  /** Neighbor index → weight, per node. */
  nbr: Map<number, number>[]
}

export function adjacency(nodes: readonly NetNode[], edges: readonly NetEdge[]): Adjacency {
  const ids = nodes.map((n) => n.id)
  const index = new Map(ids.map((id, i) => [id, i]))
  const nbr = ids.map(() => new Map<number, number>())
  for (const e of edges) {
    const a = index.get(e.a)
    const b = index.get(e.b)
    if (a === undefined || b === undefined || a === b) continue
    nbr[a]!.set(b, (nbr[a]!.get(b) ?? 0) + e.weight)
    nbr[b]!.set(a, (nbr[b]!.get(a) ?? 0) + e.weight)
  }
  return { ids, index, nbr }
}

/** Brandes betweenness on hops, undirected, normalized by (n-1)(n-2)/2. */
export function betweennessOf(adj: Adjacency): number[] {
  const n = adj.ids.length
  const bc = new Array<number>(n).fill(0)
  for (let s = 0; s < n; s++) {
    const stack: number[] = []
    const pred: number[][] = Array.from({ length: n }, () => [])
    const sigma = new Array<number>(n).fill(0)
    const dist = new Array<number>(n).fill(-1)
    sigma[s] = 1
    dist[s] = 0
    const queue = [s]
    for (let qi = 0; qi < queue.length; qi++) {
      const v = queue[qi]!
      stack.push(v)
      for (const w of adj.nbr[v]!.keys()) {
        if (dist[w]! < 0) {
          dist[w] = dist[v]! + 1
          queue.push(w)
        }
        if (dist[w] === dist[v]! + 1) {
          sigma[w]! += sigma[v]!
          pred[w]!.push(v)
        }
      }
    }
    const delta = new Array<number>(n).fill(0)
    while (stack.length) {
      const w = stack.pop()!
      for (const v of pred[w]!) delta[v]! += (sigma[v]! / sigma[w]!) * (1 + delta[w]!)
      if (w !== s) bc[w]! += delta[w]!
    }
  }
  // Each pair was counted from both ends.
  const norm = n > 2 ? ((n - 1) * (n - 2)) / 2 : 1
  return bc.map((v) => v / 2 / norm)
}

export function weightedDegreeOf(adj: Adjacency): number[] {
  return adj.nbr.map((m) => [...m.values()].reduce((s, w) => s + w, 0))
}

interface Level {
  /** Self-loop weight (internal weight folded into a super-node), counted once. */
  self: number[]
  nbr: Map<number, number>[]
}

/** One Louvain move phase. Returns the community of every node in this level. */
function movePhase(level: Level, m2: number): { comm: number[]; moved: boolean } {
  const n = level.nbr.length
  const k = level.nbr.map((m, i) => [...m.values()].reduce((s, w) => s + w, 0) + 2 * level.self[i]!)
  const comm = Array.from({ length: n }, (_, i) => i)
  const tot = [...k]
  let moved = false
  for (let pass = 0; pass < 24; pass++) {
    let changed = false
    for (let i = 0; i < n; i++) {
      const own = comm[i]!
      const toComm = new Map<number, number>()
      for (const [j, w] of level.nbr[i]!) toComm.set(comm[j]!, (toComm.get(comm[j]!) ?? 0) + w)
      tot[own]! -= k[i]!
      const gain = (c: number) => (toComm.get(c) ?? 0) - (tot[c]! * k[i]!) / m2
      let best = own
      let bestGain = gain(own)
      for (const c of toComm.keys()) {
        const g = gain(c)
        if (g > bestGain + 1e-12) {
          best = c
          bestGain = g
        }
      }
      tot[best]! += k[i]!
      if (best !== own) {
        comm[i] = best
        changed = true
        moved = true
      }
    }
    if (!changed) break
  }
  return { comm, moved }
}

/**
 * Louvain communities. Returns a community number per node (0 = the largest
 * by node count) and the modularity of that split.
 */
export function louvain(adj: Adjacency): { community: number[]; modularity: number } {
  const n = adj.ids.length
  const total = adj.nbr.reduce((s, m) => s + [...m.values()].reduce((x, w) => x + w, 0), 0) / 2
  if (n === 0 || total === 0) return { community: adj.ids.map((_, i) => i), modularity: 0 }
  const m2 = total * 2
  let level: Level = { self: new Array(n).fill(0), nbr: adj.nbr.map((m) => new Map(m)) }
  // member[i] = super-node of original node i.
  let member = Array.from({ length: n }, (_, i) => i)
  for (let round = 0; round < 12; round++) {
    const { comm, moved } = movePhase(level, m2)
    if (!moved) break
    const renum = new Map<number, number>()
    for (const c of comm) if (!renum.has(c)) renum.set(c, renum.size)
    member = member.map((s) => renum.get(comm[s]!)!)
    const size = renum.size
    const self = new Array<number>(size).fill(0)
    const nbr = Array.from({ length: size }, () => new Map<number, number>())
    level.nbr.forEach((m, i) => {
      const ci = renum.get(comm[i]!)!
      self[ci]! += level.self[i]!
      for (const [j, w] of m) {
        const cj = renum.get(comm[j]!)!
        if (ci === cj) {
          if (i < j) self[ci]! += w
        } else nbr[ci]!.set(cj, (nbr[ci]!.get(cj) ?? 0) + w)
      }
    })
    level = { self, nbr }
    if (size === 1) break
  }
  // Number communities by size, largest first, ties by first member.
  const sizes = new Map<number, { size: number; first: number }>()
  member.forEach((c, i) => {
    const s = sizes.get(c)
    if (s) s.size++
    else sizes.set(c, { size: 1, first: i })
  })
  const order = [...sizes.entries()].sort((a, b) => b[1].size - a[1].size || a[1].first - b[1].first).map(([c]) => c)
  const rank = new Map(order.map((c, i) => [c, i]))
  const community = member.map((c) => rank.get(c)!)
  return { community, modularity: modularityOf(adj, community) }
}

/** Newman modularity of a split, on edge weight. */
export function modularityOf(adj: Adjacency, community: readonly number[]): number {
  let total = 0
  const inner = new Map<number, number>()
  const deg = new Map<number, number>()
  adj.nbr.forEach((m, i) => {
    const ci = community[i]!
    for (const [j, w] of m) {
      total += w
      deg.set(ci, (deg.get(ci) ?? 0) + w)
      if (community[j] === ci) inner.set(ci, (inner.get(ci) ?? 0) + w)
    }
  })
  if (total === 0) return 0
  // `total` is 2m, and `inner` counted each internal edge twice.
  let q = 0
  for (const [c, d] of deg) q += (inner.get(c) ?? 0) / total - (d / total) ** 2
  return q
}

/** Share of nodes (0..1) in the largest connected piece. */
export function giantShare(adj: Adjacency): number {
  const n = adj.ids.length
  if (n === 0) return 0
  const seen = new Uint8Array(n)
  let best = 0
  for (let s = 0; s < n; s++) {
    if (seen[s]) continue
    let size = 0
    const stack = [s]
    seen[s] = 1
    while (stack.length) {
      const v = stack.pop()!
      size++
      for (const w of adj.nbr[v]!.keys()) {
        if (!seen[w]) {
          seen[w] = 1
          stack.push(w)
        }
      }
    }
    best = Math.max(best, size)
  }
  return best / n
}

/** Shannon entropy of a distribution, normalized to 0..1 by log(number of bins). */
export function normalizedEntropy(values: readonly number[]): number {
  const sum = values.reduce((s, v) => s + v, 0)
  const parts = values.filter((v) => v > 0)
  if (sum === 0 || parts.length <= 1 || values.length <= 1) return 0
  const h = -parts.reduce((s, v) => s + (v / sum) * Math.log(v / sum), 0)
  return h / Math.log(values.length)
}
