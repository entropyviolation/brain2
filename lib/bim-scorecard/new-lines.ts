/**
 * lib/bim-scorecard/new-lines.ts — The person's BIM chat lines no line set holds yet (pure)
 *
 * Reads a merged transcript (`lib/verdict-replay/transcript.ts`) and keeps each line the person said
 * that is not an answer to BIM ("yes", "2", "skip"), not a secret (`\secret`), and not already labelled in any set
 * (same words, case and spacing aside). `chatsTouched` keeps every message of a chat that spoke since a day, so the
 * night reads the whole chat, not only the new line. Each draft carries BIM's reply and `context`, the lines before
 * it. The unlabelled rows are drafts: `expectedLane` and `expectedAction` are filled in
 * by hand before the set runs. Used by `scripts/bim-new-lines.mjs` through `new-lines.live.test.ts`.
 */

import { normLine } from "@/lib/verdict-replay/find"
import type { ChatMsg } from "@/lib/verdict-replay/transcript"

/** Lines that answer BIM rather than say something. Same rule as the resend finder's. */
const CONTROL = /^(skip( all)?|skip:.*|undo|yes|no|y|n|ok|okay|go|stop|done|cancel|next|more|back|info|help|\d+)$/

export interface DraftLine {
  text: string
  ts: string
  source: string
  chat: string
  /** BIM's reply as shown, cut to 600. */
  reply: string
  replyKind?: string
  replyStatus?: string
  /** Set by hand before the line runs. */
  expectedLane: string
  expectedAction: string
  labelConfidence: number
  /** The Brain2 user whose chat it came from, when more than one is read. */
  user?: string
  /** Why `lib/bim-health/flags.mjs` flagged the turn (`undone`, `resent`, `error` …). Flagged lines go first. */
  flags?: string[]
  /**
   * Set when the line was said to a side BIMBY (Item Expert, Operation, Doc Ask, Topic).
   * Confirm refuses it: the fix is that BIMBY, not a BIM chat lane.
   */
  bimby?: string
  subject?: string
  /** The lines before this one in the same chat, oldest first, so it is read in place. */
  context?: { at: string; who: "you" | "bim"; text: string }[]
}

const CONTEXT_CAP = 40

/** Every message in a chat that has at least one message at or after `since`. */
export function chatsTouched(msgs: readonly ChatMsg[], since: number): ChatMsg[] {
  const hot = new Set<string>()
  for (const m of msgs) if (m.at >= since) hot.add(m.chat)
  return msgs.filter((m) => hot.has(m.chat))
}

function clipContext(s: string): string {
  const t = s.replace(/\s+/g, " ").trim()
  return t.length > 280 ? `${t.slice(0, 280)}…` : t
}

/** Flagged lines first (the person told us first), then by time. Pure. */
export function flaggedFirst(drafts: readonly DraftLine[]): DraftLine[] {
  const told = (d: DraftLine) => (d.flags ?? []).some((f) => f === "undone" || f === "corrected" || f === "resent")
  const rank = (d: DraftLine) => (told(d) ? 0 : d.flags?.length ? 1 : 2)
  return [...drafts].sort((a, b) => rank(a) - rank(b) || a.ts.localeCompare(b.ts))
}

/**
 * Each of the person's lines with BIM's replies to it, the way the health flags pair them (`turnsOf` in
 * `lib/bim-health/flags.mjs`): a reply joins the line it names (`replyTo`), since a slow reply can land after lines
 * sent later; a reply that names none joins the person's line before it in that chat. Pure.
 */
export function pairReplies(msgs: readonly ChatMsg[]): Map<ChatMsg, ChatMsg[]> {
  const out = new Map<ChatMsg, ChatMsg[]>()
  const byId = new Map<string, ChatMsg>()
  const last = new Map<string, ChatMsg>()
  for (const m of [...msgs].sort((a, b) => a.i - b.i)) {
    if (m.role === "you") {
      out.set(m, [])
      if (m.id) byId.set(`${m.chat}|${m.id}`, m)
      last.set(m.chat, m)
      continue
    }
    const owner = (m.replyTo && byId.get(`${m.chat}|${m.replyTo}`)) || last.get(m.chat)
    if (owner) out.get(owner)!.push(m)
  }
  return out
}

export function newLines(msgs: readonly ChatMsg[], opts: { since: number; known: Iterable<string>; source: string }): DraftLine[] {
  const known = new Set([...opts.known].map(normLine))
  const sorted = [...msgs].sort((a, b) => a.i - b.i)
  const repliesOf = pairReplies(sorted)
  const out: DraftLine[] = []
  for (let k = 0; k < sorted.length; k++) {
    const m = sorted[k]!
    if (m.role !== "you" || m.at < opts.since) continue
    const n = normLine(m.text)
    if (n.length < 2 || CONTROL.test(n) || /\\secret/i.test(m.text) || known.has(n)) continue
    known.add(n)
    const replies = repliesOf.get(m) ?? []
    const reply = replies.map((r) => r.text).join("\n")
    const context = sorted
      .filter((x) => x.chat === m.chat && x.i < m.i && !/\\secret/i.test(x.text))
      .slice(-CONTEXT_CAP)
      .map((x) => ({ at: new Date(x.at).toISOString(), who: x.role, text: clipContext(x.text) }))
    out.push({
      text: m.text,
      ts: new Date(m.at).toISOString(),
      source: opts.source,
      chat: m.chat,
      reply: reply.length > 600 ? `${reply.slice(0, 600)}…` : reply || "(no reply)",
      ...(replies[0]?.kind ? { replyKind: replies[0].kind } : {}),
      ...(replies[0]?.status ? { replyStatus: replies[0].status } : {}),
      expectedLane: "",
      expectedAction: "",
      labelConfidence: 0,
      ...(context.length ? { context } : {}),
    })
  }
  return out
}

/**
 * A run of turns worth scoring together: a line that leans on the one before (an answer, `undo`, a correction,
 * "also …", a bare prefix) with up to two of the person's turns before it, in the same chat, within half an hour.
 * Drafted each night (`new-lines.live.test.ts` → `drafts/<day>-convos.jsonl`); a labeller proposes each turn's
 * `expect`, and confirmed ones join `data/bim-test-sets/convos/loop.jsonl` (`loop.ts` `confirmConvos`).
 */
export interface ConvoDraft {
  id: string
  title: string
  start: string
  chat: string
  user?: string
  source: string
  /** The person's turns, each with BIM's reply as it was. */
  turns: { text: string; at: string; was: string }[]
  /** The skills it seems to test, guessed from the leaning line. */
  tags: string[]
  /** Why the leaning line was flagged, when it was. */
  flags?: string[]
}

const LEANS: [RegExp, string][] = [
  [/^undo\b/i, "undo"],
  [/^(\d+|yes|no|y|n|ok|okay|the (first|second|third|last) one)$/i, "answer-question"],
  [/^(no|nope|not|actually|wait|i meant|instead|wrong)\b/i, "correction"],
  [/^(also|and|plus|oh and|same|another|that|it|this|those|them)\b/i, "follow-on"],
  [/^[\w-]{2,20}\s*:\s*$/, "prefix-merge"],
]

/** The skill a line leans with, or null when it stands alone. Pure. */
export function leanOf(text: string): string | null {
  const t = text.trim()
  for (const [re, tag] of LEANS) if (re.test(t)) return tag
  return null
}

const WINDOW_MS = 30 * 60_000

export function convoDrafts(msgs: readonly ChatMsg[], opts: { since: number; source: string; user?: string; flagsOf?: (m: ChatMsg) => string[] | undefined }): ConvoDraft[] {
  const sorted = [...msgs].sort((a, b) => a.i - b.i)
  const byChat = new Map<string, ChatMsg[]>()
  for (const m of sorted) byChat.set(m.chat, [...(byChat.get(m.chat) ?? []), m])
  const out: ConvoDraft[] = []
  for (const [chat, list] of byChat) {
    const yours = list.filter((m) => m.role === "you")
    const repliesOf = pairReplies(list)
    const replyTo = (m: ChatMsg) => {
      const s = (repliesOf.get(m) ?? []).map((r) => r.text).join("\n")
      return s.length > 400 ? `${s.slice(0, 400)}…` : s || "(no reply)"
    }
    let lastEnd = -1
    for (let k = 0; k < yours.length; k++) {
      const m = yours[k]!
      if (m.at < opts.since) continue
      const flags = opts.flagsOf?.(m)
      const told = flags?.some((f) => f === "resent" || f === "corrected" || f === "undone")
      const lean = leanOf(m.text) ?? (told ? "correction" : null)
      if (!lean || k === 0) continue
      let first = k
      while (first > 0 && k - first < 2 && m.at - yours[first - 1]!.at <= WINDOW_MS) first--
      if (first === k) continue
      // Overlapping windows in one chat become one conversation: extend the last one.
      const turns = yours.slice(Math.max(first, lastEnd + 1), k + 1)
      if (turns.some((t) => /\\secret/i.test(t.text))) continue
      const prev = out[out.length - 1]
      const entry = turns.map((t) => ({ text: t.text, at: new Date(t.at).toISOString(), was: replyTo(t) }))
      if (prev && prev.chat === chat && lastEnd >= first) {
        prev.turns.push(...entry)
        if (!prev.tags.includes(lean)) prev.tags.push(lean)
        if (flags?.length) prev.flags = [...new Set([...(prev.flags ?? []), ...flags])]
      } else {
        const start = new Date(yours[first]!.at).toISOString()
        out.push({
          id: `${opts.user ?? "1"}-${start.slice(0, 16).replace(/[:T-]/g, "")}`,
          title: `${lean}: ${m.text.slice(0, 40)}`,
          start,
          chat,
          ...(opts.user ? { user: opts.user } : {}),
          source: opts.source,
          turns: yours.slice(first, k + 1).map((t) => ({ text: t.text, at: new Date(t.at).toISOString(), was: replyTo(t) })),
          tags: [lean],
          ...(flags?.length ? { flags } : {}),
        })
      }
      lastEnd = k
    }
  }
  return out
}
