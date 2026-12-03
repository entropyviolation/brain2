/**
 * lib/verdict-replay/find.ts — Find the lines the person corrected (pure)
 *
 * What the person did next is the label. Five acts count:
 * - **resend**: the same line (or the same line with more after it) sent again within 30 minutes of the last send.
 *   Each send that was sent again had a wrong reply. "how many minutes until Marilyn gets back?" sent 8 times is one
 *   correction with 8 sends.
 * - **skip**: "skip all", "skip" or "skip: …" right after a card or a question. The reply before it was wrong to ask.
 * - **undo**: "undo" right after a filing. That filing was wrong.
 * - **reject**: a rejected suggestion card (`bimsuggest-verdicts-v1`, archive kind `suggestion-verdict`), with the
 *   person's reason.
 * - **route**: a line the person said should have gone another way (`bimroute-verdicts-v1`, kind `route-verdict`).
 *
 * Nothing here runs BIM. `run.ts` turns the corrections into a `verdict-replay` TestRun.
 */

import type { ChatMsg } from "./transcript"

export const RESEND_WINDOW_MS = 30 * 60_000

export type CorrectionWhy = "resend" | "skip" | "undo" | "reject" | "route"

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
  /** For a resend: every send in order; the last was not sent again. */
  sends?: Send[]
  /** The person's own words, when they gave any (a reject reason, the undo reply). */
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

/** Lines that answer BIM rather than say something: never a resend. */
const CONTROL = /^(skip( all)?|skip:.*|undo|yes|no|y|n|ok|okay|go|stop|done|cancel|next|more|back|\d+)$/
const SKIP = /^skip( all)?$|^skip:/
const UNDO = /^undo$/

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "x"
const cutText = (s: string, n = 400) => (s.length > n ? `${s.slice(0, n)}…` : s)
const mins = (ms: number) => `${Math.max(1, Math.round(ms / 60_000))} min`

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

function resends(xs: readonly Exchange[]): Correction[] {
  const chains: { key: string; sends: Exchange[] }[] = []
  const byTime = [...xs].sort((a, b) => a.line.at - b.line.at || a.line.i - b.line.i)
  for (const x of byTime) {
    const n = normLine(x.line.text)
    if (n.length < 2 || CONTROL.test(n)) continue
    let chain: (typeof chains)[number] | undefined
    for (let k = chains.length - 1; k >= 0; k--) {
      const c = chains[k]!
      const last = c.sends[c.sends.length - 1]!
      if (x.line.at - last.line.at > RESEND_WINDOW_MS) continue
      if (n === c.key || (n.startsWith(c.key) && c.key.length >= 8)) {
        chain = c
        break
      }
    }
    if (chain) chain.sends.push(x)
    else chains.push({ key: n, sends: [x] })
  }
  return chains
    .filter((c) => c.sends.length > 1)
    .map((c) => {
      const first = c.sends[0]!
      const last = c.sends[c.sends.length - 1]!
      const wrong = c.sends.slice(0, -1)
      const span = last.line.at - first.line.at
      const lastKind = replyKind(last)
      const changed = lastKind !== replyKind(first) || normLine(replyText(last)).slice(0, 60) !== normLine(replyText(first)).slice(0, 60)
      return {
        id: `resend:${slug(first.line.text)}:${new Date(first.line.at).toISOString()}`,
        why: "resend" as const,
        chat: first.chat,
        at: first.line.at,
        line: first.line.text,
        got: gotOf(first),
        gotKind: replyKind(first),
        expected: changed
          ? `a different reply: sent ${c.sends.length} times in ${mins(span)}; the last send got ${lastKind ?? "a reply"} and was not sent again`
          : `a different reply: sent ${c.sends.length} times in ${mins(span)}, every send got the same`,
        sends: c.sends.map((x) => ({
          at: x.line.at,
          reply: gotOf(x),
          ...(x.replies[0]?.kind ? { kind: x.replies[0].kind } : {}),
          ...(x.replies[0]?.status ? { status: x.replies[0].status } : {}),
        })),
        note: `${wrong.length} wrong ${wrong.length === 1 ? "reply" : "replies"}`,
      }
    })
}

function afterActs(xs: readonly Exchange[]): Correction[] {
  const out: Correction[] = []
  const lastByChat = new Map<string, Exchange>()
  for (const x of [...xs].sort((a, b) => a.line.i - b.line.i)) {
    const n = normLine(x.line.text)
    const prev = lastByChat.get(x.chat)
    const skip = SKIP.test(n)
    const undo = UNDO.test(n)
    if ((skip || undo) && prev && prev.replies.length) {
      const what = skip ? (n.startsWith("skip:") ? `skipped "${x.line.text.slice(5).trim()}"` : n === "skip all" ? "skip all" : "skip") : "undo"
      out.push({
        id: `${skip ? "skip" : "undo"}:${slug(prev.line.text)}:${new Date(prev.line.at).toISOString()}`,
        why: skip ? "skip" : "undo",
        chat: x.chat,
        at: prev.line.at,
        line: prev.line.text,
        got: gotOf(prev),
        gotKind: replyKind(prev),
        expected: skip ? `no card or question here (${what})` : "no write here (undone)",
        ...(x.replies.length ? { note: cutText(replyText(x), 200) } : {}),
      })
    }
    // A skip or undo is an answer to the line before; it never becomes "the line before" itself.
    if (!skip && !undo) lastByChat.set(x.chat, x)
  }
  return out
}

function rejects(verdicts: readonly SuggestionVerdictIn[]): Correction[] {
  const latest = new Map<string, SuggestionVerdictIn>()
  for (const v of verdicts) {
    const had = latest.get(v.suggestionId)
    if (!had || had.at < v.at) latest.set(v.suggestionId, v)
  }
  return [...latest.values()]
    .filter((v) => v.verdict === "rejected")
    .map((v) => {
      const s = v.suggestion ?? {}
      const line = s.evidence?.[0] ?? s.title ?? v.suggestionId
      const reason = (v.reason ?? "").trim()
      return {
        id: `reject:${v.suggestionId}`,
        why: "reject" as const,
        at: Date.parse(v.at) || 0,
        line,
        got: `${s.kind ?? "card"}: ${s.title ?? ""}${s.detail ? ` · ${s.detail}` : ""}`.trim(),
        gotKind: s.kind,
        expected: reason ? `not this card: ${reason}` : "not this card (rejected)",
        ...(reason ? { note: reason } : {}),
      }
    })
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

export interface FindInput {
  msgs?: readonly ChatMsg[]
  suggestionVerdicts?: readonly SuggestionVerdictIn[]
  routeVerdicts?: readonly RouteVerdictIn[]
}

/** Every correction, newest first, one per id. */
export function findCorrections(input: FindInput): Correction[] {
  const xs = exchanges(input.msgs ?? [])
  const all = [...resends(xs), ...afterActs(xs), ...rejects(input.suggestionVerdicts ?? []), ...routes(input.routeVerdicts ?? [])]
  const seen = new Map<string, Correction>()
  for (const c of all) if (!seen.has(c.id)) seen.set(c.id, c)
  return [...seen.values()].sort((a, b) => b.at - a.at)
}
