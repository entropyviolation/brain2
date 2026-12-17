/**
 * lib/reviewer-bimby/distill.ts — Make a day small before a model reads it (pure)
 *
 * Tokens are the cost, so code does the cheap work first:
 * - Long refs (`message:bim:…`, `text:<thread>:<id>`, `heard:<id>`) become short aliases (`B3`, `T12`, `H7`);
 *   `aliases` maps them back, and code restores the full ref before anything is kept.
 * - Filler lines ("ok", "lol", an emoji, a tapback) are dropped.
 * - Lines one speaker sent in a row, within `MERGE_MIN` minutes, become one line (the first line's ref).
 * - BIM's own replies are cut to `BIM_CHARS`; the person's words and other people's stay up to `LINE_CHARS`.
 * - A BIM conversation keeps only `BIM_CONTEXT` lines from before the day, and none after it.
 */
import type { ReviewConvo, ReviewLine } from "./types"

export const MERGE_MIN = 3
export const BIM_CHARS = 160
export const LINE_CHARS = 700
export const BIM_CONTEXT = 6

const FILLER = /^(?:ok(?:ay)?|k+|kk|lol+|lmao+|haha+|hah|hehe+|ya|yea|yeah|yep|yup|ye|no|nope|nah|ty|thx|thanks|np|sure|cool|nice|wow|omg|hm+|mm+|oh|ah|same|true|bet|word|gn|gm|hi|hey|yo)[\s.!?]*$/i
const TAPBACK = /^(?:Liked|Loved|Laughed at|Emphasized|Disliked|Questioned|Reacted .{1,4} to) [“"]/
/** True for a line with nothing a reviewer needs. */
export const isFiller = (text: string): boolean => {
  const t = text.trim()
  return !t || !/\p{L}{2}/u.test(t) || FILLER.test(t) || TAPBACK.test(t)
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const minutes = (hhmm: string) => {
  const m = /(\d{2}):(\d{2})$/.exec(hhmm)
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1
}

const LETTER: Record<ReviewConvo["kind"], string> = { bim: "B", text: "T", heard: "H" }

export interface Distilled {
  convos: ReviewConvo[]
  /** Short alias → full ref. */
  aliases: Record<string, string>
  /** Lines in, lines out: what distilling saved. */
  linesIn: number
  linesOut: number
}

/** Distill and alias the day's conversations. `date` trims BIM conversations to the day plus a little context. */
export function distillConvos(convos: readonly ReviewConvo[], date?: string): Distilled {
  const aliases: Record<string, string> = {}
  const n: Record<string, number> = { B: 0, T: 0, H: 0 }
  let linesIn = 0
  let linesOut = 0
  const out: ReviewConvo[] = []
  for (const c of convos) {
    linesIn += c.lines.length
    let lines = c.lines
    if (c.kind === "bim" && date) {
      // Lines from another day carry a date in `at`; keep the day's and the few just before them.
      const first = lines.findIndex((l) => !/^\d{4}-/.test(l.at))
      const last = lines.findLastIndex((l) => !/^\d{4}-/.test(l.at))
      lines = first < 0 ? [] : lines.slice(Math.max(0, first - BIM_CONTEXT), last + 1)
    }
    const kept: ReviewLine[] = []
    for (const l of lines) {
      if (isFiller(l.text)) continue
      const max = l.who === "BIM" ? BIM_CHARS : LINE_CHARS
      const prev = kept.at(-1)
      if (prev && prev.who === l.who && l.who !== "BIM" && Math.abs(minutes(l.at) - minutes(prev.at)) <= MERGE_MIN && prev.text.length < LINE_CHARS) {
        prev.text = clip(`${prev.text} / ${l.text}`, LINE_CHARS)
        continue
      }
      const letter = LETTER[c.kind]
      n[letter]! += 1
      const alias = `${letter}${n[letter]}`
      aliases[alias] = l.ref
      kept.push({ ref: alias, at: l.at, who: l.who, text: clip(l.text, max) })
    }
    // A conversation that was only filler, or only BIM talking, says nothing about the person.
    if (!kept.some((l) => l.who !== "BIM")) continue
    linesOut += kept.length
    out.push({ ...c, lines: kept })
  }
  return { convos: out, aliases, linesIn, linesOut }
}
