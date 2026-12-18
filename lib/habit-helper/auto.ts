/**
 * lib/habit-helper/auto.ts — Does a plain BIM chat line read as a daily-habit log?
 *
 * BIM chat asks this before it files a line, so "did skincare, stretched, drank water" reaches the Habits
 * BIMBY without the person naming it. Code only, the BIMBY's own tags and lexicon, no model. It is strict
 * on purpose: a line taken here is not filed anywhere else, so a doubtful line is left for the other lanes.
 *
 * A clause **names** a habit when the habit's words cover at least half of the clause's content words
 * ("drank water" names Drink water; "bought water at the store" does not). The line is a habit log when
 * two or more clauses name habits and they are at least half of the clauses, or when its one clause names
 * a habit, covers every content word, carries an amount and is not negated ("read 10 pages"). A yes/no habit
 * needs no amount when the line says it was just done ("also just stretched"); a bare "stretched" is still left.
 * A line that says to update the daily habit ("unfollowed 54 people (update daily habit)") is a deed even
 * when the rest of the sentence is not (`habitUpdateDeed`): the short span that names the habit, with the
 * number beside it, not an earlier count in the same sentence.
 */

import { scoreClause, tiedAtTop } from "./lexicon"
import { headOf } from "./match"
import { readSubjects } from "./subject"
import { tagText } from "./tags"
import type { BimbyContext, HabitBrief } from "./types"
import { contentStems } from "./words"

/** "just stretched", "also brushed teeth", "and i just meditated": a one-habit line that says it is done now. */
const JUST_DID = /^(?:(?:also|and|plus|oh|ok(?:ay)?)[,\s]+)*(?:i\s+)?(?:also\s+)?just\b|^(?:also|and\s+also|plus)\b/i
const CLOCK = /\b\d{1,2}:\d{2}\b|\b\d{1,2}\s*(am|pm)\b/i

export interface HabitLogRead {
  /** Clauses that say something. */
  clauses: number
  /** Clauses whose words name a daily habit. */
  named: number
  /** The habits named, best match per clause. */
  habits: string[]
}

/**
 * The read behind `readsAsHabitLog`, or null when the line is not a habit log. `multiOnly` refuses a
 * one-clause line (BIM's own `did <habit>` command keeps those).
 */
export function readHabitLog(text: string, ctx: BimbyContext, opts: { multiOnly?: boolean } = {}): HabitLogRead | null {
  // A book title or page cue ("(hard days write)", "notes: …") is blanked first: it names no habit.
  const t = readSubjects(text.trim(), ctx).text
  // One line, no question, no command or label (a colon), no clock: those belong to other lanes.
  if (!t.trim() || t.length > 400 || /[\n:?]/.test(t) || CLOCK.test(t) || !ctx.habits.length) return null
  const tagged = tagText(t, ctx.now)
  const kindOf = new Map(tagged.tags.map((x) => [x.id, x.kind]))
  let clauses = 0
  let soloOk = false
  const habits: string[] = []
  for (const c of tagged.clauses) {
    // Goal words ("at least required") are an amount, not words a habit must cover.
    const head = tagged.tags.filter((x) => x.goal && c.tags.includes(x.id)).reduce((h, x) => h.replace(x.raw, " "), headOf(c, tagged.tags))
    const stems = new Set(contentStems(head))
    if (!stems.size) continue
    clauses++
    const best = scoreClause(head, ctx.habits)[0]
    if (!best || best.score < 1 || best.hits.length * 2 < stems.size) continue
    habits.push(best.id)
    // An amount says it was done ("read 10 pages"); so does "just" or "also" before a yes/no habit ("also just stretched").
    const said = c.tags.some((id) => kindOf.get(id) === "amount") || (JUST_DID.test(t) && ctx.habits.find((h) => h.id === best.id)?.kind === "yesno")
    soloOk = !c.negated && best.hits.length >= stems.size && said
  }
  const named = habits.length
  const many = named >= 2 && named * 2 >= clauses
  const solo = !opts.multiOnly && clauses === 1 && named === 1 && soloOk
  return many || solo ? { clauses, named, habits } : null
}

export const readsAsHabitLog = (text: string, ctx: BimbyContext, opts: { multiOnly?: boolean } = {}): boolean => !!readHabitLog(text, ctx, opts)

/**
 * "(update daily habit)", or the same order at the end of the line ("please log this as my daily habit").
 * The instruction is not part of the deed.
 */
const ASK_PAREN = /\([^)]{0,80}\b(?:update|log|mark|check(?:\s+off)?|count)\b[^)]{0,40}\bhabits?\b[^)]*\)/i
const ASK_TAIL = /(?:^|\s)(?:please\s+|pls\s+)?(?:update|log|mark|check(?:\s+off)?|count)(?:\s+(?:this|it|that))?(?:\s+(?:as|for|on|toward|towards))?(?:\s+(?:my|the|a))?\s+(?:daily\s+)?habits?\b[.!]?\s*$/i

export function asksHabitUpdate(text: string): boolean {
  return ASK_PAREN.test(text) || ASK_TAIL.test(text)
}

function stripAsk(text: string): string {
  return text.replace(ASK_PAREN, " ").replace(ASK_TAIL, " ").replace(/\s+/g, " ").trim()
}

/**
 * The short deed to hand the Habits BIMBY when the line asks to update the daily habit.
 * "…2577 so unfollowed 54 people just now (update daily habit)" → "unfollowed 54 people".
 * A number earlier in the sentence is a different count (the follower total), so the whole line
 * is not sent: the first amount tag on it would be that number. Null when the line does not ask,
 * or no short span names one habit. A day word anywhere on the line ("(mark habit for wednesday)") rides
 * along with the deed, so the instruction's day is not lost when the instruction is cut off.
 */
export function habitUpdateDeed(text: string, habits: HabitBrief[], now: Date = new Date()): string | null {
  if (!asksHabitUpdate(text) || !habits.length) return null
  const tokens = stripAsk(text).split(/\s+/).filter(Boolean)
  let best: { phrase: string; score: number; hasNum: boolean } | null = null
  for (let i = 0; i < tokens.length; i++) {
    for (let len = 2; len <= 8 && i + len <= tokens.length; len++) {
      const phrase = tokens.slice(i, i + len).join(" ")
      const scored = scoreClause(phrase, habits)
      const top = scored[0]
      if (!top || top.score < 1 || tiedAtTop(scored).length) continue
      const stems = contentStems(phrase)
      if (!stems.length || top.hits.length * 2 < stems.length) continue
      const hasNum = /\d/.test(phrase)
      const better =
        !best ||
        top.score > best.score ||
        (top.score === best.score && hasNum && !best.hasNum) ||
        (top.score === best.score && hasNum === best.hasNum && phrase.length < best.phrase.length)
      if (better) best = { phrase, score: top.score, hasNum }
    }
  }
  const deed = best?.phrase.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
  if (!deed) return null
  const day = tagText(text, now).tags.find((t) => t.kind === "day")
  return day && !deed.toLowerCase().includes(day.raw.toLowerCase()) ? `${deed} ${day.raw}` : deed
}
