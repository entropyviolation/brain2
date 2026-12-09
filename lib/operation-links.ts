/**
 * lib/operation-links.ts — Which pens and items an operation's time comes from
 *
 * An operation's hours used to read only its own tree (phases, parts) and the pens in its own `penLinks`.
 * Work painted with a pen named for it ("Lighthouse Film edit" for "Lighthouse Films"), on that pen's variants and
 * child pens, or clocked on an item named for it ("Finish the cut") was invisible to the board, the workspace and
 * BIM. This reads those links from the names and the Tracking blocks, every time, so a new pen or item counts
 * with nothing to set. Nothing is written.
 *
 * Pure: the caller passes the stores in.
 */
import type { Task } from "@/lib/types"
import type { TimeEntry } from "@/lib/time-entries"
import { assignedPenIds } from "@/lib/time-entries"
import type { TrackPen, TrackScope } from "@/lib/time-tracking-store"
import { OPERATION_ATTR } from "@/lib/operation-types"
import { getOperationTaskTree, isOperation } from "@/lib/operations"
import { itemTitle } from "@/lib/item-utils"
import { trackedTimeForItems } from "@/lib/tracked-time"

/** Words that name the kind of thing, not which one ("Operation Rolly" is "rolly"). */
const FILLER = new Set(["the", "a", "an", "my", "of", "and", "for", "operation", "op", "project", "on", "to", "in"])

/** "Lighthouse Films" → ["lighthouse", "film"]. Lower case, plural s dropped, a 4-digit year and filler words dropped. */
export function nameWords(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[’']/g, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !FILLER.has(w) && !/^(?:19|20)\d\d$/.test(w))
    .map((w) => (w.length >= 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
}

/** Every word of `want` is in `have`. */
const holdsAll = (have: readonly string[], want: readonly string[]) => want.length > 0 && want.every((w) => have.includes(w))

/**
 * A pen is named for the operation when its name holds every word of the operation's name and adds at most
 * two ("Lighthouse Film edit" for "Lighthouse Films"). A sentence used as a pen name ("im planning oils but i should
 * be finishing lighthouse film") is too long to count.
 */
export function penNamedFor(penName: string, opName: string): boolean {
  const op = nameWords(opName)
  const pen = nameWords(penName)
  return holdsAll(pen, op) && pen.length <= op.length + 2
}

export interface OperationPen {
  scopeId: string
  pen: TrackPen
  /** Why it counts: linked on the operation, named for it, or under (a variant or child of) a pen that does. */
  why: "linked" | "named" | "under"
}

/**
 * The pens whose blocks are this operation's time: its `penLinks` and its clock pen (`trackingPenId`), every
 * pen named for it, and each one's variant pens and child pens, all the way down.
 */
export function operationPens(op: Task, scopes: readonly TrackScope[]): OperationPen[] {
  const found = new Map<string, OperationPen>()
  const where = new Map<string, { scopeId: string; pen: TrackPen }>()
  for (const scope of scopes) for (const pen of scope.pens) where.set(pen.id, { scopeId: scope.id, pen })
  const take = (id: string | undefined, why: OperationPen["why"]) => {
    const hit = id ? where.get(id) : undefined
    if (hit && !found.has(hit.pen.id)) found.set(hit.pen.id, { ...hit, why })
  }
  for (const link of op.penLinks ?? []) take(link.penId, "linked")
  const clock = op.attributes?.[OPERATION_ATTR.trackingPenId]
  if (typeof clock === "string") take(clock, "linked")
  const name = itemTitle(op)
  if (nameWords(name).length) for (const { pen } of where.values()) if (penNamedFor(pen.name, name)) take(pen.id, "named")
  // Down the tree: variants, then pens that count as one of these.
  for (let grew = true; grew; ) {
    grew = false
    const before = found.size
    for (const { pen } of [...found.values()]) for (const v of pen.variants ?? []) take(v.penId, "under")
    for (const { pen } of where.values()) {
      const parents = pen.parentIds ?? (pen.parentId ? [pen.parentId] : [])
      if (parents.some((p) => found.has(p))) take(pen.id, "under")
    }
    grew = found.size > before
  }
  return [...found.values()]
}

/** Item types that are words about the work, not the work. */
const NOT_WORK = new Set(["note", "log", "thought-process", "action", "episode", "instagram-account", "person"])

/**
 * Items that are this operation's work without being in its tree: an item clocked on one of its pens whose
 * name shares a word with it ("Finish the cut" clocked on Lighthouse Film edit), or an item named with every word of
 * it. Never an operation, a note, a log line, or a part of the tree already.
 */
export function operationLinkedItems(op: Task, allTasks: readonly Task[], entries: readonly TimeEntry[], penIds: ReadonlySet<string>): Task[] {
  const words = nameWords(itemTitle(op))
  if (!words.length) return []
  const tree = new Set([op.id, ...getOperationTaskTree(op.id, allTasks as Task[]).map((t) => t.id)])
  const clocked = new Set<string>()
  if (penIds.size) {
    for (const e of entries) if (e.taskId && assignedPenIds(e).some((id) => penIds.has(id))) clocked.add(e.taskId)
  }
  return allTasks.filter((t) => {
    if (tree.has(t.id) || isOperation(t) || NOT_WORK.has(t.type ?? "")) return false
    const mine = nameWords(itemTitle(t))
    if (clocked.has(t.id)) return words.some((w) => mine.includes(w))
    return holdsAll(mine, words) && mine.length <= words.length + 3
  })
}

/**
 * Everything whose time is the operation's: the operation (carrying every pen above as a link, so blocks on
 * them count), its tree, and its linked items (their clocked blocks and logs only). Hand it to `trackedTimeForItems`.
 */
export function operationTimeContributors(
  op: Task,
  allTasks: readonly Task[],
  scopes: readonly TrackScope[],
  entries: readonly TimeEntry[],
): { contributors: Task[]; pens: OperationPen[]; items: Task[] } {
  const pens = operationPens(op, scopes)
  const ids = new Set(pens.map((p) => p.pen.id))
  const items = operationLinkedItems(op, allTasks, entries, ids)
  const withPens: Task = pens.length ? { ...op, penLinks: pens.map((p) => ({ scopeId: p.scopeId, penId: p.pen.id })) } : op
  // A linked item brings its own clocked time and logs, not every block on its pens: "Finish the cut" linked to
  // a whole "Film work" pen would pull in all film work.
  const own = items.map((t) => (t.penLinks?.length ? { ...t, penLinks: [] } : t))
  return { contributors: [withPens, ...getOperationTaskTree(op.id, allTasks as Task[]), ...own], pens, items }
}

export interface OperationTime {
  /** Every minute counted once, as the Operations board counts it. */
  total: number
  /** `YYYY-MM-DD` of each day with any of it, oldest first. */
  days: string[]
  pens: OperationPen[]
  items: Task[]
  /** Each source and its minutes, biggest first. A minute on two sources is in both; `total` counts it once. */
  sources: { label: string; minutes: number }[]
}

/** The operation's time with where it came from: each pen (a block under its first pen of these), each linked item, and its own clock and logs. */
export function operationTime(op: Task, allTasks: readonly Task[], scopes: readonly TrackScope[], entries: readonly TimeEntry[]): OperationTime {
  const { contributors, pens, items } = operationTimeContributors(op, allTasks, scopes, entries)
  const read = trackedTimeForItems(contributors, entries)
  const days = new Set(read.entries.map((e) => e.date))
  for (const c of contributors) for (const log of c.timeLogs ?? []) if ((log.durationMinutes ?? 0) > 0 && log.date) days.add(String(log.date).slice(0, 10))

  const ids = new Set(pens.map((p) => p.pen.id))
  const sources: OperationTime["sources"] = []
  for (const p of pens) {
    const minutes = read.entries.filter((e) => assignedPenIds(e).find((id) => ids.has(id)) === p.pen.id).reduce((n, e) => n + e.endMin - e.startMin, 0)
    if (minutes > 0) sources.push({ label: `${p.pen.name} (pen)`, minutes })
  }
  for (const item of items) {
    const minutes = trackedTimeForItems([{ ...item, penLinks: [] }], entries).total
    if (minutes > 0) sources.push({ label: `${itemTitle(item)} (item clocked on it)`, minutes })
  }
  const tree = getOperationTaskTree(op.id, allTasks as Task[])
  const own = trackedTimeForItems([{ ...op, penLinks: [] }, ...tree], entries).total
  if (own > 0) sources.push({ label: "its own clock and logs", minutes: own })
  sources.sort((a, b) => b.minutes - a.minutes)
  return { total: read.total, days: [...days].sort(), pens, items, sources }
}

/** Item types that are never "about" an operation: people, log lines, accounts. */
const NOT_RELATED = new Set(["log", "episode", "instagram-account", "person"])

/** How many items a new operation links on its own. More is noise, not a graph. */
export const OPERATION_RELATED_LIMIT = 40

function itemProse(t: Task): string {
  const notes = (t.noteLog ?? []).map((n) => n.text).join(" ")
  return [itemTitle(t), t.notes ?? "", notes].join(" ")
}

/**
 * Items and ideas (Inbox lines, notes) about this operation: their name, notes or note log hold every word
 * of its name. A one-word name needs at least four letters, so "Op" or "Art" does not grab half the vault.
 * Never the operation, its own tree, another operation, a person, or a log line. Newest first, capped.
 */
export function operationRelatedItems(op: Task, allTasks: readonly Task[], limit = OPERATION_RELATED_LIMIT): Task[] {
  const words = nameWords(itemTitle(op))
  if (!words.length || (words.length === 1 && words[0].length < 4)) return []
  const tree = new Set([op.id, ...getOperationTaskTree(op.id, allTasks as Task[]).map((t) => t.id)])
  const ms = (t: Task) => {
    const at = t.createdAt ? new Date(t.createdAt).getTime() : 0
    return Number.isFinite(at) ? at : 0
  }
  return allTasks
    .filter((t) => !tree.has(t.id) && !isOperation(t) && !NOT_RELATED.has(t.type ?? "") && holdsAll(nameWords(itemProse(t)), words))
    .sort((a, b) => ms(b) - ms(a))
    .slice(0, limit)
}
