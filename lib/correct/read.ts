/**
 * lib/correct/read.ts — Which of the four corrections a line is (pure, no model)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §11. "I don't drink coffee anymore" and "I've never drunk coffee" need opposite
 * handling, so the wording is sorted first:
 *
 *   wrong       "stop assuming I like hoodies" · "it's not true that I …" · "I don't actually …" · "I've never …"
 *   changed     "I don't … anymore" · "I no longer …" · "I stopped / quit …" · "I used to …"
 *   scoped      "I only … on weekends" · "I … only when on tour" · "I … except on Sundays"
 *   off-limits  "stop tracking my drinking" · "don't track my weight" · "my cycle is off limits"
 *
 * Only the topic and the kind are read here. Whether any claim holds that topic is `plan.ts`'s question; a line that
 * touches no claim is left to the other lanes. A question is never a correction.
 */
import type { CorrectionKind } from "@/lib/self-image/claim-type"
import { contentWords } from "./words"

export interface ReadCorrection {
  kind: CorrectionKind
  /** The thing corrected, in your words: "drink coffee", "like hoodies", "my drinking". */
  topic: string
  /** Its content words, stemmed (`words.ts`). */
  words: string[]
  /** For `scoped`: the context it holds in, "on weekends", "when on tour", "not on Sundays". */
  scope?: string
}

const LEAD = /^(?:no+|nope|nah|actually|well|ok(?:ay)?|fyi|btw|just so you know|for the record)\b[\s,.:;-]*/i
const PRONOUN_ONLY = /^(?:that|it|this|those|these|them)$/i
const SCOPE_WORD = "(?:on|when|while|at|in|during|with|before|after|around)"

type Rule = { kind: CorrectionKind; re: RegExp; topic: number; scope?: number; scopeLead?: string }

const RULES: Rule[] = [
  // Off-limits first: "stop tracking my drinking" also starts with "stop".
  { kind: "off-limits", re: /^(?:please\s+)?(?:stop|quit)\s+(?:tracking|reading|logging|counting|watching|noting|asking\s+about)\s+(.+)$/i, topic: 1 },
  { kind: "off-limits", re: /^(?:please\s+)?(?:don'?t|do\s+not|never)\s+(?:track|read|count|watch|ask\s+(?:me\s+)?about)\s+(.+?)(?:\s+(?:anymore|any\s+more|again))?$/i, topic: 1 },
  { kind: "off-limits", re: /^(.+?)\s+(?:is|are)\s+off[\s-]?limits$/i, topic: 1 },
  // Wrong: it was never so.
  { kind: "wrong", re: /^(?:please\s+)?stop\s+(?:assuming|thinking|saying)\s+(?:that\s+)?(?:i\s+)?(.+)$/i, topic: 1 },
  { kind: "wrong", re: /^(?:it'?s\s+|that'?s\s+)?not\s+true\s+(?:that\s+)?(?:i\s+)?(.+)$/i, topic: 1 },
  { kind: "wrong", re: /^i\s+(?:don'?t|do\s+not|never)\s+actually\s+(.+)$/i, topic: 1 },
  { kind: "wrong", re: /^i\s*(?:'ve|\s+have)\s+never\s+(?:ever\s+)?(.+)$/i, topic: 1 },
  // Changed: it was so, and is not now.
  { kind: "changed", re: /^i\s+(?:don'?t|do\s+not|can'?t|won'?t)\s+(.+?)\s+(?:anymore|any\s+more|these\s+days)$/i, topic: 1 },
  { kind: "changed", re: /^i\s+no\s+longer\s+(.+)$/i, topic: 1 },
  { kind: "changed", re: /^i\s*(?:'ve|\s+have)?\s+(?:stopped|quit|given\s+up|gave\s+up)\s+(?!by\b|at\b|in\b|for\b|to\b)(.+)$/i, topic: 1 },
  { kind: "changed", re: /^i\s+used\s+to\s+(.+?)(?:,?\s+but\s+(?:not\s+)?(?:anymore|any\s+more|now|no\s+more|i\s+don'?t)\b.*)?$/i, topic: 1 },
  // Scoped: it holds, but only in a context.
  { kind: "scoped", re: new RegExp(`^i\\s+only\\s+(.+?)\\s+(${SCOPE_WORD}\\s+.+)$`, "i"), topic: 1, scope: 2 },
  { kind: "scoped", re: new RegExp(`^i\\s+(.+?)\\s+(?:only|just)\\s+(${SCOPE_WORD}\\s+.+)$`, "i"), topic: 1, scope: 2 },
  { kind: "scoped", re: new RegExp(`^i\\s+(.+?)\\s+except\\s+(${SCOPE_WORD}\\s+.+)$`, "i"), topic: 1, scope: 2, scopeLead: "not " },
]

/** The correction a line makes, or null. */
export function readCorrection(text: string): ReadCorrection | null {
  let line = text.trim()
  if (!line || line.includes("\n") || line.length > 160 || /\?\s*$/.test(line)) return null
  line = line.replace(LEAD, "").replace(/[.!]+$/, "").replace(/\s+/g, " ").trim()
  for (const rule of RULES) {
    const m = rule.re.exec(line)
    if (!m) continue
    const topic = m[rule.topic]!.trim().replace(/[,;:]+$/, "")
    if (!topic || PRONOUN_ONLY.test(topic)) return null
    const words = contentWords(topic)
    if (!words.length) return null
    const scope = rule.scope ? `${rule.scopeLead ?? ""}${m[rule.scope]!.trim()}` : undefined
    return { kind: rule.kind, topic, words, ...(scope ? { scope } : {}) }
  }
  return null
}
