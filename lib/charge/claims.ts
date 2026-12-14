/**
 * lib/charge/claims.ts — Charged Threads as counted Self-claims, and your word on why (pure)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §6 and §8. A charged Thread becomes one claim with source `charge` (the charged face filter), order `counted`,
 * kind `pattern`, `by: derived` (so it lands `proposed`), citing the rows that were counted. Its title quotes the
 * Thread; its sentence only counts (`wording.ts`). One claim per Thread: the claim carries `chargeThread`, and a
 * later read updates its counts instead of writing a second one. A claim you marked Wrong stays a tombstone.
 *
 * Your word: a why you say about a charged Thread is a `told` claim (order `said`, `by: told`, held), in your
 * words, citing the charged claim and the same rows. Brain2 never writes a why itself.
 */
import { CLAIM_ATTR, CLAIM_TYPE_ID } from "@/lib/modas/claim-type"
import { evidenceLinks, proposalSources, readClaim, type ClaimItemLike, type ClaimProposal } from "@/lib/modas/claim"
import type { AttributeValue } from "@/lib/types"
import type { Thread } from "./indicators"
import type { ChargeRow } from "./score"
import { chargeSentence, interpretiveWords } from "./wording"

export const CHARGE_ATTR = { thread: "chargeThread", why: "chargeWhy" } as const

export function meOf(thread: Pick<Thread, "person">): string {
  return thread.person ? `social:${thread.person}` : "material"
}

/** The counted claim for a charged row, or null when there is nothing to say or the sentence would interpret. */
export function chargeProposal(row: ChargeRow): ClaimProposal | null {
  const text = chargeSentence(row.counts, row.seenFirst)
  if (!text || interpretiveWords(text).length || !row.evidence.length) return null
  return {
    title: `Charged: ${row.thread.title}`,
    text,
    me: meOf(row.thread),
    sources: ["charge"],
    kind: "pattern",
    order: "counted",
    by: "derived",
    supportedBy: row.evidence,
    seenFirst: row.seenFirst,
    seenLast: row.seenLast,
  }
}

export type ChargeStep =
  | { kind: "new"; key: string; proposal: ClaimProposal }
  | { kind: "update"; key: string; id: string; proposal: ClaimProposal; patch: { title: string; description: string; attributes: Record<string, AttributeValue>; links: NonNullable<ClaimItemLike["links"]> } }
  | { kind: "same"; key: string; id: string }
  | { kind: "tombstone"; key: string; id: string }

const attr = (item: ClaimItemLike, k: string) => (item.attributes ?? {})[k]

/** The charged claim already written for a Thread, if any. Your whys are left out. */
export function chargeClaimFor(items: readonly ClaimItemLike[], key: string): ClaimItemLike | undefined {
  return items.find((i) => i.type === CLAIM_TYPE_ID && attr(i, CHARGE_ATTR.thread) === key && !attr(i, CHARGE_ATTR.why))
}

/** What to write for each charged row. Code places; nothing here writes. */
export function chargePlan(items: readonly ClaimItemLike[], rows: readonly ChargeRow[]): ChargeStep[] {
  const out: ChargeStep[] = []
  for (const row of rows) {
    if (!row.charged) continue
    const proposal = chargeProposal(row)
    if (!proposal) continue
    const key = row.thread.key
    const old = chargeClaimFor(items, key)
    if (!old) {
      out.push({ kind: "new", key, proposal })
      continue
    }
    const claim = readClaim(old)
    if (claim?.status === "rejected") {
      out.push({ kind: "tombstone", key, id: old.id })
      continue
    }
    if (claim && claim.text === proposal.text && claim.seenLast === proposal.seenLast) {
      out.push({ kind: "same", key, id: old.id })
      continue
    }
    // An update also stores sources (M1b), so an old charged row stops leaning on its stored face.
    const attributes: Record<string, AttributeValue> = { ...(old.attributes ?? {}), [CLAIM_ATTR.text]: proposal.text, [CLAIM_ATTR.sources]: proposalSources(proposal) }
    if (proposal.seenFirst) attributes[CLAIM_ATTR.seenFirst] = proposal.seenFirst
    if (proposal.seenLast) attributes[CLAIM_ATTR.seenLast] = proposal.seenLast
    out.push({ kind: "update", key, id: old.id, proposal, patch: { title: proposal.title!, description: proposal.text, attributes, links: evidenceLinks(proposal.supportedBy) } })
  }
  return out
}

/** Your why for a charged Thread, in your words. Null when it is empty. */
export function whyProposal(row: Pick<ChargeRow, "thread" | "evidence" | "seenLast">, why: string, chargedClaimId?: string, today?: string): ClaimProposal | null {
  const text = why.trim().replace(/\s+/g, " ")
  if (!text) return null
  return {
    title: `Why, in your words: ${row.thread.title}`,
    text,
    me: meOf(row.thread),
    kind: "pattern",
    order: "said",
    by: "told",
    supportedBy: [...(chargedClaimId ? [chargedClaimId] : []), ...row.evidence],
    seenFirst: today ?? row.seenLast,
    seenLast: today ?? row.seenLast,
  }
}

/** Your whys by Thread key, latest last. */
export function whysByThread(items: readonly ClaimItemLike[]): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const item of items) {
    const key = attr(item, CHARGE_ATTR.thread)
    if (item.type !== CLAIM_TYPE_ID || typeof key !== "string" || !attr(item, CHARGE_ATTR.why)) continue
    const claim = readClaim(item)
    if (!claim || claim.status === "rejected") continue
    out.set(key, [...(out.get(key) ?? []), claim.text])
  }
  return out
}
