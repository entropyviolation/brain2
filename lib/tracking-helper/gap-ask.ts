/**
 * lib/tracking-helper/gap-ask.ts — Ask the gap questions in the Tracking Helper chat
 *
 * The Ask me key runs `runGapQuestions` and speaks what it found. A short reply
 * finishes the first still-open question and goes to the timeblock pipeline.
 * A reply that already names a day or a clock is its own account. Food has no
 * seed in the pipeline (it files no food); the chat still offers "I ate" so a
 * reply can become an Activity block the person may add or dismiss.
 */

import { clockText } from "./clock"
import type { GapQuestion, GapRun } from "./gaps"
import { tokenize } from "./tokens"
import type { HelperRoute } from "./types"

export interface OpenGap {
  id: string
  lane: GapQuestion["lane"]
  text: string
  /** Opening words the reply is joined to. */
  seed: string
}

export interface GapAsk {
  questions: OpenGap[]
  /** Ids already sent on. */
  answered: string[]
}

const dayName = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { weekday: "long" })

/** The Ask me key, or a line that is only those words. */
export function isGapAsk(text: string): boolean {
  return /^ask me\??$/i.test(text.trim())
}

/** What the chat joins a food answer to. Other lanes keep the pipeline seed. */
export function spokenSeed(q: Pick<GapQuestion, "lane" | "date" | "startMin" | "endMin" | "seed">): string {
  if (q.seed) return q.seed
  return `On ${dayName(q.date)} from ${clockText(q.startMin)} to ${clockText(q.endMin)} I ate `
}

export function openGaps(run: GapRun): OpenGap[] {
  return run.questions.map((q) => ({ id: q.id, lane: q.lane, text: q.text, seed: spokenSeed(q) }))
}

/** The coverage line. The questions themselves are the keys under it. */
export function gapAskText(run: GapRun): string {
  const s = run.summary
  const food = s.foodEntries === 1 ? "1 food entry" : `${s.foodEntries} food entries`
  const cover = `Activity ${s.activity}% · location ${s.location}% · company ${s.company}% · ${food}.`
  return run.questions.length ? cover : `No big gaps in the past 7 days. ${cover}`
}

/** The question this reply answers, and the account to file. Null when the reply carries its own day or clock. */
export function answerFor(waiting: OpenGap[], reply: string): { id: string; account: string } | null {
  const text = reply.trim()
  if (!text || !waiting.length) return null
  const bySeed = waiting.find((q) => text.startsWith(q.seed.trim()) && text.slice(q.seed.trim().length).trim())
  if (bySeed) return { id: bySeed.id, account: text }
  if (tokenize(text).tokens.some((t) => t.kind !== "dur")) return null
  const q = waiting[0]!
  return { id: q.id, account: `${q.seed}${text}` }
}

/** While gap questions are open, a log reply may answer one. A revise or a question does not. */
export function gapReply(ask: GapAsk | undefined, text: string, route: HelperRoute): { id: string; account: string } | null {
  if (!ask || route === "revise" || route === "question") return null
  const waiting = ask.questions.filter((q) => !ask.answered.includes(q.id))
  return answerFor(waiting, text)
}
