/**
 * lib/correct/plan.ts — What a correction changes, before → after (pure)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §11 steps 1–3. Find the claims the words touch, follow the reasons to the claims that
 * stand on them, and say each change before it is made:
 *
 *   wrong       the claim becomes a tombstone (`rejected`, by `corrected`); the same sentence is never written back
 *   changed     the claim gets `until` today and stays in history; the reader that made it was right
 *   scoped      the claim's context (`index`) narrows to the scope said
 *   off-limits  every claim on the topic goes `private`; readers stop placing claims on it (`placeClaim`)
 *
 * A claim that stands on a corrected one (`standsOn`, any depth) goes back to `proposed` with a `recheck` note, so it
 * feeds no answer until it is derived again. That is the build graph's "dirty" mark; the nightly rebuild is Planned.
 *
 * Other records a reader made from a corrected claim name it in a write's `derivedFrom` on the item ledger (law 2):
 * a Mirror To Do backed from the claim, a note made from that To Do. `derivedRecords` finds them at any depth and
 * gives each open one a `recheck` note. Nothing is closed or deleted: the person decides. R4 of
 * `docs/RULE_LADDER_PLAN.md` (`lib/rule-ladder/reach.ts`) checks the same law on its own.
 */
import { CLAIM_ATTR, type CorrectionKind } from "@/lib/modas/claim-type"
import { claimHolds, type SelfClaim } from "@/lib/modas/claim"
import { contentWords, touches } from "./words"

export interface ClaimChange {
  id: string
  title: string
  /** `matched`: the words touch it. `stands-on`: it leans on a matched claim. `derived`: a record a reader made from one. */
  why: "matched" | "stands-on" | "derived"
  before: string
  after: string
  /** Attributes to set on the claim. */
  set: Record<string, string>
}

/** Claims your words touch: holding today, not a correction itself, and sharing the topic's words. */
export function matchClaims(words: readonly string[], claims: readonly SelfClaim[], today: string, kind: CorrectionKind): SelfClaim[] {
  return claims.filter((c) => {
    if (c.correction) return false
    // Off-limits reaches proposed and held claims alike; the others correct what holds today.
    if (kind === "off-limits" ? c.status === "rejected" : !claimHolds(c, today)) return false
    // "I love coffee" is about a thing the topic names in full ("drink coffee"): every word of the claim is in the topic.
    const own = contentWords(c.text)
    return touches(words, `${c.title} ${c.text}`) || (own.length > 0 && own.every((w) => words.includes(w)))
  })
}

/** Claims that stand on any of `ids`, at any depth, still holding today. */
export function dependents(ids: readonly string[], claims: readonly SelfClaim[], today: string): SelfClaim[] {
  const dirty = new Set(ids)
  const out: SelfClaim[] = []
  for (let grew = true; grew; ) {
    grew = false
    for (const c of claims) {
      if (dirty.has(c.id) || !claimHolds(c, today)) continue
      if (c.standsOn.some((s) => dirty.has(s))) {
        dirty.add(c.id)
        out.push(c)
        grew = true
      }
    }
  }
  return out
}

const quote = (c: SelfClaim) => `"${c.text || c.title}"`

function matchedChange(c: SelfClaim, kind: CorrectionKind, today: string, scope: string | undefined, topic: string): ClaimChange | null {
  const base = { id: c.id, title: c.title, why: "matched" as const, before: `${quote(c)} · ${c.status} · holds ${c.index}${c.tier ? ` · ${c.tier}` : ""}` }
  switch (kind) {
    case "wrong":
      return { ...base, after: `${quote(c)} · wrong, kept as a tombstone`, set: { [CLAIM_ATTR.status]: "rejected", [CLAIM_ATTR.by]: "corrected" } }
    case "changed":
      return { ...base, after: `${quote(c)} · held until ${today}, kept in history`, set: { [CLAIM_ATTR.until]: today } }
    case "scoped":
      if (!scope || scope === c.index) return null
      return { ...base, after: `${quote(c)} · holds ${scope}`, set: { [CLAIM_ATTR.index]: scope, [CLAIM_ATTR.by]: "corrected" } }
    case "off-limits":
      if (c.tier === "private") return null
      return { ...base, after: `${quote(c)} · private (off limits: ${topic})`, set: { [CLAIM_ATTR.tier]: "private" } }
  }
}

/** Every change a correction would make, matched claims first, then what stands on them. */
export function correctionChanges(
  read: { kind: CorrectionKind; topic: string; words: readonly string[]; scope?: string },
  claims: readonly SelfClaim[],
  today: string,
  /** Claim ids to correct instead of matching words (a Wrong key, or a card's ids kept from when it was made). */
  ids?: readonly string[],
): ClaimChange[] {
  const matched = ids ? claims.filter((c) => ids.includes(c.id) && (read.kind === "off-limits" ? c.status !== "rejected" : claimHolds(c, today))) : matchClaims(read.words, claims, today, read.kind)
  const changes = matched.map((c) => matchedChange(c, read.kind, today, read.scope, read.topic)).filter((c): c is ClaimChange => !!c)
  if (read.kind === "off-limits") return changes
  const note = `stands on a claim corrected ${today} (${read.kind})`
  for (const d of dependents(
    changes.map((c) => c.id),
    claims,
    today,
  ))
    changes.push({ id: d.id, title: d.title, why: "stands-on", before: `${quote(d)} · ${d.status}`, after: `${quote(d)} · proposed, to recheck`, set: { [CLAIM_ATTR.status]: "proposed", [CLAIM_ATTR.recheck]: note } })
  return changes
}

/** Off-limits topics in force: your held off-limits corrections, as their content words. */
export function offLimitTopics(claims: readonly SelfClaim[]): { id: string; topic: string }[] {
  return claims.filter((c) => c.correction === "off-limits" && c.status === "held" && c.offTopic).map((c) => ({ id: c.id, topic: c.offTopic! }))
}

/** A record on the item ledger: the fields `derivedRecords` reads. */
export interface RecordLike {
  id: string
  title?: string
  description?: string
  type?: string
  completed?: boolean
  attributes?: Record<string, unknown>
}

/** Ledger rows by item id: only what a write stands on. */
export type ReasonLedger = Readonly<Record<string, readonly { derivedFrom?: readonly string[] }[]>>

/** Whether a `derivedFrom` entry names `id`: bare, prefixed (`person:<id>`), or with a day (`mirror:<id>@<day>`). */
export function namesId(entry: string, id: string): boolean {
  const tail = entry.split("@")[0]!
  return entry === id || tail === id || tail.slice(tail.lastIndexOf(":") + 1) === id
}

/**
 * Records made from the changed claims, at any depth along `derivedFrom`, that do not already change: open items
 * get a `recheck` note, and a claim that still holds goes back to `proposed`. Done items are left alone.
 */
export function derivedRecords(changed: readonly ClaimChange[], items: readonly RecordLike[], ledger: ReasonLedger, claims: readonly SelfClaim[], kind: CorrectionKind, today: string): ClaimChange[] {
  return madeFrom(
    changed.map((c) => c.id),
    items,
    ledger,
    claims,
    today,
    `made from a claim corrected ${today} (${kind})`,
  )
}

/**
 * The one walk forward along `derivedFrom` and `standsOn`: every open record made from `seeds` (ids of claims, items,
 * ledger rows or runs), and every claim that stands on one it reached, at any depth, gets `note` as its `recheck`. A
 * correction seeds it with the corrected claims; undoing a machine run (graph integrity G7,
 * `lib/graph-integrity/undo-run.ts`) seeds it with the run and its rows.
 *
 * The walk stops at a claim that no longer holds: what was made from a dead claim stood on a dead belief before this
 * change, which is the orphan law's business (`lib/rule-ladder/graph-laws.ts`). Both rules were found by the R6
 * exhaustive check (`lib/rule-ladder/core.test.ts`, 2026-12-16): the walk used to miss a claim standing on a claim it
 * reached by `derivedFrom`, and to walk on through dead claims.
 */
export function madeFrom(seeds: readonly string[], items: readonly RecordLike[], ledger: ReasonLedger, claims: readonly SelfClaim[], today: string, note: string): ClaimChange[] {
  const byId = new Map(items.map((i) => [i.id, i]))
  const claimById = new Map(claims.map((c) => [c.id, c]))
  const seen = new Set(seeds)
  const out: ClaimChange[] = []
  let frontier = [...seen]
  while (frontier.length) {
    const next: string[] = []
    const reach = (itemId: string, why: ClaimChange["why"]) => {
      seen.add(itemId)
      const claim = claimById.get(itemId)
      if (claim && !claimHolds(claim, today)) return
      next.push(itemId)
      const item = byId.get(itemId)
      if (!item || item.completed) return
      const title = (item.title ?? item.description ?? "").trim() || itemId
      if (claim) {
        if (claim.correction) return
        out.push({ id: itemId, title, why, before: `${quote(claim)} · ${claim.status}`, after: `${quote(claim)} · proposed, to recheck`, set: { [CLAIM_ATTR.status]: "proposed", [CLAIM_ATTR.recheck]: note } })
      } else out.push({ id: itemId, title, why, before: `"${title}" · open`, after: `"${title}" · to recheck (${note})`, set: { [CLAIM_ATTR.recheck]: note } })
    }
    for (const [itemId, rows] of Object.entries(ledger))
      if (!seen.has(itemId) && rows.some((r) => (r.derivedFrom ?? []).some((e) => frontier.some((f) => namesId(e, f))))) reach(itemId, "derived")
    for (const c of claims) if (!seen.has(c.id) && c.standsOn.some((s) => frontier.includes(s))) reach(c.id, "stands-on")
    frontier = next
  }
  return out
}
