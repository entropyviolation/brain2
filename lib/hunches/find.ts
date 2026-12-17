/**
 * lib/hunches/find.ts — Hunches: thin patterns, counted, never structure (G9), pure
 *
 * Graph integrity G9 (`docs/GRAPH_INTEGRITY_PLAN.md`). A hunch is a pattern too thin to file: "Ada Lovelace and
 * Carl Jung show up together". Code counts it from the vault; nothing here writes. Three things follow from one
 * count:
 *
 * - **Weak claim.** Each hunch at `minCount` or more becomes a proposed, counted claim (`hunchProposal`, placed by
 *   `run.ts`). A repeat feeds the same claim; a claim nobody feeds fades by itself (`lib/modas/claim.ts`).
 * - **Card.** At `promoteAt` or more, one Gardener link tidy-up offers the link (`hunchLinkings`). A No is the
 *   Gardener's tombstone, so the same offer never comes back.
 * - **Retired.** Not seen for `retireDays`, the shelf shows it retired. Its claim stays in history.
 *
 * Finders: people who show up on the same items, and a person who keeps showing up at a place. More join `HUNCH_FINDERS`.
 */
import { itemTitleOrUntitled } from "@/lib/item-utils"
import { LOCATION_TYPE_ID } from "@/lib/location-types"
import { PERSON_TYPE_ID } from "@/lib/person-types"
import type { ClaimProposal } from "@/lib/modas/claim"
import type { TidyUp } from "@/lib/gardener/types"
import type { Task } from "@/lib/types"

export interface HunchOptions {
  /** Items older than this many days are not read. */
  lookbackDays: number
  /** Times seen before a hunch is kept as a weak claim. */
  minCount: number
  /** Times seen before one card offers the link. */
  promoteAt: number
  /** Not seen for this many days: retired. */
  retireDays: number
}

export const DEFAULT_HUNCH_OPTIONS: HunchOptions = { lookbackDays: 120, minCount: 2, promoteAt: 4, retireDays: 60 }

export interface Hunch {
  /** Stable: `together:<a>|<b>` or `place:<person>|<location>`. */
  key: string
  kind: "together" | "place"
  ids: [string, string]
  names: [string, string]
  count: number
  /** Local `YYYY-MM-DD`. */
  firstSeen: string
  lastSeen: string
  /** The items it was seen on. */
  evidence: string[]
}

export type HunchStanding = "watching" | "on the card" | "said no" | "retired"

const DAY_MS = 86_400_000

const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

function when(t: Task): Date | null {
  const raw = (t as { completedAt?: unknown }).completedAt ?? t.createdAt
  const d = raw instanceof Date ? raw : raw ? new Date(raw as string) : null
  return d && Number.isFinite(d.getTime()) ? d : null
}

/** Pairs of people linked from the same items, with counts and dates. People already linked are left out. */
export function togetherHunches(tasks: readonly Task[], now: Date, opts: HunchOptions = DEFAULT_HUNCH_OPTIONS): Hunch[] {
  const people = new Map(tasks.filter((t) => t.type === PERSON_TYPE_ID && !t.secret).map((t) => [t.id, t]))
  if (people.size < 2) return []
  const linked = new Set<string>()
  for (const p of people.values()) for (const l of p.links ?? []) if (people.has(l.targetId)) linked.add([p.id, l.targetId].sort().join("|"))
  const since = now.getTime() - opts.lookbackDays * DAY_MS
  const pairs = new Map<string, Hunch>()
  for (const item of tasks) {
    if (item.secret || people.has(item.id)) continue
    const at = when(item)
    if (!at || at.getTime() < since || at.getTime() > now.getTime()) continue
    const who = [...new Set((item.links ?? []).map((l) => l.targetId).filter((id) => people.has(id)))].sort()
    for (let i = 0; i < who.length; i++)
      for (let j = i + 1; j < who.length; j++) {
        const pair = `${who[i]}|${who[j]}`
        if (linked.has(pair)) continue
        const day = dayOf(at)
        const h = pairs.get(pair)
        if (!h) {
          const a = people.get(who[i]!)!
          const b = people.get(who[j]!)!
          pairs.set(pair, { key: `together:${pair}`, kind: "together", ids: [a.id, b.id], names: [itemTitleOrUntitled(a), itemTitleOrUntitled(b)], count: 1, firstSeen: day, lastSeen: day, evidence: [item.id] })
        } else {
          h.count += 1
          h.evidence.push(item.id)
          if (day < h.firstSeen) h.firstSeen = day
          if (day > h.lastSeen) h.lastSeen = day
        }
      }
  }
  return [...pairs.values()].sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : 1))
}

/**
 * A person and a place linked from the same items ("Ada Lovelace keeps showing up at Vienna").
 * A person already linked to that place is no hunch. The card offers that link.
 */
export function placePairHunches(tasks: readonly Task[], now: Date, opts: HunchOptions = DEFAULT_HUNCH_OPTIONS): Hunch[] {
  const people = new Map(tasks.filter((t) => t.type === PERSON_TYPE_ID && !t.secret).map((t) => [t.id, t]))
  const places = new Map(tasks.filter((t) => t.type === LOCATION_TYPE_ID && !t.secret).map((t) => [t.id, t]))
  if (!people.size || !places.size) return []
  const linked = new Set<string>()
  for (const p of people.values()) for (const l of p.links ?? []) if (places.has(l.targetId)) linked.add(`${p.id}|${l.targetId}`)
  for (const p of places.values()) for (const l of p.links ?? []) if (people.has(l.targetId)) linked.add(`${l.targetId}|${p.id}`)
  const since = now.getTime() - opts.lookbackDays * DAY_MS
  const pairs = new Map<string, Hunch>()
  for (const item of tasks) {
    if (item.secret || people.has(item.id) || places.has(item.id)) continue
    const at = when(item)
    if (!at || at.getTime() < since || at.getTime() > now.getTime()) continue
    const who = [...new Set((item.links ?? []).map((l) => l.targetId).filter((id) => people.has(id)))]
    const where = [...new Set((item.links ?? []).map((l) => l.targetId).filter((id) => places.has(id)))]
    for (const personId of who)
      for (const placeId of where) {
        const pair = `${personId}|${placeId}`
        if (linked.has(pair)) continue
        const day = dayOf(at)
        const h = pairs.get(pair)
        if (!h) {
          const person = people.get(personId)!
          const place = places.get(placeId)!
          pairs.set(pair, { key: `place:${pair}`, kind: "place", ids: [person.id, place.id], names: [itemTitleOrUntitled(person), itemTitleOrUntitled(place)], count: 1, firstSeen: day, lastSeen: day, evidence: [item.id] })
        } else {
          h.count += 1
          h.evidence.push(item.id)
          if (day < h.firstSeen) h.firstSeen = day
          if (day > h.lastSeen) h.lastSeen = day
        }
      }
  }
  return [...pairs.values()].sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : 1))
}

/** Every finder, in order. A new pattern joins here. */
export const HUNCH_FINDERS: readonly ((tasks: readonly Task[], now: Date, opts: HunchOptions) => Hunch[])[] = [togetherHunches, placePairHunches]

export function findHunches(tasks: readonly Task[], now: Date, opts: HunchOptions = DEFAULT_HUNCH_OPTIONS): Hunch[] {
  return HUNCH_FINDERS.flatMap((f) => f(tasks, now, opts))
}

/** The weak claim a hunch is kept as. Its sentence stays the same as the count grows, so a repeat feeds it. */
export function hunchProposal(h: Hunch, opts: HunchOptions = DEFAULT_HUNCH_OPTIONS): ClaimProposal {
  const text = h.kind === "place" ? `${h.names[0]} keeps showing up at ${h.names[1]}` : `${h.names[0]} and ${h.names[1]} show up together, on ${opts.minCount}+ items`
  return { title: `${h.names[0]} and ${h.names[1]}`, text, me: "social", kind: "relation", order: "counted", by: "derived", index: "lately", supportedBy: [...h.evidence], seenFirst: h.firstSeen, seenLast: h.lastSeen }
}

/** The Gardener link tidy-up id a hunch is offered as: the same id the Link job gives that link. */
export function hunchTidyUpId(h: Hunch): string {
  return `link:${h.ids[0]}:related:${h.ids[1]}`
}

/** Where a hunch stands: retired when not seen lately, said no when its card was dismissed, else on the card or watching. */
export function hunchStanding(h: Hunch, now: Date, dismissed: ReadonlySet<string>, opts: HunchOptions = DEFAULT_HUNCH_OPTIONS): HunchStanding {
  if (dismissed.has(hunchTidyUpId(h))) return "said no"
  if (now.getTime() - new Date(`${h.lastSeen}T12:00:00`).getTime() > opts.retireDays * DAY_MS) return "retired"
  return h.count >= opts.promoteAt ? "on the card" : "watching"
}

type LinkUp = Extract<TidyUp, { kind: "link" }>

/** G9 promotions for the Gardener's Link job: one card per strong hunch, never one said no to or retired. */
export function hunchLinkings(tasks: readonly Task[], dismissed: ReadonlySet<string>, now: Date, opts: HunchOptions = DEFAULT_HUNCH_OPTIONS): LinkUp[] {
  return findHunches(tasks, now, opts)
    .filter((h) => hunchStanding(h, now, dismissed, opts) === "on the card")
    .map((h) => ({
      id: hunchTidyUpId(h),
      kind: "link" as const,
      job: "link" as const,
      sourceId: h.ids[0],
      relation: "related",
      targetId: h.ids[1],
      line: `Link "${h.names[0]}" and "${h.names[1]}"`,
      reason: `A hunch: they showed up together on ${h.count} items, ${h.firstSeen} to ${h.lastSeen}.`,
    }))
}
