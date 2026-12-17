/**
 * lib/thought-see/run.ts — One night: embed what is missing, then cluster
 *
 * Names and tags are asked after the clusters exist. Either call may fail. The clusters
 * are still kept. Vectors come only from the injected embedder.
 */

import type { Embedder } from "@/lib/idea-swarm/embed"
import type { Vec } from "@/lib/idea-swarm/vec"
import { pickK, project2 } from "./cluster"
import { embedMissing, type VecCache } from "./embed-cache"
import { LOOKBACK_DAYS, linesInWindow, windowFrom } from "./lines"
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
  lookback?: number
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

export async function seeThoughts(input: SeeInput): Promise<SeeResult> {
  const days = input.lookback ?? LOOKBACK_DAYS
  const window = linesInWindow(input.lines, input.night, days)
  const embed = await embedMissing(window, input.embedder, input.cache)
  const kept: ThoughtLine[] = []
  const vecs: Vec[] = []
  for (const line of window) {
    const v = await input.cache.get(line.id)
    if (!v?.length) continue
    kept.push(line)
    vecs.push(v)
  }
  const picked = vecs.length >= 2 ? pickK(vecs) : null
  const xy = picked ? project2(vecs) : []
  const byCluster = new Map<number, number[]>()
  picked?.assign.forEach((c, i) => {
    const list = byCluster.get(c) ?? []
    list.push(i)
    byCluster.set(c, list)
  })
  const order = [...byCluster.keys()].sort((a, b) => a - b)
  const draft = order.map((c) => {
    const members = byCluster.get(c)!
    const key = medoidId(kept, vecs, members)
    let x = 0
    let y = 0
    for (const i of members) {
      x += xy[i]![0]
      y += xy[i]![1]
    }
    return { index: c, key, count: members.length, x: x / members.length, y: y / members.length, members }
  })
  let modelCalls = 0
  let named: Record<string, string> = {}
  if (input.names && draft.length) {
    modelCalls += 1
    named = await proposeNames(
      draft.map((c) => ({ key: c.key, samples: c.members.slice(0, 8).map((i) => kept[i]!.text) })),
      input.names,
    )
  }
  const clusters: ThoughtCluster[] = draft.map(({ members: _members, ...c }) => ({
    ...c,
    ...(named[c.key] ? { proposed: named[c.key] } : {}),
  }))
  const clusterAt = new Map(picked?.assign.map((c, i) => [i, c]) ?? [])
  const points: ThoughtPoint[] = picked
    ? kept.map((line, i) => ({
        id: line.id,
        day: line.day,
        at: line.at,
        x: xy[i]![0],
        y: xy[i]![1],
        cluster: clusterAt.get(i) ?? 0,
        text: line.text,
      }))
    : []
  let tags = input.priorTags ?? {}
  if (input.tags && window.length) {
    const asked = await proposeTags(window, input.tags, tags)
    tags = asked.tags
    if (asked.asked) modelCalls += 1
  }
  const snapshot: ThoughtSnapshot = {
    night: input.night,
    from: windowFrom(input.night, days),
    to: input.night,
    k: picked?.k ?? 0,
    silhouette: picked?.silhouette ?? 0,
    clusters,
    points,
    lineIds: window.map((l) => l.id),
    embedded: embed.embedded,
    ...(embed.skipped ? { skipped: embed.skipped } : {}),
    modelCalls,
  }
  return { snapshot, tags }
}
