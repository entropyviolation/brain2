/**
 * lib/verdict-replay/find.ts — Find the replies the person marked bad (pure)
 *
 * Only the person's own verdict counts. Two acts do:
 * - **down**: a thumbs down on a BIM reply (`BimLine.feedback`, `lib/bim-feedback.ts`), with any feedback comments
 *   as the note. The line before it in that chat is the case.
 * - **route**: a line the person said should have gone another way (`bimroute-verdicts-v1`, kind `route-verdict`).
 *
 * Sending a line again, skipping, undoing and rejecting a card are not verdicts (2026-12-05): a resend is usually
 * the Wi-Fi, and someone can reject or accept a change for reasons that have nothing to do with BIM's output. Kept
 * cases from before carry those older `why`s and still read.
 *
 * Nothing here runs BIM. `run.ts` turns the corrections into a `verdict-replay` TestRun.
 */

import type { ChatMsg } from "./transcript"

/** `down` and `route` are found now. The rest are older kept cases' whys (see the header). */
export type CorrectionWhy = "down" | "route" | "resend" | "skip" | "undo" | "reject"
/** What `findCorrections` finds today. */
export const FOUND_WHYS: CorrectionWhy[] = ["down", "route"]

export interface Send {
  at: number
  /** The reply to this send, as shown. */
  reply: string
  kind?: string
  status?: string
}

export interface Correction {
  /** Stable across reads of the same transcript. */
  id: string
  why: CorrectionWhy
  chat?: string
  /** Epoch ms of the corrected line. */
  at: number
  /** The line the person sent (or the card's evidence, for a reject). */
  line: string
  /** What BIM did, as shown. */
  got: string
  gotKind?: string
  /** What the person's next act says it should have been. */
  expected: string
  /** On an older kept resend case: every send in order. */
  sends?: Send[]
  /** The person's own words, when they gave any (feedback comments on a thumbs down). */
  note?: string
}

/** A suggestion verdict as stored (`lib/bim-flow/suggestion-verdicts.ts`), cut to what is read here. */
export interface SuggestionVerdictIn {
  suggestionId: string
  verdict: string
  reason?: string
  at: string
  suggestion?: {
    kind?: string
    title?: string
    detail?: string
    evidence?: string[]
  }
}

/** A route verdict as stored (`lib/bim-flow/route-verdicts.ts`). */
export interface RouteVerdictIn {
  text: string
  was: string
  shouldBe: string
  at: string
}

interface Exchange {
  chat: string
  line: ChatMsg
  replies: ChatMsg[]
}

/** Lowercase, one space, no closing punctuation: two sends of one line read the same. */
export const normLine = (s: string) =>
  s
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\s?.!]+$/, "")

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "x"
const cutText = (s: string, n = 400) => (s.length > n ? `${s.slice(0, n)}…` : s)

function exchanges(msgs: readonly ChatMsg[]): Exchange[] {
  const out: Exchange[] = []
  const open = new Map<string, Exchange>()
  for (const m of [...msgs].sort((a, b) => a.i - b.i)) {
    if (m.role === "you") {
      const x: Exchange = { chat: m.chat, line: m, replies: [] }
      out.push(x)
      open.set(m.chat, x)
    } else open.get(m.chat)?.replies.push(m)
  }
  return out
}

const replyText = (x: Exchange) => x.replies.map((r) => r.text).join("\n")
const replyKind = (x: Exchange) => {
  const r = x.replies[0]
  return r ? (r.status ? `{${r.status}}` : r.kind) : undefined
}
const gotOf = (x: Exchange) => (x.replies.length ? cutText(replyText(x)) : "(no reply)")

/** Every reply marked thumbs down, as a case: the line before it, what BIM said, the person's comments. */
function downs(xs: readonly Exchange[]): Correction[] {
  const out: Correction[] = []
  for (const x of xs) {
    const bad = x.replies.find((r) => r.mark === "down")
    if (!bad) continue
    const comments = x.replies.flatMap((r) => r.comments ?? [])
    const said = comments.join(" · ")
    out.push({
      id: `down:${slug(x.line.text)}:${new Date(x.line.at).toISOString()}`,
      why: "down",
      chat: x.chat,
      at: x.line.at,
      line: x.line.text,
      got: gotOf(x),
      gotKind: replyKind(x),
      expected: said ? `marked bad: ${cutText(said, 300)}` : "marked bad",
      ...(said ? { note: cutText(said, 600) } : {}),
    })
  }
  return out
}

function routes(verdicts: readonly RouteVerdictIn[]): Correction[] {
  return verdicts.map((v) => ({
    id: `route:${slug(v.text)}:${v.at}`,
    why: "route" as const,
    at: Date.parse(v.at) || 0,
    line: v.text,
    got: v.was,
    gotKind: v.was,
    expected: v.shouldBe,
  }))
}

/** One reply the person marked or commented on, thumbs up included: the Feedback view's list. */
export interface FeedbackRow {
  id: string
  chat: string
  at: number
  /** The line of yours it answered. */
  line: string
  reply: string
  mark?: "up" | "down"
  comments: string[]
}

/** Every reply with a thumb or a comment, newest first. */
export function feedbackRows(msgs: readonly ChatMsg[]): FeedbackRow[] {
  const out: FeedbackRow[] = []
  for (const x of exchanges(msgs)) {
    for (const r of x.replies) {
      if (!r.mark && !r.comments?.length) continue
      out.push({ id: `fb:${r.chat}:${r.i}`, chat: x.chat, at: r.at, line: x.line.text, reply: cutText(r.text), ...(r.mark ? { mark: r.mark } : {}), comments: r.comments ?? [] })
    }
  }
  return out.sort((a, b) => b.at - a.at)
}

export interface FindInput {
  msgs?: readonly ChatMsg[]
  routeVerdicts?: readonly RouteVerdictIn[]
}

/** Every correction, newest first, one per id. */
export function findCorrections(input: FindInput): Correction[] {
  const xs = exchanges(input.msgs ?? [])
  const all = [...downs(xs), ...routes(input.routeVerdicts ?? [])]
  const seen = new Map<string, Correction>()
  for (const c of all) if (!seen.has(c.id)) seen.set(c.id, c)
  return [...seen.values()].sort((a, b) => b.at - a.at)
}
