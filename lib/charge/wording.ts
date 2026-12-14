/**
 * lib/charge/wording.ts — What a charged claim may say: only what was counted (pure)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §8 and law 7. "Came up on 14 days since Nov 2, done 0; skipped 3 questions about it."
 * Never why. `INTERPRETIVE_WORDS` lists words that give a reason, a feeling, or a judgment; `interpretiveWords`
 * finds them, and `chargeProposal` refuses a sentence that has any. The test suite fails if a sentence this file
 * writes ever has one. The Thread's own title is the person's words and is quoted in the claim's title, never in
 * the counted sentence.
 */
import type { Counts } from "./indicators"

/** Words that read meaning into counts. Stems match their forms ("avoid" finds "avoids", "avoiding"). */
export const INTERPRETIVE_WORDS = [
  "because",
  "why",
  "reason",
  "cause",
  "due to",
  "avoid",
  "afraid",
  "fear",
  "scare",
  "anxi",
  "worr",
  "stress",
  "dread",
  "panic",
  "nervous",
  "upset",
  "angry",
  "anger",
  "sad",
  "hurt",
  "pain",
  "trauma",
  "wound",
  "shame",
  "guilt",
  "regret",
  "denial",
  "repress",
  "suppress",
  "unconscious",
  "subconscious",
  "complex",
  "shadow",
  "trigger",
  "issue",
  "problem",
  "struggl",
  "obsess",
  "fixat",
  "emotion",
  "feel",
  "care",
  "love",
  "hate",
  "matter",
  "mean",
  "important",
  "deep",
  "sensitive",
  "difficult",
  "hard for",
  "resist",
  "procrastinat",
  "lazy",
  "bad",
  "good",
  "unhealthy",
  "toxic",
] as const

const INTERPRETIVE_RE = new RegExp(`\\b(?:${INTERPRETIVE_WORDS.map((w) => w.replace(/ /g, "\\s+")).join("|")})`, "gi")

/** Interpretive words in a sentence, lower case, without repeats. Empty when the sentence only counts. */
export function interpretiveWords(text: string): string[] {
  return [...new Set([...text.matchAll(INTERPRETIVE_RE)].map((m) => m[0].toLowerCase().replace(/\s+/g, " ")))]
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** `2026-11-02` → `Nov 2`. */
export function shortDay(day: string): string {
  const [, m, d] = day.split("-").map(Number)
  return `${MONTHS[(m ?? 1) - 1]} ${d}`
}

const times = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * The counted sentence. Parts in a fixed order, only for counts above zero. `left` speaks for undone Threads,
 * with "done 0" as in the plan; the others say what code saw.
 */
export function chargeSentence(counts: Counts, since?: string): string {
  const parts: string[] = []
  if (counts.left > 0) parts.push(`came up on ${times(counts.left, "day", "days")}${since ? ` since ${shortDay(since)}` : ""}, done 0`)
  if (counts.skipped > 0) parts.push(`skipped ${times(counts.skipped, "question", "questions")} about it`)
  if (counts.repeats > 0) parts.push(`said the same plan on ${counts.repeats + 1} days`)
  if (counts.slips > 0) parts.push(`edited ${times(counts.slips, "time", "times")}`)
  if (counts.carry > 0) parts.push(`followed within a day by a low rating or a short night ${times(counts.carry, "time", "times")}`)
  if (counts.affect > 0) parts.push(`said in caps, with !!, or logged in Overcome ${times(counts.affect, "time", "times")}`)
  const s = parts.join("; ")
  return s ? `${s[0]!.toUpperCase()}${s.slice(1)}.` : ""
}
