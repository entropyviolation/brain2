/**
 * lib/item-expert-bimby/thread-merge.mjs — One Item Expert thread from two devices
 *
 * Plain JS so the hub (`scripts/item-expert-api.mjs`) and the app run the same
 * rules. A thread is `{ lines, clearedAt }`. Lines join by `id`; the copy with
 * the later `editedAt` (else `at`) wins, so a proposal applied on the phone
 * stays applied on the Mac. **Clear** sets `clearedAt`; every line at or before
 * it is gone on both devices. Lines sort by time, a question before its answer.
 */

/** Lines the hub keeps per item. A device keeps `MAX_THREAD` (40). */
export const HUB_CAP = 200

/** An id for a line from before ids: the same on every device that holds it. */
export function lineId(line) {
  return line.id || `${line.who === "you" ? "y" : "e"}-${line.at}`
}

const stamp = (l) => l.editedAt || l.at || ""

/** A thread from anything: an old bare array, a hub record, or junk. */
export function normalizeThread(raw) {
  const t = Array.isArray(raw) ? { lines: raw } : raw && typeof raw === "object" ? raw : {}
  const lines = (Array.isArray(t.lines) ? t.lines : [])
    .filter((l) => l && typeof l === "object" && typeof l.text === "string" && (l.who === "you" || l.who === "expert") && typeof l.at === "string")
    .map((l) => (l.id ? l : { ...l, id: lineId(l) }))
  const clearedAt = typeof t.clearedAt === "string" ? t.clearedAt : ""
  return { lines, clearedAt }
}

/** Both copies as one. Neither input is changed. */
export function mergeThread(a, b, cap = HUB_CAP) {
  const x = normalizeThread(a)
  const y = normalizeThread(b)
  const clearedAt = x.clearedAt > y.clearedAt ? x.clearedAt : y.clearedAt
  const byId = new Map()
  for (const l of [...x.lines, ...y.lines]) {
    const had = byId.get(l.id)
    if (!had || stamp(l) > stamp(had)) byId.set(l.id, l)
  }
  const lines = [...byId.values()]
    .filter((l) => !clearedAt || l.at > clearedAt)
    .sort((p, q) => (p.at === q.at ? (p.who === "you" ? -1 : 1) : p.at < q.at ? -1 : 1))
  return { lines: lines.slice(-cap), clearedAt }
}

/** True when two threads hold the same lines in the same state. */
export function sameThread(a, b) {
  const x = normalizeThread(a)
  const y = normalizeThread(b)
  if (x.clearedAt !== y.clearedAt || x.lines.length !== y.lines.length) return false
  return x.lines.every((l, i) => l.id === y.lines[i].id && stamp(l) === stamp(y.lines[i]))
}
