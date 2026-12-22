/**
 * lib/ingest/bim-chat-memory.ts — What BIM holds between messages, per conversation
 *
 * Split out of `bim-chat.ts` on 2026-12-03. The open questions, the to-do aside and the last turn were five
 * module variables; they are now the fields of `mem`, swapped per conversation by `switchMemoryTo`.
 */
import type { TellPending } from "./apply-tell"
import type { Fact } from "./bim-facts"
import { useBimThread } from "./bim-thread"
import { chatStore } from "./bim-chat-convos"

/**
 * A question BIM put to you: a check-in ("What are you doing right now?") or a
 * fact it could not find in your data. The next plain line answers it and is
 * filed as `doing:`, `mood:`, or a log line naming the question, so the answer
 * is evidence next time. `skip` drops it; a real command drops it and runs.
 * In memory only, like the tell question.
 */
export type AskBack =
  | { kind: "doing" | "mood" | "fact"; question: string }
  /** "Where should “2 color tights” go?" (`bim-where.ts`): `thing` is your line, filed where the answer says. */
  | { kind: "where"; question: string; thing: string; more?: string[] }
  /** "When are you going home for Christmas?" (`lib/self-ask/run.ts`): the answer is told as `I'm <phrase> <answer>` so it lands as a Plan event. */
  | { kind: "plan"; question: string; phrase: string }

/**
 * The turn a correction would be about: what you sent, when, how BIM took it, and the executor line it
 * filed (if it filed one). In memory only: after a reload there is no last turn, so "no, yesterday" is a line again.
 */
export type LastTurn = {
  /** BIM asked this question back and filed nothing: only "that wasn't a question" and the like apply. */
  askedBack?: true
  said: string
  /** When the turn was sent; a correction must come soon after this. */
  sentAt: Date
  /** The time the write carries: the send time, or where a correction moved it. "At 3pm" keeps this day. */
  at: Date
  route?: string
  filed?: string
  filedAs?: string
  /** The undo-stack label a lane's own write left (Operations, a list add): "undo" takes back exactly that write. */
  undoable?: { label: string; seq: number }
}

/**
 * Each conversation keeps its own memory between messages. Turns run one at a time, so the memory a turn reads
 * is swapped in when it starts (`switchMemoryTo`): a line in one chat never answers another chat's open question,
 * and switching chats no longer wipes the memory of a turn that is still thinking.
 */
type ConvoMemory = {
  ask: AskBack | null
  tell: TellPending | null
  fact: Pick<Fact, "label" | "tokens"> | null
  aside: string | null
  last: LastTurn | null
  focus: ReturnType<typeof useBimThread.getState>["focus"]
}

/**
 * The memory the running turn reads and writes. In memory only: a reload forgets the questions, not the answers.
 * - `tell`: the question BIM last asked about a told fact ("When do you remember last seeing Marilyn?").
 * - `fact`: after "I don't know", the next bare time ("at 3am") is the answer for this fact.
 * - `ask`: a check-in or a fact BIM could not find; the next plain line answers it.
 * - `aside`: a to-do said beside a web question, offered with the answer once BIM is home (`splitAside`).
 * - `last`: the turn a correction would be about.
 */
export const mem: Omit<ConvoMemory, "focus"> = { ask: null, tell: null, fact: null, aside: null, last: null }

export function openTellQuestion(): TellPending | null {
  return mem.tell
}

export function openAskBack(): AskBack | null {
  return mem.ask
}

/** What BIM holds between messages: the open question, the to-do aside, the last write for `undo`, the thread. */
export function forgetBetweenTurns(): void {
  mem.ask = null
  mem.tell = null
  mem.fact = null
  mem.aside = null
  mem.last = null
  useBimThread.getState().setFocus(null)
}

const convoMemory = new Map<string, ConvoMemory>()
/** The conversation whose memory is in the module's variables now. Null until the first swap: that memory is the open one's. */
let memoryOwner: string | null = null

function takeMemory(): ConvoMemory {
  return { ...mem, focus: useBimThread.getState().focus }
}

export function switchMemoryTo(id: string): void {
  const owner = memoryOwner ?? chatStore().getState().openId
  if (owner === id) {
    memoryOwner = id
    return
  }
  convoMemory.set(owner, takeMemory())
  const m = convoMemory.get(id)
  convoMemory.delete(id)
  memoryOwner = id
  if (!m) return forgetBetweenTurns()
  mem.ask = m.ask
  mem.tell = m.tell
  mem.fact = m.fact
  mem.aside = m.aside
  mem.last = m.last
  useBimThread.getState().setFocus(m.focus)
}

/** The conversation whose memory `mem` holds now. */
export function memoryOwnerId(): string {
  return memoryOwner ?? chatStore().getState().openId
}

/**
 * Drop one conversation's memory. A turn running in it keeps the memory it is using. When `mem` was this chat's,
 * it is emptied and has no owner, so the next swap takes it as the open chat's and never files it under the gone id.
 */
export function forgetConvo(id: string, running: boolean): void {
  convoMemory.delete(id)
  if (memoryOwnerId() === id && !running) {
    forgetBetweenTurns()
    memoryOwner = null
  }
}
