/**
 * lib/thought-see/cluster.ts — k-means and the silhouette that picks k
 *
 * Euclidean k-means, one deterministic farthest-point start per k. k runs from 2 to 8
 * (and never past the number of points). The mean silhouette picks k. Ties keep the smaller k.
 * The 2D map is `pca2`, not UMAP.
 */

import { pca2, type Vec } from "@/lib/idea-swarm/vec"

const dist2 = (a: Vec, b: Vec) => {
  let s = 0
  const n = Math.max(a.length, b.length)
  for (let i = 0; i < n; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0)
    s += d * d
  }
  return s
}

/** Assignment of each row to a cluster in `0 .. k-1`. Empty clusters keep their last centre. */
export function kmeans(vs: Vec[], k: number): number[] {
  const n = vs.length
  if (!n || k < 1) return []
  const kk = Math.min(k, n)
  const used = new Set<number>()
  const centres: Vec[] = []
  const take = (i: number) => {
    used.add(i)
    centres.push(vs[i]!.slice())
  }
  take(0)
  while (centres.length < kk) {
    let bi = -1
    let best = -1
    for (let i = 0; i < n; i++) {
      if (used.has(i)) continue
      let near = Infinity
      for (const c of centres) near = Math.min(near, dist2(vs[i]!, c))
      if (near > best) {
        best = near
        bi = i
      }
    }
    if (bi < 0) break
    take(bi)
  }
  const assign = new Array<number>(n).fill(0)
  for (let iter = 0; iter < 48; iter++) {
    let moved = false
    for (let i = 0; i < n; i++) {
      let best = 0
      let bestD = Infinity
      for (let c = 0; c < centres.length; c++) {
        const d = dist2(vs[i]!, centres[c]!)
        if (d < bestD) {
          bestD = d
          best = c
        }
      }
      if (assign[i] !== best) {
        assign[i] = best
        moved = true
      }
    }
    const sums = centres.map((c) => c.map(() => 0))
    const counts = new Array<number>(centres.length).fill(0)
    vs.forEach((v, i) => {
      const a = assign[i]!
      counts[a] = (counts[a] ?? 0) + 1
      for (let d = 0; d < sums[a]!.length; d++) sums[a]![d]! += v[d] ?? 0
    })
    for (let c = 0; c < centres.length; c++) {
      if (!counts[c]) continue
      centres[c] = sums[c]!.map((s) => s / counts[c]!)
    }
    if (!moved) break
  }
  return assign
}

/** Mean silhouette. An empty cluster scores -1 so that k is never chosen. A singleton has a = 0. */
export function meanSilhouette(vs: Vec[], assign: number[]): number {
  const n = vs.length
  if (n < 2 || assign.length !== n) return -1
  const k = Math.max(...assign) + 1
  const groups: number[][] = Array.from({ length: k }, () => [])
  assign.forEach((a, i) => groups[a]!.push(i))
  if (groups.some((g) => g.length === 0)) return -1
  let total = 0
  for (let i = 0; i < n; i++) {
    const mine = groups[assign[i]!]!
    let a = 0
    if (mine.length > 1) {
      for (const j of mine) if (j !== i) a += Math.sqrt(dist2(vs[i]!, vs[j]!))
      a /= mine.length - 1
    }
    let b = Infinity
    for (let c = 0; c < k; c++) {
      if (c === assign[i]) continue
      let m = 0
      for (const j of groups[c]!) m += Math.sqrt(dist2(vs[i]!, vs[j]!))
      m /= groups[c]!.length
      if (m < b) b = m
    }
    const den = Math.max(a, b)
    total += den ? (b - a) / den : 0
  }
  return total / n
}

export type PickedK = { k: number; silhouette: number; assign: number[] }

/** Highest mean silhouette over k = kMin..kMax. Equal scores keep the smaller k. */
export function pickK(vs: Vec[], kMin = 2, kMax = 8): PickedK | null {
  const hi = Math.min(kMax, vs.length - 1)
  if (vs.length < 2 || hi < kMin) return null
  let best: PickedK | null = null
  for (let k = kMin; k <= hi; k++) {
    const assign = kmeans(vs, k)
    const silhouette = meanSilhouette(vs, assign)
    if (!best || silhouette > best.silhouette + 1e-9 || (Math.abs(silhouette - best.silhouette) <= 1e-9 && k < best.k)) {
      best = { k, silhouette, assign }
    }
  }
  return best
}

/** PCA plane for the map. Same length as `vs`. */
export function project2(vs: Vec[]): Array<[number, number]> {
  return pca2(vs)
}
