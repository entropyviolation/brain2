/**
 * lib/report-bimby/beats.ts — A told stretch of the day, read in the order it was said
 *
 * "showered and then fell asleep and then woke up around 1 or something went and got fish around 2
 * with Carl ate it and it was soooo good esp the crawfish then some chilling and scrolling". The
 * parser in `parse.ts` already finds the wake. This reads the rest as beats: things done before the
 * sleep (a shower), and after the wake an outing (with whom, around when), a meal (what was eaten,
 * how good it was), and a stretch of rest that runs until the message. Pure and strict: a beat it
 * does not know is left out, never guessed. Each beat keeps the words it came from.
 */

import { clockFrom, type Clock } from "./parse"

export type BeatKind = "care" | "outing" | "meal" | "rest"

export interface Beat {
  kind: BeatKind
  /** Label for an Activity block: "Shower", "Got fish", "Eating", "Chilling and scrolling". */
  label: string
  /** Where in the message it was said, for order. */
  index: number
  /** Before the sleep the message tells of, or after the wake. */
  phase: "before-sleep" | "after-wake" | "unplaced"
  /** "around 2": a clock said with it. */
  clock?: Clock & { approx: boolean }
  /** Minutes it usually takes, when nothing else bounds it. */
  usualMin: number
  /** People said with it ("with Carl"). */
  with: string[]
  /** Foods named for a meal: the outing's food and anything singled out ("esp the crawfish"). */
  foods: string[]
  /** "soooo good" → 4, on the follow-through 0–4 after scale. */
  satisfaction?: 0 | 1 | 2 | 3 | 4
  /** The food singled out as best, when one was. */
  best?: string
  phrase: string
}

const NOT_PEOPLE = new Set("me my him her them it us you the a an some friends people everyone someone family".split(" "))
const FOOD_WORDS = "fish|crawfish|crab|shrimp|sushi|pizza|tacos?|burgers?|ramen|pho|noodles|chicken|wings|fries|bagels?|donuts?|boba|ice cream|sandwich(?:es)?|salad|burritos?|dumplings|curry|bbq|barbecue|steak|oysters|lobster|food|lunch|dinner|breakfast|brunch|takeout|groceries"
const FOOD_RE = new RegExp(`^(?:some\\s+|the\\s+)?(${FOOD_WORDS})\\b`, "i")
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** "soooo good" → 4, "pretty good" → 3, "ok" → 2, "bad" → 1, "awful" → 0. */
export function satisfactionOf(s: string): Beat["satisfaction"] {
  const l = s.toLowerCase()
  if (/\b(so+o*\s+good|amazing|incredible|delicious|the best|so+ yummy|fire|bomb|perfect|loved it)\b/.test(l)) return 4
  if (/\b(really good|pretty good|good|tasty|yummy|nice|great)\b/.test(l)) return 3
  if (/\b(ok|okay|fine|alright|meh)\b/.test(l)) return 2
  if (/\b(not good|bad|gross|mid)\b/.test(l)) return 1
  if (/\b(awful|terrible|disgusting)\b/.test(l)) return 0
  return undefined
}

function peopleIn(s: string): string[] {
  const m = /\bwith\s+([a-z]+)(?:\s+and\s+([a-z]+))?/i.exec(s)
  if (!m) return []
  return [m[1], m[2]].filter((w): w is string => !!w && !NOT_PEOPLE.has(w.toLowerCase())).map((w) => cap(w.toLowerCase()))
}

function clockIn(s: string): (Clock & { approx: boolean }) | undefined {
  const m = /\b(around|about|at|like)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(\s*ish|\s+or (?:so|something))?/i.exec(s)
  if (!m) return undefined
  const c = clockFrom(m[2]!, m[3], m[4], m[0])
  return c ? { ...c, approx: !/^at$/i.test(m[1]!) || !!m[5] } : undefined
}

/**
 * The beats of a told stretch, in the order said. Empty when the message tells no sequence: a plain
 * report keeps going through `parse.ts` alone.
 */
export function readBeats(text: string): Beat[] {
  const t = text.replace(/\s+/g, " ")
  const lower = t.toLowerCase()
  const sleepAt = lower.search(/\b(fell asleep|went to (?:sleep|bed)|passed out|napped|took a nap|dozed off)\b/)
  const wakeAt = lower.search(/\b(woke|wake|waking|got up)\b/)
  const phaseOf = (i: number): Beat["phase"] => (sleepAt >= 0 && i < sleepAt ? "before-sleep" : wakeAt >= 0 && i > wakeAt ? "after-wake" : "unplaced")
  // The words up to the next beat-ish verb: where a clock, a person, or a food for this beat would be said.
  const tail = (from: number) => {
    const rest = t.slice(from)
    const stop = rest.slice(1).search(/\b(?:then|ate|went|got home|came home|showered|fell asleep|woke)\b/i)
    return stop < 0 ? rest : rest.slice(0, stop + 1)
  }
  const beats: Beat[] = []

  for (const m of lower.matchAll(/\b(showered|took a shower|had a shower|took a bath|had a bath|bathed|brushed my teeth|skincare)\b/g)) {
    const label = /bath/.test(m[1]!) ? "Bath" : /teeth|skincare/.test(m[1]!) ? "Getting ready" : "Shower"
    beats.push({ kind: "care", label, index: m.index!, phase: phaseOf(m.index!), usualMin: label === "Getting ready" ? 10 : 20, with: [], foods: [], phrase: m[0] })
  }

  // "went and got fish around 2 with Carl", "went to get tacos", "picked up sushi", "grabbed lunch with Ada".
  for (const m of lower.matchAll(/\b(?:went (?:and |to |out (?:to |for |and )?)?(?:got|get|grab(?:bed)?|pick(?:ed)? up|for)|grabbed|picked up|got)\s+(some\s+|the\s+)?([a-z][a-z ]{1,24}?)(?=\s+(?:around|about|at|like|with|and|then|from|ate|so)\b|[,.;!]|$)/g)) {
    const food = FOOD_RE.exec(m[1] ? `${m[1]}${m[2]}` : m[2]!)
    if (!food) continue
    const said = tail(m.index!)
    const clock = clockIn(said)
    beats.push({ kind: "outing", label: `Got ${food[1]!.toLowerCase()}`, index: m.index!, phase: phaseOf(m.index!), ...(clock ? { clock } : {}), usualMin: 30, with: peopleIn(said), foods: [food[1]!.toLowerCase()], phrase: said.trim() })
  }

  // "ate it", "ate there", "ate some pizza". The meal takes what the outing brought.
  for (const m of lower.matchAll(/\b(?:ate|eating|had)\s+(it|them|that|there|some\s+[a-z]+|[a-z]+)\b/g)) {
    const obj = m[1]!
    const named = FOOD_RE.exec(obj)
    if (!/^(it|them|that|there)$/.test(obj) && !named) continue
    const said = tail(m.index!)
    // How it was and what stood out: "it was soooo good esp the crawfish".
    const after = t.slice(m.index!, m.index! + 160)
    const stop = after.search(/\bthen\b/i)
    const judged = stop > 0 ? after.slice(0, stop) : after
    const best = /\b(?:esp(?:ecially)?\.?|mostly|particularly|loved)\s+(?:the\s+)?([a-z]+(?:\s+[a-z]+)?)/i.exec(judged)?.[1]?.toLowerCase().replace(/\s+(?:and|but|so|was|were)$/, "")
    const outing = [...beats].reverse().find((b) => b.kind === "outing" && b.index < m.index!)
    const foods = [...new Set([...(named ? [named[1]!.toLowerCase()] : outing?.foods ?? []), ...(best ? [best] : [])])]
    const clock = clockIn(said)
    beats.push({
      kind: "meal",
      label: "Eating",
      index: m.index!,
      phase: phaseOf(m.index!),
      ...(clock ? { clock } : {}),
      usualMin: 30,
      with: peopleIn(said).length ? peopleIn(said) : outing?.with ?? [],
      foods,
      ...(satisfactionOf(judged) !== undefined ? { satisfaction: satisfactionOf(judged) } : {}),
      ...(best ? { best } : {}),
      phrase: judged.trim(),
    })
  }

  // "then some chilling and scrolling", "chilled and watched youtube".
  const REST = "chilling|chilled|chill|relaxing|relaxed|lounging|resting|scrolling|scrolled|watching youtube|watched youtube|watching tv|watched tv|watching [a-z]+|gaming|napping"
  const rest = new RegExp(`\\b(?:some\\s+|just\\s+|a bit of\\s+)?(${REST})(?:\\s+(?:and|&)\\s+(${REST}))?\\b`, "g")
  for (const m of lower.matchAll(rest)) {
    if (beats.some((b) => b.kind === "rest" && Math.abs(b.index - m.index!) < 20)) continue
    const words = [m[1], m[2]].filter(Boolean).map((w) => w!.replace(/^chill(ed)?$/, "chilling").replace(/^relaxed$/, "relaxing").replace(/^scrolled$/, "scrolling").replace(/^watched /, "watching ").replace(/youtube/, "YouTube"))
    const said = tail(m.index!)
    beats.push({ kind: "rest", label: cap(words.join(" and ")), index: m.index!, phase: phaseOf(m.index!), usualMin: 60, with: peopleIn(said), foods: [], phrase: m[0].trim() })
  }

  return beats.sort((a, b) => a.index - b.index)
}

/** A told stretch is worth the beats only when it has a sleep or wake to hang them on, or two beats or more. */
export const isToldStretch = (beats: Beat[], hasNight: boolean): boolean => beats.length >= (hasNight ? 1 : 2)
