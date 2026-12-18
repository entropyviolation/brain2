/**
 * lib/reviewer-bimby/answer.ts — Your answer to a review question
 *
 * A key that **confirms** marks its hunches confirmed and writes a told claim (the question's claim sentence, or
 * your own words when you add some). A key that **denies** retires its hunches and writes a told "not so" claim
 * (your words, or `Not so:` plus the question's sentence), so a gap is a fact and the question is not asked again.
 * **Neither** keeps the hunches open; your words, if any, are kept as a told claim. An intention answer also
 * settles matching open loops (`share.ts`). A hunch seen on two or more days is placed as a counted claim.
 * Each answer is one undo step.
 */
"use client"

import { runAsAction } from "@/lib/action-history"
import type { ItemWriteAttribution } from "@/lib/item-write-source"
import { dayOf } from "@/lib/modas/claim"
import type { ClaimKind } from "@/lib/modas/claim-type"
import { placeClaim } from "@/lib/modas/self-image/place"
import { decideLoop } from "@/lib/open-loops/keep"
import { forgetLoopCache, liveLoops } from "@/lib/open-loops/run"
import { forgetSheetCache } from "@/lib/running-self/run"
import { hunchClaim, loopsAnAnswerSettles } from "./share"
import { useReviewerStore } from "./store"
import type { Hunch, KeyEffect, ReviewQuestion } from "./types"

export const REVIEWER_WRITER: ItemWriteAttribution = { surface: "bim", name: "Reviewer" }

/** The told claim an answer writes, or null. A denial with no words of your own is `Not so:` plus the question's sentence. Pure. */
export function answerClaim(q: ReviewQuestion, effect: KeyEffect, words: string, now: Date) {
  const said = words.trim()
  if (effect === "neither" && !said) return null
  const day = dayOf(now)
  const text = said || (effect === "denies" ? `Not so: ${q.claim.text}` : q.claim.text)
  return {
    title: text.slice(0, 120),
    text,
    me: q.claim.root,
    kind: q.claim.kind as ClaimKind,
    order: "said" as const,
    by: "told" as const,
    supportedBy: [`review:${q.id}@${day}`, ...q.refs.filter((r) => r.startsWith("message:"))],
    seenFirst: day,
    seenLast: day,
    etc: effect === "denies" ? `denied the Reviewer: "${q.text}"` : `answer to the Reviewer: "${q.text}"`,
  }
}

/** Place recurring hunches as counted claims. A repeat feeds the same sentence. Returns how many were new or fed. */
export function landHunchClaims(hunches: readonly Hunch[], now = new Date()): number {
  let n = 0
  for (const h of hunches) {
    const proposal = hunchClaim(h)
    if (!proposal) continue
    try {
      const placed = placeClaim(proposal, now, REVIEWER_WRITER)
      if (placed.kind === "new" || placed.kind === "feed") n += 1
    } catch (e) {
      console.warn("[reviewer] hunch claim", e)
    }
  }
  if (n) forgetSheetCache()
  return n
}

export function answerQuestion(id: string, effect: KeyEffect, words = "", now = new Date()): { ok: boolean; message: string } {
  const s = useReviewerStore.getState()
  const q = s.questions.find((x) => x.id === id)
  if (!q) return { ok: false, message: "No such question." }
  let message = "Answer kept."
  runAsAction(`Reviewer: answer "${q.text.slice(0, 40)}"`, () => {
    let claimId: string | undefined
    const proposal = answerClaim(q, effect, words, now)
    if (proposal) {
      const placed = placeClaim(proposal, now, REVIEWER_WRITER)
      claimId = placed.itemId
      message = placed.kind === "refused" ? `Answer kept; claim not written: ${placed.problems.join(", ")}.` : "Answer kept as a told claim."
    }
    const label = q.keys.find((k) => k.effect === effect)?.label ?? ""
    s.patchQuestion(id, { answer: { text: words.trim() || label, effect, at: now.toISOString(), ...(claimId ? { claimId } : {}) } })
    for (const h of q.hunchIds) {
      if (effect === "confirms") s.patchHunch(h, { status: "confirmed" })
      if (effect === "denies") s.patchHunch(h, { status: "retired" })
    }
    const after = useReviewerStore.getState()
    landHunchClaims(after.hunches.filter((h) => q.hunchIds.includes(h.id)), now)
    for (const hit of loopsAnAnswerSettles(q, effect, words, after.hunches, liveLoops(now))) {
      try {
        decideLoop(hit.loop, hit.decision, now)
      } catch (e) {
        console.warn("[reviewer] loop", e)
      }
    }
    forgetLoopCache()
  })
  return { ok: true, message }
}

export const dismissQuestion = (id: string): void => useReviewerStore.getState().patchQuestion(id, { dismissed: true })
