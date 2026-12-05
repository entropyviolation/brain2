/**
 * lib/habit-helper/connections.ts — Propose BIM chat keyword connections from the person's own lines
 *
 * A BIM keyword connection is a whole message that marks a habit ("drank water") or a logged phrase that
 * carries an amount ("read {n} pages"). The BIMBY reads the person's BIM lines and proposes the repeated
 * short lines a habit does not listen for yet. Only the phrase is guessed; the write is the same
 * `textTriggers` + BIM Keywords row the habit form makes, and nothing is saved until Accept. Code only.
 *
 * A phrase must be a whole message the person sent at least twice, on two different days, name one habit
 * outright, and carry no number (an amount is a logged-phrase connection, not a whole-message keyword).
 */

import { dateKey } from "@/lib/tracking-helper/clock"
import type { BimLog } from "./evidence"
import { looksLikeQuestion } from "./insight"
import { scoreClause, tiedAtTop } from "./lexicon"
import { tagText } from "./tags"
import type { BimbyContext, Proposal } from "./types"
import { contentStems, displayName } from "./words"

const LOOKBACK = 60

/** A command, not a habit message. */
const COMMAND = /^(?:use my|check|look|show|list|tell|send|route|pass|delete|remove|mark|set|give|what|which|when|where|why|how|who|can|could|should|would|add|log|track|record|remind|help|https?:)\b/i
/** Wanting, buying or remembering is not a phrase a habit should listen for. */
const NOT_A_CONNECTION = /\b(?:bought|buy|purchased|ordered|needs?|should|wants?|plan(?:ning)?|gonna|try(?:ing)?|remember|remind|watch(?:ed)?|saw|seen|heard|think(?:ing)?)\b/i
/** A number, a question or a link belongs to a logged phrase or a note, not a whole-message keyword. */
const NOT_A_PHRASE = /[?*:]|https?:\/\/|\d/

const addDays = (key: string, n: number): string => {
  const [y, m, d] = key.split("-").map(Number)
  return dateKey(new Date(y!, m! - 1, d! + n, 12))
}

const CONNECTIONS =
  /\b(?:propose|suggest|find|add|create|make|set\s*up|give|show|list)\b[\s\S]{0,60}\b(?:bim\s*(?:chat\s*)?)?(?:keyword|trigger|connection)s?\b|^\s*(?:what|which|any)\b[\s\S]{0,60}\b(?:keyword|trigger|connection)s?\b|\bconnect\b[\s\S]{0,40}\bhabits?\b/i

/** The words ask for BIM keyword connections. */
export function readConnections(text: string): boolean {
  return CONNECTIONS.test(text)
}

export interface ConnectionFindings {
  proposals: Proposal[]
  /** The person's BIM lines inside the lookback. */
  linesRead: number
  /** Oldest day read, `YYYY-MM-DD`. */
  since: string
}

/**
 * Repeated whole lines the habits do not listen for yet. A line is a candidate when it is short, has no
 * number, is not a command or a question, and one habit's words clearly name it. Two different days, so a
 * paste once is not enough. Two phrases per habit, most repeated first.
 */
export function proposeKeywordConnections(ctx: BimbyContext, logs: BimLog[], opts: { lookback?: number } = {}): ConnectionFindings {
  const lookback = opts.lookback ?? LOOKBACK
  const today = dateKey(ctx.now)
  const since = addDays(today, -(lookback - 1))
  const counts = new Map<string, { phrase: string; count: number; days: Set<string>; latest: string }>()
  let linesRead = 0
  for (const log of logs) {
    const at = new Date(log.at)
    if (!Number.isFinite(at.getTime())) continue
    const day = dateKey(at)
    if (day < since || day > today) continue
    linesRead++
    const phrase = log.text
      .trim()
      .replace(/\s+/g, " ")
      .replace(/^[\s"'“”]+|[\s"'“”]+$/g, "")
      .replace(/[.!]+$/, "")
    if (!phrase || phrase.length < 2 || phrase.length > 60 || phrase.split(" ").length > 6) continue
    if (NOT_A_PHRASE.test(phrase) || COMMAND.test(phrase) || NOT_A_CONNECTION.test(phrase) || looksLikeQuestion(phrase)) continue
    if (tagText(phrase, at).tags.some((tag) => tag.kind === "amount")) continue
    const key = phrase.toLowerCase()
    const previous = counts.get(key)
    if (previous) {
      previous.count++
      previous.days.add(day)
      if (log.at > previous.latest) previous.latest = log.at
    } else {
      counts.set(key, { phrase: key, count: 1, days: new Set([day]), latest: log.at })
    }
  }

  const found: { proposal: Proposal; count: number }[] = []
  for (const phrase of counts.values()) {
    if (phrase.count < 2 || phrase.days.size < 2) continue
    const scored = scoreClause(phrase.phrase, ctx.habits)
    const top = scored[0]
    if (!top || tiedAtTop(scored).length) continue
    const h = ctx.habits.find((x) => x.id === top.id)
    if (!h || h.kind === "text") continue
    // One BIM Keywords row has one use. A logged or counted pattern cannot also take a whole-message phrase.
    if (h.keywordUse === "after" || h.keywordUse === "logged") continue
    if ((h.keywords ?? []).some((keyword) => keyword.trim().toLowerCase() === phrase.phrase)) continue
    if (top.hits.length * 2 < contentStems(phrase.phrase).length) continue
    if (h.since && phrase.latest.slice(0, 10) < h.since) continue
    const existing = h.keywords ?? []
    found.push({
      count: phrase.count,
      proposal: {
        id: `p-${h.id}-keyword-${phrase.phrase.replace(/[^a-z0-9]+/gi, "-")}`,
        kind: "keyword",
        habitId: h.id,
        habit: displayName(h),
        from: existing.length ? existing.slice(0, 2).map((keyword) => `“${keyword}”`).join(", ") : "no BIM keywords",
        to: `“${phrase.phrase}”`,
        keyword: { keyword: phrase.phrase, mode: "done", use: "received" },
        words: phrase.phrase,
        why: `said ${phrase.count} times on ${phrase.days.size} days in your BIM chat; not connected yet`,
      },
    })
  }
  found.sort((a, b) => b.count - a.count || a.proposal.habit.localeCompare(b.proposal.habit))
  // At most two rows per habit, so one chatty habit does not fill the board.
  const perHabit = new Map<string, number>()
  const proposals = found
    .filter(({ proposal }) => {
      const n = perHabit.get(proposal.habitId) ?? 0
      if (n >= 2) return false
      perHabit.set(proposal.habitId, n + 1)
      return true
    })
    .slice(0, 24)
    .map(({ proposal }) => proposal)
  return { proposals, linesRead, since }
}

/** What the rows will add, or why there is nothing to add. */
export function connectionsReply(findings: ConnectionFindings): string {
  const range = "the last 60 days"
  if (!findings.linesRead) return `I can't see your BIM chat lines from ${range}. Your Habits chat is the only place I can read from here.`
  if (!findings.proposals.length) {
    return `I read ${findings.linesRead} of your BIM chat lines from ${range}. No repeated habit line is waiting to be a keyword: everything I can read is already connected, or said only once.`
  }
  const shown = findings.proposals.slice(0, 8)
  const lines = [
    `I read ${findings.linesRead} of your BIM chat lines from ${range}.`,
    `${findings.proposals.length} repeated ${findings.proposals.length === 1 ? "line is" : "lines are"} not a keyword yet:`,
    ...shown.map((p) => `• ${p.habit} ← ${p.to} — ${(p.why ?? "").replace(" in your BIM chat; not connected yet", "")}`),
    findings.proposals.length > shown.length ? `…and ${findings.proposals.length - shown.length} more.` : "",
    "Accept a row to add it. A keyword counts only when it is the whole BIM message; edit the phrase first if you want different words.",
  ]
  return lines.filter(Boolean).join("\n")
}
