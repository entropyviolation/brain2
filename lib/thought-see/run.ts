/**
 * lib/thought-see/run.ts — One night: embed what is missing, then cluster
 *
 * Names and tags are asked after the clusters exist. Either call may fail. The clusters
 * are still kept. Vectors come only from the injected embedder.
 */

import type { Embedder } from "@/lib/idea-swarm/embed"
import type { Vec } from "@/lib/idea-swarm/vec"
import { clusterAt, pickK, project2, type PickedK } from "./cluster"
import { embedMissing, type VecCache } from "./embed-cache"
import { LOOKBACK_DAYS, linesInWindow, spanFrom, type Lookback } from "./lines"
import { proposeNames, type NameProposer } from "./names"
import { proposeTags, type TagProposer } from "./tags"
import type { ThoughtCluster, ThoughtLine, ThoughtPoint, ThoughtSnapshot, ThoughtTag } from "./types"

export type SeeInput = {
  night: string
  lines: readonly ThoughtLine[]
  embedder: Embedder
  cache: VecCache
  names?: NameProposer
  tags?: TagProposer
  priorTags?: Record<string, ThoughtTag[]>
  /** Days back from `night`, or "all". Default 90. */
  lookback?: Lookback
  /** When set, this many clusters. Otherwise silhouette picks from 2 to 8. */
  k?: number
}

export type SeeResult = { snapshot: ThoughtSnapshot; tags: Record<string, ThoughtTag[]> }

function medoidId(lines: ThoughtLine[], vecs: Vec[], members: number[]): string {
  let best = members[0] ?? 0
  let bestD = Infinity
  const centre = vecs[0]?.map(() => 0) ?? []
  for (const i of members) for (let d = 0; d < centre.length; d++) centre[d]! += (vecs[i]![d] ?? 0) / members.length
  for (const i of members) {
    let s = 0
    for (let d = 0; d < centre.length; d++) {
      const diff = (vecs[i]![d] ?? 0) - centre[d]!
      s += diff * diff
    }
    if (s < bestD) {
      bestD = s
      best = i
    }
  }
  return lines[best]!.id
}

/**
 * Keep only rows whose vector has the most common width. A vector from another embed
 * model would break the distances and the PCA; its line stays loose instead.
 */
export function oneWidth(lines: ThoughtLine[], vecs: Vec[]): { lines: ThoughtLine[]; vecs: Vec[] } {
  const tally = new Map<number, number>()
  for (const v of vecs) tally.set(v.length, (tally.get(v.length) ?? 0) + 1)
  let width = 0
  let most = 0
  for (const [w, n] of tally) if (n > most || (n === most && w > width)) [width, most] = [w, n]
  if (tally.size <= 1) return { lines, vecs }
  const keep = vecs.map((v) => v.length === width)
  return { lines: lines.filter((_, i) => keep[i]), vecs: vecs.filter((_, i) => keep[i]) }
}

function lay(kept: ThoughtLine[], vecs: Vec[], picked: PickedK): { clusters: ThoughtCluster[]; points: ThoughtPoint[] } {
  const xy = project2(vecs)
  const byCluster = new Map<number, number[]>()
  picked.assign.forEach((c, i) => {
    const list = byCluster.get(c) ?? []
    list.push(i)
    byCluster.set(c, list)
  })
  const clusters: ThoughtCluster[] = [...byCluster.keys()].sort((a, b) => a - b).map((c) => {
    const members = byCluster.get(c)!
    let x = 0
    let y = 0
    for (const i of members) {
      x += xy[i]![0]
      y += xy[i]![1]
    }
    return { index: c, key: medoidId(kept, vecs, members), count: members.length, x: x / members.length, y: y / members.length }
  })
  const clusterAtRow = new Map(picked.assign.map((c, i) => [i, c]))
  const points: ThoughtPoint[] = kept.map((line, i) => ({
    id: line.id,
    day: line.day,
    at: line.at,
    x: xy[i]![0],
    y: xy[i]![1],
    cluster: clusterAtRow.get(i) ?? 0,
    text: line.text,
  }))
  return { clusters, points }
}

/**
 * Draw the same lines again at a new count. `k` omitted lets silhouette pick.
 * Returns null when this device has no vector for the book, and the book stays as it was.
 * A proposed name survives when its medoid line is still a centre.
 */
export function regroup(snap: ThoughtSnapshot, byId: ReadonlyMap<string, Vec>, k?: number): ThoughtSnapshot | null {
  let kept: ThoughtLine[] = []
  let vecs: Vec[] = []
  for (const p of snap.points) {
    const v = byId.get(p.id)
    if (!v?.length) continue
    kept.push({ id: p.id, at: p.at, day: p.day, text: p.text ?? "" })
    vecs.push(v)
  }
  ;({ lines: kept, vecs } = oneWidth(kept, vecs))
  if (!vecs.length) return null
  const fixed = k != null && Number.isInteger(k) && k >= 1
  const picked = fixed ? clusterAt(vecs, k!) : vecs.length >= 2 ? pickK(vecs) : null
  if (!picked) return null
  const laid = lay(kept, vecs, picked)
  return {
    ...snap,
    k: picked.k,
    silhouette: picked.silhouette,
    clusters: keepNames(laid.clusters, snap.clusters),
    points: laid.points,
  }
}

/** A failed or absent proposal keeps the name an earlier book had for the same medoid line. */
export function keepNames(clusters: ThoughtCluster[], prior: readonly ThoughtCluster[]): ThoughtCluster[] {
  const had = new Map(prior.flatMap((c) => (c.proposed ? [[c.key, c.proposed] as const] : [])))
  return clusters.map((c) => (c.proposed || !had.has(c.key) ? c : { ...c, proposed: had.get(c.key) }))
}

export async function seeThoughts(input: SeeInput): Promise<SeeResult> {
  const days = input.lookback ?? LOOKBACK_DAYS
  const window = linesInWindow(input.lines, input.night, days)
  const embed = await embedMissing(window, input.embedder, input.cache)
  let kept: ThoughtLine[] = []
  let vecs: Vec[] = []
  for (const line of window) {
    const v = await input.cache.get(line.id)
    if (!v?.length) continue
    kept.push(line)
    vecs.push(v)
  }
  ;({ lines: kept, vecs } = oneWidth(kept, vecs))
  const fixed = input.k != null && Number.isInteger(input.k) && input.k >= 1
  const picked = !vecs.length ? null : fixed ? clusterAt(vecs, input.k!) : vecs.length >= 2 ? pickK(vecs) : null
  const laid = picked ? lay(kept, vecs, picked) : { clusters: [] as ThoughtCluster[], points: [] as ThoughtPoint[] }
  const samples = new Map<string, string[]>()
  if (picked) {
    const byCluster = new Map<number, number[]>()
    picked.assign.forEach((c, i) => {
      const list = byCluster.get(c) ?? []
      list.push(i)
      byCluster.set(c, list)
    })
    for (const c of laid.clusters) samples.set(c.key, (byCluster.get(c.index) ?? []).slice(0, 8).map((i) => kept[i]!.text))
  }
  let modelCalls = 0
  let named: Record<string, string> = {}
  if (input.names && laid.clusters.length) {
    modelCalls += 1
    named = await proposeNames(
      laid.clusters.map((c) => ({ key: c.key, samples: samples.get(c.key) ?? [] })),
      input.names,
    )
  }
  const clusters: ThoughtCluster[] = laid.clusters.map((c) => ({
    ...c,
    ...(named[c.key] ? { proposed: named[c.key] } : {}),
  }))
  const points = laid.points
  let tags = input.priorTags ?? {}
  if (input.tags && window.length) {
    const asked = await proposeTags(window, input.tags, tags)
    tags = asked.tags
    if (asked.asked) modelCalls += 1
  }
  const snapshot: ThoughtSnapshot = {
    night: input.night,
    from: spanFrom(input.night, days, window),
    to: input.night,
    k: picked?.k ?? 0,
    silhouette: picked?.silhouette ?? 0,
    clusters,
    points,
    lineIds: window.map((l) => l.id),
    embedded: embed.embedded,
    ...(embed.skipped ? { skipped: embed.skipped } : {}),
    modelCalls,
    lookback: days,
  }
  return { snapshot, tags }
}
