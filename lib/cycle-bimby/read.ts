/**
 * lib/cycle-bimby/read.ts — plain cycle lines read into day marks (pure)
 *
 * "started my period yesterday", "also bleeding today", "spotting a bit this morning": a mark on the Cycle
 * calendar for the day said. Before 2026-12-13 marks came only from `cycle:` or inside a longer report, and a
 * follow-up ("also bleeding today") was asked "should I log that?". A bare "bleeding" with no cycle word is asked,
 * not guessed: it may be a cut. A body part ("my finger is bleeding") is never a mark. Suggests; never writes.
 */

import type { CycleFlag } from "@/lib/cycle-marks"

export interface CycleMark {
  flag: CycleFlag
  /** 0 today, -1 yesterday, -2 the day before. */
  dayOffset: number
  /** The words it came from. */
  phrase: string
  /** "started my period": the first day of a period. */
  start?: boolean
}

export type CycleRead =
  | { kind: "marks"; marks: CycleMark[]; follow: boolean }
  | { kind: "ask"; dayOffset: number }

/** "also", "and", "still", "plus": a line that adds to the one before. */
const FOLLOW = /^(?:als+o+|and|still|plus|oh\s+and|ps)\b/i
const PERIOD = /\b(?:period|menstruat\w*|(?:on\s+)?(?:my|the)\s+(?:monthly|cycle)|aunt\s+flo|time\s+of\s+(?:the\s+)?month)\b/i
const START = /\b(?:start(?:ed|ing)?|got|began|begin|came|arrived|is\s+here|showed\s+up)\b[^.,;]{0,20}\bperiod\b|\bperiod\b[^.,;]{0,12}\b(?:start(?:ed)?|came|arrived|is\s+here|showed\s+up)\b/i
const ON_PERIOD = /\b(?:on|still\s+on|having|have)\s+(?:my|a|the)\s+period\b/i
const BLEEDING = /\bbleed(?:ing)?\b|\bbled\b/i
const SPOTTING = /\bspott?(?:ing|ed)\b/i
const OVULATING = /\bovulat(?:ing|ed|ion)\b/i
/** A body part or a wound: bleeding from it is not a period. */
const INJURY = /\b(?:finger|thumb|toe|nose|lip|lips|gum|gums|mouth|knee|hand|arm|leg|foot|feet|head|face|ear|cut|cuts|scrape|scratch|wound|paper\s*cut|shaving|tooth|teeth|cuticle|hangnail|scab|blister)\b/i
/** Not a told mark: a question, a wish, a fear, a "no". */
const NOT_TOLD = /\?\s*$|\b(?:no|not|isn'?t|hasn'?t|didn'?t|haven'?t|stopped|late|missed|waiting\s+for|when\s+will|should\s+(?:start|come)|gonna|going\s+to|about\s+to)\b/i
/** Words that may sit beside the mark and add nothing else. */
const FILLER = /\b(?:i|i'?m|im|am|my|me|a|an|the|bit|little|lil|kinda|kind\s+of|sort\s+of|some|very|super|really|so|heavy|heavily|light|lightly|today|tdy|yesterday|yday|last\s+night|this\s+morning|tonight|now|rn|right|day|before|again|just|also|and|still|plus|oh|ps|ugh|lol|is|was|has|have|had|been|it|of|on|got|get|started|starting|start|began|came|arrived|here|showed|up|period|bleeding|bleed|bled|spotting|spotted|ovulating|ovulation|ovulated|cramps?|cramping|too|as\s+well|ok|okay)\b/gi

function dayOffsetOf(text: string): number {
  if (/\bday\s+before\s+yesterday\b/i.test(text)) return -2
  if (/\b(?:yesterday|yday|last\s+night)\b/i.test(text)) return -1
  return 0
}

/** The line read as cycle marks, an ask, or null when it is not a cycle line. */
export function readCycle(raw: string): CycleRead | null {
  const text = raw.replace(/\s+/g, " ").trim()
  if (!text || text.length > 120 || /\n/.test(raw.trim())) return null
  if (INJURY.test(text)) return null
  const said = PERIOD.test(text)
  const bleeding = BLEEDING.test(text)
  const spotting = SPOTTING.test(text)
  const ovulating = OVULATING.test(text)
  if (!said && !bleeding && !spotting && !ovulating) return null
  if (NOT_TOLD.test(text)) return null
  // Only a line that is the cycle and nothing else: "started my period, took 2 advil, 3 left" is the Report BIMBY's.
  const rest = text.replace(/[^\p{L}'\s]/gu, " ").replace(FILLER, " ").replace(/\s+/g, " ").trim()
  if (rest.split(" ").filter(Boolean).length > 1) return null
  const dayOffset = dayOffsetOf(text)
  const follow = FOLLOW.test(text)
  const marks: CycleMark[] = []
  if (START.test(text)) marks.push({ flag: "bleeding", dayOffset, phrase: text, start: true })
  else if (bleeding || ON_PERIOD.test(text) || (said && !spotting && !ovulating)) {
    // A bare "bleeding today" with no cycle word and nothing before it to join: ask.
    if (!said && !follow && !spotting) return { kind: "ask", dayOffset }
    if (bleeding || said) marks.push({ flag: "bleeding", dayOffset, phrase: text })
  }
  if (spotting) marks.push({ flag: "spotting", dayOffset, phrase: text })
  if (ovulating) marks.push({ flag: "ovulation", dayOffset, phrase: text })
  return marks.length ? { kind: "marks", marks, follow } : null
}

/** `YYYY-MM-DD` for a day offset from `now`. */
export function dayFrom(now: Date, offset: number): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
