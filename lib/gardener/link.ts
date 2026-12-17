/**
 * lib/gardener/link.ts — Link job: items that should be connected
 *
 * Pure. The same three vault-wide densify sources the weekly graph review runs (`lib/graph/graph-review.ts`):
 * reciprocal (the other side already says it), triad (two friends in common), co-member (rare lists or tags in
 * common). Mentions stay on the item's Links tab (title × notes is vault-squared). Only suggestions at or above
 * `MIN_SCORE` reach the card, best first, one per pair. Accept writes the link on `sourceId`, as the Links tab does.
 */
import { mergeSuggestions, type DensifyContext } from "@/lib/graph/densify"
import { coMemberSource } from "@/lib/graph/densify/co-member"
import { reciprocalSource } from "@/lib/graph/densify/reciprocal"
import { triadSource } from "@/lib/graph/densify/triad"
import { linkIndexOf } from "@/lib/graph/link-index"
import { relationLabel } from "@/lib/links"
import type { Task } from "@/lib/types"
import { integrityCheck } from "@/lib/graph-integrity/check"
import { titleOf } from "./shared"
import type { TidyUp } from "./types"

type LinkUp = Extract<TidyUp, { kind: "link" }>
type UnlinkUp = Extract<TidyUp, { kind: "unlink" }>

export const MIN_SCORE = 0.5

export function linkId(sourceId: string, relation: string, targetId: string): string {
  return `link:${sourceId}:${relation}:${targetId}`
}

export function linkings(tasks: readonly Task[], dismissed: ReadonlySet<string>, limit: number): LinkUp[] {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const title = (id: string) => {
    const t = byId.get(id)
    return t ? titleOf(t) : id
  }
  const links = linkIndexOf(tasks)
  const ctx: DensifyContext = { all: tasks, links, title }
  const pool: (LinkUp & { score: number })[] = []
  const seen = new Set<string>()
  for (const item of tasks) {
    if (item.secret || item.loggedAction) continue
    if (!links.neighbours(item.id).size && !(item.lists?.length || item.tags?.length)) continue
    for (const s of mergeSuggestions(item, [reciprocalSource(item, ctx), triadSource(item, ctx), coMemberSource(item, ctx)], { links, limit: 2 })) {
      if (s.score < MIN_SCORE) continue
      const other = byId.get(s.otherId)
      if (!other || other.secret) continue
      const pair = [item.id, s.otherId].sort().join("|")
      if (seen.has(pair)) continue
      const id = linkId(item.id, s.relation, s.otherId)
      if (dismissed.has(id)) continue
      seen.add(pair)
      pool.push({
        id,
        kind: "link",
        job: "link",
        sourceId: item.id,
        relation: s.relation,
        targetId: s.otherId,
        line: `Link "${titleOf(item)}" ${relationLabel(s.relation) || s.relation} "${titleOf(other)}"`,
        reason: s.reason,
        score: s.score,
      })
    }
  }
  pool.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1))
  return pool.slice(0, limit).map(({ score: _score, ...rest }) => rest)
}

export function unlinkId(sourceId: string, linkId: string): string {
  return `unlink:${sourceId}:${linkId}`
}

/**
 * G8: links the nightly integrity check found broken (target gone) or pointing at their own item, as tidy-ups that
 * take them off. They go before new links on the card: a fix beats a suggestion.
 */
export function unlinkings(tasks: readonly Task[], dismissed: ReadonlySet<string>): UnlinkUp[] {
  const { brokenLinks, selfLinks } = integrityCheck({ tasks, lists: [] })
  return [...brokenLinks, ...selfLinks]
    .map((row): UnlinkUp => ({
      id: unlinkId(row.itemId, row.linkId),
      kind: "unlink",
      job: "link",
      sourceId: row.itemId,
      linkId: row.linkId,
      targetId: row.targetId,
      line: row.targetId === row.itemId ? `Remove the self-link on "${titleOf(tasks.find((t) => t.id === row.itemId)!)}"` : row.line.replace(/\.$/, "") + ": remove the link",
      reason: row.targetId === row.itemId ? "An item cannot be related to itself." : `No item has id ${row.targetId} any more (deleted or merged away).`,
    }))
    .filter((t) => !dismissed.has(t.id))
}
