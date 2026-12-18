/**
 * lib/ingest/bim-tap-answer.ts — Fast turns for BIM tap keys
 *
 * Review questions and follow-through taps are pure code. Without this, each click
 * still runs correction, context, every lane, the LLM router, cues, and passing.
 * Review is also skipped when the executor holds an open question (`question-open`).
 */
import { openGap, readAnswer as readFollowAnswer, readTypedReason } from "@/lib/follow-through/ask"
import { tryFollowAnswer } from "@/lib/follow-through/run"
import { openQuestions, useReviewerStore } from "@/lib/reviewer-bimby/store"
import { pendingQuestion, REVIEW_ASK, tryReviewChat } from "@/lib/reviewer-bimby/chat"
import { bimLine, type BimLine } from "./bim-chat-line"

/** True when this line should skip the router and run beside a model turn. Does not write. */
export function isTapAnswerTurn(text: string, now: Date, lastBim?: string): boolean {
  const s = useReviewerStore.getState()
  if (pendingQuestion(lastBim, s.questions, s.asking)) return true
  if (REVIEW_ASK.test(text.trim()) && openQuestions(s.questions).length) return true
  if (readFollowAnswer(text)) return true
  const gap = openGap(lastBim)
  return !!(gap && readTypedReason(text))
}

/** The reply for a review or follow-through tap; null when this line is something else. */
export function tapAnswerLine(text: string, now: Date, lastBim?: string): BimLine | null {
  const review = tryReviewChat(text, now, lastBim)
  if (review) {
    return bimLine(review.text, { route: review.route, kind: "tell", ...(review.choices?.length ? { choices: review.choices } : {}) })
  }
  const follow = tryFollowAnswer(text, now, lastBim)
  if (follow) {
    return bimLine(follow.text, { route: follow.route, kind: "tell", ...(follow.choices?.length ? { choices: follow.choices } : {}) })
  }
  return null
}