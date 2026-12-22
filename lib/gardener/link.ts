/**
 * lib/gardener/link.ts — Link job: items that should be connected
 *
 * Pure. The same three vault-wide densify sources the weekly graph review runs (`lib/graph/graph-review.ts`):
 * reciprocal (the other side already says it), triad (two friends in common), co-member (rare tags in common, on
 * different lists, with a telling word in both titles). Mentions stay on the item's Links tab (title × notes is vault-squared). Only suggestions at or above
 * `MIN_SCORE` reach the card, best first, one per pair. Accept writes the link on `sourceId`, as the Links tab does.
 *
 * Same-name activity logs are a separate proposal (`sameNameLinkings`): six "Smoked weed" rows stay six items
 * and get one "link as the same activity" tidy-up. That is a `related` link, not a merge.
 */
import { mergeSuggestions, type DensifyContext } from "@/lib/graph/densify"
import { coMemberSource } from "@/lib/graph/densify/co-member"
import { reciprocalSource } from "@/lib/graph/densify/reciprocal"
import { triadSource } from "@/lib/graph/densify/triad"
import { linkIndexOf } from "@/lib/graph/link-index"
import { hasLink, relationLabel } from "@/lib/links"
import type { Task } from "@/lib/types"
import { integrityCheck } from "@/lib/graph-integrity/check"
import { wouldMergePair } from "./merge"
import { apart, homesOf, pairKey, rewordedPairs, thingWordsOf, type PairVerdict } from "./same"
import { sameKey, titleOf, touchedAt } from "./shared"
import type { TidyUp } from "./types"

type LinkUp = Extract<TidyUp, { kind: "link" }>
type LinkGroup = Extract<TidyUp, { kind: "link-group" }>
type UnlinkUp = Extract<TidyUp, { kind: "unlink" }>

const SAME_ACTIVITY = "related" as const

function linkedEitherWay(a: Task, b: Task): boolean {
  const touches = (item: Task, otherId: string) =>
    (item.links ?? []).some((link) => link.targetId === otherId) || hasLink(item.links, SAME_ACTIVITY, otherId)
  return touches(a, b.id) || touches(b, a.id)
}

/**
 * One tidy-up per repeated name: the oldest item is the hub, every other separate log links to it.
 * Pairs the Merge job would fold are left to Merge.
 */
export function sameNameLinkings(tasks: readonly Task[], dismissed: ReadonlySet<string>): LinkGroup[] {
  const buckets = new Map<string, Task[]>()
  for (const item of tasks) {
    if (item.secret || item.stepOf || item.parentTaskId) continue
    const key = sameKey(titleOf(item))
    if (key.length < 3) continue
    ;(buckets.get(key) ?? buckets.set(key, []).get(key)!).push(item)
  }
  const out: LinkGroup[] = []
  for (const group of buckets.values()) {
    if (group.length < 2) continue
    const folded = new Set<string>()
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        if (!wouldMergePair(group[i]!, group[j]!)) continue
        folded.add(group[i]!.id)
        folded.add(group[j]!.id)
      }
    }
    const kept = group.filter((item) => !folded.has(item.id))
    if (kept.length < 2) continue
    const ordered = [...kept].sort(
      (a, b) => touchedAt({ createdAt: a.createdAt }) - touchedAt({ createdAt: b.createdAt }) || (a.id < b.id ? -1 : 1),
    )
    const hub = ordered[0]!
    const members = ordered.slice(1).filter((item) => !linkedEitherWay(hub, item))
    if (!members.length) continue
    const ids = [hub.id, ...members.map((item) => item.id)].sort()
    const id = `link-same:${ids.join("+")}`
    if (dismissed.has(id)) continue
    const title = titleOf(hub)
    out.push({
      id,
      kind: "link-group",
      job: "link",
      hubId: hub.id,
      memberIds: members.map((item) => item.id),
      relation: SAME_ACTIVITY,
      line: `Link ${kept.length} "${title}" as the same activity`,
      reason: `Same name, each kept as its own log (its own time or details). Linked, not merged.`,
    })
  }
  return out.sort((a, b) => b.memberIds.length - a.memberIds.length || (a.id < b.id ? -1 : 1))
}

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
      // The other item's mention already shows on this one as a backlink, and a one-word title ("new") is mentioned by chance.
      if (/^mention/.test(s.relation)) continue
      // One list already says two things go together ("lamp oil" and "door hinge" are both for the house), so
      // items that share one are not linked for it. Across lists, their titles must share a telling word too.
      if (s.source === "co-member") {
        if ((item.lists ?? []).some((l) => other.lists?.includes(l))) continue
        if (!thingWordsOf(titleOf(item)).some((w) => thingWordsOf(titleOf(other)).includes(w))) continue
      }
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

/** Pairs the Same-thing BIMBY read as two to-dos about one thing: linked, not merged. */
export function relatedLinkings(tasks: readonly Task[], dismissed: ReadonlySet<string>, verdicts: Readonly<Record<string, PairVerdict>> = {}): LinkUp[] {
  if (!Object.values(verdicts).includes("related")) return []
  const homes = homesOf(tasks)
  return rewordedPairs(tasks).flatMap((p): LinkUp[] => {
    const id = linkId(p.a.id, SAME_ACTIVITY, p.b.id)
    // One shared word ("list", "shower") is a coincidence more often than a connection.
    if (p.telling < 2 || verdicts[pairKey(p.a, p.b)] !== "related" || dismissed.has(id) || linkedEitherWay(p.a, p.b) || apart(p.a.id, p.b.id, homes)) return []
    // Two items on one list already sit together.
    if ((p.a.lists ?? []).some((l) => p.b.lists?.includes(l))) return []
    return [{ id, kind: "link", job: "link", sourceId: p.a.id, relation: SAME_ACTIVITY, targetId: p.b.id, line: `Link "${titleOf(p.a)}" and "${titleOf(p.b)}"`, reason: `The local model read these as two to-dos about one thing (both say ${p.shared.map((w) => `“${w}”`).join(", ")}).` }]
  })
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
