/**
 * lib/selves/snapshot.ts — Selves over time: monthly snapshots of the Self-image and the diff between two (pure)
 *
 * Slice S13 of `docs/BRAIN_MODEL_PLAN.md` §16. Korzybski's dates on the self: the Self-image of one month is not
 * the Self-image of the next. A snapshot keeps, for one month, every claim that held on its last day, by Me and
 * face, with strength faded to that day and the claim's `until`. `backfillSnapshots` rebuilds past months from the
 * claims' `seen` and `until` dates. `selfDiff` says what changed: new likes, dropped patterns, people closer and
 * further, values that moved, and claims that closed. Every line is a count or a claim's own dated sentence; none
 * says what a change means.
 */
import type { AttributeValue } from "@/lib/types"
import type { ClaimKind, Face } from "@/lib/self-image/claim-type"
import { claimFreshness, claimHolds, claimKey, claimStrength, meCircle, meRoot, readClaim, type ClaimItemLike } from "@/lib/self-image/claim"

/** One claim as it stood in a month. */
export interface SnapClaim {
  id: string
  key: string
  title: string
  text: string
  me: string
  face: Face
  kind: ClaimKind
  /** Faded to the snapshot's day, two places. */
  strength: number
  seenFirst?: string
  seenLast?: string
  until?: string
}

export interface SelfSnapshot {
  /** `YYYY-MM`. */
  month: string
  /** The day it stands for: the month's last day, or today for the month in progress. */
  at: string
  /** `kept` was taken on its day and stays as it was; `backfilled` was rebuilt from `seen` and `until`. */
  how: "kept" | "backfilled"
  claims: SnapClaim[]
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const pad = (n: number) => String(n).padStart(2, "0")

export const monthOf = (day: string) => day.slice(0, 7)

/** Last day of `YYYY-MM`, as `YYYY-MM-DD`. */
export function monthEnd(month: string): string {
  const [y, m] = month.split("-").map(Number)
  const last = new Date(y!, m!, 0).getDate()
  return `${month}-${pad(last)}`
}

/** `YYYY-MM` plus `n` months. */
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number)
  const d = new Date(y!, m! - 1 + n, 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}

/** Months from `from` to `to`, both kept. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let m = from; m <= to && out.length < 600; m = shiftMonth(m, 1)) out.push(m)
  return out
}

/**
 * A claim unfed this long, by its kind's half-life, is no longer held in a snapshot: two half-lives and more. A
 * pattern last seen in April is gone from December's self; a value seen in April is not.
 */
export const SNAPSHOT_FRESHNESS = 0.25

const at = (day: string) => {
  const [y, m, d] = day.split("-").map(Number)
  return new Date(y!, m! - 1, d!, 23, 59)
}

/**
 * The Self-image on `day`: every claim seen by then that was not closed by then, and not a tombstone or a
 * correction you said. A claim with no `seenFirst` is only placed in the month in progress (`live`), since nothing
 * dates it earlier. Strength is faded from the last evidence before `day`.
 */
export function snapshotAt(
  items: readonly ClaimItemLike[],
  day: string,
  opts: { live?: boolean; sources?: { id: string; attributes?: Record<string, AttributeValue> }[] } = {},
): SnapClaim[] {
  const out: SnapClaim[] = []
  for (const item of items) {
    const c = readClaim(item)
    if (!c || c.correction || !claimHolds(c, day)) continue
    const first = c.seenFirst && DAY.test(c.seenFirst) ? c.seenFirst : undefined
    if (first ? first > day : !opts.live) continue
    const last = c.seenLast && DAY.test(c.seenLast) ? (c.seenLast > day ? day : c.seenLast) : undefined
    if (claimFreshness({ kind: c.kind, seenLast: last }, at(day)) < SNAPSHOT_FRESHNESS) continue
    const strength = claimStrength({ kind: c.kind, seenLast: last, evidence: c.evidence }, at(day), opts.sources ?? [])
    out.push({
      id: c.id,
      key: claimKey(c),
      title: c.title,
      text: c.text,
      me: c.me,
      face: c.face,
      kind: c.kind,
      strength: Math.round(strength * 100) / 100,
      ...(first ? { seenFirst: first } : {}),
      ...(last ? { seenLast: last } : {}),
      ...(c.until ? { until: c.until } : {}),
    })
  }
  return out.sort((a, b) => b.strength - a.strength || a.title.localeCompare(b.title))
}

/** The snapshot for one month. The month in progress stands for today. */
export function snapshotOf(items: readonly ClaimItemLike[], month: string, today: string, sources?: { id: string; attributes?: Record<string, AttributeValue> }[]): SelfSnapshot {
  const live = month === monthOf(today)
  const day = live ? today : monthEnd(month)
  return { month, at: day, how: live ? "kept" : "backfilled", claims: snapshotAt(items, day, { live, ...(sources ? { sources } : {}) }) }
}

/** The earliest month any claim was seen. */
export function firstMonth(items: readonly ClaimItemLike[]): string | null {
  let first: string | null = null
  for (const item of items) {
    const c = readClaim(item)
    if (!c?.seenFirst || !DAY.test(c.seenFirst)) continue
    if (!first || c.seenFirst < first) first = c.seenFirst
  }
  return first ? monthOf(first) : null
}

/** At most this many months are rebuilt in one pass. */
export const BACKFILL_MONTHS = 36

/**
 * Snapshots rebuilt from `seen` and `until`, one per month from the first claim seen to the month in progress.
 * Months in `have` are skipped: a kept snapshot is never rewritten (later corrections change the present, not
 * what a month held when it was kept).
 */
export function backfillSnapshots(items: readonly ClaimItemLike[], today: string, have: ReadonlySet<string> = new Set()): SelfSnapshot[] {
  const now = monthOf(today)
  const first = firstMonth(items)
  if (!first) return []
  const from = first < shiftMonth(now, -BACKFILL_MONTHS + 1) ? shiftMonth(now, -BACKFILL_MONTHS + 1) : first
  return monthsBetween(from, shiftMonth(now, -1))
    .filter((m) => !have.has(m))
    .map((m) => snapshotOf(items, m, today))
}

// ── The diff (§16: "What changed since spring?") ──────────────────────────────

export interface PersonMove {
  who: string
  /** Sum of the person's claim strengths, before and after. */
  from: number
  to: number
  claimsFrom: number
  claimsTo: number
}

export interface ValueMove {
  text: string
  from: number | null
  to: number | null
}

export interface MeFaceCount {
  me: string
  face: Face
  added: number
  gone: number
}

export interface SelfDiff {
  from: { month: string; at: string; claims: number }
  to: { month: string; at: string; claims: number }
  /** Likes and wants held now that were not held then. */
  newLikes: SnapClaim[]
  /** Patterns held then, not held now (faded unfed), and not closed by a correction. */
  droppedPatterns: SnapClaim[]
  closer: PersonMove[]
  further: PersonMove[]
  valuesMoved: ValueMove[]
  /** Held then, closed by `until` on or before the later day. */
  closed: SnapClaim[]
  /** Claims added and gone, by Me and face. */
  byMeFace: MeFaceCount[]
}

/** A person's strength has to move this much to count as closer or further. */
export const PERSON_STEP = 0.15
/** A value's strength has to move this much to count as moved. */
export const VALUE_STEP = 0.1

const LIKE_KINDS: readonly ClaimKind[] = ["likes", "wants"]
const PATTERN_KINDS: readonly ClaimKind[] = ["pattern", "disposition"]

function people(claims: readonly SnapClaim[]): Map<string, { sum: number; n: number }> {
  const out = new Map<string, { sum: number; n: number }>()
  for (const c of claims) {
    const who = meCircle(c.me)
    if (!who) continue
    const p = out.get(who) ?? { sum: 0, n: 0 }
    p.sum += c.strength
    p.n += 1
    out.set(who, p)
  }
  return out
}

const r2 = (n: number) => Math.round(n * 100) / 100

export function selfDiff(from: SelfSnapshot, to: SelfSnapshot): SelfDiff {
  const before = new Map(from.claims.map((c) => [c.key, c]))
  const after = new Map(to.claims.map((c) => [c.key, c]))
  const added = to.claims.filter((c) => !before.has(c.key))
  const gone = from.claims.filter((c) => !after.has(c.key))
  const closed = gone.filter((c) => c.until && c.until > from.at && c.until <= to.at)
  const closedKeys = new Set(closed.map((c) => c.key))

  const pFrom = people(from.claims)
  const pTo = people(to.claims)
  const closer: PersonMove[] = []
  const further: PersonMove[] = []
  for (const who of new Set([...pFrom.keys(), ...pTo.keys()])) {
    const a = pFrom.get(who) ?? { sum: 0, n: 0 }
    const b = pTo.get(who) ?? { sum: 0, n: 0 }
    const move = { who, from: r2(a.sum), to: r2(b.sum), claimsFrom: a.n, claimsTo: b.n }
    if (b.sum - a.sum >= PERSON_STEP) closer.push(move)
    else if (a.sum - b.sum >= PERSON_STEP) further.push(move)
  }
  closer.sort((x, y) => y.to - y.from - (x.to - x.from) || x.who.localeCompare(y.who))
  further.sort((x, y) => x.to - x.from - (y.to - y.from) || x.who.localeCompare(y.who))

  const valuesMoved: ValueMove[] = []
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const a = before.get(key)
    const b = after.get(key)
    const c = (b ?? a)!
    if (c.kind !== "values") continue
    if (a && b && Math.abs(b.strength - a.strength) < VALUE_STEP) continue
    valuesMoved.push({ text: c.text, from: a ? a.strength : null, to: b ? b.strength : null })
  }

  const counts = new Map<string, MeFaceCount>()
  const bump = (c: SnapClaim, field: "added" | "gone") => {
    const me = meRoot(c.me) === "social" ? c.me : (meRoot(c.me) ?? "spiritual")
    const k = `${me}|${c.face}`
    const row = counts.get(k) ?? { me, face: c.face, added: 0, gone: 0 }
    row[field] += 1
    counts.set(k, row)
  }
  for (const c of added) bump(c, "added")
  for (const c of gone) bump(c, "gone")

  return {
    from: { month: from.month, at: from.at, claims: from.claims.length },
    to: { month: to.month, at: to.at, claims: to.claims.length },
    newLikes: added.filter((c) => LIKE_KINDS.includes(c.kind)),
    droppedPatterns: gone.filter((c) => PATTERN_KINDS.includes(c.kind) && !closedKeys.has(c.key)),
    closer,
    further,
    valuesMoved,
    closed,
    byMeFace: [...counts.values()].sort((a, b) => a.me.localeCompare(b.me) || a.face.localeCompare(b.face)),
  }
}

// ── Words ─────────────────────────────────────────────────────────────────────

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

/** `2025-12` → `December 2025`. */
export function monthName(month: string): string {
  const [y, m] = month.split("-").map(Number)
  return `${MONTHS[m! - 1]} ${y}`
}

const span = (c: SnapClaim) => (c.seenFirst ? ` (seen ${c.seenFirst}${c.seenLast && c.seenLast !== c.seenFirst ? ` to ${c.seenLast}` : ""})` : "")
const strengthWord = (n: number) => `.${String(Math.round(n * 100)).padStart(2, "0")}`

/** "What was I like last December?": the month's claims by Me, strongest first, each its own dated sentence. */
export function snapshotLines(snap: SelfSnapshot, perMe = 3): string[] {
  if (!snap.claims.length) return []
  const byMe = new Map<string, SnapClaim[]>()
  for (const c of snap.claims) {
    const me = meRoot(c.me) === "social" ? c.me : (meRoot(c.me) ?? "spiritual")
    byMe.set(me, [...(byMe.get(me) ?? []), c])
  }
  const order = (me: string) => (meRoot(me) === "material" ? 0 : meRoot(me) === "social" ? 1 : 2)
  const lines: string[] = []
  for (const [me, list] of [...byMe].sort((a, b) => order(a[0]) - order(b[0]) || a[0].localeCompare(b[0]))) {
    const label = meRoot(me) === "social" ? `Social · ${meCircle(me) ?? "everyone"}` : meRoot(me) === "material" ? "Material" : "Spiritual"
    lines.push(`${label}:`)
    for (const c of list.slice(0, perMe)) lines.push(`• ${c.text} [${c.face}, ${strengthWord(c.strength)}]${span(c)}`)
    if (list.length > perMe) lines.push(`  and ${list.length - perMe} more`)
  }
  return lines
}

const claimsN = (n: number) => `${n} ${n === 1 ? "claim" : "claims"}`
const move = (p: PersonMove) => `${p.who}: ${claimsN(p.claimsFrom)} at ${p.from.toFixed(2)} to ${claimsN(p.claimsTo)} at ${p.to.toFixed(2)}`

/** The diff as lines. Counts and the claims' own sentences only. */
export function diffLines(d: SelfDiff, cap = 5): string[] {
  const out: string[] = []
  const list = (head: string, items: string[]) => {
    if (!items.length) return
    out.push(`${head} (${items.length}):`)
    for (const i of items.slice(0, cap)) out.push(`• ${i}`)
    if (items.length > cap) out.push(`  and ${items.length - cap} more`)
  }
  list("New likes and wants", d.newLikes.map((c) => `${c.text}${span(c)}`))
  list("Patterns held then, not now", d.droppedPatterns.map((c) => `${c.text}${span(c)}`))
  list("People with more claims or stronger ones", d.closer.map((p) => move(p)))
  list("People with fewer claims or weaker ones", d.further.map((p) => move(p)))
  list(
    "Values that moved",
    d.valuesMoved.map((v) => `${v.text}: ${v.from == null ? "not held" : strengthWord(v.from)} to ${v.to == null ? "not held" : strengthWord(v.to)}`),
  )
  list("Claims you closed", d.closed.map((c) => `${c.text} (until ${c.until})`))
  return out
}
