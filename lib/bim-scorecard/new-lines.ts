/**
 * lib/bim-scorecard/new-lines.ts — The person's BIM chat lines no line set holds yet (pure)
 *
 * Reads a merged transcript (`lib/verdict-replay/transcript.ts`) and keeps each line the person said after `since`
 * that is not an answer to BIM ("yes", "2", "skip"), not a secret (`\secret`), and not already labelled in any set
 * (same words, case and spacing aside). Each comes with BIM's reply as it was, so a person or a labeller can say
 * what should have happened. The unlabelled rows are drafts: `expectedLane` and `expectedAction` are filled in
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
}

/** Flagged lines first (the person told us first), then by time. Pure. */
export function flaggedFirst(drafts: readonly DraftLine[]): DraftLine[] {
  const told = (d: DraftLine) => (d.flags ?? []).some((f) => f === "undone" || f === "corrected" || f === "resent")
  const rank = (d: DraftLine) => (told(d) ? 0 : d.flags?.length ? 1 : 2)
  return [...drafts].sort((a, b) => rank(a) - rank(b) || a.ts.localeCompare(b.ts))
}

export function newLines(msgs: readonly ChatMsg[], opts: { since: number; known: Iterable<string>; source: string }): DraftLine[] {
  const known = new Set([...opts.known].map(normLine))
  const sorted = [...msgs].sort((a, b) => a.i - b.i)
  const out: DraftLine[] = []
  for (let k = 0; k < sorted.length; k++) {
    const m = sorted[k]!
    if (m.role !== "you" || m.at < opts.since) continue
    const n = normLine(m.text)
    if (n.length < 2 || CONTROL.test(n) || /\\secret/i.test(m.text) || known.has(n)) continue
    known.add(n)
    const replies: ChatMsg[] = []
    for (let j = k + 1; j < sorted.length; j++) {
      const r = sorted[j]!
      if (r.chat !== m.chat) continue
      if (r.role === "you") break
      replies.push(r)
    }
    const reply = replies.map((r) => r.text).join("\n")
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
    })
  }
  return out
}
