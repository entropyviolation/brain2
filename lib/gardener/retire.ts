/**
 * lib/gardener/retire.ts — Retire job: lists and projects untouched for months, archive or revive?
 *
 * Pure. A list of your own with items, none of them made, changed, or done in `retireDays`, is asked about; so is
 * a live project (an Operation or computer project not already paused, done, or abandoned) untouched that long.
 * Accept archives: the list gets `archived`, the project's stage becomes paused (`lib/operations.ts` reads paused
 * as archived). Saying no is "revive": the id carries the last-touched day, so the same quiet spell is not asked
 * twice, and a new one after you touch it again can be.
 */
import { isArchivedOperation, isOperation } from "@/lib/operations"
import type { List, Task } from "@/lib/types"
import { DAY_MS, dayKey, gardenLists, titleOf, touchedAt } from "./shared"
import type { TidyUp } from "./types"

type RetireUp = Extract<TidyUp, { kind: "retire-list" | "retire-project" }>

function ago(now: number, at: number): string {
  const days = Math.floor((now - at) / DAY_MS)
  if (days >= 60) return `${Math.floor(days / 30)} months`
  return `${days} days`
}

export function retirements(world: { tasks: readonly Task[]; lists: readonly List[]; now: Date; dismissed: ReadonlySet<string>; retireDays: number }): RetireUp[] {
  const now = world.now.getTime()
  const cutoff = now - world.retireDays * DAY_MS
  const out: RetireUp[] = []

  const last = new Map<string, number>()
  const count = new Map<string, number>()
  for (const t of world.tasks) {
    const at = touchedAt(t)
    for (const l of t.lists ?? []) {
      last.set(l, Math.max(last.get(l) ?? 0, at))
      count.set(l, (count.get(l) ?? 0) + 1)
    }
  }
  for (const l of gardenLists(world.lists)) {
    if (!count.get(l.id) || l.membershipRules?.length) continue
    const at = Math.max(last.get(l.id) ?? 0, touchedAt({ createdAt: l.createdAt }))
    if (!at || at > cutoff) continue
    const lastTouched = dayKey(new Date(at))
    const id = `retire-list:${l.id}:${lastTouched}`
    if (world.dismissed.has(id)) continue
    out.push({
      id,
      kind: "retire-list",
      job: "retire",
      listId: l.id,
      lastTouched,
      line: `Archive the list ${l.name}`,
      reason: `None of its ${count.get(l.id)} items changed in ${ago(now, at)} (last ${lastTouched}).`,
    })
  }

  for (const t of world.tasks) {
    if (!isOperation(t) || isArchivedOperation(t) || t.secret) continue
    const at = touchedAt(t)
    if (!at || at > cutoff) continue
    const lastTouched = dayKey(new Date(at))
    const id = `retire-project:${t.id}:${lastTouched}`
    if (world.dismissed.has(id)) continue
    out.push({
      id,
      kind: "retire-project",
      job: "retire",
      itemId: t.id,
      lastTouched,
      line: `Pause the project "${titleOf(t)}"`,
      reason: `Untouched for ${ago(now, at)} (last ${lastTouched}).`,
    })
  }
  return out.sort((a, b) => (a.lastTouched < b.lastTouched ? -1 : a.lastTouched > b.lastTouched ? 1 : a.id < b.id ? -1 : 1))
}
