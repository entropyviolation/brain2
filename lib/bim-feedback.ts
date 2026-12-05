/**
 * lib/bim-feedback.ts — Thumbs up, thumbs down and comments on a BIM reply (pure)
 *
 * The only way to say a BIM reply was good or bad. Accepting or rejecting a card, skipping a question, undoing a
 * filing or sending a line again are about the change, not the output: someone can accept a change and still not
 * want it used as an example, and a resend is usually the Wi-Fi, not BIM. So none of those teach. A thumbs up marks
 * the reply as a good example; a thumbs down marks it bad; a comment is a note for whoever improves BIM chat
 * ("getting confused by the word yesterday"). The marks ride on the reply line (`BimLine.feedback`), sync with it,
 * and are read by BIM Tests → Feedback (`lib/verdict-replay/`).
 */

export type BimMark = "up" | "down"

export interface BimComment {
  /** ISO time the comment was written. Also its id within the line. */
  at: string
  text: string
}

export interface BimFeedback {
  mark?: BimMark
  /** When the mark was last set. */
  markedAt?: string
  comments?: BimComment[]
}

export const MARK_HINT: Record<BimMark, string> = {
  up: "Good output: may be used as a good example",
  down: "Bad output: kept as a case to improve BIM",
}
export const COMMENT_HINT = "Add a feedback comment for improving BIM chat"

/** Tapping the mark it already has clears it. Nothing else changes. */
export function toggleMark(fb: BimFeedback | undefined, mark: BimMark, now: Date): BimFeedback | undefined {
  const next: BimFeedback = { ...fb }
  if (fb?.mark === mark) {
    delete next.mark
    delete next.markedAt
  } else {
    next.mark = mark
    next.markedAt = now.toISOString()
  }
  return emptyToNone(next)
}

/** Adds one comment, oldest first. Blank text changes nothing. */
export function addComment(fb: BimFeedback | undefined, text: string, now: Date): BimFeedback | undefined {
  const t = text.trim()
  if (!t) return fb
  return { ...fb, comments: [...(fb?.comments ?? []), { at: now.toISOString(), text: t.slice(0, 2000) }] }
}

/** Takes out the comment written at `at`. */
export function dropComment(fb: BimFeedback | undefined, at: string): BimFeedback | undefined {
  if (!fb?.comments) return fb
  return emptyToNone({ ...fb, comments: fb.comments.filter((c) => c.at !== at) })
}

function emptyToNone(fb: BimFeedback): BimFeedback | undefined {
  if (fb.comments && !fb.comments.length) delete fb.comments
  return fb.mark || fb.comments?.length ? fb : undefined
}

/** True when the reply was marked good: the only reply a learner may use as a good example. */
export const markedGood = (fb?: BimFeedback): boolean => fb?.mark === "up"
/** True when the reply was marked bad. */
export const markedBad = (fb?: BimFeedback): boolean => fb?.mark === "down"
