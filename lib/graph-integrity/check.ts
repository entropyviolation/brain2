/**
 * lib/graph-integrity/check.ts — The nightly integrity check (G8)
 *
 * Graph integrity G8 (`docs/GRAPH_INTEGRITY_PLAN.md`). Read only: it counts what is broken in the structure and
 * writes nothing. Sleep's `clean` stage runs it and keeps its counts on the night's `SleepRun`, which is the
 * snapshot; the morning line names any count that got worse than the night before. The fixes that are safe
 * (a link to a missing item, a self-link) go out as Gardener `unlink` tidy-ups (`lib/gardener/link.ts`);
 * duplicates are already the Gardener's Merge job. The rest are counts to read.
 *
 * Pure: no stores, no clock.
 */
import { gardenLists, sameKey, titleOf } from "@/lib/gardener/shared"
import { linkIndexOf } from "@/lib/graph/link-index"
import type { GraphQuality } from "@/lib/graph/graph-quality"
import type { ItemActivityEntry } from "@/lib/item-activity"
import { listAllowedTypeIds } from "@/lib/list-item-types"
import type { List, Task } from "@/lib/types"
import { chronological, rowActor } from "./probation"

export interface IntegrityRow {
  /** Stable key for the row (item and what is wrong). */
  id: string
  itemId: string
  line: string
}

export interface BrokenLinkRow extends IntegrityRow {
  linkId: string
  targetId: string
}

export interface IntegrityReport {
  /** A link whose target is gone (deleted, merged away, never synced). */
  brokenLinks: BrokenLinkRow[]
  /** A link from an item to itself. */
  selfLinks: BrokenLinkRow[]
  /** An item whose type its list does not allow. A suggestion: type rules never block a save. */
  typeMisfits: IntegrityRow[]
  /** Two open items with the same title on one list. */
  duplicates: IntegrityRow[]
  /** A parent chain that comes back to itself (items by `parentTaskId`, lists by `parentListId`). */
  parentLoops: IntegrityRow[]
  /** An item a machine made that sits on no list and links to nothing. */
  machineOrphans: IntegrityRow[]
}

export interface IntegrityWorld {
  tasks: readonly Task[]
  lists: readonly List[]
  /** Item history, for who made an item. Absent skips the machine-orphan count. */
  history?: Record<string, readonly ItemActivityEntry[]>
}

/** The count keys, in the order the morning line names them. The five weekly graph counts follow. */
export const INTEGRITY_KEYS = ["brokenLinks", "selfLinks", "parentLoops", "duplicates", "typeMisfits", "machineOrphans"] as const
export const QUALITY_KEYS = ["unsupportedBeliefs", "unlinkedSources", "functionalCollisions", "openIdentity", "noisySources"] as const
export type IntegrityKey = (typeof INTEGRITY_KEYS)[number] | (typeof QUALITY_KEYS)[number]

const NOUN: Record<IntegrityKey, [string, string]> = {
  brokenLinks: ["link to a missing item", "links to missing items"],
  selfLinks: ["self-link", "self-links"],
  parentLoops: ["parent loop", "parent loops"],
  duplicates: ["duplicate on a list", "duplicates on lists"],
  typeMisfits: ["item its list's type rule does not fit", "items their list's type rule does not fit"],
  machineOrphans: ["machine-made item linked to nothing", "machine-made items linked to nothing"],
  unsupportedBeliefs: ["belief with no evidence", "beliefs with no evidence"],
  unlinkedSources: ["source with no links", "sources with no links"],
  functionalCollisions: ["functional collision", "functional collisions"],
  openIdentity: ["open same-as proposal", "open same-as proposals"],
  noisySources: ["noisy suggestion source", "noisy suggestion sources"],
}

function brokenAndSelf(tasks: readonly Task[], title: (id: string) => string): Pick<IntegrityReport, "brokenLinks" | "selfLinks"> {
  const ids = new Set(tasks.map((t) => t.id))
  const brokenLinks: BrokenLinkRow[] = []
  const selfLinks: BrokenLinkRow[] = []
  for (const item of tasks) {
    for (const link of item.links ?? []) {
      if (!link?.targetId) continue
      const row = { itemId: item.id, linkId: link.id, targetId: link.targetId }
      if (link.targetId === item.id) selfLinks.push({ ...row, id: `self:${item.id}:${link.id}`, line: `"${title(item.id)}" links to itself (${link.relation}).` })
      else if (!ids.has(link.targetId)) brokenLinks.push({ ...row, id: `broken:${item.id}:${link.id}`, line: `"${title(item.id)}" ${link.relation} an item that is gone.` })
    }
  }
  return { brokenLinks, selfLinks }
}

/** Each loop once, named by its smallest id. */
function loops<T>(rows: readonly T[], idOf: (r: T) => string, parentOf: (r: T) => string | undefined): string[][] {
  const parent = new Map(rows.map((r) => [idOf(r), parentOf(r)]))
  const seen = new Set<string>()
  const found = new Map<string, string[]>()
  for (const start of parent.keys()) {
    if (seen.has(start)) continue
    const path: string[] = []
    const onPath = new Set<string>()
    let at: string | undefined = start
    while (at && parent.has(at) && !seen.has(at) && !onPath.has(at)) {
      path.push(at)
      onPath.add(at)
      at = parent.get(at)
    }
    if (at && onPath.has(at)) {
      const cycle = path.slice(path.indexOf(at))
      const key = [...cycle].sort()[0]!
      found.set(key, cycle)
    }
    for (const id of path) seen.add(id)
  }
  return [...found.values()]
}

function parentLoops(tasks: readonly Task[], lists: readonly List[], title: (id: string) => string): IntegrityRow[] {
  const out: IntegrityRow[] = []
  for (const cycle of loops(tasks, (t) => t.id, (t) => t.parentTaskId)) {
    out.push({ id: `loop:item:${[...cycle].sort()[0]}`, itemId: cycle[0]!, line: `Parent loop: ${cycle.map((id) => `"${title(id)}"`).join(" → ")} → back.` })
  }
  const listName = new Map(lists.map((l) => [l.id, l.name]))
  for (const cycle of loops(lists, (l) => l.id, (l) => l.parentListId)) {
    out.push({ id: `loop:list:${[...cycle].sort()[0]}`, itemId: cycle[0]!, line: `List parent loop: ${cycle.map((id) => `"${listName.get(id) ?? id}"`).join(" → ")} → back.` })
  }
  return out
}

function duplicates(tasks: readonly Task[], lists: readonly List[]): IntegrityRow[] {
  const own = new Map(gardenLists(lists).map((l) => [l.id, l]))
  const groups = new Map<string, Task[]>()
  for (const item of tasks) {
    if (item.completed) continue
    const key = sameKey(titleOf(item))
    if (!key) continue
    for (const listId of new Set(item.lists ?? [])) {
      if (!own.has(listId)) continue
      const k = `${listId}|${key}`
      groups.set(k, [...(groups.get(k) ?? []), item])
    }
  }
  const out: IntegrityRow[] = []
  for (const [k, items] of groups) {
    if (items.length < 2) continue
    const listId = k.slice(0, k.indexOf("|"))
    out.push({ id: `dup:${k}`, itemId: items[0]!.id, line: `${items.length} open "${titleOf(items[0]!)}" on ${own.get(listId)!.name}.` })
  }
  return out
}

function typeMisfits(tasks: readonly Task[], lists: readonly List[]): IntegrityRow[] {
  const ruled = gardenLists(lists)
    .map((l) => ({ list: l, allowed: new Set(listAllowedTypeIds(l)) }))
    .filter((x) => x.allowed.size > 0)
  const byId = new Map(ruled.map((x) => [x.list.id, x]))
  const out: IntegrityRow[] = []
  for (const item of tasks) {
    if (!item.type) continue
    for (const listId of new Set(item.lists ?? [])) {
      const rule = byId.get(listId)
      if (!rule || rule.allowed.has(item.type)) continue
      out.push({ id: `type:${item.id}:${listId}`, itemId: item.id, line: `"${titleOf(item)}" is a ${item.type} on ${rule.list.name}, which holds ${[...rule.allowed].join(", ")}.` })
    }
  }
  return out
}

function machineOrphans(tasks: readonly Task[], history: Record<string, readonly ItemActivityEntry[]> | undefined): IntegrityRow[] {
  if (!history) return []
  const links = linkIndexOf(tasks)
  const out: IntegrityRow[] = []
  for (const item of tasks) {
    if (item.lists?.length || links.neighbours(item.id).size) continue
    const rows = history[item.id]
    const made = rows?.length ? chronological(rows).find((r) => r.create) : undefined
    if (!made || rowActor(made) !== "machine") continue
    out.push({ id: `orphan:${item.id}`, itemId: item.id, line: `"${titleOf(item)}" was made by ${made.attribution?.name ?? made.attribution?.surface ?? "a machine"} and sits on no list, linked to nothing.` })
  }
  return out
}

export function integrityCheck(world: IntegrityWorld): IntegrityReport {
  const byId = new Map(world.tasks.map((t) => [t.id, t]))
  const title = (id: string) => {
    const t = byId.get(id)
    return t ? titleOf(t) : id
  }
  return {
    ...brokenAndSelf(world.tasks, title),
    typeMisfits: typeMisfits(world.tasks, world.lists),
    duplicates: duplicates(world.tasks, world.lists),
    parentLoops: parentLoops(world.tasks, world.lists, title),
    machineOrphans: machineOrphans(world.tasks, world.history),
  }
}

/** The night's counts: the six integrity counts, then the five weekly graph counts when given. */
export function integrityCounts(report: IntegrityReport, quality?: GraphQuality): Record<string, number> {
  const out: Record<string, number> = {}
  for (const k of INTEGRITY_KEYS) out[k] = report[k].length
  if (quality) for (const k of QUALITY_KEYS) out[k] = quality[k].length
  return out
}

export interface WorseCount {
  key: IntegrityKey
  now: number
  was: number
}

/** Counts that went up since `before`. A first night compares against zero. */
export function worseCounts(now: Record<string, number>, before?: Record<string, number>): WorseCount[] {
  const out: WorseCount[] = []
  for (const key of [...INTEGRITY_KEYS, ...QUALITY_KEYS]) {
    if (!(key in now)) continue
    const n = now[key] ?? 0
    const was = before?.[key] ?? 0
    if (n > was) out.push({ key, now: n, was })
  }
  return out
}

/** "Graph got worse: 1 link to a missing item (was 0), 1 parent loop (was 0)". Null when nothing did. */
export function worseLine(worse: readonly WorseCount[]): string | null {
  if (!worse.length) return null
  const parts = worse.map((w) => `${w.now} ${NOUN[w.key][w.now === 1 ? 0 : 1]} (was ${w.was})`)
  return `Graph got worse: ${parts.join(", ")}`
}
