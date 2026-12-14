/**
 * lib/modas/sentences.ts — One line into sentences, and a sentence into the plain form patterns read (pure)
 *
 * Shared by the Told reader (`self-image/told.ts`) and `pattern` sensors (`activation/fire.ts`), so a sensor anchored
 * with `^` reads the same sentences the reader does and the two cannot drift. Classes of line only: sentence ends,
 * leading filler words, curly apostrophes, and an opening "I'm" / "I'd".
 */

/** Sentences of one line: split on `.`, `!`, `;` and line breaks; leading filler and trailing marks cut. */
export function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!;])\s+|\n+/)
    .map((s) => s.trim().replace(/^(?:and|but|also|honestly|tbh|ok|okay|so|well|oh|lol)[,\s]+/i, "").replace(/[.!;]+$/, "").trim())
    .filter(Boolean)
}

/** One sentence as said, spaces folded and curly apostrophes straightened. */
export function tidySentence(sentence: string): string {
  return sentence.trim().replace(/\s+/g, " ").replace(/[’]/g, "'")
}

/** The form patterns read: an opening contraction in full. The claim keeps the sentence as said. */
export function plainSentence(tidy: string): string {
  return tidy.replace(/^i'?m\b/i, "i am").replace(/^i'd\b/i, "i would").replace(/^im\b/i, "i am")
}
