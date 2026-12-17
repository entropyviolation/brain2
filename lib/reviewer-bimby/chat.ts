/**
 * lib/reviewer-bimby/chat.ts — The review's questions in BIM chat
 *
 * Lane `review` (`lib/ingest/bim-lanes.ts`, right after ask-back). “Review questions”, “what do you want to ask
 * me?” or the nudge's key brings the first waiting question, with its tap keys, Not now and Stop. The line right
 * after it is the answer: a key's label, or your own words (a yes or no leads them to confirm or deny; other
 * words are kept as a told claim and keep the hunch open). BIM then asks the next one until none are left.
 *
 * The nudge: once a day, on a plain reply with no question of its own, BIM adds “Last night's review left 4
 * questions.” with one key. The pending question is the one BIM asked last (`asking`), and only while BIM's last
 * line still shows it, so a question is never answered by a line that came after something else.
 */
import { answerQuestion, dismissQuestion } from "./answer"
import { openQuestions, useReviewerStore } from "./store"
import type { KeyEffect, ReviewQuestion } from "./types"

export const ASK_ROUTE = "REVIEW · ask"
export const REVIEW_ASK = /^\s*(?:(?:let'?s\s+)?(?:go\s+(?:through|over)\s+)?(?:the\s+|my\s+|your\s+|last\s+night'?s\s+)?review(?:'s)?\s+questions|what\s+(?:questions\s+)?do\s+you\s+(?:want|have)\s+to\s+ask\s+me|ask\s+me\s+(?:your|the)\s+questions)\s*[?.!]*\s*$/i
const NOT_NOW = /^\s*(?:not\s+now|skip|pass|later|next)\s*[.!]*\s*$/i
const STOP = /^\s*(?:stop(?:\s+(?:the\s+)?review\s+questions)?|enough|that'?s\s+enough|done)\s*[.!]*\s*$/i
const YES = /^\s*(?:yes|yeah|yep|yup|ya|correct|right|true|exactly|definitely|totally)\b/i
const NO = /^\s*(?:no|nope|nah|not\s+really|wrong|false|never)\b/i

export interface ChatSaid {
  text: string
  route: string
  choices?: { label: string; text: string }[]
}

/** The question BIM's last line asked: the one it asked last, still open, and still on that line. */
export function pendingQuestion(lastBim: string | undefined, qs: readonly ReviewQuestion[], asking: string | undefined): ReviewQuestion | null {
  const q = asking ? qs.find((x) => x.id === asking && !x.answer && !x.dismissed) : undefined
  return q && lastBim?.includes(q.text) ? q : null
}

const asked = (said: ChatSaid, id: string): ChatSaid => {
  useReviewerStore.getState().setAsking(id)
  return said
}

export function askLine(q: ReviewQuestion, left: number): ChatSaid {
  const when = q.scope === "week" ? `the week of ${q.period}` : q.period
  return {
    text: [`${q.text}`, q.why ? `(${q.why})` : "", `From the review of ${when}${left > 1 ? ` · ${left - 1} more after this` : ""}. Tap a key or answer in your words.`].filter(Boolean).join("\n"),
    route: `${ASK_ROUTE} · ${q.id}`,
    choices: [...q.keys.map((k) => ({ label: k.label, text: k.label })), { label: "Not now", text: "not now" }, { label: "Stop", text: "stop review questions" }],
  }
}

export type ReadAnswer = { kind: "answer"; effect: KeyEffect; words: string } | { kind: "not-now" } | { kind: "stop" }

/** Pure: what a line says to the question. */
export function readAnswer(text: string, q: ReviewQuestion): ReadAnswer {
  const t = text.trim()
  const key = q.keys.find((k) => k.label.trim().toLowerCase() === t.toLowerCase())
  if (key) return { kind: "answer", effect: key.effect, words: "" }
  if (NOT_NOW.test(t)) return { kind: "not-now" }
  if (STOP.test(t)) return { kind: "stop" }
  const has = (e: KeyEffect) => q.keys.some((k) => k.effect === e)
  if (YES.test(t) && has("confirms")) return { kind: "answer", effect: "confirms", words: t.split(/\s+/).length > 2 ? t : "" }
  if (NO.test(t) && has("denies")) return { kind: "answer", effect: "denies", words: t.split(/\s+/).length > 2 ? t : "" }
  return { kind: "answer", effect: "neither", words: t }
}

const next = (lead: string): ChatSaid => {
  const waiting = openQuestions(useReviewerStore.getState().questions)
  if (!waiting.length) return { text: `${lead}${lead ? " " : ""}That was the last one.`.trim(), route: "REVIEW · done · code" }
  const ask = askLine(waiting[0]!, waiting.length)
  return asked({ ...ask, text: lead ? `${lead}\n\n${ask.text}` : ask.text }, waiting[0]!.id)
}

/** The lane body: the answer to the pending question, or the first question when asked for, else null. */
export function tryReviewChat(text: string, now: Date, lastBim?: string): ChatSaid | null {
  const s = useReviewerStore.getState()
  const q = pendingQuestion(lastBim, s.questions, s.asking)
  if (q && !REVIEW_ASK.test(text)) {
    const a = readAnswer(text, q)
    if (a.kind === "stop") {
      s.setAsking(undefined)
      return { text: "Stopped. Say “review questions” any time to go on.", route: "REVIEW · stop · code" }
    }
    if (a.kind === "not-now") {
      dismissQuestion(q.id)
      return next("Set aside.")
    }
    const done = answerQuestion(q.id, a.effect, a.words, now)
    return next(done.ok ? done.message : "")
  }
  if (!REVIEW_ASK.test(text)) return null
  const waiting = openQuestions(useReviewerStore.getState().questions)
  if (!waiting.length) return { text: "No review questions waiting.", route: "REVIEW · none · code" }
  return asked(askLine(waiting[0]!, waiting.length), waiting[0]!.id)
}

/** Once a day, the one line BIM adds to a plain reply while questions wait. Marks the day as nudged. */
export function reviewNudge(now: Date): ChatSaid | null {
  const s = useReviewerStore.getState()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
  if (s.nudgedOn === today) return null
  const waiting = openQuestions(s.questions)
  if (!waiting.length) return null
  s.setNudgedOn(today)
  const from = waiting[0]!.scope === "week" ? "Last week's review" : "The last review"
  return { text: `${from} left ${waiting.length} question${waiting.length === 1 ? "" : "s"} for you.`, route: "REVIEW · nudge · code", choices: [{ label: "Go through them", text: "review questions" }] }
}
