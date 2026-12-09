/**
 * lib/filing-bimby/today.ts — A day's plan said in prose: who asked for what, what starts now and for how long,
 * what comes next, and the named works it is about (pure)
 *
 * - **Asked by someone.** "the plan for today is Carl wants me to paint" is a to-do for today ("Paint"), linked to
 *   that person, noted as their ask. "<person> wants me to …", "<person> asked me to …" anywhere is the same.
 * - **Now, for a while.** "gonna clean for 45ish min or however long, listening to music" starts Activity
 *   "cleaning" now, planned to end about 45 minutes later. "or however long" leaves the end open; "listening to
 *   music" is what goes with it.
 * - **Then.** "… then set up the painting" is the next thing: a to-do for today and a block on today's plan from
 *   when the first thing ends, an hour long.
 * - **Named works.** "the pine static painting for the b-sides cover" names a work ("Pine Static", a painting on
 *   the Art log) and what it is for ("B-sides", linked). One you have already gets a note, never a second item.
 *
 * Why (2026-12-09): a line in this shape filed "take off my jacket" as a to-do, never started the cleaning, never
 * planned the painting, and kept the rest as one Inbox log.
 */

import { file, itemAsKnown, namesUp, type Scan } from "./scan"
import { capFirst, clock12, clockSay, dayKey, hhmm, quarterUp, titleCase } from "./words"

/** "clean" → "cleaning", "set up" → "setting up", "make" → "making", "shop" → "shopping". */
export function gerund(phrase: string): string {
  const [v, ...rest] = phrase.trim().split(/\s+/)
  if (!v) return phrase
  const w = v.toLowerCase()
  const ing = /ie$/.test(w)
    ? `${w.slice(0, -2)}ying`
    : /[^aeiou]e$/.test(w) && w !== "be"
      ? `${w.slice(0, -1)}ing`
      : /^[^aeiou]*[aeiou][bdgmnprt]$/.test(w) && w.length <= 4
        ? `${w}${w.at(-1)}ing`
        : /ing$/.test(w)
          ? w
          : `${w}ing`
  return [ing, ...rest].join(" ")
}

const DURATION = /\bfor\s+(?:about\s+|around\s+|like\s+|~\s*)?(\d+(?:\.\d+)?|an?|half\s+an?)\s*(?:ish|-ish)?\s*(min|mins|minutes|m|hours?|hrs?|h)\b(?:\s*(?:ish|-ish))?/i
const OPEN_END = /\bor\s+(?:however|how\s*ever)\s+long\b|\bor\s+(?:so|longer|more)\b|\bor\s+until\b/i
const WITH = /\b(?:listening\s+to|with|while\s+(?:listening\s+to|watching|on))\s+(music|a\s+podcast|podcasts?|an?\s+audiobook|audiobooks?|the\s+radio|tv|a\s+show|[a-z]+\s+music)\b/i
/** Verbs that start a thing now: "gonna clean", "about to do laundry". */
const NOW_VERB = /\b(?:gonna|going\s+to|about\s+to|bout\s+to|finna|i'?ll|i\s+will)\s+(?:go\s+)?([a-z]+(?:\s+(?:up|out|off))?)\b/i
/** Words after "gonna" that are not an activity. */
const NOT_ACT = /^(?:be|have|need|want|try|get\s+up|go|say|ask|tell|see|let|make\s+sure|do\s+that|do\s+it|fix)$/i

const WORK = "painting|drawing|sketch|song|track|piece|print|sculpture|collage|video|zine|poem|mural|portrait|canvas|illustration|comic"
const FOR_WHAT = "cover|album|ep|single|show|zine|book|exhibition|gallery|series|mixtape|record"

function minutesOf(n: string, unit: string): number {
  const k = /^h/i.test(unit) ? 60 : 1
  if (/^half/i.test(n)) return 30
  if (/^an?$/i.test(n)) return k
  return Math.round(Number(n) * k)
}

/** "<person> wants me to paint" → { who, what }. */
function askedBy(scan: Scan, c: string): { who: string; what: string } | null {
  for (const p of scan.people) {
    const first = p.split(/\s+/)[0]!
    const m = new RegExp(`\\b${first}(?:\\s+[A-Z][\\w'-]*)?\\s+(?:wants|wanted|asked|needs|told)\\s+me\\s+to\\s+(.+)$`, "i").exec(c)
    if (m) return { who: p, what: m[1]!.replace(/\s+(?:today|tonight|now|rn)\b.*$/i, "").replace(/[.,;!]+$/, "").trim() }
  }
  return null
}

/** "the pine static painting for the b-sides cover": the work, its kind, and what it is for. */
export interface Work {
  title: string
  kind: string
  /** What it is for ("B-sides") and as what ("cover"). */
  forWhat: string | null
  forKind: string | null
}

export function namedWork(text: string): Work | null {
  const m = new RegExp(`\\bthe\\s+((?:[a-z0-9'-]+\\s+){1,4}?)(${WORK})\\b(?:\\s+for\\s+(?:the\\s+|my\\s+|our\\s+)?((?:[a-z0-9'-]+\\s+){1,4}?)(${FOR_WHAT})\\b)?`, "i").exec(text)
  if (!m) return null
  const name = m[1]!.trim()
  // "the new painting", "the big painting": no name, only a kind.
  if (/^(?:new|old|big|small|little|next|last|first|other|same|whole|current|one|main)$/i.test(name)) return null
  return { title: titleCase(name), kind: m[2]!.toLowerCase(), forWhat: m[3] ? titleCase(m[3].trim()) : null, forKind: m[4]?.toLowerCase() ?? null }
}

export function readToday(scan: Scan): void {
  const now = scan.ctx.now
  const today = dayKey(now)
  let ends: Date | null = null
  let nextStep: { title: string; clause: number } | null = null
  scan.clauses.forEach((c, i) => {
    if (scan.taken.has(i)) return
    const body = c.replace(/^(?:but|and|so|ok(?:ay)?)\s+/i, "").replace(/^(?:the\s+|my\s+)?plan\s+(?:for\s+(?:today|tonight|the\s+day)\s+)?(?:is|=|:)\s*/i, "")
    const planSaid = body !== c.replace(/^(?:but|and|so|ok(?:ay)?)\s+/i, "")
    // Asked by someone.
    const ask = askedBy(scan, body)
    if (ask && ask.what.split(/\s+/).length <= 10) {
      const title = capFirst(namesUp(scan, ask.what))
      file(scan, { lane: "lists", title: `To-do: ${title}, today, ${ask.who.split(/\s+/)[0]}'s ask`, file: { as: "todo", title, due: today, links: [ask.who], note: `${ask.who.split(/\s+/)[0]} asked.` }, why: `"${ask.who.split(/\s+/)[0]} wants me to ${ask.what}"${planSaid ? ', said as the plan for today' : ""}.`, source: c }, i)
      scan.facts.asked = { who: ask.who.split(/\s+/)[0]!, what: title }
      return
    }
    // Now, for a while, then the next thing.
    const [first, ...thens] = body.split(/\s+(?:and\s+)?then\s+/i)
    const dur = DURATION.exec(first!)
    const verb = NOW_VERB.exec(first!)
    if (!dur || !verb || NOT_ACT.test(verb[1]!) || /\b(?:later|tomorrow|tonight)\b/i.test(first!.slice(0, verb.index))) return
    const between = first!.slice(verb.index + verb[0].length, dur.index).trim()
    const activity = gerund(`${verb[1]} ${between.split(/\s+/).slice(0, 3).join(" ")}`.trim()).toLowerCase()
    const mins = minutesOf(dur[1]!, dur[2]!)
    const open = OPEN_END.test(first!)
    const withWhat = WITH.exec(first!)?.[1]?.toLowerCase()
    ends = new Date(now.getTime() + mins * 60_000)
    scan.facts.span = { activity, mins, open, ...(withWhat ? { with: withWhat } : {}) }
    file(scan, { lane: "tracking", title: `Activity: ${activity} from ${clockSay(now)}, about ${mins} min${open ? " or longer" : ""}${withWhat ? `, with ${withWhat}` : ""}`, line: `switch: to ${activity} ${clock12(now)}`, why: `"${verb[0].trim()} … ${dur[0].trim()}" starts it now${open ? '; "or however long" leaves the end open' : ""}.`, source: first! }, i)
    if (thens.length) nextStep = { title: thens.join(", then ").replace(/[.,;!]+$/, "").trim(), clause: i }
  })
  if (nextStep) fileNext(scan, nextStep, ends ?? now)
  for (const [i, c] of scan.clauses.entries()) {
    const w = namedWork(c)
    if (w) fileWork(scan, w, c, i)
  }
}

/** The next thing after the first: a to-do for today and a block on the plan, from when the first ends. */
function fileNext(scan: Scan, step: { title: string; clause: number }, after: Date): void {
  const now = scan.ctx.now
  const w = namedWork(step.title)
  // "set up painting the pine static painting for the b-sides cover" → "Set up the Pine Static painting for the B-sides cover".
  let title = step.title
  if (w) title = title.replace(/\b(?:(?:painting|drawing|working\s+on|making)\s+)?the\s+.*$/i, `the ${w.title} ${w.kind}${w.forWhat ? ` for the ${w.forWhat} ${w.forKind}` : ""}`).replace(/\s+/g, " ")
  title = capFirst(namesUp(scan, title.trim()))
  const from = quarterUp(after)
  const to = new Date(from.getTime() + 60 * 60_000)
  // Someone asked for this kind of thing on the same line ("Carl wants me to paint" … "set up the painting"): it goes under that ask.
  const ask = scan.facts.asked
  const askVerb = ask?.what.split(/\s+/)[0]?.toLowerCase()
  const under = ask && askVerb && askVerb.length >= 3 && new RegExp(`\\b${askVerb}`, "i").test(title) ? ask.what : undefined
  file(scan, { lane: "lists", title: `To-do: ${title}, today${under ? `, under "${under}"` : ""}`, file: { as: "todo", title, due: dayKey(now), ...(under ? { under } : {}), ...(w ? { links: [w.title] } : {}) }, why: '"then …" is the next thing said for today.', source: scan.clauses[step.clause]! }, step.clause)
  file(scan, { lane: "plan", title: `${title}, about ${clockSay(from)}–${clockSay(to)}`, file: { as: "plan", title, due: dayKey(now), from: hhmm(from), to: hhmm(to), under: title, note: `After ${scan.facts.span?.activity ?? "the thing before"}.` }, why: `It comes after ${scan.facts.span ? `${scan.facts.span.activity}, about ${scan.facts.span.mins} min from now` : "the thing before"}.`, source: scan.clauses[step.clause]! })
  scan.facts.planned = { what: title, from, to }
}

/** A named work: an Art log item (or a note on the one you have), linked to what it is for. */
function fileWork(scan: Scan, w: Work, c: string, i: number): void {
  const known = itemAsKnown(scan, w.title.toLowerCase())
  const forKnown = w.forWhat ? (itemAsKnown(scan, w.forWhat.toLowerCase()) ?? w.forWhat) : null
  const note = `${capFirst(w.kind)}${forKnown ? ` for the ${forKnown} ${w.forKind}` : ""}. Said ${dayKey(scan.ctx.now)}: ${c.replace(/\s+/g, " ").slice(0, 120)}`
  if (known) file(scan, { lane: "items", title: `${known}: a note${forKnown ? `, for the ${forKnown}` : ""}`, file: { as: "note", title: known, note }, why: `"${w.title.toLowerCase()}" is an item you have.`, source: c })
  else file(scan, { lane: "items", title: `Art log: ${w.title} (${w.kind})${forKnown ? `, for the ${forKnown}` : ""}`, file: { as: "item", title: w.title, list: "Art log", note, ...(forKnown ? { links: [forKnown] } : {}) }, why: `"the ${w.title.toLowerCase()} ${w.kind}" names a work${forKnown ? `, and "for … ${forKnown.toLowerCase()}" what it is for` : ""}.`, source: c })
  scan.taken.add(i)
}
