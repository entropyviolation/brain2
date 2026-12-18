/**
 * lib/gardener/merge.ts — Merge job: two items or two lists that are one thing
 *
 * Pure. Items: open items of one type whose titles read the same once case and marks are gone, with the same
 * schedule/deadline day, and no separate-instance signal (logged actions, tracking pointers, different created
 * times, durations, or time logs — six "Smoked weed" rows stay six; two bare "Party on Saturday" captures near
 * each other may still merge), plus person items that `identityCandidates` says are one person. Lists: two of
 * your lists with the same name. The survivor is the richer one; `lib/item-merge.ts` and `lib/list-merge.ts` do
 * the field assembly when the person accepts.
 */
import { identityCandidates } from "@/lib/graph/identity-match"
import { isLoggedAction } from "@/lib/item-utils"
import { LOGGED_ACTION_TYPE_ID } from "@/lib/item-types"
import { TRACKING_ITEM_ATTR } from "@/lib/tracking-item-types"
import type { List, Task } from "@/lib/types"
import { dayKey, gardenLists, sameKey, titleOf, touchedAt } from "./shared"
import type { TidyUp } from "./types"

/** Bare duplicate captures closer than this may still merge; farther apart are separate logs. */
const BARE_DUP_WINDOW_MS = 3 * 60 * 60 * 1000

const MACHINE_INSTANCE_ID =
  /^(?:habit-done-|pen-action-|tagged-task-|tracking-entry-|count-item-|habit-item-|action-)/

type MergeItems = Extract<TidyUp, { kind: "merge-items" }>
type MergeLists = Extract<TidyUp, { kind: "merge-lists" }>

function mergeable(item: Task): boolean {
  if (item.completed || item.secret || item.isRepeated || item.stepOf || item.parentTaskId) return false
  if (isLoggedAction(item) || item.loggedAction) return false
  if (MACHINE_INSTANCE_ID.test(item.id)) return false
  if (trackingPointer(item)) return false
  return sameKey(titleOf(item)).length >= 3
}

function dateMark(item: Task): string {
  const d = (v: Date | string | undefined) => (v ? new Date(v).toISOString().slice(0, 10) : "")
  return `${d(item.scheduledDate)}|${d(item.deadline)}`
}

function ms(value: Date | string | undefined | null): number {
  if (!value) return 0
  const t = value instanceof Date ? value.getTime() : Date.parse(value)
  return Number.isFinite(t) ? t : 0
}

function trackingPointer(item: Task): boolean {
  const attrs = item.attributes ?? {}
  if (attrs[TRACKING_ITEM_ATTR.entryId] || attrs.trackingEntryId || attrs.trackingActionGenerated) return true
  return item.type === LOGGED_ACTION_TYPE_ID
}

function hasInstanceSignals(item: Task): boolean {
  if (trackingPointer(item)) return true
  if (item.actualDuration != null || item.estimatedDuration != null) return true
  if ((item.timeLogs?.length ?? 0) > 0) return true
  if (item.completedDate || item.startedAt) return true
  if ((item.completedChunks?.length ?? 0) > 0) return true
  const when = item.attributes?.[TRACKING_ITEM_ATTR.when]
  return typeof when === "string" && !!when.trim()
}

function instanceStamp(item: Task): string {
  const attrs = item.attributes ?? {}
  const tracking = [
    attrs[TRACKING_ITEM_ATTR.entryId],
    attrs.trackingEntryId,
    attrs[TRACKING_ITEM_ATTR.when],
    attrs[TRACKING_ITEM_ATTR.eventKind],
  ]
    .map((v) => (v == null ? "" : String(v)))
    .join("|")
  const logs = (item.timeLogs ?? [])
    .map((row) => `${row.date}|${row.durationMinutes}|${row.notes ?? ""}`)
    .sort()
    .join(";")
  return [
    tracking,
    item.actualDuration ?? "",
    item.estimatedDuration ?? "",
    item.completedDate ? dayKey(new Date(item.completedDate)) : "",
    item.startedAt ? new Date(item.startedAt).toISOString().slice(0, 16) : "",
    ms(item.createdAt),
    logs,
  ].join("::")
}

/** Separate logged times, durations, or tracking pointers must not fold together. */
function distinctInstances(a: Task, b: Task): boolean {
  if (dateMark(a) !== dateMark(b)) return true
  const sigA = hasInstanceSignals(a)
  const sigB = hasInstanceSignals(b)
  if (sigA !== sigB) return true
  if (sigA && sigB) return instanceStamp(a) !== instanceStamp(b)
  const ca = ms(a.createdAt)
  const cb = ms(b.createdAt)
  if (!ca || !cb) return false
  return Math.abs(ca - cb) > BARE_DUP_WINDOW_MS
}

/** True when two items are one accidental duplicate the Merge job may fold together. */
export function wouldMergePair(a: Task, b: Task): boolean {
  if (!mergeable(a) || !mergeable(b)) return false
  if ((a.type ?? "item") !== (b.type ?? "item")) return false
  if (sameKey(titleOf(a)) !== sameKey(titleOf(b))) return false
  return !distinctInstances(a, b)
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

  for (let i = 0; i < open.length; i++) {
    for (let j = i + 1; j < open.length; j++) {
      const a = open[i]!
      const b = open[j]!
      if (!wouldMergePair(a, b)) continue
      pairs.push([a.id, b.id])
      const line = `Same title "${titleOf(a)}" on duplicate ${a.type ?? "item"} items.`
      if (!why.has(a.id)) why.set(a.id, line)
      if (!why.has(b.id)) why.set(b.id, line)
    }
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
