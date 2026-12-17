/**
 * lib/filing-bimby/read.ts — The Filing BIMBY: one line, every lane, one card (pure)
 *
 * Each message fans out into every lane it touches: Tracking (`tracking.ts`), Lists (`lists.ts`), Items
 * (`items.ts`), and a reply that answers what was asked (`questions.ts`, `reply.ts`). Readers see today's
 * earlier lines (`thread.ts`), so a later line links back to an earlier one, and the calendar (`calendar.ts`),
 * so the reply checks the date. Words nobody claimed are kept as one log line, so nothing is dropped.
 *
 * `claims` says whether the line is this BIMBY's: a line with at least one filing beyond mood and company,
 * or a question it answered. A typed command, a link or a paste is left to the lanes that own it.
 */

import { readBeforeAsk, readFiling as readBeforeFiling } from "@/lib/before-bimby/parse"
import { readCatchup } from "./catchup"
import { readDone } from "./done"
import { readItems } from "./items"
import { readLists } from "./lists"
import { readQuestions } from "./questions"
import { replyFor, type TalkDial } from "./reply"
import { file, scanLine, type Scan } from "./scan"
import { readSteps } from "./steps"
import { readToday } from "./today"
import { readTracking } from "./tracking"
import type { FilingContext, FilingRead } from "./types"
import { clock12 } from "./words"

/** Lines a typed command or another lane owns outright. */
const OWNED = /^(?:log|note|n|todo\s+today|to\s+do\s+today|tdt|inbox|add|qa|idea|track|tracking|doing|intake(?:\s+\w+)?|switch|st|so|transit|sleep|slept|groc|grocery|shopping|needed|get|list|bulk|brain2|day|daynote|jot|memo|undo|recap|read|pin|status|info|today|now|done)\s*[:-]/i
const OWED = /^(?:who\b.*\b(?:texted|text|replied|reply|respond)\b.*\bback\b|who\b.*\bwaiting\s+on\b)/i
const FILLER = /^(?:lol|lmao|haha|ok|okay|i\s+forgot|lol\s+i\s+forgot|idk|hmm+|ya|yeah)[\s.!]*$/i

export function readFiling(text: string, ctx: FilingContext, dial: TalkDial = "balanced"): FilingRead {
  const scan = scanLine(text, ctx)
  readQuestions(scan)
  // Before Tracking: a step said for later ("then I'm going to do more runs") is not an activity started now.
  readSteps(scan)
  // A day's plan in prose: someone's ask, a thing started now for a while, what comes next, named works.
  readToday(scan)
  // A later check-in: pulled onto something, a slipped plan moved, still-to-dos not made twice, "what else?" answered.
  readCatchup(scan)
  readTracking(scan)
  readDone(scan)
  readLists(scan)
  readItems(scan)
  keepRest(scan)
  const reply = replyFor(scan, dial)
  const f = scan.facts
  const lanes = new Set(scan.filings.filter((x) => !/^(?:Mood|Company|Kept as a log):/.test(x.title)).map((x) => x.lane))
  const todos = scan.filings.filter((x) => x.file?.as === "todo").length
  const rich = lanes.size >= 2 || todos >= 2 || !!(f.backs?.length || f.late || f.trip || f.plannedTrip || f.event || f.must || f.fixFirst || f.start || f.need || f.wake || f.did || f.done?.length || f.bug || f.ideas?.length || f.company || f.here?.length || f.working || f.planned || f.status || f.steps || f.ask || f.yesterday || f.asked || f.span || f.dose || f.pulled || f.slipped) || scan.filings.some((x) => x.habit || x.back)
  return {
    rich, clauses: scan.clauses, filings: scan.filings, reply, choices: dedupeChoices(scan.choices).slice(0, 4), mended: scan.mended, trace: scan.trace, answered: !!scan.facts.answer?.length, owed: OWED.test(scan.text) }
}

function dedupeChoices(cs: FilingRead["choices"]): FilingRead["choices"] {
  const seen = new Set<string>()
  return cs.filter((c) => (seen.has(c.label) ? false : (seen.add(c.label), true)))
}

/** Clauses no reader claimed, as one log line. */
function keepRest(scan: Scan): void {
  if (!scan.filings.length) return
  const claimedWords = scan.filings.map((f) => f.source.toLowerCase())
  const rest = scan.clauses.filter((c, i) => {
    if (scan.taken.has(i) || FILLER.test(c) || /\?\s*$/.test(c)) return false
    const lc = c.toLowerCase()
    return !claimedWords.some((w) => w.length > 8 && (lc.includes(w) || w.includes(lc)))
  })
  const words = rest.join(" ").split(/\s+/).filter(Boolean).length
  if (words < 5) return
  file(scan, { lane: "inbox", title: `Kept as a log: ${rest.join(" · ").slice(0, 90)}${rest.join(" · ").length > 90 ? "…" : ""}`, line: `log: ${rest.join(". ")} at ${clock12(scan.ctx.now)}`, why: "No lane claimed these words, so they are kept whole.", source: rest.join(" · ") })
}

/** True when the Filing BIMBY should take this line. */
export function claims(text: string, read: FilingRead, now = new Date()): boolean {
  const t = text.trim()
  if (!t || OWNED.test(t) || /https?:\/\//i.test(t) || t.split("\n").length > 6) return false
  // A to-do due before an event ("need to shower before Carl wakes up") or a question about one is the Before
  // BIMBY's: it keeps the event as the deadline and asks when it is. Filing sits earlier in the lane order and made
  // these plain to-dos (found by the lane shadow check, 2026-12-16).
  if (readBeforeFiling(t, now) || readBeforeAsk(t)) return false
  if (read.answered || read.owed) return true
  // One plain to-do or note is the grammar's, the keep lane's or the executor's: they file it at once.
  return !!read.rich
}
