/**
 * lib/phone-sync/call-link.ts — A call's iPhone Calls row and its Activity side, kept in step
 *
 * `call-blocks.ts` links each answered call to Activity: Phone call blocks on
 * free minutes, and the Phone call pen shared onto blocks already there. Both
 * carry `callId` (the row's stamp, `calls:<id>`).
 *
 * - Delete the row or a Phone call block: the row (every day slice), its Phone
 *   call blocks go, and blocks that shared the call lose the Phone call pen but
 *   stay. Deleting a block that only shared the call deletes that block alone.
 * - Retime one side of a call that is one row and one Phone call block, with no
 *   shared blocks: the other side follows. A row retimed onto painted Activity
 *   minutes leaves the block where it is, so a call never cuts what you painted.
 *
 * Called from `removeEntry` / `updateEntry` in `lib/time-tracking-store.ts`. Pure.
 */
import type { TimeEntry } from "@/lib/time-entries"

const isRow = (e: TimeEntry) => e.generatedBy?.kind === "phone-sync" && /^calls:[^:]+$/.test(e.generatedBy.id) && !e.callId
const isCallBlock = (e: TimeEntry) => Boolean(e.callId && e.generatedBy?.id.startsWith(`${e.callId}:activity`))

/** The call a delete or retime of `e` should follow, or null. */
function callOf(e: TimeEntry): string | null {
  if (isRow(e)) return e.generatedBy!.id
  if (isCallBlock(e)) return e.callId!
  return null
}

/**
 * Entries after deleting `target` with its call. Null when `target` is not one
 * side of a call (the caller deletes it as usual).
 */
export function removeWithCall(entries: readonly TimeEntry[], target: TimeEntry, callPenId: string | undefined): TimeEntry[] | null {
  const callId = callOf(target)
  if (!callId) return null
  const out: TimeEntry[] = []
  for (const e of entries) {
    if (e.id === target.id) continue
    if (e.generatedBy?.id === callId && isRow(e)) continue
    if (e.callId === callId && isCallBlock(e)) continue
    if (e.callId === callId) {
      const { callId: _drop, ...rest } = e
      const secondary = (e.secondaryPenIds ?? []).filter((id) => id !== callPenId)
      out.push(secondary.length ? { ...rest, secondaryPenIds: secondary } : (({ secondaryPenIds: _s, ...r }) => r)(rest))
      continue
    }
    out.push(e)
  }
  return out
}

const sameBounds = (a: TimeEntry, b: TimeEntry) => a.date === b.date && a.startMin === b.startMin && a.endMin === b.endMin

/**
 * Entries after `before` became `after`, with the call's other side moved to
 * match. The same array when there is nothing to follow.
 */
export function retimeWithCall(entries: TimeEntry[], before: TimeEntry, after: TimeEntry): TimeEntry[] {
  if (sameBounds(before, after)) return entries
  const callId = callOf(after)
  if (!callId) return entries
  const rows = entries.filter((e) => isRow(e) && e.generatedBy!.id === callId)
  const blocks = entries.filter((e) => e.callId === callId && isCallBlock(e))
  const shared = entries.some((e) => e.callId === callId && !isCallBlock(e))
  if (rows.length !== 1 || blocks.length !== 1 || shared) return entries
  const other = isRow(after) ? blocks[0]! : rows[0]!
  if (isRow(after)) {
    // The block moves only onto free Activity minutes.
    const busy = entries.some(
      (e) =>
        e.id !== other.id &&
        e.scopeId === other.scopeId &&
        e.date === after.date &&
        e.kind !== "instant" &&
        e.endMin > after.startMin &&
        e.startMin < after.endMin,
    )
    if (busy) return entries
  }
  return entries.map((e) => (e.id === other.id ? { ...e, date: after.date, startMin: after.startMin, endMin: after.endMin } : e))
}
