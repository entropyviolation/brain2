/**
 * lib/ask-me/answer.ts — Your answers to the Ask-me BIMBY's questions
 *
 * Why (2026-12-17, live): Ask me posted three numbered questions. The reply "1. … 2. … 3. no. and none of these
 * were great questions" went through the router as an ordinary line and became one Tracking log, with every
 * answer and the critique flattened into it.
 *
 * Now, in code, with no model:
 * 1. The reply is split by its numbers ("1.", "2)", "1 .") and each part is paired with the question it answers.
 *    With no numbers and one question, the whole reply answers it.
 * 2. Each answer is kept as a told note on that question (`askedNote` → `keepFact`), so BIM knows it next time.
 *    A pasted block inside an answer (an order confirmation, a copied answer) is left out, so an address or a
 *    card number never becomes a note. Nothing goes to Tracking or the Inbox.
 * 3. A sentence that judges the questions ("none of these were great questions", "I already said that", "you could
 *    get that from chrome history") is kept as feedback. The next Ask me reads the newest feedback in its prompt.
 */
import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"
import { stripQuoted } from "../dump-bimby/parse"

/** The route an Ask me line with questions carries: `ASK ME · n · <model>`. */
export const ASK_ME_ROUTE = /^ASK ME · \d/

/** The questions of an Ask me line: its numbered lines, or the one line. */
export function askMeQuestions(text: string): string[] {
  const rows = text.split("\n").map((r) => r.trim()).filter(Boolean)
  const numbered = rows.map((r) => /^\d+[.)]\s+(.+)$/.exec(r)?.[1]?.trim()).filter((q): q is string => !!q)
  if (numbered.length) return numbered
  return rows.length === 1 ? [rows[0]!] : []
}

/**
 * The reply cut by its numbers. `{ n: 1, text }` per part, in order. Empty when the reply carries no numbers.
 * A number only counts at the start or after a sentence end, so "3 days" inside an answer is not a cut.
 * A space between the number and its mark ("1 .", "2 )") is fine too (2026-12-18: "1 ." fell through to the
 * dump lane and the reply was filed as Inbox items).
 */
export function numberedParts(reply: string, max: number): { n: number; text: string }[] {
  const marks: { n: number; at: number; body: number }[] = []
  const re = /(^|[\s.!?;])(\d{1,2})\s*[.):]\s+/g
  let m: RegExpExecArray | null
  let want = 1
  while ((m = re.exec(reply))) {
    const n = Number(m[2])
    if (n !== want || n > max) continue
    marks.push({ n, at: m.index + m[1]!.length, body: m.index + m[0].length })
    want += 1
  }
  if (!marks.length || marks[0]!.n !== 1) return []
  return marks.map((mk, i) => ({ n: mk.n, text: reply.slice(mk.body, marks[i + 1]?.at ?? reply.length).trim() })).filter((p) => p.text)
}

const NEW_LINE = /^(need to|todo|to do|remind me|buy|add|log|remember|new idea|idea:|big:|learned:)\b/i

/** Pair a reply with the questions. Unnumbered with several questions: null (it answers none of them for sure). */
export function pairAnswers(questions: string[], reply: string): { question: string; answer: string }[] | null {
  const parts = numberedParts(reply, questions.length)
  if (parts.length) return parts.map((p) => ({ question: questions[p.n - 1]!, answer: p.text }))
  // One question, no numbers: a short reply answers it, unless it opens a new errand ("need to buy milk").
  const t = reply.trim()
  if (questions.length === 1 && t && t.length <= 280 && !NEW_LINE.test(t)) return [{ question: questions[0]!, answer: t }]
  return null
}

const JUDGED = /\b(not|n'?t|none|never|no)\b[^.!?]{0,40}\b(great|good|best|useful|helpful|needed|necessary)\b|\b(bad|useless|pointless|dumb|weird|irrelevant)\b[^.!?]{0,20}\bquestions?\b/i
const SAID = /\b(already (said|told|answered|explained|mentioned)|i (literally )?said (this|that|it)|said this .{0,30}earlier)\b/i
const FOUND = /\b(get|find|see|read|pull) (that|this|it) (direct(ly)? |right )?from\b/i

/** The sentences of a reply that judge the questions themselves. */
export function feedbackIn(reply: string): string[] {
  const sentences = reply
    .replace(/(^|\s)\d{1,2}\s*[.):]\s+/g, "$1")
    .split(/(?<=[.!?])\s+|\s+(?=and none\b)/i)
    .map((s) => s.trim().replace(/^(and|but|also)\s+/i, ""))
    .filter(Boolean)
  return sentences.filter((s) => (/\bquestions?\b/i.test(s) && JUDGED.test(s)) || SAID.test(s) || FOUND.test(s))
}

export interface AskFeedback {
  at: number
  text: string
}

/** Feedback on Ask me's questions, on this device. The newest few go in its next prompt. */
export const useAskFeedbackStore = create<{ notes: AskFeedback[]; add: (texts: string[], now: Date) => void }>()(
  persist(
    (set) => ({
      notes: [],
      add: (texts, now) => set((s) => ({ notes: [...s.notes, ...texts.map((text) => ({ at: now.getTime(), text }))].slice(-12) })),
    }),
    { name: "ask-me-feedback", storage: createJSONStorage(() => localStorage) },
  ),
)

/** The prompt lines for the newest feedback. Empty when there is none. */
export function feedbackForPrompt(notes: readonly AskFeedback[] = safeNotes(), keep = 6): string {
  const last = notes.slice(-keep)
  if (!last.length) return ""
  return `\n\nWhat the person said about earlier questions. Follow it:\n${last.map((n) => `- ${n.text}`).join("\n")}`
}

function safeNotes(): AskFeedback[] {
  try {
    return useAskFeedbackStore.getState().notes
  } catch {
    return []
  }
}

export interface AskAnswerPlan {
  pairs: { question: string; answer: string; paste?: string }[]
  feedback: string[]
  /** A long quoted paste was left out of at least one answer. */
  quoted: boolean
}

const tidy = (s: string) => s.replace(/\s+/g, " ").trim()

/** The words that introduce a pasted block ("…, full order text:"). Taken off so the answer keeps only the words. */
const PASTE_INTRO = /[,;:]\s+(?:full\s+)?(?:order\s+(?:text|summary|confirmation|details)|the\s+order|order|text|receipt|details|summary)\s*:?\s*$/i

/** One answer into the person's own words: the pasted block is taken out, its intro is trimmed, and whitespace is collapsed. */
function cleanAnswer(answer: string): { text: string; paste?: string } {
  const stripped = stripQuoted(answer)
  const text = tidy(stripped.text.replace(PASTE_INTRO, " "))
  const paste = stripped.pastes[0]
  return { text, ...(paste ? { paste } : {}) }
}

/** What a reply to an Ask me line says. Null when it answers no question and judges none. */
export function readAskAnswer(questionsLine: string, reply: string): AskAnswerPlan | null {
  const questions = askMeQuestions(questionsLine)
  if (!questions.length || !reply.trim()) return null
  const pairs = pairAnswers(questions, reply) ?? []
  const feedback = feedbackIn(reply)
  if (!pairs.length && !feedback.length) return null
  // A pasted block (an order confirmation, a copied answer) inside an answer is not the person's own words:
  // keep only the relevant selection, so an address or a card number never becomes a told note (2026-12-18).
  let quoted = false
  const kept = pairs
    .map((p) => {
      const cleaned = cleanAnswer(p.answer)
      if (cleaned.paste) quoted = true
      return { question: p.question, answer: cleaned.text, ...(cleaned.paste ? { paste: cleaned.paste } : {}) }
    })
    .filter((p) => p.answer || p.paste)
  return { pairs: kept, feedback, quoted }
}

const short = (s: string, max = 90) => {
  const one = s.replace(/\s+/g, " ").trim()
  return one.length > max ? `${one.slice(0, max - 1)}…` : one
}

/** The words BIM says back. */
export function askAnswerText(plan: AskAnswerPlan): string {
  const lines: string[] = []
  if (plan.pairs.length) {
    lines.push(plan.pairs.length === 1 ? "Kept your answer:" : `Kept ${plan.pairs.length} answers:`)
    for (const p of plan.pairs) lines.push(`${short(p.question, 70)} → ${short(p.answer)}`)
  }
  if (plan.feedback.length) lines.push(`Heard about the questions: ${short(plan.feedback.join(" "), 160)}`, "Ask me reads that before it asks again.")
  if (plan.quoted) lines.push("The pasted block isn't yours, so I left it out.")
  lines.push("Nothing went to Tracking or the Inbox.")
  return lines.join("\n")
}
