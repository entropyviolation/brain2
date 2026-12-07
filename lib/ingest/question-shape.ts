/**
 * lib/ingest/question-shape.ts — Is this line asking, whatever its typos
 *
 * Shared by the grammar ladder (`parse-message.ts`) and the chat router (`lib/bim-flow/chat-router.ts`), so both read
 * a question the same way. Pure: no stores.
 *
 * Why: "what does my … say? a" (a stray key after the `?`) failed every "ends in ?" test, the model was not
 * reachable, and the ladder logged the question as an event (2026-12-03).
 */

/**
 * The line with a stray tail after its last `?` cut off: a slip of one or two letters, or punctuation
 * ("say? a", "say?.", "say? :)"). A real follow-on ("? check my searches") is left alone.
 */
export function stripStrayTail(text: string): string {
  return text.trim().replace(/\?[\s\p{P}\p{S}]*(?:\b\p{L}{1,2}\b)?[\s\p{P}\p{S}]*$/u, "?")
}

const WH_AUX =
  /^(what|whats|what's|when|where|who|why|how|which)\s+(?:(?:much|many|long|often|far|time|day|days|else|all)\s+)?(do|does|did|is|are|was|were|has|have|had|can|could|should|would|will)\b/i
/** "what all needs to be done for X", "what is left on X": asks for what remains, about anything. */
const WH_REMAINS = /^(what|which)\s+(?:all\s+|else\s+)?(?:needs|need|is\s+left|remains|has\s+to\s+be|still\s+needs)\b/i
const SELF = /\b(i|i'm|im|i've|my|me|mine|myself)\b/i

/**
 * A question about you with no `?`: a question word, a helper verb, and you in it ("what does my sleep say",
 * "how was my week"). Lines about BIM or the world ("what do you think") are not counted here.
 */
export function asksAboutSelf(text: string): boolean {
  const t = text.trim()
  return (WH_AUX.test(t) && SELF.test(t)) || WH_REMAINS.test(t)
}
