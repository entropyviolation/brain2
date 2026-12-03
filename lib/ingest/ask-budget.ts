/**
 * lib/ingest/ask-budget.ts — one question per turn, owned by the switchboard
 *
 * Pure. A turn's reply may carry at most one question. The lane that made the reply already spent it when the
 * reply itself asks (a clarify, a "which one?", choices). Any later lane that wants to add a question (the
 * follow-through gap, a check-in) asks this budget, and the first one granted takes it. None is granted on a
 * filing (a grocery add, a To Do, a tell, a track), on an urgent line, or on a reply that already asks.
 * Why: four grocery adds in a row each ended in "What pulled you away from …?", and an ASAP to-do line got a setup
 * question (`docs/AGENT_LAB_TEST_PROPOSAL.md` F3, F17, Architecture 2).
 */
import { PLAIN_REPLIES, urgentLine } from "@/lib/follow-through/ask"

export { PLAIN_REPLIES }

/** The parts of a reply the budget reads. `BimLine` fits. */
export interface AskReply {
  text: string
  kind?: string
  status?: string
  choices?: readonly unknown[]
}

/** True when the reply filed something: any kind but a plain log, or no kind at all (a card, an answer, a chat reply). */
export function isFiling(reply: Pick<AskReply, "kind">): boolean {
  return !reply.kind || !PLAIN_REPLIES.has(reply.kind)
}

/** True when the reply already asks something: a clarify, tap choices, or a last line ending in "?". */
export function replyAsks(reply: AskReply): boolean {
  if (reply.status === "needs_clarify" || reply.choices?.length) return true
  const last = reply.text.trim().split(/\n+/).pop() ?? ""
  return /\?\s*$/.test(last)
}

export interface AskBudget {
  /** A lane asks to add a question. True once per turn at most; the caller adds it only on true. */
  request(lane: string): boolean
  /** The lane that holds the turn's question: "reply" when the reply itself asks, null when none was granted. */
  readonly holder: string | null
  /** Every lane that asked and was refused, with why. Kept on the Trace. */
  readonly refused: readonly { lane: string; why: "spent" | "filing" | "urgent" }[]
}

/** The turn's budget, opened on the routed reply and the line that was said. */
export function openAskBudget(reply: AskReply, said: string): AskBudget {
  let holder: string | null = replyAsks(reply) ? "reply" : null
  const refused: { lane: string; why: "spent" | "filing" | "urgent" }[] = []
  const filing = isFiling(reply)
  const urgent = urgentLine(said)
  return {
    request(lane: string) {
      const why = holder ? "spent" : filing ? "filing" : urgent ? "urgent" : null
      if (why) {
        refused.push({ lane, why })
        return false
      }
      holder = lane
      return true
    },
    get holder() {
      return holder
    },
    get refused() {
      return refused
    },
  }
}
