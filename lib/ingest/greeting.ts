/**
 * lib/ingest/greeting.ts — A hello in front of a line, set aside (pure)
 *
 * "hi. Remember that my name is Ada" starts with "hi", so a shape that reads from the start of the line
 * ("remember that …") never saw it, and the line was logged. `dropGreeting` takes off one leading hello or
 * filler word and the mark after it. A shape reads what is left; the rest of BIM still sees the whole line.
 * A line that is only a hello is left as it is.
 */

const HELLO = String.raw`(?:hi+|hey+|hello+|hiya|heya|yo|howdy|sup|gm|good (?:morning|afternoon|evening)|morning|ok(?:ay)?|k|so|um+|uh+|oh|also|btw|alright|hey there|hi there)`
const LEAD = new RegExp(String.raw`^\s*${HELLO}(?:\s+(?:bim|there))?\s*(?:[.,!:;-]+\s*|\s+)(?=\S)`, "i")

/** "hi. remember that …" → "remember that …"; "hey bim, about me: …" → "about me: …". */
export function dropGreeting(text: string): string {
  return text.replace(LEAD, "")
}

/** Hellos that say nothing else. Not "gm" (the morning review) or "ok" / "so" (they answer something). */
const BARE = /^\s*(?:hi+|hey+|hello+|hiya|heya|yo+|howdy|hi there|hey there)(?:\s+bim)?\s*[.!~]*\s*$/i

/**
 * A check-in with nothing after it: "hi whats up", "oh what's up?", "sup". The whole line is the check-in, so
 * "what's up with my habits" is not one. "How are you" is left to the chat lane: it wants more than "Hi." Was a plain log, then a "where does it go?" (2026-12-05 S1).
 */
const CHECK_IN = /^\s*(?:(?:hi+|hey+|hello+|hiya|heya|yo+|oh|ok(?:ay)?)(?:\s+bim)?[\s,.!]*)?(?:(?:what'?s|whats|wats|what is) up|sup)(?:\s+bim)?\s*[?.!~]*\s*$/i

/** "hi", "hey!", "hello bim", "hi whats up": a line that is only a hello or a check-in, said in passing. */
export function isBareGreeting(text: string): boolean {
  return BARE.test(text) || CHECK_IN.test(text)
}
