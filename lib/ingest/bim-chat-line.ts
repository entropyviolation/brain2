/**
 * lib/ingest/bim-chat-line.ts — A BIM chat line, and the small pieces every part of BIM chat shares
 *
 * Split out of `bim-chat.ts` on 2026-12-03. The chat's ids and caps, the `BimLine` shape, how an executor result
 * becomes a reply and its tap answers, and the options a turn carries through the lanes (`SendOpts`).
 */
import type { ListShow } from "@/lib/list-show-bimby/run"
import type { ListsFound } from "@/lib/list-find-bimby/run"
import type { TraceRecorder } from "@/lib/agents/trace"
import { ingestIncomingAsync } from "./executor"
import { useIngestStore } from "./ingest-store"
import type { BimGo, BimPageId } from "@/lib/bim-go"
import type { BimFeedback } from "@/lib/bim-feedback"
import type { LineRef } from "./line-reply"
import { choiceTextFromCallback, inlineKeyboardForResult } from "./telegram-ui.mjs"
import { lineFacts, type StoredFacts } from "./bim-line-facts"
import type { ApplyResult, IncomingAttachment, IngestIntentKind, IngestSource } from "./types"

export const BIM_CHAT_ID = "bim-chat"

/** The longest one turn may hold the queue: well past every lane's own cap (Stream's long reads included). */
export const TURN_LIMIT_MS = 180_000

/**
 * The reason a timed-out turn's signal carries. A turn past `TURN_LIMIT_MS` was already answered "moved on", so
 * whatever it would still do (a lane, a write, `mem`) must not happen while the next line runs (2026-12-05).
 */
export class TurnCancelled extends Error {
  constructor() {
    super(`turn cancelled after ${TURN_LIMIT_MS / 1000}s`)
    this.name = "TurnCancelled"
  }
}
export const BIM_CHAT_SOURCE: IngestSource = { channel: "simulate", chatId: BIM_CHAT_ID }
/** Lines kept per chat on the device. The hub keeps every line (`lib/bim-chat-sync/`). */
export const TRANSCRIPT_CAP = 400
/**
 * Past conversations kept on the device, newest first. The open one is not counted. Archived chats sit past the cap. The hub keeps all.
 * 200, up from 30 on 2026-12-02: at 30 the chats list stopped growing and looked like chats were not saved. A chat is about 9 KB.
 */
export const CONVO_CAP = 200

export type BimChoice = { label: string; text: string }

export type BimLine = {
  id: string
  at: string
  who: "you" | "bim"
  text: string
  status?: ApplyResult["status"]
  kind?: IngestIntentKind
  /** Tap answers for the clarify question on this line. */
  choices?: BimChoice[]
  /** LLM mode: how the line was routed ("ASK · code · q3 30b-a3b · 4.2s"). For people only: code reads `facts`. */
  route?: string
  /** Typed facts about the reply: the lane that took it, its area, a failed model run (`bim-line-facts.ts`). Read with `lineFacts`. */
  facts?: StoredFacts
  /** LLM mode: counted facts and the evidence rows the answer used. */
  evidence?: string[]
  /** The whole question a short follow-up was read as ("and last week?"), from the thread (`bim-thread.ts`). */
  readAs?: string
  /** The chat lane replied with no row or counted fact behind it: general talk, not your data. */
  general?: boolean
  /** A tag the line carries, such as `resistance` when the Overcome lane took it. */
  tag?: "resistance"
  /** The Report BIMBY's plan for this line (`lib/report-bimby/store.ts`); the chat draws it as a card. */
  reportId?: string
  /** This line asks a question from that card, drawn further up; it does not draw the card again (`answerDeepAsk`). */
  asksCard?: string
  /** The Wire BIMBY's plan for this line (`lib/wire-bimby/store.ts`); the chat draws it as a card. */
  wireId?: string
  /** The Plan BIMBY's day plan for this line (`lib/plan-bimby/day/store.ts`); the chat draws it as a card. */
  dayId?: string
  /** The Timer BIMBY's timer this reply started or reports on (`lib/timer-bimby/store.ts`); the chat draws its live face. */
  timerId?: string
  /** The List Show BIMBY's list for this reply (`lib/list-show-bimby/run.ts`); the chat draws its items as a card. */
  listShow?: ListShow
  /** The List Find BIMBY's lists for this reply (`lib/list-find-bimby/run.ts`); the chat draws one row per list to open. */
  listsFound?: ListsFound
  /** The list a reply was about, not drawn again ("what are they about?" after a show). A next follow-up still means it. */
  listRef?: ListShow
  /** The Setup BIMBY's card for this reply (`lib/onboard-bimby/store.ts`); the chat draws its rows to check and Add. */
  onboardId?: string
  /** Page keys under the line (`lib/bim-go.ts`): each takes the app there and folds BIM into its dock. */
  go?: BimGo[]
  /** A page to go to as soon as the line shows ("take me to goals"). Gone to once (`components/Bim/go-keys.tsx`). */
  goNow?: BimPageId
  /** An item to open as a popup as soon as the line shows ("pull up the item card for Brain2"). */
  openItemId?: string
  /**
   * The record this reply summarizes. The next statement in chat proposes edits to it
   * (`lib/record-summary/`). Absent on every other reply.
   */
  summaryFor?: string
  /** The Habits BIMBY line this reply came from (`lib/habit-helper/store.ts`); the chat draws its proposals to approve. */
  habitLineId?: string
  /** The turn's Trace (`lib/agents/trace-store.ts`): which lanes were tried, which took it, what it cost. */
  traceId?: string
  /**
   * The turn's write run (graph integrity G1, `lib/item-write-source.ts`): every item write the turn made carries
   * it on its ledger row, so the turn can be found, judged and undone as one run (G4, G6).
   */
  runId?: string
  /** A reply slot whose turn has not finished: the line is queued or running. The finished reply takes its place. */
  waiting?: boolean
  /**
   * On a waiting slot whose line is plain text (no photo, card, quote or lookup): it may run again if BIM closes
   * before its turn starts (`resumeQueued`). `convo` is the chat it belongs to; `page` the page that queued it
   * (`bim-chat-resume.ts`); `started` is set when the turn begins, and a started turn never runs twice.
   */
  resume?: { convo: string; page: string; started?: boolean }
  /** On a reply: the id of the line of yours it answers. */
  replyTo?: string
  /** On a line of yours: the card change it replies to ("BIRTHDAY · Nico's birthday", `lib/report-bimby/reply-target.ts`). */
  aboutCard?: string
  /** On a line of yours: the earlier line it replies to (right-click → Reply to, `line-reply.ts`). Text is a short quote. */
  aboutLine?: LineRef
  /** On a line of yours: the Google search it is what you learned from (`lib/learn-bimby/lookup.ts`). */
  aboutLookup?: string
  /** On a reply that failed or timed out: your line, sent again by the Retry key on the reply. */
  retry?: string
  /**
   * On a reply: your thumbs up or down and your comments (`lib/bim-feedback.ts`). The only good/bad label a reply
   * gets; accepting, rejecting or sending again never sets it. Syncs with the line; BIM Tests → Feedback reads it.
   */
  feedback?: BimFeedback
  /**
   * More replies this turn puts under this one: a Fan-out part (`bim-fanout.ts`) that carries its own card. Only on
   * the reply `sendToBim` returns; the store lays them out as lines of their own and never keeps this field.
   */
  more?: BimLine[]
  /** Sync (`lib/bim-chat-sync/`): the version the hub holds. No `rev` = not on the hub yet. */
  rev?: number
  /** Sync: the device that first sent this line to the hub. */
  from?: "mac" | "iphone"
}

/** A reply worth a Retry key: an error, a stalled turn, or an Ask or chat run that failed or timed out (even when code found rows). */
export function replyFailed(line: Pick<BimLine, "status" | "route" | "text" | "facts">): boolean {
  return line.status === "error" || !!lineFacts(line).modelFailed || /^The model did not finish\b/.test(line.text)
}

type InlineButton = { text: string; callback_data: string }

/** Tap answers for a result, the same buttons Telegram would show. */
export function bimChoices(result: ApplyResult): BimChoice[] {
  const keyboard = inlineKeyboardForResult(result) as { inline_keyboard: InlineButton[][] } | undefined
  if (!keyboard) return []
  const out: BimChoice[] = []
  for (const row of keyboard.inline_keyboard) {
    for (const button of row) {
      const text = choiceTextFromCallback(button.callback_data)
      if (text) out.push({ label: button.text, text })
    }
  }
  return out
}

/** What BIM says back. Telegram stays silent on an ignored line; the chat shows why. */
export function bimReplyText(result: ApplyResult): string {
  if (result.reply) return result.reply
  if (result.status === "ignored") return result.summary ? `(${result.summary})` : "(ignored)"
  if ("summary" in result && result.summary) return result.summary
  return result.status
}

let seq = 0
export function lineId(): string {
  seq += 1
  return `bim-${Date.now().toString(36)}-${seq}`
}

export const bimLine = (text: string, extra: Partial<BimLine> = {}): BimLine => ({ id: lineId(), at: new Date().toISOString(), who: "bim", text, status: "ok", ...extra })
export const executorHolds = () => !!useIngestStore.getState().getPending(BIM_CHAT_SOURCE.channel, BIM_CHAT_ID)
export const executorSend = (text: string, now: Date) => ingestIncomingAsync({ source: BIM_CHAT_SOURCE, text, receivedAt: now.toISOString() }, now)

/** The stage of a turn that is running now, so a model call can say who asked for it. */
export type TurnStage = { stage: string }

/** A model call running in a turn: the stage that asked, the model, and its words so far (empty until it streams). */
export type TurnLive = { stage: string; model: string; text: string }

/** The waiting line's text for a live call, cut to `LIVE_CHARS` from the end so the newest words show. */
export const LIVE_CHARS = 140
export function liveLine(live: TurnLive): string {
  const head = `${live.stage} · ${live.model}`
  if (!live.text) return head
  const words = live.text.length > LIVE_CHARS ? `…${live.text.slice(-LIVE_CHARS)}` : live.text
  return `${head} · ${words}`
}

export type SendOpts = {
  llm?: boolean
  lastBim?: string
  photos?: IncomingAttachment[]
  rec?: TraceRecorder
  turn?: TurnStage
  /** This line EXPLICITLY includes secrets (`secretsAskedFor`). */
  secrets?: boolean
  /** The line had `\secret` spans: lanes read `seen`; only the executor's write gets `said`. */
  raw?: { seen: string; said: string }
  /** This line is one part of a fanned-out line: the `fanout` lane does not read it again. */
  inFanout?: boolean
  /**
   * The swarm's lane nominations for a line (`lib/swarm-vote/`): voters name the lanes with a part of it and
   * `nominate` keeps those at a share. Off unless a caller supplies it, since it asks many small models. The
   * `fanout` lane uses it only for a line its code readers left whole and that has more than one clause.
   */
  nominateLanes?: (text: string) => Promise<{ picked: string[]; fanOut: boolean } | null>
  /** Aborted when the turn passes `TURN_LIMIT_MS`: every stage, lane and executor write after that is refused. */
  signal?: AbortSignal
}
export type LaneCtx = { text: string; now: Date; opts: SendOpts }
