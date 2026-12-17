/**
 * lib/search-also-linked.ts — One hop out from keyword hits.
 *
 * Keyword search finds items by their own words. This adds the items one link
 * away from the top hits that did not match themselves, so a person, place or
 * project tied to what you typed still shows. Pure. Each row names the hit it
 * came through and the relation, so you can see why it is there.
 *
 * Ranked by how many top hits link to it, then by the best hit's rank. Secret
 * items stay out unless asked, and so do the callers' hidden items.
 */
import { linkIndexOf } from "@/lib/graph/link-index"
import { isSecret } from "@/lib/secrets"
import type { Item, ItemRecord } from "@/lib/types"

export interface AlsoLinked {
  item: Item
  /** The keyword hit this was reached through (the best ranked one). */
  viaId: string
  /** The relation as read from the hit: hit → relation → item. */
  relation: string
  /** How many of the top hits link here. */
  hits: number
}

export interface AlsoLinkedOptions {
  /** How many top keyword hits to step out from. Default 5. */
  from?: number
  /** Most rows returned. Default 5. */
  limit?: number
  includeSecrets?: boolean
  /** Items the caller keeps out (hidden, completed). */
  skip?: (item: Item) => boolean
}

export function alsoLinked(hitIds: readonly string[], all: readonly ItemRecord[], options: AlsoLinkedOptions = {}): AlsoLinked[] {
  const { from = 5, limit = 5, includeSecrets = false, skip } = options
  if (hitIds.length === 0 || limit <= 0) return []
  const index = linkIndexOf(all)
  const matched = new Set(hitIds)
  const found = new Map<string, { viaId: string; relation: string; rank: number; hits: Set<string> }>()
  hitIds.slice(0, from).forEach((hitId, rank) => {
    for (const step of index.steps(hitId)) {
      if (matched.has(step.to)) continue
      const item = index.byId.get(step.to)
      if (!item || (!includeSecrets && isSecret(item)) || skip?.(item as Item)) continue
      const known = found.get(step.to)
      if (known) known.hits.add(hitId)
      else found.set(step.to, { viaId: hitId, relation: step.relation, rank, hits: new Set([hitId]) })
    }
  })
  return [...found.entries()]
    .sort(([a, x], [b, y]) => y.hits.size - x.hits.size || x.rank - y.rank || (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, limit)
    .map(([id, f]) => ({ item: index.byId.get(id) as Item, viaId: f.viaId, relation: f.relation, hits: f.hits.size }))
}
