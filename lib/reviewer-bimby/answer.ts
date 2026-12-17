/**
 * lib/reviewer-bimby/answer.ts — Your answer to a review question
 *
 * A key that **confirms** marks its hunches confirmed and writes a told claim (the question's claim sentence, or
 * your own words when you add some). A key that **denies** retires its hunches; nothing is claimed, and the answer
 * is kept so the question is not asked again. **Neither** keeps the hunches open; your words, if any, are kept as a
 * told claim. Each answer is one undo step.
 */
"use client"

import { runAsAction } from "@/lib/action-history"
import type { ItemWriteAttribution } from "@/lib/item-write-source"
import { dayOf } from "@/lib/modas/claim"
import type { ClaimKind } from "@/lib/modas/claim-type"
import { placeClaim } from "@/lib/modas/self-image/place"
import { useReviewerStore } from "./store"
import type { KeyEffect, ReviewQuestion } from "./types"

export const REVIEWER_WRITER: ItemWriteAttribution = { surface: "bim", name: "Reviewer" }

/** The told claim an answer writes, or null. Pure. */
export function answerClaim(q: ReviewQuestion, effect: KeyEffect, words: string, now: Date) {
  const said = words.trim()
  if (effect === "denies" || (effect === "neither" && !said)) return null
  const day = dayOf(now)
  return {
    title: (said || q.claim.text).slice(0, 120),
    text: said || q.claim.text,
    me: q.claim.root,
    kind: q.claim.kind as ClaimKind,
    order: "said" as const,
    by: "told" as const,
    supportedBy: [`review:${q.id}@${day}`, ...q.refs.filter((r) => r.startsWith("message:"))],
    seenFirst: day,
    seenLast: day,
    etc: `answer to the Reviewer: "${q.text}"`,
  }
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
  })
  return { ok: true, message }
}

export const dismissQuestion = (id: string): void => useReviewerStore.getState().patchQuestion(id, { dismissed: true })
