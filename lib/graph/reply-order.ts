/**
 * lib/graph/reply-order.ts — Counted, your line, or guessed (idea 19, idea 44)
 *
 * One mark on a BIM reply and on the header friend. A count with rows is
 * counted. A sentence taken from your task or your words is your line.
 * Anything else is guessed. The friend keeps its voice. The mark stays visible.
 */
export type SentenceOrder = "counted" | "said" | "guessed"

export function replyOrderLabel(order: SentenceOrder): string {
  if (order === "counted") return "counted"
  if (order === "said") return "your line"
  return "guessed"
}

const COUNTED_LANE = new Set(["stats", "clock", "count"])
const SAID_LANE = new Set(["capture", "tell", "todo", "list-add"])

export function replyOrder(line: {
  who?: string
  evidence?: readonly string[]
  general?: boolean
  route?: string
  facts?: { lane?: string }
  text?: string
}): SentenceOrder | null {
  if (line.who && line.who !== "bim") return null
  if (line.general) return "guessed"
  if ((line.evidence?.length ?? 0) > 0) return "counted"
  const lane = line.facts?.lane ?? ""
  const route = line.route ?? ""
  if (COUNTED_LANE.has(lane)) return "counted"
  if (/\bcode\b/i.test(route) && !/\b(q\d|gpt|claude|model)\b/i.test(route)) return "counted"
  if (SAID_LANE.has(lane)) return "said"
  if (/\b(filed|captured|you said)\b/i.test(route)) return "said"
  return "guessed"
}

/** The header friend. A task it is showing is your line. A count in the words is counted. */
export function friendOrder(nudge: { taskId?: string | null; kind?: string; line: string }): SentenceOrder {
  if (/\b\d+\s+of\s+\d+\b/.test(nudge.line) || /\bn\s*=\s*\d+/.test(nudge.line)) return "counted"
  if (nudge.kind === "reunion") return "guessed"
  if (nudge.taskId) return "said"
  return "guessed"
}
