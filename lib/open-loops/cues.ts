/**
 * lib/open-loops/cues.ts — Cues: an open loop comes back when it can be acted on (pure)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §10, Cues. Prospective memory has two kinds of cue: an event (you see the person, you
 * open the files) and a time. A loop's event cues are read from its own words: the person on the other side, and
 * the names and rarer words in what it says. When a new line of yours carries a cue, the loop is brought back once
 * that day, with its first words and age. This is an implementation intention written for you: "when Ada comes up,
 * the file you promised her".
 *
 * Time cues are the expectation's day (`due`) and are shown in the view, not pushed.
 * Words that only name the habit board ("daily", "habit", "update", "count") are not cues.
 */
import { contentWords } from "@/lib/follow-through/read"
import { phraseHangs } from "./kinds"
import { DUTY_KINDS, type OpenLoop } from "./loops"

/** Words too common to call a loop back on their own. */
/**
 * Too common to call a loop back on their own. "daily" and "habit" are how a line asks to file a habit
 * ("update daily habit"); two of them used to bring back an older loop that only shared those words.
 */
const WEAK = new Set("call text email send get buy make go see fix write ask tell new old good bad back some time daily habit habits update count counted counts like long".split(" "))

/**
 * A sad or hurting line gets no cue under it: a to-do there reads as a nag. _2026-12-21._
 */
const SAD = /\b(?:sad|sadness|crying|cried|cry|depress\w*|lonely|alone|hopeless|miserable|heartbroken|grief|grieving|hurts?|hurting|awful|terrible|hate myself|worthless|anxious|panic\w*|overwhelmed|exhausted|can'?t (?:do this|cope|anymore)|feel(?:ing)? (?:so |really )?(?:bad|low|down|empty|numb|lost|like shit|like crap)|rough day|bad day|miss (?:him|her|them))\b|:\(|:'\(/i

export const sadLine = (text: string) => SAD.test(text)

export interface Cue {
  loop: OpenLoop
  /** The cue words the line carried. */
  hit: string[]
}

/** A loop's cue words: its person's names, then its own words that are not weak. */
export function cuesOf(loop: Pick<OpenLoop, "what" | "with">): string[] {
  const person = loop.with ? contentWords(loop.with) : []
  const own = contentWords(loop.what).filter((w) => !WEAK.has(w) && w.length > 2)
  return [...new Set([...person, ...own])]
}

/**
 * Open loops this line calls back. A person's name and one of the loop's own words, or two of its own words. Loops
 * this line said itself, closed or faded ones, and ones in `seen` (already brought back today) are skipped.
 * Duties first, most-said first; at most `max`.
 */
export function cuesFor(loops: readonly OpenLoop[], line: { text: string; address?: string }, seen: ReadonlySet<string> = new Set(), max = 1): Cue[] {
  if (sadLine(line.text)) return []
  const words = new Set(contentWords(line.text))
  const out: Cue[] = []
  for (const loop of loops) {
    if (loop.status !== "open" || loop.soon || seen.has(loop.key) || loop.kind === "expect" || phraseHangs(loop.what)) continue
    if (line.address && loop.mentions.some((m) => m.address === line.address)) continue
    const person = loop.with ? contentWords(loop.with).filter((w) => words.has(w)) : []
    const own = cuesOf({ what: loop.what }).filter((w) => words.has(w))
    // A name alone is not a cue (2026-12-21): "Ada said hi" brought back every loop with Ada. A name needs one of
    // the loop's own words beside it; without a name, two.
    if ((person.length && own.length >= 1) || own.length >= 2) out.push({ loop, hit: [...new Set([...person, ...own])] })
  }
  const rank = (c: Cue) => (DUTY_KINDS.has(c.loop.kind) ? 100 : 0) + c.loop.days * 10 + c.hit.length
  return out.sort((a, b) => rank(b) - rank(a)).slice(0, max)
}

const WORD: Record<OpenLoop["kind"], string> = {
  intend: "you said you would",
  promise: "you told",
  asked: "asked you to",
  wait: "you are waiting on",
  want: "you wanted",
  wonder: "you wondered",
  expect: "you expected",
}

/**
 * A loop's words as BIM says them back to you: "phone my dear friend etc etc" → "phone your dear friend". The loop
 * keeps your words; only the cue line turns them. _2026-12-19:_ a cue read "you said you would phone my …".
 */
export function cueWhat(what: string): string {
  const swap: Record<string, string> = { my: "your", me: "you", i: "you", mine: "yours", myself: "yourself", "i'm": "you're", im: "you're", "i've": "you've", "i'll": "you'll" }
  return what
    .replace(/(?:[\s,]+(?:etc\.?|and so on|lol|lmao))+[\s.!]*$/i, "")
    .replace(/\b(?:my|me|i|mine|myself|i'm|im|i've|i'll)\b/gi, (w) => swap[w.toLowerCase()] ?? w)
    .trim()
}

/** One short line for BIM to add: the loop, who, and how old. */
export function cueLine(cue: Cue, now: Date): string {
  const l = cue.loop
  const days = Math.max(0, Math.floor((now.getTime() - Date.parse(l.mentions[0]!.at)) / 86_400_000))
  const age = days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`
  const who = l.kind === "promise" ? `${WORD.promise} ${l.with ?? "someone"} you would` : l.kind === "asked" ? `${l.with ?? "Someone"} ${WORD.asked}` : WORD[l.kind]
  return `Open loop: ${who} ${cueWhat(l.what)} (${age}${l.days > 1 ? `, said on ${l.days} days` : ""}).`
}
