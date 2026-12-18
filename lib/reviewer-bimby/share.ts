/**
 * lib/reviewer-bimby/share.ts — What a review is allowed to hand the rest of the self-image (pure)
 *
 * A hunch seen on two or more days becomes a counted self-claim (`hunchClaim`). One day stays in the reviewer
 * store until it recurs or you answer. A denial writes a told "not so" claim (`answerClaim` in `answer.ts`).
 * An intention answer settles at most two open loops whose words are the thing you confirmed or dropped
 * (`loopsAnAnswerSettles`). BIM chat reads `reviewerAbout`: told and not-so lines are your answers; a reading
 * and a suspected line are not.
 */
import { overlap, contentWords } from "@/lib/follow-through/read"
import { identityTrait, type ClaimProposal } from "@/lib/modas/claim"
import type { ClaimKind } from "@/lib/modas/claim-type"
import type { Hunch, KeyEffect, Lens, Reading, ReviewQuestion } from "./types"

/** Days a hunch must span before it is a counted claim. One day is a question, not a pattern. */
export const HUNCH_CLAIM_DAYS = 2

const LENS_KIND: Record<Lens, ClaimKind> = {
  mood: "state",
  activity: "pattern",
  place: "pattern",
  thought: "pattern",
  intention: "intends",
  reasoning: "pattern",
  people: "relation",
  charge: "state",
}

const LENS_ME: Record<Lens, "material" | "social" | "spiritual"> = {
  mood: "spiritual",
  activity: "material",
  place: "material",
  thought: "spiritual",
  intention: "material",
  reasoning: "spiritual",
  people: "social",
  charge: "spiritual",
}

/**
 * The counted claim a recurring hunch is kept as. The sentence stays put as more days arrive, so a repeat feeds
 * the same claim. A retired hunch, a one-day hunch, and a sentence that names a trait are left unplaced.
 */
export function hunchClaim(h: Hunch): ClaimProposal | null {
  if (h.status === "retired" || h.days.length < HUNCH_CLAIM_DAYS) return null
  const text = `${h.text} (seen across ${HUNCH_CLAIM_DAYS}+ days)`.slice(0, 280)
  if (identityTrait(text)) return null
  const messages = h.refs.filter((r) => r.startsWith("message:"))
  return {
    title: h.text.slice(0, 120),
    text,
    me: LENS_ME[h.lens],
    kind: LENS_KIND[h.lens],
    order: "counted",
    by: "derived",
    index: "lately",
    supportedBy: [`review-hunch:${h.id}`, ...messages],
    seenFirst: h.firstSeen,
    seenLast: h.lastSeen,
    etc: `Reviewer hunch (${h.lens})`,
  }
}

const INTENT_KINDS = new Set(["intends", "plan"])
/** Share of a loop's own words that the question and the answer must carry. */
const LOOP_OVERLAP = 0.55

/**
 * Open loops an intention answer settles. Confirms marks them done; denies marks them not a loop, so the same
 * words do not open again. A question that is not about an intention, and a loop that only shares a word, are left.
 */
export function loopsAnAnswerSettles<T extends { status: string; what: string }>(
  q: Pick<ReviewQuestion, "text" | "hunchIds" | "claim">,
  effect: KeyEffect,
  words: string,
  hunches: readonly Pick<Hunch, "id" | "lens">[],
  loops: readonly T[],
): { loop: T; decision: "done" | "not-a-loop" }[] {
  if (effect === "neither") return []
  const intention = q.claim.kind === "intends" || q.claim.kind === "plan" || hunches.some((h) => q.hunchIds.includes(h.id) && h.lens === "intention")
  if (!intention) return []
  const hay = `${q.claim.text}\n${words}\n${q.text}`
  const decision = effect === "confirms" ? "done" : "not-a-loop"
  return loops
    .filter((l) => l.status === "open")
    .map((loop) => ({ loop, n: overlap(loop.what, hay), shared: contentWords(loop.what).filter((w) => contentWords(hay).includes(w)).length }))
    .filter((x) => x.n >= LOOP_OVERLAP && x.shared >= 2)
    .sort((a, b) => b.n - a.n || a.loop.what.localeCompare(b.loop.what))
    .slice(0, 2)
    .map(({ loop }) => ({ loop, decision }))
}

const clip = (s: string, n = 180) => s.replace(/\s+/g, " ").trim().slice(0, n)

/**
 * The block BIM chat adds under what it knows about the person. Told and not-so lines are answers. A reading and
 * a suspected line are labeled so they are not treated as something you said.
 */
export function reviewerAbout(input: {
  hunches: readonly Hunch[]
  questions: readonly ReviewQuestion[]
  readings?: readonly Reading[]
  period?: string
}): string {
  const { hunches, questions } = input
  const told = questions.filter((q) => q.answer && (q.answer.effect === "confirms" || (q.answer.effect === "neither" && q.answer.text))).slice(-6)
  const denied = questions.filter((q) => q.answer?.effect === "denies").slice(-6)
  const deniedHunches = new Set(denied.flatMap((q) => q.hunchIds))
  const retired = hunches.filter((h) => h.status === "retired" && !deniedHunches.has(h.id)).slice(-6)
  const suspected = hunches.filter((h) => h.status === "open" && h.days.length >= HUNCH_CLAIM_DAYS).sort((a, b) => b.strength - a.strength).slice(0, 6)
  const lines: string[] = []
  if (input.readings?.length && input.period) {
    lines.push(`LAST REVIEW (${input.period}), a reading, not a claim:`)
    for (const r of input.readings.slice(0, 8)) lines.push(`- ${r.lens}: ${clip(r.text)}`)
  }
  if (told.length) {
    lines.push("REVIEWER — they answered, told:")
    for (const q of told) lines.push(`- ${clip(q.answer!.text || q.claim.text)}`)
  }
  if (denied.length || retired.length) {
    lines.push("REVIEWER — they said not so:")
    for (const q of denied) lines.push(`- ${clip(q.answer!.text || `Not so: ${q.claim.text}`)}`)
    for (const h of retired) lines.push(`- ${clip(h.text)}`)
  }
  if (suspected.length) {
    lines.push("REVIEWER — suspected across days, not confirmed:")
    for (const h of suspected) lines.push(`- ${clip(h.text)} (${h.days.length} days)`)
  }
  return lines.join("\n").slice(0, 900)
}
