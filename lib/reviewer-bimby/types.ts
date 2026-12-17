/**
 * lib/reviewer-bimby/types.ts — The Reviewer BIMBY's shapes
 *
 * A **review** reads one day (or one week) of whole conversations, texts, tracking and what the phone heard, and
 * leaves three things: readings by lens, **hunches** (patterns it suspects, each standing on cited rows), and a few
 * **questions** that would settle the hunches most worth settling. Your answers become told claims.
 */

/** The lenses every conversation is read through. A class of reading, never one person's life. */
export const LENSES = ["mood", "activity", "place", "thought", "intention", "reasoning", "people", "charge"] as const
export type Lens = (typeof LENSES)[number]

export const LENS_HINT: Record<Lens, string> = {
  mood: "How the person seemed to feel, in their words and in what they did. Quote, never diagnose.",
  activity: "What they did, how long, what they kept going back to.",
  place: "Where they were, moves, time at each place, what happened where.",
  thought: "Topics and phrasings that recur, questions they keep asking themselves.",
  intention: "What they said they would do or wanted, and what actually happened after (plans against outcomes).",
  reasoning: "How they reached decisions: what they weighed, what they skipped, where they changed their mind.",
  people: "Who came up, who they spent time with, who they owe or wait on.",
  charge: "Where the feeling ran high: repeated, emphatic, or avoided topics.",
}

export type ReviewScope = "day" | "week"
export type ConvoKind = "bim" | "text" | "heard"

/**
 * One line of a conversation. `ref` is what a model cites: `message:bim:<id>` (a Stream address),
 * `text:<thread>:<id>`, or `heard:<row id>`.
 */
export interface ReviewLine {
  ref: string
  /** `HH:MM` local. */
  at: string
  who: string
  text: string
}

export interface ReviewConvo {
  id: string
  kind: ConvoKind
  title: string
  with: string[]
  from: number
  to: number
  lines: ReviewLine[]
}

/** Whether the person used Brain2 on a day: rows they wrote themselves (`used.ts`). */
export interface UseCheck {
  used: boolean
  rows: number
  min: number
  bySource: Record<string, number>
}

/** Everything one day gives a review. `ledger` lines start with their `E` number, which is their ref. */
export interface DayMaterial {
  date: string
  use: UseCheck
  ledger: string[]
  convos: ReviewConvo[]
  /** Open loops, one per line, for plans-against-outcomes. */
  loops: string[]
  /** Sources that could not be read, and why ("texts: no report"). */
  missing: string[]
  /** Short alias (`T12`) → full ref (`text:<thread>:<id>`), from `distill.ts`. */
  aliases: Record<string, string>
}

export interface Reading {
  lens: Lens
  text: string
  refs: string[]
}

export type HunchStatus = "open" | "confirmed" | "retired"

export interface Hunch {
  id: string
  lens: Lens
  text: string
  /** Every row it has stood on, across days. */
  refs: string[]
  /** Days it was seen on, sorted. */
  days: string[]
  /** Computed by code from `days` and `refs` (`hunchStrength`), never stated by a model. */
  strength: number
  status: HunchStatus
  firstSeen: string
  lastSeen: string
}

export type KeyEffect = "confirms" | "denies" | "neither"

export interface AnswerKey {
  label: string
  effect: KeyEffect
}

export interface ReviewQuestion {
  id: string
  scope: ReviewScope
  /** The day `YYYY-MM-DD` or the week's Monday. */
  period: string
  text: string
  /** Why it is asked: the pattern and its quotes, in one or two sentences. */
  why: string
  hunchIds: string[]
  keys: AnswerKey[]
  /** The told claim a "confirms" answer writes, in the person's voice. */
  claim: { text: string; kind: string; root: string }
  refs: string[]
  askedAt: string
  answer?: { text: string; effect: KeyEffect; at: string; claimId?: string }
  dismissed?: true
}

export interface ReviewUsage {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

export interface ReviewRun {
  id: string
  scope: ReviewScope
  period: string
  at: string
  /** Set when the review did not call the model, with the reason ("Brain2 not used: 0 of 3 rows"). */
  skipped?: string
  /** Handed to Claude Code (`packet.ts`): the packet is in the inbox and the answer has not come back yet. */
  waiting?: string
  error?: string
  model?: string
  calls: number
  usage: ReviewUsage
  convos: number
  summary: string
  readings: Reading[]
  /** Per-conversation notes (pass 1), kept for the trace. */
  notes: { convoId: string; title: string; readings: Reading[] }[]
  hunchIds: string[]
  questionIds: string[]
  /** The short aliases its readings cite, back to full refs, so the week can restore them. */
  refMap?: Record<string, string>
}

/** One JSON call to Claude: the client side of `POST /api/reviewer/claude`. */
export type ReviewerCall = (req: {
  system: string
  context?: string
  user: string
  schema: Record<string, unknown>
  effort?: "low" | "medium" | "high" | "xhigh" | "max"
  maxTokens?: number
}) => Promise<{ json: unknown; model: string; usage: ReviewUsage }>
