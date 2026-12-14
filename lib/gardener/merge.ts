/**
 * lib/gardener/merge.ts — Merge job: two items or two lists that are one thing
 *
 * Pure. Items: open items of one type whose titles read the same once case and marks are gone, with no dates
 * that tell them apart (two "Call the bank" on different days are two calls), plus person items that
 * `identityCandidates` says are one person (same name, nickname, handle, or external id). Lists: two of your own
 * lists with the same name. The survivor is the richer one; `lib/item-merge.ts` and `lib/list-merge.ts` do the
 * field assembly when the person accepts.
 */
import { identityCandidates } from "@/lib/graph/identity-match"
import type { List, Task } from "@/lib/types"
import { gardenLists, sameKey, titleOf, touchedAt } from "./shared"
import type { TidyUp } from "./types"

type MergeItems = Extract<TidyUp, { kind: "merge-items" }>
type MergeLists = Extract<TidyUp, { kind: "merge-lists" }>

function mergeable(item: Task): boolean {
  if (item.completed || item.loggedAction || item.secret || item.isRepeated) return false
  return sameKey(titleOf(item)).length >= 3
}

function dateMark(item: Task): string {
  const d = (v: Date | string | undefined) => (v ? new Date(v).toISOString().slice(0, 10) : "")
  return `${d(item.scheduledDate)}|${d(item.deadline)}`
}

/** Richest first: more lists and links, then more fields held, then the oldest. */
function richness(item: Task): number {
  return (item.lists?.length ?? 0) * 3 + (item.links?.length ?? 0) * 3 + Object.keys(item.attributes ?? {}).length + (item.notes ? 2 : 0)
}

function bySurvivor(a: Task, b: Task): number {
  return richness(b) - richness(a) || touchedAt({ createdAt: a.createdAt }) - touchedAt({ createdAt: b.createdAt }) || (a.id < b.id ? -1 : 1)
}

function itemGroupId(ids: string[]): string {
  return `merge-items:${[...ids].sort().join("+")}`
}

/** Union-find over pairs, so "A same as B" and "B same as C" make one group. */
function groupsOf(pairs: [string, string][]): string[][] {
  const parent = new Map<string, string>()
  const find = (x: string): string => {
    const p = parent.get(x) ?? x
    if (p === x) return x
    const r = find(p)
    parent.set(x, r)
    return r
  }
  for (const [a, b] of pairs) {
    if (!parent.has(a)) parent.set(a, a)
    if (!parent.has(b)) parent.set(b, b)
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb)
  }
  const groups = new Map<string, string[]>()
  for (const id of parent.keys()) {
    const r = find(id)
    ;(groups.get(r) ?? groups.set(r, []).get(r)!).push(id)
  }
  return [...groups.values()].filter((g) => g.length > 1)
}

export function itemMerges(tasks: readonly Task[], dismissed: ReadonlySet<string>): MergeItems[] {
  const open = tasks.filter(mergeable)
  const byId = new Map(open.map((t) => [t.id, t]))
  const pairs: [string, string][] = []
  const why = new Map<string, string>()

  const byKey = new Map<string, Task[]>()
  for (const t of open) {
    const key = `${t.type ?? "item"}::${sameKey(titleOf(t))}::${dateMark(t)}`
    ;(byKey.get(key) ?? byKey.set(key, []).get(key)!).push(t)
  }
  for (const group of byKey.values()) {
    if (group.length < 2) continue
    for (let i = 1; i < group.length; i++) pairs.push([group[0]!.id, group[i]!.id])
    for (const t of group) why.set(t.id, `Same title "${titleOf(group[0]!)}" on ${group.length} ${group[0]!.type ?? "item"} items.`)
  }

  for (const c of identityCandidates({ items: open, scopes: [] })) {
    if (!byId.has(c.sourceId) || !byId.has(c.targetId)) continue
    pairs.push([c.sourceId, c.targetId])
    if (!why.has(c.sourceId)) why.set(c.sourceId, c.reason)
  }

  const out: MergeItems[] = []
  for (const ids of groupsOf(pairs)) {
    const id = itemGroupId(ids)
    if (dismissed.has(id)) continue
    const items = ids.map((x) => byId.get(x)!).sort(bySurvivor)
    const survivor = items[0]!
    const reason = ids.map((x) => why.get(x)).find(Boolean) ?? "Same thing twice."
    out.push({
      id,
      kind: "merge-items",
      job: "merge",
      survivorId: survivor.id,
      discardedIds: items.slice(1).map((t) => t.id),
      line: `Merge ${items.length} "${titleOf(survivor)}" into one`,
      reason,
    })
  }
  return out.sort((a, b) => b.discardedIds.length - a.discardedIds.length || (a.id < b.id ? -1 : 1))
}

export function listMerges(lists: readonly List[], tasks: readonly Task[], dismissed: ReadonlySet<string>): MergeLists[] {
  const size = new Map<string, number>()
  for (const t of tasks) for (const l of t.lists ?? []) size.set(l, (size.get(l) ?? 0) + 1)
  const byName = new Map<string, List[]>()
  for (const l of gardenLists(lists)) {
    if (l.membershipRules?.length) continue
    const key = `${l.parentListId ?? ""}::${sameKey(l.name)}`
    if (key.endsWith("::")) continue
    ;(byName.get(key) ?? byName.set(key, []).get(key)!).push(l)
  }
  const out: MergeLists[] = []
  for (const group of byName.values()) {
    if (group.length < 2) continue
    const sorted = [...group].sort((a, b) => (size.get(b.id) ?? 0) - (size.get(a.id) ?? 0) || (a.id < b.id ? -1 : 1))
    const id = `merge-lists:${sorted.map((l) => l.id).sort().join("+")}`
    if (dismissed.has(id)) continue
    const survivor = sorted[0]!
    const counts = sorted.map((l) => size.get(l.id) ?? 0).join(" + ")
    out.push({
      id,
      kind: "merge-lists",
      job: "merge",
      survivorId: survivor.id,
      discardedIds: sorted.slice(1).map((l) => l.id),
      line: `Merge ${sorted.length} lists named "${survivor.name}"`,
      reason: `${sorted.length} lists share the name "${survivor.name}" (${counts} items).`,
    })
  }
  return out
}
