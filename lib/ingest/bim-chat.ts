/**
 * lib/ingest/bim-chat.ts — BIM Chat: the Telegram bot's brain, in the app
 *
 * A typed line goes through `ingestIncomingAsync`, the same executor Telegram
 * uses, on the `simulate` channel with chat id `bim-chat`. That channel skips
 * pairing and dedupe, so the bot's allowlist, poll offset, and Telegram feed
 * are never touched. Rituals, clarify questions, and `undo` keep their own
 * state under this chat id, apart from Telegram and the Settings simulate box.
 *
 * Clarify buttons come from `inlineKeyboardForResult` and map back through
 * `choiceTextFromCallback`, so a tap here sends the same text a Telegram tap
 * does. The transcript is a per-device convenience in `localStorage`
 * (`bimchat-transcript`, no `brain2-` prefix, so it never joins the vault).
 */
import { buildCardsDemo, cardsDemoId, CARDS_DEMO_TITLE, isCardsDemo } from "@/lib/bim-demo/cards"
import { create, type StoreApi } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"
import { linkText } from "@/lib/bim-flow/entity-link"
import { recordRouteVerdict } from "@/lib/bim-flow/route-verdicts"
import { snapshotFromStores } from "@/lib/bim-flow/store-snapshot"
import { groundLine } from "@/lib/bim-flow/chat-lane"
import { answerFlightQuestion } from "@/lib/flight-bimby/ask"
import { addFlightFromInfo } from "@/lib/flight-bimby/file"
import { useTaskStore } from "@/lib/task-store"
import { awardCapturePoints } from "@/lib/capture-points"
import { looksLikeFlightConfirmation } from "@/lib/flight-bimby/extract"
import { mediaAnswer } from "./apply-media"
import { applyTextMirror } from "./apply-text-mirror"
import { applyTripPrep } from "./apply-trip-prep"
import { answerTell, applyTell, setSaidInChat, type TellPending, type TellReply } from "./apply-tell"
import {
  aboutFacts,
  answerFact,
  askedNote,
  looksLikeFactQuestion,
  matchFact,
  parseBareWhen,
  parseInstantStatement,
  parseNoteStatement,
  pruneFacts,
  rememberedText,
  rememberFact,
  toYou,
  type Fact,
} from "./bim-facts"
import { tryResistance, tryResistanceOutcome, tryResistanceWhy, type ResistanceReply } from "./bim-resistance"
import { routable, runSwitchboard, useBimLlmMode, type SwitchboardResult } from "./bim-switchboard"
import { CORRECT_TTL_MS, parseCorrection, whenLabel, type Correction } from "./bim-correct"
import { parseTell } from "./bim-tell"
import { liveFocus, resolveFollowUp, useBimThread } from "./bim-thread"
import { tryHabitAuto, tryHabitPurge, tryHandoff } from "./bimby-handoff"
import { useHabitsStore } from "@/lib/habits-store"
import { habitNamedByStop, readDayStream, sinceDate, type GrammarPiece } from "./bim-grammar"
import { fanoutReasons, planFanout, type FanPart } from "./bim-fanout"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { appUse, appUseText, asksScreenTime, namedApps } from "@/lib/screentime/app-use"
import { answerPlaceFollowUp, answerPlaceVisit, askedPlace, trySavePlaceVisit } from "@/lib/phone-sync/place-ask"
import { screenTimeOngoingDates, syncScreenTime } from "@/lib/screentime/sync"
import { fireCues, parseKeepTodo, parseKeepTodos, takeTidy, TODO_TIDY_SCHEMA, TODO_TIDY_SYSTEM, tryCueCommand, tryKeepCue, undoLastCue, type KeepTodo } from "./bim-keep"
import { undoLastMoney } from "@/lib/finance-bimby/apply"
import { openMoneyQuestion, tryMoney, tryMoneyPhoto } from "@/lib/finance-bimby/run"
import { undoLastFood } from "@/lib/food-bimby/apply"
import { tryFood } from "@/lib/food-bimby/run"
import { tryDayLog } from "@/lib/day-log-bimby/run"
import { tryWeekLog } from "@/lib/week-log-bimby/run"
import { tryRecap, tryRecapReply } from "@/lib/recap-bimby/run"
import { tryFillDay } from "@/lib/tracking-helper/fill-run"
import { isDayStory } from "@/lib/recap-bimby/story"
import { escalate } from "@/lib/bim-flow/crew"
import { tryTimer } from "@/lib/timer-bimby/run"
import { tryListShow, visibleTasks, type ListShow } from "@/lib/list-show-bimby/run"
import { tryItemShow } from "@/lib/item-show-bimby/run"
import { noteItem, tryItemAttrs } from "@/lib/item-show-bimby/attrs"
import { tryWants } from "@/lib/wants-bimby/run"
import { readWantsAsk } from "@/lib/wants-bimby/parse"
import { asksAbout, describeShow } from "@/lib/list-show-bimby/about"
import { tryListButtons } from "@/lib/list-actions-bimby/run"
import { skipListIdsFor } from "@/lib/bim-flow/vault-search"
import { useItemTypeStore } from "@/lib/item-type-store"
import { addReminder } from "@/lib/reminders"
import { CHAT_LANES, runLanes, type ChatLaneId, type LaneBody, type LaneGuard } from "./bim-lanes"
import { isBareGreeting } from "./greeting"
import { BIM_CHAT_AGENT_ID, BIM_CHAT_REV } from "@/lib/agents/adapters/bim-chat"
import { clip, recorder, type EventDraft, type StopReason, type TraceOrigin, type TraceRecorder } from "@/lib/agents/trace"
import { saveTrace } from "@/lib/agents/trace-store"
import { answerTextQuestion, mentionsTexts, namedPeople, TEXTS_ASK_DAYS } from "./bim-texts"
import { readMark } from "./bim-mark"
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall, watchModelCalls, type ModelCallSeen } from "@/lib/bim-flow/ollama"
import { loadTexts } from "@/lib/bim-flow/texts-client"
import { isPhoneWebStorage } from "@/lib/phone-device"
import { ingestIncomingAsync } from "./executor"
import { claimsPeriodSongFollowUp } from "./apply-period-song"
import { makeIngestEventId, useIngestStore } from "./ingest-store"
import { looksLikeVerb, parseMessage } from "./parse-message"
import { readYield } from "@/lib/yield-bimby/read"
import { applyYield } from "@/lib/yield-bimby/apply"
import { isWriteKind, notePhoneWrite } from "./phone-undo"
import { tryRoom } from "@/lib/room-bimby/run"
import { readKitchen, type KitchenContext } from "@/lib/kitchen-bimby/parse"
import { loadKeptVisits } from "@/lib/browser-history-store"
import { cookShow, tryKitchen } from "@/lib/kitchen-bimby/run"
import { trySetup, type SetupReply } from "@/lib/onboard-bimby/run"
import type { BimGo, BimPageId } from "@/lib/bim-go"
import { createChatQueue } from "./chat-queue"
import { isFastBimCommand } from "./bim-fast-command"
import { matchResend, noteRecentSend, recordResendVerdict, resetRecentSendsForTests, type RecentBimSend } from "./bim-resend-verdict"
import { brain2IdeaDuplicate, chatIsAboutBrain2, isBrain2IdeaLine } from "./brain2-chat-idea"
import { askConvoTitle, cleanTitle, RETITLE_AT, yourLineCount, type ConvoTitleBy } from "./bim-chat-title"
import { answerQuickAsk, readQuickAsk, shownQuickKeys, useQuickKeysStore } from "@/lib/bim-quick-keys"
import { tryReport } from "@/lib/report-bimby/run"
import { tryCommands } from "@/lib/commands-bimby/run"
import { liveSessionDeps, trySocial } from "@/lib/social-bimby/run"
import { trySocialFollow } from "@/lib/social-bimby/session"
import { tryStream } from "@/lib/stream-bimby/run"
import { tryLinkBack } from "@/lib/stream-bimby/link-back"
import { catchPlan } from "@/lib/stream-bimby/catches"
import { tryDump } from "@/lib/dump-bimby/run"
import { beforeAppendix, tryBefore } from "@/lib/before-bimby/run"
import { fileListAdd, readFromStore as readListAddFromStore } from "@/lib/list-add-bimby/run"
import { tryListBuild } from "@/lib/list-build-bimby/run"
import { notePassing } from "@/lib/passing-bimby/run"
import { tryGraphTell, tryPersonTell } from "@/lib/graph-bimby/run"
import { tryOwed } from "./bim-owed-run"
import { parsePatternAsk, patternSummaryText, summarize, useThoughtPatternStore } from "@/lib/thought-patterns/store"
import { tryWire } from "@/lib/wire-bimby/run"
import { tryDay } from "@/lib/plan-bimby/day/run"
import { tryToday } from "@/lib/today-bimby/run"
import { answerWeb, looksLikeWebQuestion, takeHome, type WebAnswer } from "@/lib/bim-flow/web-ask"
import type { WebSearch } from "@/lib/bim-flow/web-lane"
import { replyToCard } from "@/lib/report-bimby/card-reply"
import { replyToLine, quoteOf, useLineReply, type LineRef, type Resolution } from "./line-reply"
import { readTodoAmend } from "./todo-amend"
import { LEARN_PROMPT, learnFrom, type FactDraft } from "@/lib/learn-bimby/run"
import { parseLearnedLine, type Learned } from "@/lib/learn-bimby/read"
import { makeLoggedRowsSecret, wholeSecret } from "./make-secret"
import { noteChatGone, noteLinesGone, type KeptConvo } from "@/lib/bim-chat-sync/store"
import type { CardRef } from "@/lib/report-bimby/reply-target"
import { splitAside } from "@/lib/bim-flow/web-lane"
import { answerSelf, asksAttributeDemo, ATTRIBUTE_DEMO_REPLY } from "./bim-self"
import { answerClock, clockRows } from "@/lib/clock-math"
import { useEventStore } from "@/lib/event-store"
import { tryCoach, tryRemind } from "@/lib/coach-bimby/apply"
import { learnFromLine } from "@/lib/coach-bimby/learn"
import { hasSecretSpans, hiddenTexts, secretsMayAnswer, stripSecretSpans, stripSecretsDeep } from "@/lib/secrets"
import { secretsAskedFor, useSecretsStore } from "@/lib/secrets-store"
import { parseCoachAsk } from "@/lib/coach-bimby/read"
import { useMeStore } from "@/lib/coach-bimby/me-store"
import { mayAskGap, nextQuestion } from "@/lib/follow-through/ask"
import { openAskBudget, type AskBudget } from "./ask-budget"
import { observeLine, tryFollowAnswer, tryFollowCommand, type MineSources } from "@/lib/follow-through/run"
import { followLedger } from "@/lib/follow-through/store"
import { useOvercomeStore } from "@/lib/overcome-bimby/store"
import { useReportStore } from "@/lib/report-bimby/store"
import { choiceTextFromCallback, inlineKeyboardForResult } from "./telegram-ui.mjs"
import type { ApplyResult, IncomingAttachment, IngestIntentKind, IngestSource } from "./types"

export const BIM_CHAT_ID = "bim-chat"

/** BIM chat's turns, one at a time in send order. Fast commands skip this queue (see `bim-fast-command.ts`). */
const bimTurns = createChatQueue()
/** Vitest only: artificial delay inside `sendToBim` to assert fast commands finish first. */
let bimTurnDelayMs = 0
export function setBimTurnDelayForTests(ms: number): void {
  bimTurnDelayMs = Math.max(0, ms)
}
export { resetRecentSendsForTests }
/** The longest one turn may hold the queue: well past every lane's own cap (Stream's long reads included). */
export const TURN_LIMIT_MS = 180_000
export const BIM_CHAT_SOURCE: IngestSource = { channel: "simulate", chatId: BIM_CHAT_ID }
const TRANSCRIPT_KEY = "bimchat-transcript"
/** Lines kept per chat on the device. The hub keeps every line (`lib/bim-chat-sync/`). */
export const TRANSCRIPT_CAP = 400
/**
 * Past conversations kept on the device, newest first. The open one is not counted. Archived chats sit past the cap. The hub keeps all.
 * 200, up from 30 on 2026-12-02: at 30 the chats list stopped growing and looked like chats were not saved. A chat is about 9 KB.
 */
export const CONVO_CAP = 200

/** Clarify kinds that are the ladder failing to read a line, not a name to pick or a ritual in progress. */
const RESCUABLE = new Set<string>(["start", "mood", "location"])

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
  /** LLM mode: how the line was routed ("ASK · code · q3 30b-a3b · 4.2s"). */
  route?: string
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
  /** The Wire BIMBY's plan for this line (`lib/wire-bimby/store.ts`); the chat draws it as a card. */
  wireId?: string
  /** The Plan BIMBY's day plan for this line (`lib/plan-bimby/day/store.ts`); the chat draws it as a card. */
  dayId?: string
  /** The Timer BIMBY's timer this reply started or reports on (`lib/timer-bimby/store.ts`); the chat draws its live face. */
  timerId?: string
  /** The List Show BIMBY's list for this reply (`lib/list-show-bimby/run.ts`); the chat draws its items as a card. */
  listShow?: ListShow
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
  /** The Habits BIMBY line this reply came from (`lib/habit-helper/store.ts`); the chat draws its proposals to approve. */
  habitLineId?: string
  /** The turn's Trace (`lib/agents/trace-store.ts`): which lanes were tried, which took it, what it cost. */
  traceId?: string
  /** A reply slot whose turn has not finished: the line is queued or running. The finished reply takes its place. */
  waiting?: boolean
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
export function replyFailed(line: Pick<BimLine, "status" | "route" | "text">): boolean {
  return line.status === "error" || /\b(ask|chat) failed\b/.test(line.route ?? "") || /^The model did not finish\b/.test(line.text)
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
function lineId(): string {
  seq += 1
  return `bim-${Date.now().toString(36)}-${seq}`
}

/**
 * The question BIM last asked about a told fact ("When do you remember last
 * seeing Marilyn?"). In memory only: a reload forgets the question, not the answer.
 */
let pendingTell: TellPending | null = null

export function openTellQuestion(): TellPending | null {
  return pendingTell
}

function tellLine(reply: TellReply): BimLine {
  return {
    id: lineId(),
    at: new Date().toISOString(),
    who: "bim",
    text: reply.text,
    status: reply.status,
    kind: "tell",
  }
}

function logTell(raw: string, reply: TellReply, now: Date): void {
  useIngestStore.getState().appendEvent({
    id: makeIngestEventId(),
    at: now.toISOString(),
    channel: BIM_CHAT_SOURCE.channel,
    chatId: BIM_CHAT_ID,
    raw,
    kind: "tell",
    status: reply.status === "ok" ? "applied" : "clarify",
    summary: reply.summary,
  })
}

/**
 * A pasted flight confirmation (the Flight BIMBY, `lib/flight-bimby/`): every flight in it becomes a
 * Flight item with its booking details and a calendar event, blanks filled from facts and never guessed.
 * Chatter left on the last fact's line ("…now it's time to order…") goes on through the normal path.
 */
async function tryFlights(text: string, now: Date): Promise<BimLine | null> {
  if (!looksLikeFlightConfirmation(text, now)) return null
  const done = await addFlightFromInfo(text, { now })
  if (!done.filed.length) return null
  let reply = done.text
  let status: ApplyResult["status"] = "ok"
  if (done.leftover) {
    const rest = await ingestIncomingAsync({ source: BIM_CHAT_SOURCE, text: done.leftover, receivedAt: now.toISOString() }, now)
    reply = `${reply}\n\n${bimReplyText(rest)}`
    status = rest.status
  }
  useIngestStore.getState().appendEvent({
    id: makeIngestEventId(),
    at: now.toISOString(),
    channel: BIM_CHAT_SOURCE.channel,
    chatId: BIM_CHAT_ID,
    raw: text,
    kind: "tell",
    status: "applied",
    itemIds: done.filed.map((f) => f.taskId),
    summary: `Flights: ${done.filed.map((f) => `${f.draft.from}→${f.draft.to} ${f.status}`).join(", ")}`,
  })
  return { id: lineId(), at: new Date().toISOString(), who: "bim", text: reply, status, kind: "tell" }
}

/**
 * Facts, questions, and widget commands in plain words (`bim-tell.ts`). Runs
 * ahead of the executor, only here: Telegram's ladder is unchanged. An open
 * ritual or clarify question owns the line, and a real command (`log:`, `groc`)
 * is never read as a fact. Null sends the line to the executor.
 */
function tryTell(text: string, now: Date): BimLine | null {
  const executorBusy = useIngestStore.getState().getPending(BIM_CHAT_SOURCE.channel, BIM_CHAT_ID)
  const held = pendingTell
  pendingTell = null
  if (executorBusy) return null
  const mirror = held ? null : applyTextMirror(text)
  if (mirror) {
    logTell(text, mirror, now)
    return tellLine(mirror)
  }
  // Trip prep ("have to do before leaving for New York: pack ..."), and the answer to its open question.
  const trip = applyTripPrep(text, now)
  if (trip) {
    logTell(text, trip, now)
    return tellLine(trip)
  }
  if (looksLikeVerb(text, now)) return null

  let reply: TellReply | null = null
  if (held) reply = answerTell(held, text, now)
  if (!reply) {
    const tell = parseTell(text, now)
    reply = tell ? applyTell(tell, now) : null
  }
  if (!reply) return null
  pendingTell = reply.pending ?? null
  logTell(text, reply, now)
  return tellLine(reply)
}

/**
 * "What was Marilyn talking about in her last text to me?" (`bim-texts.ts`). Answered from the hub's texts, in ROUTER and
 * LLM mode alike; the model only sums up the texts it is handed, and only with LLM on. The iPhone asks the Mac hub.
 */
async function tryTexts(text: string, now: Date, llm: boolean): Promise<BimLine | null> {
  if (!mentionsTexts(text)) return null
  const snap = snapshotFromStores()
  const found = await answerTextQuestion(text, now, {
    snap,
    load: async (people, hideHandles) => {
      const base = isPhoneWebStorage() ? (await import("@/lib/phone-window").then((m) => m.phoneHubRoute())).url : undefined
      if (base === "") return null
      return loadTexts({ days: TEXTS_ASK_DAYS, people, hideHandles, ...(base ? { base } : {}) })
    },
    ...(llm
      ? { model: () => chatCrew().then((crew) => (crew ? { call: ollamaCall(crew.main, AbortSignal.timeout(45_000)), name: crew.main } : null)) }
      : {}),
  })
  if (!found) return null
  return {
    id: lineId(),
    at: new Date().toISOString(),
    who: "bim",
    text: found.text,
    status: "ok",
    route: found.route,
    ...(found.evidence.length ? { evidence: found.evidence } : {}),
    ...(found.choices?.length ? { choices: found.choices } : {}),
  }
}

// ---------------------------------------------------------------- told facts

/**
 * Facts you tell BIM in passing ("Claude limit resets at 2am", "remember that the gate code is 4412"),
 * kept on this device. A moment is trusted only until it passes (`bim-facts.ts`).
 */
export const useBimFactsStore = create<{ facts: Fact[]; set: (facts: Fact[]) => void }>()(
  persist((set) => ({ facts: [], set: (facts) => set({ facts }) }), {
    name: "bimchat-facts",
    storage: createJSONStorage(() => localStorage),
  }),
)

/** After "I don't know", the next bare time ("at 3am") is the answer for this fact. In memory only. */
let awaitingFact: Pick<Fact, "label" | "tokens"> | null = null

function factLine(text: string, extra: Partial<BimLine> = {}): BimLine {
  return { id: lineId(), at: new Date().toISOString(), who: "bim", text, status: "ok", kind: "tell", ...extra }
}

function keepFact(draft: Omit<Fact, "id" | "toldAt">, now: Date): BimLine {
  const store = useBimFactsStore.getState()
  const full = { ...draft, toldAt: now.getTime() }
  store.set(rememberFact(pruneFacts(store.facts, now), full, `fact-${now.getTime().toString(36)}`))
  return factLine(rememberedText(full, now))
}

/**
 * Told facts and questions about them. Runs after `tryTell` and before the router, only in chat. A statement is
 * kept; a question that matches a kept fact is answered from it, with no model. Null leaves the line to the rest.
 */
function tryFact(text: string, now: Date): BimLine | null {
  if (useIngestStore.getState().getPending(BIM_CHAT_SOURCE.channel, BIM_CHAT_ID) || looksLikeVerb(text, now)) return null
  const waiting = awaitingFact
  awaitingFact = null
  if (waiting) {
    const when = parseBareWhen(text, now)
    if (when !== null) return keepFact({ kind: "instant", label: waiting.label, tokens: waiting.tokens, at: when }, now)
  }
  const instant = parseInstantStatement(text, now)
  if (instant) return keepFact(instant, now)
  const note = parseNoteStatement(text)
  if (note) return keepFact(note, now)
  if (!looksLikeFactQuestion(text)) return null
  // What you told the fact lane, and what the Coach BIMBY knows about you ("remember that my name is Ada").
  // Notes about you answer only a question about you or a "who is …?": "how was work?" is not "I work at a bakery".
  const aboutYou = /\b(?:my|i|me|i'm|im)\b/i.test(text) || /^who\b/i.test(text.trim())
  const facts = [...pruneFacts(useBimFactsStore.getState().facts, now), ...(aboutYou ? aboutFacts(useMeStore.getState().notes) : [])]
  const hit = matchFact(facts, text)
  if (!hit) return null
  if (hit.about) return factLine(`${toYou(hit.text ?? hit.label)}.${hit.about === "learned" ? " (I picked that up from chat.)" : ""}`, { route: "FACT · about you · code" })
  const answer = answerFact(hit, now)
  if (answer.state === "unknown" || answer.state === "just-passed") awaitingFact = { label: hit.label, tokens: hit.tokens }
  return factLine(answer.text, { route: "FACT · memory · code" })
}

// ---------------------------------------------------------------- BIM asks you

/**
 * A question BIM put to you: a check-in ("What are you doing right now?") or a
 * fact it could not find in your data. The next plain line answers it and is
 * filed as `doing:`, `mood:`, or a log line naming the question, so the answer
 * is evidence next time. `skip` drops it; a real command drops it and runs.
 * In memory only, like the tell question.
 */
export type AskBack = { kind: "doing" | "mood" | "fact"; question: string }
let pendingAsk: AskBack | null = null

export function openAskBack(): AskBack | null {
  return pendingAsk
}

export const CHECK_INS: { kind: "doing" | "mood"; question: string; choices: string[] }[] = [
  { kind: "doing", question: "What are you doing right now?", choices: [] },
  { kind: "mood", question: "How are you feeling right now?", choices: ["good", "okay", "tired", "anxious", "sad"] },
]
const SKIP: BimChoice = { label: "skip", text: "skip" }
const CHECKIN_KEY = "bimchat-checkin-at"
/** BIM checks in on its own when the chat opens this long after the last check-in. */
export const CHECKIN_EVERY_MS = 2 * 60 * 60 * 1000

function lastCheckIn(): { at: number; kind?: string } {
  try {
    const raw = localStorage.getItem(CHECKIN_KEY)
    return raw ? (JSON.parse(raw) as { at: number; kind?: string }) : { at: 0 }
  } catch {
    return { at: 0 }
  }
}

/** The check-in line, and BIM now waits for its answer. Alternates doing and mood unless `kind` is given. */
export function checkInLine(kind?: "doing" | "mood", now = new Date()): BimLine {
  const prev = lastCheckIn().kind
  const pick = CHECK_INS.find((c) => c.kind === kind) ?? CHECK_INS.find((c) => c.kind !== prev) ?? CHECK_INS[0]!
  pendingAsk = { kind: pick.kind, question: pick.question }
  try {
    localStorage.setItem(CHECKIN_KEY, JSON.stringify({ at: now.getTime(), kind: pick.kind }))
  } catch {}
  return {
    id: lineId(),
    at: now.toISOString(),
    who: "bim",
    text: pick.question,
    status: "needs_clarify",
    choices: [...pick.choices.map((c) => ({ label: c, text: c })), SKIP],
  }
}

/** True when BIM should check in now: long enough since the last one and nothing else is open. */
export function checkInDue(now = new Date()): boolean {
  if (pendingAsk || pendingTell || useIngestStore.getState().getPending(BIM_CHAT_SOURCE.channel, BIM_CHAT_ID)) return false
  return now.getTime() - lastCheckIn().at >= CHECKIN_EVERY_MS
}

function askLine(text: string, extra: Partial<BimLine> = {}): BimLine {
  return { id: lineId(), at: new Date().toISOString(), who: "bim", text, ...extra }
}

/** The line that answers BIM's open question, filed as what was asked; null when nothing is open or the line is a command. */
async function answerAskBack(text: string, now: Date): Promise<BimLine | null> {
  const held = pendingAsk
  if (!held) return null
  pendingAsk = null
  if (/^(skip|no|nah|not now|pass)$/i.test(text.trim())) {
    return askLine(held.kind === "fact" ? "Okay. I will say I do not know if you ask again." : "Okay, skipped.", { status: "ok" })
  }
  // A command or a new question is not the answer: drop the question and run the line.
  if (looksLikeVerb(text, now) || /\?\s*$/.test(text)) return null
  if (held.kind === "fact") {
    // A time is kept as a moment; anything else is kept as the answer to the question, so it is asked once.
    const kept = parseInstantStatement(text, now) ?? askedNote(held.question, text)
    if (kept) keepFact(kept, now)
  }
  const line =
    held.kind === "doing" ? `doing: ${text}` : held.kind === "mood" ? `mood: ${text}` : `log: ${text} (answer to "${held.question}")`
  const result = await ingestIncomingAsync({ source: BIM_CHAT_SOURCE, text: line, receivedAt: now.toISOString() }, now)
  const choices = bimChoices(result)
  return askLine(held.kind === "fact" && result.status === "ok" ? `Saved. I will know it next time.\n${bimReplyText(result)}` : bimReplyText(result), {
    status: result.status,
    kind: result.kind,
    ...(choices.length ? { choices } : {}),
  })
}

/**
 * The notes could not answer a question that is not about you ("how do I convert Celsius to Fahrenheit?"): look it
 * up on the web instead of saying "I don't know" and asking you. A question with "I/my", a time, or anything the
 * vault knows by name in it is about your own data and still asks you. Null keeps the "I don't know" line; so does a failed search.
 */
async function webInstead(board: SwitchboardResult, question: string, now: Date, secrets = false): Promise<BimLine | null> {
  if (!board.answer || !UNSURE.has(board.answer.confidence) || !/\?\s*$/.test(question.trim())) return null
  const g = groundLine(snapshotFromStores(), question, now)
  if (g.self || g.timed || g.mentions.length) return null
  try {
    const web = await answerWeb(question, now, { llm: true, turns: earlierTurns(question, secrets, WEB_TURNS) })
    if (web.askedHome || /^I could not search the web/.test(web.text)) return web.askedHome ? webLine(web) : null
    return bimLine(web.text, { route: `${board.route} · notes unsure → ${web.route}`, kind: "tell", ...(web.evidence.length ? { evidence: web.evidence } : {}) })
  } catch {
    return null
  }
}

/** How far back a web question looks for what "that" means: asking it again three times must not push the recipe out. */
const WEB_TURNS = 24

/** Confidence too low to say: BIM says it does not know and asks you instead. */
const UNSURE = new Set(["none", "low"])

/**
 * True when a passphrase is set and a secret the reply did not read shares a topic word with the question
 * (`secretsMayAnswer`). Only then is "secrets are off" the honest reason BIM does not know.
 */
function secretsKept(question: string): boolean {
  if (!useSecretsStore.getState().record) return false
  return secretsMayAnswer(question, hiddenTexts(snapshotFromStores(true)))
}

/**
 * The Ask lane's answer as a chat line. `secrets` is whether this line included them (`secretsAskedFor`).
 * - Secrets off and BIM does not know: it says the secrets were not read, and does not ask you to tell it again.
 * - Secrets on and the answer stands on a secret span: the whole answer is a secret span, so the line is gone
 *   from chat while the switch is off (`use-bim-chat.ts` drops a line that masking left empty).
 */
function answerLine(board: SwitchboardResult, question: string, secrets = false): BimLine {
  const answer = board.answer!
  const unsure = UNSURE.has(answer.confidence)
  const locked = unsure && !secrets && secretsKept(question)
  if (unsure && !locked) pendingAsk = { kind: "fact", question }
  const fromSecrets = secrets && answer.evidence.some(hasSecretSpans)
  const text = locked
    ? "I don't know from what I can see. Secrets are off, so I did not read your secret notes. Turn on Include secrets in answers and ask again."
    : unsure
      ? `I don't know. ${answer.text}\n\nDo you know? Tell me and I'll keep it, so I know next time. (skip to leave it)`
      : fromSecrets
        ? `\\secret ${answer.text} \\secret`
        : answer.text
  return {
    id: lineId(),
    at: new Date().toISOString(),
    who: "bim",
    text,
    status: unsure && !locked ? "needs_clarify" : "ok",
    route: board.route,
    ...(answer.evidence.length ? { evidence: answer.evidence } : {}),
    ...(unsure && !locked ? { choices: [SKIP] } : {}),
  }
}

/**
 * The chat lane replied (`lib/bim-flow/chat-lane.ts`). Nothing was filed and no key is offered: a key under every
 * reply pushed you to file what you only said. "just log it" (typed) still files your own words; the model's words
 * are never filed. A reply with no data behind it says it is general. _2026-12-01:_ what your own line said worth
 * keeping (a dated fact, an idea, a to-do: `catches`) is proposed on a card under the reply; nothing files before Accept.
 */
function chatLine(board: SwitchboardResult, text: string, now: Date): BimLine {
  const chat = board.chat!
  const plan = chat.catches?.length ? catchPlan(text, now, chat.catches) : null
  if (plan) useReportStore.getState().put(plan)
  return {
    id: lineId(),
    at: new Date().toISOString(),
    who: "bim",
    text: chat.text,
    status: "ok",
    route: board.route,
    ...(chat.general ? { general: true } : {}),
    ...(chat.evidence.length ? { evidence: chat.evidence } : {}),
    ...(plan ? { reportId: plan.id } : {}),
  }
}

/** How long after a list was shown "what are they about?" still means it. */
const LIST_REF_MS = 30 * 60 * 1000

/**
 * The list BIM showed (or described) in one of its last three replies before this line, while fresh: what "they"
 * in "what are they about mostly?" means.
 */
function recentListShow(text: string, now: Date): ListShow | null {
  const all = convoLinesWhere((ls) => ls.some((l, i) => l.who === "you" && l.text === text && ls[i + 1]?.waiting))
  const mine = all.findIndex((l, i) => l.who === "you" && l.text === text && all[i + 1]?.waiting)
  const before = (mine >= 0 ? all.slice(0, mine) : all).filter((l) => l.who === "bim" && !l.waiting).slice(-3).reverse()
  for (const l of before) {
    const show = l.listShow ?? l.listRef
    if (show && now.getTime() - new Date(l.at).getTime() <= LIST_REF_MS) return show
  }
  return null
}

/** A chat named for buying food: "grocery and cooking", "Trader Joe's run", "shopping list". */
const GROCERY_NAME = /\b(?:grocer(?:y|ies)|shopping|shop|store|market|costco|trader joe'?s|pantry|restock)\b/i
/** A chat named for making food: "cooking", "dinner ideas", "meal prep", "recipes", "baking". */
const COOK_NAME = /\b(?:cook|cooking|kitchen|recipes?|food|meals?|meal prep|dinner|lunch|breakfast|baking|bake)\b/i

/** How long a run of kitchen lines makes the next short line a kitchen line too. */
const KITCHEN_CTX_MS = 30 * 60 * 1000

/** The chat that holds this line (the open one, else a past one), and its name. */
function convoOfLine(text: string): { id: string; title: string; lines: BimLine[] } {
  const s = useBimChatStore.getState()
  const holds = (ls: BimLine[]) => ls.some((l, i) => l.who === "you" && l.text === text && ls[i + 1]?.waiting)
  if (holds(s.lines) || !s.past.some((c) => holds(c.lines))) return { id: s.openId, title: s.openMeta.titleBy ? s.openMeta.title : "", lines: s.lines }
  const c = s.past.find((x) => holds(x.lines))!
  return { id: c.id, title: c.titleBy ? c.title : "", lines: c.lines }
}

/**
 * What the chat around a line says, for the Kitchen BIMBY: "carrots over whipped feta" after a run of cooking lines
 * is an idea, "with hot honey and cashews" adds to it, and "I made it like a week ago" answers the recipe asked.
 */
function kitchenContext(text: string, now: Date): KitchenContext {
  const convo = convoOfLine(text)
  const mine = convo.lines.findIndex((l, i) => l.who === "you" && l.text === text && convo.lines[i + 1]?.waiting)
  const before = (mine >= 0 ? convo.lines.slice(0, mine) : convo.lines).filter((l) => !l.waiting && now.getTime() - new Date(l.at).getTime() <= KITCHEN_CTX_MS).slice(-6)
  const replies = before.filter((l) => l.who === "bim")
  const named = { grocery: GROCERY_NAME.test(convo.title), cook: COOK_NAME.test(convo.title) }
  const kitchen = named.grocery || named.cook || replies.some((l) => l.route?.startsWith("KITCHEN"))
  const last = replies.at(-1)
  const lastIdea = !!last?.route?.startsWith("KITCHEN · cooking")
  // The last Kitchen reply says which way the chat is going; else the chat's name, when it names one side only.
  const lastKitchen = replies.filter((l) => l.route?.startsWith("KITCHEN")).at(-1)?.route ?? ""
  const lean: KitchenContext["lean"] = /^KITCHEN · (?:grocery|store|online|recall · (?:grocery|store))/.test(lastKitchen)
    ? "grocery"
    : /^KITCHEN · (?:cooking|recipe|recall · (?!grocery|store))/.test(lastKitchen)
      ? "cook"
      : named.grocery !== named.cook
        ? named.grocery ? "grocery" : "cook"
        : undefined
  const asked = last?.route?.startsWith("KITCHEN · recipe") ? before.filter((l) => l.who === "you").at(-1)?.text : undefined
  const recipe = asked ? readKitchen(asked) : null
  return { kitchen, lastIdea, ...(lean ? { lean } : {}), ...(recipe?.kind === "recipe" ? { lastRecipe: recipe.dish } : {}) }
}

/** "rename this conversation "grocery and cooking"", "call this chat cooking". */
const RENAME_CHAT = /^(?:please\s+)?(?:rename|retitle|name|call|title)\s+(?:this|the|our)\s+(?:conversation|chat|convo|thread)\s+(?:to\s+|as\s+)?["“'‘]?(.+?)["”'’]?\s*[.!]*$/i

/** The turns before this line, oldest first, for the chat lane. The line being sent is already last in the transcript. */
function earlierTurns(text: string, secrets = false, count = 8): { who: "you" | "bim"; text: string }[] {
  // Up to this line's own turn: lines sent after it (queued) and reply slots still waiting are not context.
  const all = convoLinesWhere((ls) => ls.some((l, i) => l.who === "you" && l.text === text && ls[i + 1]?.waiting))
  const mine = all.findIndex((l, i) => l.who === "you" && l.text === text && all[i + 1]?.waiting)
  const before = (mine >= 0 ? all.slice(0, mine) : all.filter((l, i) => !(i === all.length - 1 && l.who === "you" && l.text === text))).filter((l) => !l.waiting)
  return before.slice(-count).map((l) => ({ who: l.who, text: secrets ? l.text : stripSecretSpans(l.text) }))
}

function resistanceLine(r: ResistanceReply, tag = false): BimLine {
  return { id: lineId(), at: new Date().toISOString(), who: "bim", text: r.text, status: "ok", route: r.route, ...(r.choices.length ? { choices: r.choices } : {}), ...(tag ? { tag: "resistance" as const } : {}) }
}

/** The Ask lane ran and failed: say so plainly instead of handing the question to the ladder. */
function failedLine(board: SwitchboardResult): BimLine {
  return askLine(`I tried to look that up in your data, but the model run failed (${board.failed}). Ask again in a minute.`, {
    status: "error",
    route: board.route,
  })
}

const NO_MODELS =
  "I can't reach the local models (Ollama on the Mac), so I can't look that up right now. Turn LLM off to use plain routing, or send log: and the line to file it."

/**
 * The thread (`bim-thread.ts`): a short follow-up to the last question ("and last week?", "what about
 * Carl?", "where did she go?") becomes the whole question, in code, before any lane reads it. An open
 * question owns the line instead; a new question is the one thing that may follow BIM's "Do you know?".
 */
function followUp(text: string, now: Date) {
  const focus = liveFocus(now)
  if (!focus || pendingTell || awaitingFact) return null
  if (pendingAsk && !/\?\s*$/.test(text)) return null
  if (useIngestStore.getState().getPending(BIM_CHAT_SOURCE.channel, BIM_CHAT_ID)) return null
  let snap: ReturnType<typeof snapshotFromStores> | null = null
  return resolveFollowUp(text, focus, (t) => linkText((snap ??= snapshotFromStores()), t, { kind: "person" }))
}

/**
 * One line from you. Never throws. A follow-up is made whole from the thread first; the reply carries
 * `readAs` so you can see what BIM took it to mean. Any question becomes the thread's new focus.
 */
export async function sendToBim(
  text: string,
  now = new Date(),
  opts: { llm?: boolean; lastBim?: string; photos?: IncomingAttachment[]; origin?: TraceOrigin; about?: CardRef; line?: LineRef & { pair?: string }; search?: WebSearch; chatId?: string; learned?: { query: string } } = {},
): Promise<BimLine> {
  // Secret spans (`docs/SECRETS.md`): unless this line EXPLICITLY includes secrets (passphrase typed), every reader
  // of the turn — router, lanes, patterns, cues, follow-through, learning, the Trace — gets the line with its
  // `\secret` spans cut out. Only the executor's write keeps your exact words (`raw`), so the span stays in the
  // vault for a later unlocked read and the covert tallies.
  const raw = text
  if (raw.trim() || opts.photos?.length) {
    awardCapturePoints("capture.messagePoints", `bim-msg:${now.toISOString()}:${Math.random().toString(36).slice(2, 8)}`, (raw.trim() || "Photo to BIM").slice(0, 80), now)
  }
  const secrets = secretsAskedFor(raw)
  if (!secrets && hasSecretSpans(raw)) {
    text = stripSecretSpans(raw)
    if (!text.trim()) return keepSecretOnly(raw, now)
  }
  const kept = { secrets, ...(text !== raw ? { raw: { seen: text, said: raw } } : {}) }
  // One Trace for the whole turn, the follow-through read and the cues included. Every model call made while the
  // turn runs is an event of its own, named by the stage that asked (`turn.stage`), so `cost.calls` is the real count.
  const rec = recorder({ blueprint: { id: BIM_CHAT_AGENT_ID, rev: BIM_CHAT_REV }, input: text, origin: opts.origin ?? "app" })
  const turn: TurnStage = { stage: "correct" }
  const unwatch = watchModelCalls((call) => rec.add(modelEvent(call, turn.stage, rec.clock())))
  const newestBefore = useIngestStore.getState().events[0]?.id
  const pendingResend = !opts.photos?.length ? matchResend(text, now) : null
  const fastTurn = !opts.photos?.length && isFastBimCommand(text, now)
  if (bimTurnDelayMs && !fastTurn) await new Promise<void>((done) => setTimeout(done, bimTurnDelayMs))
  let learn = false
  const close = (line: BimLine): BimLine => {
    try {
      const stop: StopReason = line.status === "error" ? "error" : line.status === "needs_clarify" ? "needs-person" : "done"
      const proposals = line.reportId || line.wireId || line.dayId || line.habitLineId || line.onboardId ? 1 : 0
      const trace = rec.finish(stop, { text: line.text, proposals, wrote: writesSince(newestBefore).map((e) => e.kind ?? "write") })
      saveTrace(secrets ? trace : stripSecretsDeep(trace))
    } catch {}
    return { ...line, traceId: rec.id }
  }
  try {
    // A paste of what you learned, after the Google key on a line (`lib/learn-bimby/`), or a line that starts "learned:".
    const learned = opts.photos?.length ? null : opts.learned ? { query: opts.learned.query, body: text } : parseLearnedLine(text)
    if (learned) {
      turn.stage = "learn"
      const t0 = rec.clock()
      const kept = await learnFrom(learned.body, learned.query, now, { remember: rememberLearned, ...(opts.llm ? { modelRead: learnModelRead } : {}) }).catch(() => null)
      rec.add({ kind: "tool-call", actor: "learn", status: kept ? "ok" : "pass", t0 })
      if (kept) return close(bimLine(kept.text, { route: kept.route, kind: "tell" as BimLine["kind"] }))
      turn.stage = "correct"
    }
    // A line sent as a reply to one change on a card goes to the Card Reply BIMBY first (`lib/report-bimby/card-reply.ts`).
    if (opts.about) {
      turn.stage = "card-reply"
      const t0 = rec.clock()
      const replied = await replyToCard(text, opts.about, now, { search: opts.search }).catch(() => null)
      rec.add({ kind: "tool-call", actor: "card-reply", status: replied ? "ok" : "pass", t0 })
      if (replied) return close(bimLine(replied.text, { route: replied.route, ...(replied.reportId ? { reportId: replied.reportId } : {}), ...(replied.evidence?.length ? { evidence: replied.evidence } : {}) }))
      turn.stage = "correct"
    }
    // A line sent as a reply to an earlier chat line (right-click → Reply to): a to-do that line made may be done or
    // dropped (`line-reply.ts`). Anything else goes on through the chat with the quoted line as what it answers.
    if (opts.line) {
      turn.stage = "line-reply"
      const t0 = rec.clock()
      const replied = await replyToLine(text, opts.line, now, opts.llm ? resolveGate : undefined).catch(() => null)
      rec.add({ kind: "tool-call", actor: "line-reply", status: replied ? "ok" : "pass", t0 })
      if (replied) return close(bimLine(replied.text, { route: replied.route, kind: "todo-today" as BimLine["kind"] }))
      opts = { ...opts, lastBim: opts.line.who === "bim" ? opts.line.text : opts.line.pair ?? opts.lastBim }
      turn.stage = "correct"
    }
    // The next line after BIM filed a to-do can amend it without Reply to: not today, a price, a list.
    if (!opts.line && opts.lastBim && readTodoAmend(text)) {
      turn.stage = "line-reply"
      const t0 = rec.clock()
      const replied = await replyToLine(text, { id: "last-bim", who: "bim", text: opts.lastBim }, now).catch(() => null)
      rec.add({ kind: "tool-call", actor: "line-reply", status: replied ? "ok" : "pass", t0, note: "last-bim" })
      if (replied) return close(bimLine(replied.text, { route: replied.route, kind: "todo-today" as BimLine["kind"] }))
      turn.stage = "correct"
    }
    // The Setup BIMBY (`lib/onboard-bimby/`): while setup runs it owns every line in its own chat (`opts.chatId`), ahead
    // of corrections, the thread and the lanes. Other chats are never caught in it, so "no" is never a correction and an answer is never logged. It also takes "setup" and tours.
    if (!opts.photos?.length) {
      turn.stage = "setup"
      const t0 = rec.clock()
      const set = trySetup(text, now, opts.chatId)
      if (set) {
        rec.add({ kind: "tool-call", actor: "setup", status: "ok", t0, note: set.route })
        return close(setupLine(set))
      }
      turn.stage = "correct"
    }
    const routed = await routeToBim(text, now, { ...opts, ...kept, rec, turn }, newestBefore, pendingResend)
    // One question per turn, granted by the switchboard: the reply's own question spends it, and none is granted on a
    // filing or an urgent line (`ask-budget.ts`, `docs/AGENT_LAB_TEST_PROPOSAL.md` Architecture 2).
    const budget = openAskBudget(routed, text)
    turn.stage = "follow-through"
    let t0 = rec.clock()
    const line = await followed(routed, text, now, opts, budget)
    rec.add({ kind: "tool-call", actor: "follow-through", status: line === routed ? "pass" : "ok", t0, ...(budget.refused.length ? { note: `ask refused: ${budget.refused.map((r) => `${r.lane} (${r.why})`).join(", ")}` } : {}) })
    // BIM learns lasting things about you from what you say, after the reply, off the turn (`lib/coach-bimby/learn.ts`).
    // Started in `finally`, once this turn's Trace stops counting model calls.
    learn = !!opts.llm && !opts.photos?.length && line.status !== "error" && !/^(ME|COACH|REMIND)\b/.test(line.route ?? "")
    // A cue (“remind me if I'm thinking about ordering food”) is checked against every line, after BIM has answered it.
    if (opts.photos?.length || line.status === "error" || /^(KEEP|CORRECT)/.test(line.route ?? "")) return close(line)
    // Things said in passing ("spent a few hrs building playlists", "Carl gets home 2pm") go on today's Tracking
    // notes (`lib/passing-bimby/`), unless this turn already filed tracking or the stream card is proposing it.
    turn.stage = "passing"
    t0 = rec.clock()
    const filedTracking = writesSince(newestBefore).some((e) => TRACKING_KINDS.has(String(e.kind)))
    // A card about a person (PERSON, GRAPH) is about who they are, not what you did today: "been dating ever since" is no activity.
    // A kitchen line (KITCHEN) is filed whole: "… ok go tomorrow" became "Can get, about 1 PM" on Tracking.
    // A recap correction is about that day. Passing used to shred it onto today ("least · pick up the").
    const passing = filedTracking || /^(STREAM|PERSON|GRAPH|KITCHEN|RECAP|YIELD)/.test(line.route ?? "") || line.status === "needs_clarify" ? null : notePassing(text, now)
    rec.add({ kind: "tool-call", actor: "passing", status: passing ? "ok" : "pass", t0, ...(passing ? { note: `${passing.notes.length} note(s) on ${passing.date}` } : {}) })
    const said = passing ? { ...line, text: `${line.text}\n\n${passing.reply}` } : line
    turn.stage = "cues"
    t0 = rec.clock()
    try {
      const cued = await fireCues(text, now, opts.llm ? cueGate : undefined)
      rec.add({ kind: "tool-call", actor: "cues", status: cued ? "ok" : "pass", t0 })
      return close(cued ? { ...said, text: `${said.text}\n\n${cued.text}`, ...(said.choices?.length ? {} : { choices: cued.choices }) } : said)
    } catch {
      rec.add({ kind: "tool-call", actor: "cues", status: "error", t0 })
      return close(said)
    }
  } finally {
    unwatch()
    if (learn) void learnQuietly(text, now)
  }
}

/** A Setup BIMBY reply as a chat line. Its card is drawn on the newest line that carries it (`onboard-card.tsx`). */
export function setupLine(set: SetupReply): BimLine {
  return bimLine(set.text, {
    route: set.route,
    kind: "tell",
    ...(set.status ? { status: set.status } : {}),
    ...(set.choices?.length ? { choices: set.choices } : {}),
    ...(set.onboardId ? { onboardId: set.onboardId } : {}),
    ...(set.go?.length ? { go: set.go } : {}),
    ...(set.goNow ? { goNow: set.goNow } : {}),
  })
}

/**
 * A line that is all secret: nothing reads it. It is filed as written (`log:` through the executor) so it waits in
 * the vault for an unlocked read, and BIM says only that it was kept.
 */
async function keepSecretOnly(raw: string, now: Date): Promise<BimLine> {
  try {
    const result = await executorSend(`log: ${raw}`, now)
    return bimLine("Kept.", { status: result.status === "error" ? "error" : "ok", kind: result.kind, route: "SECRET · code" })
  } catch (error) {
    return bimLine(`Error: ${error instanceof Error ? error.message : String(error)}`, { status: "error" })
  }
}

/**
 * The Coach BIMBY's quiet read of one line, on the main model (the 3B returned nothing for "i'm a freelance
 * illustrator and my sister dana is visiting"; the 14B kept both and nothing from moods or errands). Never throws,
 * never holds the turn.
 */
async function learnQuietly(text: string, now: Date): Promise<void> {
  try {
    const crew = await chatCrew()
    if (!crew) return
    const model = crew.main
    await learnFromLine(text, ollamaCall(model, AbortSignal.timeout(180_000), { background: true }), model, now)
  } catch {
    /* learning is a bonus */
  }
}

/** The stage of a turn that is running now, so a model call can say who asked for it. */
type TurnStage = { stage: string }

/** A model call as a Trace event: `t0` is when it started, the note says why it took that long (load, prompt, answer). */
function modelEvent(call: ModelCallSeen, actor: string, at: number): EventDraft {
  const parts = [call.task]
  if (call.cached) parts.push("cached")
  if (call.loadMs) parts.push(`load ${call.loadMs}ms`)
  if (call.promptMs) parts.push(`prompt ${call.promptMs}ms`)
  if (call.evalMs) parts.push(`answer ${call.evalMs}ms`)
  if (call.error) parts.push(call.error)
  return {
    kind: "model-reply",
    actor,
    model: call.model,
    status: call.ok ? "ok" : "error",
    t0: Math.max(0, at - call.ms),
    t1: at,
    note: parts.join(" · "),
    data: { ...(call.loadMs !== undefined ? { loadMs: call.loadMs } : {}), ...(call.promptMs !== undefined ? { promptMs: call.promptMs } : {}), ...(call.evalMs !== undefined ? { evalMs: call.evalMs } : {}), ...(call.cached ? { cached: true } : {}), ...(call.system ? { system: clip(call.system, 4000) } : {}), ...(call.user ? { user: clip(call.user, 4000) } : {}), ...(call.output !== undefined ? { output: clip(call.output, 3000) } : {}) },
  }
}

/** The Line Reply BIMBY's one model read when code is unsure: does this reply say the to-do is done, dropped, or neither? */
/** The Learn BIMBY's facts go in with the ones you tell BIM. Undo puts the list back. */
function rememberLearned(facts: FactDraft[]): { undo: () => void; redo: () => void } | null {
  if (!facts.length) return null
  const store = useBimFactsStore.getState()
  const before = store.facts
  const now = new Date()
  let next = pruneFacts(before, now)
  facts.forEach((f, i) => {
    next = rememberFact(next, { ...f, toldAt: now.getTime() }, `fact-${now.getTime().toString(36)}-l${i}`)
  })
  store.set(next)
  const after = next
  return { undo: () => useBimFactsStore.getState().set(before), redo: () => useBimFactsStore.getState().set(after) }
}

/** With LLM on, the main local model reads the paste too (`LEARN_PROMPT`). Null when no model answers. */
async function learnModelRead(text: string, topic: string): Promise<Partial<Learned> | null> {
  const crew = await chatCrew().catch(() => null)
  if (!crew) return null
  const out = await ollamaCall(crew.main)({ system: LEARN_PROMPT.system, user: `Topic: ${topic}\n\n${text.slice(0, 6000)}`, schema: LEARN_PROMPT.schema, maxTokens: 1200 })
  return out && typeof out === "object" ? (out as Partial<Learned>) : null
}

async function resolveGate(reply: string, todo: string): Promise<Resolution | "neither" | null> {
  const crew = await chatCrew().catch(() => null)
  if (!crew) return null
  const prompt = {
    system: 'A to-do and a reply the user wrote about it. Say "done" if the reply says it is done or no longer needs doing because it happened, "dropped" if they no longer want or need to do it, else "neither".',
    user: `To-do: ${todo}\nReply: ${reply}`,
    schema: { type: "object", properties: { status: { type: "string", enum: ["done", "dropped", "neither"] } }, required: ["status"] },
    maxTokens: 20,
  }
  const asked = escalate<{ status?: string }>(ollamaCall(crew.main), crew.gate.length ? crew.gate : [crew.main], prompt, () => null)
  const slow = new Promise<null>((resolve) => setTimeout(() => resolve(null), 20_000))
  const got = await Promise.race([asked, slow])
  const status = got?.out?.status
  return status === "done" || status === "dropped" || status === "neither" ? status : null
}

/** One yes/no to a small model: is this line the situation a cue waits for? No model, a slow one or a throw means no. */
async function cueGate(prompt: { system: string; user: string; schema: Record<string, unknown> }): Promise<boolean> {
  const crew = await chatCrew().catch(() => null)
  if (!crew) return false
  const asked = escalate<{ fits?: boolean }>(ollamaCall(crew.main), crew.gate.length ? crew.gate : [crew.main], { ...prompt, maxTokens: 20 }, () => null)
  const slow = new Promise<null>((resolve) => setTimeout(() => resolve(null), 20_000))
  const got = await Promise.race([asked, slow])
  return got?.out?.fits === true
}

/** The follow-through ledger's read of a plain line, and its one-tap question. */
async function followed(line: BimLine, text: string, now: Date, opts: { photos?: IncomingAttachment[] }, budget: AskBudget = openAskBudget(line, text)): Promise<BimLine> {
  if (opts.photos?.length || line.wireId || line.dayId || line.reportId || line.choices?.length || line.status === "needs_clarify" || line.status === "error" || /^(STREAM|FOLLOW|DAY|SOCIAL|TODAY|RECAP)/.test(line.route ?? "") || isDayStory(text)) return line
  // A plain line of the stream (and a status report) is still read into the follow-through ledger, by rules, and its gap asked in one tap.
  try {
    if (!observeLine(text, now)) return line
    // Rating a plan step ("how much do you want to?") belongs to a plan you filed, not to any line that sounds like the future.
    const q = nextQuestion(followLedger(), now)
    if (q?.kind === "pull" || q?.kind === "push") return line
    // Only on a plain log, at most once an hour: four grocery adds in a row each ended in it. Then the turn's budget
    // decides: none on a filing, none on an urgent line ("it's storming so bad i need to go save little biscuit").
    if (!q || !mayAskGap(line, q.text, allBimLines().filter((l) => l.who === "bim").slice(-20), now)) return line
    if (!budget.request("follow-through")) return line
    return { ...line, text: `${line.text}\n\n${q.text}`, choices: q.choices }
  } catch {
    return line
  }
}

/** What the app already holds that the follow-through ledger can be read from. */
function mineSources(): MineSources {
  const said = allBimLines().filter((l) => l.who === "you").map((l) => ({ text: l.text, at: l.at }))
  const plans = Object.values(useReportStore.getState().plans).map((p) => ({ text: stripSecretSpans(p.text), at: p.at }))
  return { texts: [...plans, ...said], overcome: useOvercomeStore.getState().log }
}

// ---------------------------------------------------------------- corrections

/**
 * The turn a correction would be about: what you sent, when, how BIM took it, and the executor line it
 * filed (if it filed one). In memory only: after a reload there is no last turn, so "no, yesterday" is a line again.
 */
type LastTurn = {
  said: string
  /** When the turn was sent; a correction must come soon after this. */
  sentAt: Date
  /** The time the write carries: the send time, or where a correction moved it. "At 3pm" keeps this day. */
  at: Date
  route?: string
  filed?: string
  filedAs?: string
}
let lastTurn: LastTurn | null = null

const executorSend = (text: string, now: Date) => ingestIncomingAsync({ source: BIM_CHAT_SOURCE, text, receivedAt: now.toISOString() }, now)
const correctLine = (text: string, extra: Partial<BimLine> = {}): BimLine => ({ id: lineId(), at: new Date().toISOString(), who: "bim", text, status: "ok", route: "CORRECT · code", ...extra })
const tookAs = (turn: LastTurn) => (turn.route?.split(" · ")[0] ?? "ladder").toLowerCase()

/** Undo the last write through the executor's own `undo`. False when something else changed since, so nothing was undone. */
async function undoLast(now: Date): Promise<boolean> {
  const result = await executorSend("undo", now)
  return /^Undid\b/.test(bimReplyText(result))
}

const CANT_UNDO = "I could not undo it: something else changed after that line, so I left everything as it is."

/**
 * The `correct` lane (`bim-correct.ts`): the line fixes BIM's last turn. Runs first, in code, and only when there
 * is a fresh last turn and nothing else is open. Null means the line is not a correction.
 */
async function tryCorrect(text: string, now: Date, opts: SendOpts): Promise<BimLine | null> {
  const turn = lastTurn
  if (!turn || now.getTime() - turn.sentAt.getTime() > CORRECT_TTL_MS || now.getTime() < turn.sentAt.getTime()) return null
  if (pendingAsk || pendingTell || awaitingFact || openMoneyQuestion() || useIngestStore.getState().getPending(BIM_CHAT_SOURCE.channel, BIM_CHAT_ID)) return null
  const fix: Correction | null = parseCorrection(text, turn.at)
  if (!fix) return null
  // A money write or a cue is not an executor line, so it is taken back by the lane that made it.
  if (/^MONEY · (?:spend|earning|debt|settle|perk|verdict|receipt)/.test(turn.route ?? "")) {
    if (fix.kind === "undo") {
      lastTurn = null
      return correctLine(undoLastMoney(now) ?? "There is nothing recent of the Financial BIMBY's to undo.")
    }
    if (fix.kind === "when" && /^MONEY · (?:spend|earning)/.test(turn.route ?? "")) {
      if (fix.at.getTime() > now.getTime()) return correctLine(`${whenLabel(fix.at)} has not happened yet, so I left it where it is.`)
      if (!undoLastMoney(now)) return correctLine(CANT_UNDO, { status: "error" })
      const again = await tryMoney(turn.said, fix.at, { call: null })
      lastTurn = { ...turn, sentAt: now, at: fix.at }
      return correctLine(`Moved to ${whenLabel(fix.at)}.\n${again?.text ?? ""}`)
    }
    if (fix.kind !== "leave") return null
  }
  if (/^FOOD · logged/.test(turn.route ?? "") && fix.kind === "undo") {
    lastTurn = null
    return correctLine(undoLastFood(now) ?? "There is nothing recent of the Food BIMBY's to undo.")
  }
  if (/^FOOD · logged/.test(turn.route ?? "") && fix.kind === "when") {
    return correctLine("Each food entry kept the day it was eaten. To move one, open it in Tracking → Food, or say “undo that” and tell me again with the day.")
  }
  if (/^KEEP · cue/.test(turn.route ?? "") && fix.kind === "undo") {
    lastTurn = null
    return correctLine(undoLastCue(now) ?? "There is no recent reminder to undo.")
  }
  const did = turn.filed ? `I filed "${turn.said}"${turn.filedAs ? ` (${turn.filedAs})` : ""}.` : `I did not file "${turn.said}".`

  switch (fix.kind) {
    case "leave":
      lastTurn = null
      return correctLine("Okay, left as it is.")
    case "unsure": {
      const other = turn.filed ? { label: "it was a question", text: "that was a question" } : { label: "just log it", text: "just log it" }
      const choices = [...(turn.filed ? [{ label: "undo it", text: "undo that" }] : []), other, { label: "leave it", text: "leave it" }]
      return correctLine(`${did} What should change? You can also say when it was ("no, yesterday at 3pm").`, { status: "needs_clarify", choices })
    }
    case "undo": {
      if (!turn.filed) return correctLine(`${did} There is nothing to undo.`)
      if (!(await undoLast(now))) return correctLine(CANT_UNDO, { status: "error" })
      lastTurn = null
      return correctLine(`Undone. "${turn.said}" is no longer filed.`)
    }
    case "when": {
      if (!turn.filed) return correctLine(`${did} There is nothing to move.`)
      if (fix.at.getTime() > now.getTime()) return correctLine(`${whenLabel(fix.at)} has not happened yet, so I left it where it is.`)
      if (!(await undoLast(now))) return correctLine(CANT_UNDO, { status: "error" })
      // The same executor line, sent as if at the corrected time, so every verb moves the way it files.
      const result = await executorSend(turn.filed, fix.at)
      if (result.status !== "ok") {
        lastTurn = null
        return correctLine(`I undid it but could not file it again at ${whenLabel(fix.at)}: ${bimReplyText(result)}`, { status: "error" })
      }
      lastTurn = { ...turn, sentAt: now, at: fix.at }
      return correctLine(`Moved to ${whenLabel(fix.at)}.\n${bimReplyText(result)}`, { kind: result.kind })
    }
    case "is-log": {
      if (turn.filed) return correctLine(`${did} It is already filed.`)
      const result = await executorSend(`log: ${turn.said}`, turn.at)
      recordRouteVerdict({ text: turn.said, was: tookAs(turn), shouldBe: "log", at: now.toISOString() })
      lastTurn = result.status === "ok" ? { ...turn, sentAt: now, filed: `log: ${turn.said}`, filedAs: result.kind } : null
      return correctLine(`Filed it, and I will take those words as a log line from now on.\n${bimReplyText(result)}`, { status: result.status, kind: result.kind })
    }
    case "is-ask": {
      if (!turn.filed) return correctLine(`${did} Ask it again and I will answer.`)
      if (!(await undoLast(now))) return correctLine(CANT_UNDO, { status: "error" })
      recordRouteVerdict({ text: turn.said, was: tookAs(turn), shouldBe: "ask", at: now.toISOString() })
      lastTurn = null
      const answer = await sendLine(/\?\s*$/.test(turn.said) ? turn.said : `${turn.said}?`, now, opts)
      return { ...answer, text: `Undone, and I will take those words as a question from now on.\n\n${answer.text}` }
    }
  }
}

/** The writes this chat's executor applied after `newestBefore`, newest first. The ingest log is newest first: everything ahead of that event is new. */
function writesSince(newestBefore: string | undefined) {
  const events = useIngestStore.getState().events
  const cut = newestBefore ? events.findIndex((e) => e.id === newestBefore) : -1
  return (cut < 0 ? (newestBefore ? [] : events) : events.slice(0, cut)).filter((e) => e.chatId === BIM_CHAT_ID && e.status === "applied" && isWriteKind(e.kind))
}

/** Remember this turn for the `correct` lane: the executor line it filed is the newest applied event the send added. */
function noteTurn(
  typed: string,
  asked: string,
  now: Date,
  line: BimLine,
  newestBefore: string | undefined,
  priorResend: RecentBimSend | null,
): void {
  if (line.status === "error" || line.status === "needs_clarify" || line.reportId || line.wireId || line.dayId || line.habitLineId || /^DAY/.test(line.route ?? "")) {
    lastTurn = null
    noteRecentSend(typed, line.route, now)
    return
  }
  const wrote = writesSince(newestBefore)[0]
  lastTurn = { said: asked, sentAt: now, at: now, ...(line.route ? { route: line.route } : {}), ...(wrote ? { filed: wrote.raw, filedAs: wrote.kind } : {}) }
  noteRecentSend(typed, line.route, now)
  if (priorResend) recordResendVerdict(priorResend, line.route, now)
}

// ---------------------------------------------------------------- lanes
/** Executor writes that already put this line on Tracking, so the Passing BIMBY leaves it alone. */
const TRACKING_KINDS = new Set(["track", "location", "mood", "sleep", "start", "stop", "count", "note", "switch", "log", "intake", "activity"])

type SendOpts = {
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
}
type LaneCtx = { text: string; now: Date; opts: SendOpts }

const bimLine = (text: string, extra: Partial<BimLine> = {}): BimLine => ({ id: lineId(), at: new Date().toISOString(), who: "bim", text, status: "ok", ...extra })
const executorHolds = () => !!useIngestStore.getState().getPending(BIM_CHAT_SOURCE.channel, BIM_CHAT_ID)

const webLine = (a: WebAnswer): BimLine => bimLine(a.text, { route: a.route, kind: "tell", ...(a.evidence.length ? { evidence: a.evidence } : {}) })

/**
 * A to-do said beside a web question ("i prob will have to do my laundry can you find out what time …?", `splitAside`).
 * It is only offered, as one key that sends the executor's own `todo today:`; nothing is filed until it is tapped.
 * While BIM waits for home, the to-do waits here and is offered with the answer. In memory only.
 */
let asideTodo: string | null = null
const withTodo = (line: BimLine, todo: string | null | undefined): BimLine =>
  todo ? { ...line, text: `${line.text}\n\nPut "${todo}" on today's To Do?`, choices: [...(line.choices ?? []), { label: `add to do: ${todo}`, text: `todo today: ${todo}` }] } : line

/** A web answer that comes after the line that asked for it (the day plan's kept question). Appended when it is ready. */
async function followWithWeb(question: string, now: Date, llm: boolean, afterDayId?: string): Promise<void> {
  let line: BimLine
  try {
    line = webLine(await answerWeb(question, now, { llm }))
  } catch (error) {
    line = bimLine(`The web search failed: ${error instanceof Error ? error.message : String(error)}`, { status: "error" })
  }
  // `send` adds the line that asked only once `sendToBim` returns; wait for it (up to 10 s) so this one lands under it.
  const hasDay = (st: BimChatState) => [st.lines, ...st.past.map((c) => c.lines)].some((ls) => ls.some((l) => l.dayId === afterDayId))
  if (afterDayId && !hasDay(useBimChatStore.getState())) {
    await new Promise<void>((done) => {
      const timer = setTimeout(() => (stop(), done()), 10_000)
      const stop = useBimChatStore.subscribe((st) => {
        if (hasDay(st)) (clearTimeout(timer), stop(), done())
      })
    })
  }
  // Into the conversation the day line is in, even if another one is open now.
  useBimChatStore.setState((s) => inConvo(s, (ls) => !!afterDayId && ls.some((l) => l.dayId === afterDayId), (ls) => [...ls, line].slice(-TRANSCRIPT_CAP)))
}

/** What each lane guard (`bim-lanes.ts`) means right now. Read when the lane comes up: `tell` closes the tell question as it runs. */
function guardHolds(guard: LaneGuard, ctx: LaneCtx): boolean {
  switch (guard) {
    case "tell-open":
      return !!pendingTell
    case "question-open": {
      const pending = useIngestStore.getState().getPending(BIM_CHAT_SOURCE.channel, BIM_CHAT_ID)
      if (!pending) return false
      // A held photo only owns the line that answers it (journal, outfit, log, inbox, skip).
      // On 2026-12-01 a photo still waiting on "periods of history europe" made
      // "how did I make that muffin tin monkey bread…" a log line.
      if (pending.kind === "media") return mediaAnswer(ctx.text) != null
      return true
    }
    case "verb":
      return looksLikeVerb(ctx.text, ctx.now)
  }
}

/**
 * The last lane. With `llm`, a line the ladder would only capture is routed first (`bim-switchboard.ts`): a
 * question is answered and not filed. Then the bot's executor. Without `llm` this is the grammar ladder alone.
 */
async function ladderLane({ text, now, opts }: LaneCtx): Promise<BimLine> {
  const heldBefore = executorHolds()
  // The ladder's own stages (the switchboard's crew check, router, Ask or chat lane, then the executor's write) are
  // events of their own, so a slow turn shows where its time went instead of one long `ladder` step.
  const stage = (name: string) => {
    if (opts.turn) opts.turn.stage = `ladder:${name}`
  }
  const timed = async <T,>(name: string, run: () => Promise<T>, note?: (out: T) => string | undefined): Promise<T> => {
    const t0 = opts.rec?.clock()
    stage(name)
    const out = await run()
    const said = note?.(out)
    opts.rec?.add({ kind: "tool-call", actor: `ladder:${name}`, status: "ok", t0, ...(said ? { note: said } : {}) })
    return out
  }
  const switchboard = (force: boolean) =>
    timed(
      "switchboard",
      () => runSwitchboard(text, now, BIM_CHAT_SOURCE, opts.lastBim, { ...(force ? { force } : {}), turns: earlierTurns(opts.raw?.said ?? text, !!opts.secrets), stage, rec: opts.rec }),
      (b) => b?.route ?? "not routed",
    )
  // Your exact words, spans and all, are what gets filed; every read above saw them stripped.
  const asWritten = (said: string) => (opts.raw && said === opts.raw.seen ? opts.raw.said : said)
  const execute = (said: string) => timed("executor", () => ingestIncomingAsync({ source: BIM_CHAT_SOURCE, text: said, receivedAt: now.toISOString() }, now), (r) => `${r.status} · ${r.kind}`)
  let board = opts.llm ? await switchboard(false) : null
  if (board?.chat && !board.passThrough) return chatLine(board, text, now)
  if (board?.answer && !board.passThrough) return (await webInstead(board, text, now, !!opts.secrets)) ?? withBefore(answerLine(board, text, !!opts.secrets), text, now)
  if (board?.failed && !board.passThrough) return withBefore(failedLine(board), text, now)
  let result = await execute(asWritten(text))
  // The ladder gave up on a line (a start, mood, or place it could not finish). With LLM on, the
  // router gets it before it becomes a question for you: a sure ask is answered, a sure log is filed.
  if (opts.llm && !board && !heldBefore && result.status === "needs_clarify" && RESCUABLE.has(result.pending.kind)) {
    const second = await switchboard(true)
    if (second?.chat && !second.passThrough) {
      useIngestStore.getState().setPending(BIM_CHAT_SOURCE.channel, BIM_CHAT_ID, null)
      return chatLine(second, text, now)
    }
    if (second?.sure && second.answer && !second.passThrough) {
      useIngestStore.getState().setPending(BIM_CHAT_SOURCE.channel, BIM_CHAT_ID, null)
      return (await webInstead(second, text, now, !!opts.secrets)) ?? answerLine(second, text, !!opts.secrets)
    }
    if (second?.sure && second.intent === "log") {
      useIngestStore.getState().setPending(BIM_CHAT_SOURCE.channel, BIM_CHAT_ID, null)
      result = await execute(`log: ${asWritten(text)}`)
    }
    board = second
  }
  const choices = bimChoices(result)
  // LLM on, but no model answered: the ladder's "needs LLM on" would be wrong.
  const filed = opts.llm && !board && "summary" in result && result.summary === "Question, not filed" ? NO_MODELS : bimReplyText(result)
  return bimLine(board?.answer ? `${filed}\n\n${board.answer.text}` : filed, {
    status: result.status,
    kind: result.kind,
    ...(choices.length ? { choices } : {}),
    ...(board ? { route: board.route } : {}),
    ...(board?.answer?.evidence.length ? { evidence: board.answer.evidence } : {}),
  })
}

/**
 * An answer to a question that names an event ("how many minutes until carl gets back?"), with everything you said
 * today you had to do before it under the model's words (`lib/before-bimby/`). Unchanged when nothing was said.
 */
function withBefore(line: BimLine, text: string, now: Date): BimLine {
  let more: string | null = null
  try {
    more = beforeAppendix(text, now)
  } catch {
    more = null
  }
  return more ? { ...line, text: `${line.text}\n\n${more}` } : line
}

/** Your To Do words with the spelling mended by the main model, each fix checked (`takeTidy`). No model: your words. */
async function tidyTodos(said: string[], llm: boolean): Promise<string[]> {
  const plain = takeTidy(said, null)
  if (!llm) return plain
  try {
    const crew = await chatCrew()
    if (!crew) return plain
    const out = await ollamaCall(crew.main, AbortSignal.timeout(25_000))({
      model: crew.main,
      system: TODO_TIDY_SYSTEM,
      user: said.map((s, i) => `${i + 1}. ${s}`).join("\n"),
      schema: TODO_TIDY_SCHEMA,
      maxTokens: 60 + said.length * 40,
      temperature: 0,
    })
    return takeTidy(said, out)
  } catch {
    return plain
  }
}

/**
 * "to do later X to do later Y" (`parseKeepTodos`): each To Do through the executor's own `todo today`, sent as if on
 * its day, so the To Do pin works as for a typed command. `undo` takes back the last one.
 */
async function keepTodos(todos: KeepTodo[], now: Date, llm: boolean): Promise<BimLine> {
  const names = await tidyTodos(todos.map((t) => t.what), llm)
  const done: string[] = []
  const failed: string[] = []
  let kind: BimLine["kind"]
  for (const [i, t] of todos.entries()) {
    const day = new Date(now)
    day.setDate(day.getDate() + t.dayOffset)
    const result = await ingestIncomingAsync({ source: BIM_CHAT_SOURCE, text: `todo today: ${names[i]}`, receivedAt: day.toISOString() }, day)
    kind = result.kind
    ;(result.status === "ok" ? done : failed).push(`${names[i]}${t.dayOffset ? " (tomorrow)" : ""}`)
  }
  const where = todos.every((t) => t.dayOffset) ? "tomorrow's To Do" : "your To Do"
  const lines = [`Added ${done.length} to ${where}:`, ...done.map((d) => `• ${d}`)]
  if (failed.length) lines.push("", `Could not add: ${failed.join("; ")}`)
  const fixed = names.some((n, i) => n.toLowerCase() !== todos[i]!.what.toLowerCase())
  if (fixed) lines.push("", "Spelling fixed from what you typed.")
  return bimLine(lines.join("\n"), { status: failed.length && !done.length ? "error" : "ok", kind, route: `KEEP · to do ×${todos.length} · code${fixed ? " · spelling" : ""}` })
}

/** An Activity pen the words name ("clean house" → the pen "Cleaning"), so a new wording does not make a new pen. */
function activityPenName(what: string): string {
  return matchActivityPen(what) ?? what
}

/** The Activity pen the words name, only when one already exists. */
function matchActivityPen(what: string): string | null {
  const pens = useTimeTrackingStore.getState().scopes.find((s) => s.id === "activity")?.pens ?? []
  const said = what.toLowerCase()
  const stem = (w: string) => w.replace(/(?:ing|ed|s)$/, "")
  const saidStems = said.split(/\s+/).map(stem)
  const hit =
    pens.find((p) => p.name.trim().toLowerCase() === said) ??
    pens.find((p) => {
      const name = p.name.trim().toLowerCase()
      return name.length >= 3 && (new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(said) || (!name.includes(" ") && saidStems.includes(stem(name))))
    })
  return hit?.name ?? null
}

/** The executor command for one piece of a day-stream line, and the moment it is sent as. */
function grammarCommand(piece: GrammarPiece, now: Date): { text: string; at: Date } {
  switch (piece.kind) {
    case "todo": {
      const day = new Date(now)
      day.setDate(day.getDate() + piece.dayOffset)
      return { text: `todo today: ${piece.what}`, at: day }
    }
    case "want":
      return { text: `needed: ${piece.what}`, at: now }
    case "intake":
      return { text: `intake ${piece.cls}: ${piece.what}`, at: now }
    case "start":
      return { text: `currently ${activityPenName(piece.what)}`, at: piece.since ? sinceDate(piece.since, now) : now }
    case "stop":
      return { text: `stopped ${activityPenName(piece.what)}`, at: now }
    case "did": {
      const outfit = /\b(?:outfit|clothes)\b/i.test(piece.what) || /^changed into\b/i.test(piece.what)
      return { text: outfit ? `log: ${piece.what}` : `now: | ${piece.what}`, at: now }
    }
    case "habit":
      return { text: `did: ${piece.what}${piece.note ? ` -- ${piece.note}` : ""}`, at: now }
    case "rest":
      return { text: `log: ${piece.what}`, at: now }
  }
}

/**
 * The day-stream grammar (`bim-grammar.ts`): each part of the line through the executor as BIM's own command, so
 * `undo` and the pins work as for a typed one. A stop with nothing open to stop is a Tracking event at the send
 * time instead ("done with shower"), and a log line only if that fails too.
 */
async function grammarLine(pieces: GrammarPiece[], now: Date): Promise<BimLine> {
  const said: string[] = []
  const kinds: string[] = []
  let status: BimLine["status"] = "ok"
  let kind: IngestIntentKind | undefined
  for (const piece of pieces) {
    const cmd = grammarCommand(piece, now)
    let result = await ingestIncomingAsync({ source: BIM_CHAT_SOURCE, text: cmd.text, receivedAt: cmd.at.toISOString() }, cmd.at)
    if (piece.kind === "stop" && result.status !== "ok") {
      const said = piece.said ?? `done with ${piece.what}`
      result = await executorSend(`now: | ${said}`, now)
      if (result.status !== "ok") result = await executorSend(`log: ${said}`, now)
    }
    if (result.status !== "ok") status = result.status
    kind ??= result.kind
    kinds.push(piece.kind === "stop" && result.kind !== "stopped-activity" ? (result.kind === "now-capture" ? "did" : "log") : piece.kind === "did" && result.kind === "event-log" ? "log" : piece.kind)
    said.push(bimReplyText(result))
    // "finished unfollow 50 for day": the stop also checks off the daily habit it names.
    if (piece.kind === "stop") {
      const daily = useHabitsStore.getState().tasks.filter((t) => !t.frequency || t.frequency === "daily").map((t) => t.name)
      const habit = habitNamedByStop(piece.what, !!piece.daily, daily)
      if (habit) {
        const done = await executorSend(`did: ${habit}`, now)
        if (done.status === "ok") {
          kinds.push("habit")
          said.push(bimReplyText(done))
        }
      }
    }
  }
  const lanes = [...new Set(kinds)].join(", ")
  return bimLine(said.join("\n"), { status, ...(kind ? { kind } : {}), route: `GRAMMAR · ${lanes} · code` })
}

/** A reply that draws something of its own under the text: it stays a line of its own in a fanned-out turn. */
const hasCard = (l: BimLine) => !!(l.reportId || l.wireId || l.dayId || l.timerId || l.listShow || l.onboardId || l.habitLineId || l.openItemId || l.goNow)
const FAN_LABEL: Record<FanPart["aspect"], string> = {
  grocery: "Grocery",
  list: "List",
  note: "Note",
  brain2: "Brain2",
  money: "Money",
  report: "Report",
  food: "Food",
  todo: "To do",
  want: "Want",
  intake: "Intake",
  activity: "Activity",
  habit: "Habit",
}

/**
 * The Fan-out step (`bim-fanout.ts`): several readers read the line, their claims are merged, and each part runs on
 * its own. A part named for a lane runs that lane's body and, when it declines, the whole ladder; a command part goes
 * to the executor as BIM's own command. Clauses nobody claimed are one `log:` line. The reply lists each part with
 * what its lane said; a part with a card (a report, a plan) is a line of its own under it (`BimLine.more`). Every
 * reader's reasons go in the fold and on the Trace.
 */
async function fanoutLane(ctx: LaneCtx): Promise<BimLine | null> {
  const { text, now, opts } = ctx
  if (opts.inFanout) return null
  const plan = planFanout(text)
  if (!plan) return null
  const reasons = fanoutReasons(plan)
  for (const c of plan.claims) opts.rec?.add({ kind: "decision", actor: `fanout:${c.reader}`, status: "ok", note: `${c.why} · “${plan.clauses[c.clauses[0]!]!.slice(0, 60)}”` })
  for (const d of plan.dropped) opts.rec?.add({ kind: "decision", actor: `fanout:${d.reader}`, status: "skip", note: d.why })
  // A part never sees the secret words: its writes are made from the cut line (`raw` is the whole line's).
  const sub = (send: string): LaneCtx => ({ text: send, now, opts: { ...opts, inFanout: true, raw: undefined } })
  const runPart = async (part: Pick<FanPart, "send" | "via" | "aspect">): Promise<BimLine> => {
    if ("command" in part.via) {
      if (part.aspect === "brain2" && brain2IdeaDuplicate(part.send.replace(/^brain2:\s*/i, ""))) return bimLine("Already on your Brain2 list.", { route: "BRAIN2 IDEA · deduped · code" })
      const result = await executorSend(part.send, now)
      const choices = bimChoices(result)
      return bimLine(bimReplyText(result), { status: result.status, kind: result.kind, route: `${part.aspect.toUpperCase()} · command · code`, ...(choices.length ? { choices } : {}) })
    }
    const c = sub(part.send)
    if ("lane" in part.via) {
      const own = await LANE_BODIES[part.via.lane](c)
      if (own) return own
    }
    const hit = await runLanes(CHAT_LANES, LANE_BODIES, c, { is: (guard) => guardHolds(guard, c), rec: opts.rec, note: (l) => l.route ?? l.kind })
    return hit?.line ?? (await LANE_BODIES.ladder(c))!
  }
  const done: { label: string; line: BimLine }[] = []
  for (const part of plan.parts) done.push({ label: FAN_LABEL[part.aspect], line: await runPart(part) })
  if (plan.rest) {
    const result = await executorSend(plan.rest, now)
    done.push({ label: "Kept", line: bimLine(bimReplyText(result), { status: result.status, kind: result.kind, route: "LOG · rest · code" }) })
  }
  const inline = done.filter((d) => !hasCard(d.line))
  const cards = done.filter((d) => hasCard(d.line))
  const lines = done.map((d) => `• ${d.label}: ${hasCard(d.line) ? "on the card below." : d.line.text.split("\n").filter(Boolean).join(" ")}`)
  const evidence = [...reasons, ...done.map((d) => `${d.label} → ${d.line.route ?? d.line.kind ?? "reply"}`)]
  const choices = inline.flatMap((d) => d.line.choices ?? []).slice(0, 4)
  const failed = done.find((d) => d.line.status === "error")
  const route = `FAN-OUT · ${done.map((d) => d.label.toLowerCase()).join(" + ")} · code`
  return bimLine([`That had ${done.length} things in it, so each went its own way:`, ...lines].join("\n"), {
    route,
    kind: "tell",
    evidence,
    ...(failed ? { status: "error" as const } : {}),
    ...(choices.length ? { choices } : {}),
    ...(cards.length ? { more: cards.map((d) => d.line) } : {}),
  })
}

/**
 * A body for every lane in `CHAT_LANES`. The order, the guards and what each lane is for live in that table;
 * this is only what each one runs. A body returns null to leave the line for the next lane.
 */
const LANE_BODIES: Record<ChatLaneId, LaneBody<LaneCtx, BimLine>> = {
  hello: async ({ text }) => (isBareGreeting(text) ? bimLine("Hi.", { route: "HELLO · code" }) : null),
  handoff: async ({ text, opts }) => {
    // LLM off means no model anywhere in the turn, the BIMBY handed to included: it runs its rules alone.
    const handed = await tryHandoff(text, { llm: !!opts.llm })
    return handed ? bimLine(handed.text, { route: handed.route, ...(handed.habitLineId ? { habitLineId: handed.habitLineId } : {}), ...(handed.reportId ? { reportId: handed.reportId } : {}) }) : null
  },
  "habit-purge": async ({ text, now }) => {
    const handed = await tryHabitPurge(text, now)
    return handed ? bimLine(handed.text, { route: handed.route }) : null
  },
  "graph-tell": async ({ text, now, opts }) => {
    const told = await tryGraphTell(text, now, { llm: !!opts.llm })
    return told ? bimLine(told.text, { route: told.route, kind: "tell", ...(told.reportId ? { reportId: told.reportId } : {}) }) : null
  },
  commands: ({ text, now }) => {
    const said = tryCommands(text, now)
    return said ? bimLine(said.text, { route: said.route, kind: "tell" }) : null
  },
  song: async ({ text, now }) => {
    if (!claimsPeriodSongFollowUp({ source: BIM_CHAT_SOURCE }, text, now)) return null
    const result = await ingestIncomingAsync({ source: BIM_CHAT_SOURCE, text, receivedAt: now.toISOString() }, now)
    return bimLine(bimReplyText(result), { status: result.status, kind: result.kind, route: "SONG · period · code" })
  },
  "link-back": async ({ text, now }) => {
    const back = await tryLinkBack(text, now)
    return back ? bimLine(back.text, { route: back.route }) : null
  },
  "web-home": async ({ text, now, opts }) => {
    const took = await takeHome(text, now, { llm: !!opts.llm, lastBim: opts.lastBim })
    if (!took) return null
    const todo = took.askedHome ? null : asideTodo
    if (!took.askedHome) asideTodo = null
    return withTodo(webLine(took), todo)
  },
  "social-follow": async ({ text, now }) => {
    const follow = await trySocialFollow(text, now, liveSessionDeps())
    return follow ? bimLine(follow.text, { route: follow.route, ...(follow.reportId ? { reportId: follow.reportId } : {}) }) : null
  },
  "ask-back": ({ text, now }) => answerAskBack(text, now),
  "screen-time": async ({ text, now }) => {
    if (!asksScreenTime(text)) return null
    const apps = namedApps(text, useTimeTrackingStore.getState().scopes)
    if (!apps.length) return null
    // Fresh blocks first, when the Mac's ActivityWatch answers quickly; the stored ones otherwise.
    await Promise.race([syncScreenTime({ now, dates: screenTimeOngoingDates(now) }).catch(() => null), new Promise((r) => setTimeout(r, 4000))])
    const entries = useTimeTrackingStore.getState().entries
    const use = apps.map((a) => appUse(a, entries, now)).find((u) => !!u)
    const text2 = use ? appUseText(use) : `Screen Time has nothing from ${apps[0]!.name} since yesterday noon. ActivityWatch only records while it runs on the Mac.`
    return bimLine(text2, { route: "SCREEN TIME · code", kind: "tell" })
  },
  "place-visit": async ({ text, now, opts }) => {
    const saved = await trySavePlaceVisit(text, opts.lastBim, (cmd, when) => executorSend(cmd, when), now)
    if (saved) return bimLine(saved, { route: "LOCATION · save · code", kind: "tell" })
    const follow = await answerPlaceFollowUp(text, opts.lastBim)
    if (follow) return bimLine(follow, { route: "LOCATION · follow-up · code", kind: "tell" })
    if (!askedPlace(text)) return null
    const tt = useTimeTrackingStore.getState()
    const pens = tt.scopes.find((s) => s.id === "location")?.pens ?? []
    const said = await answerPlaceVisit(text, tt.entries, pens, now)
    return said ? bimLine(said, { route: "LOCATION · code", kind: "tell" }) : null
  },
  "follow-through": ({ text, now, opts }) => {
    const followed = tryFollowAnswer(text, now, opts.lastBim) ?? tryFollowCommand(text, now, mineSources)
    return followed ? bimLine(followed.text, { route: followed.route, ...(followed.choices.length ? { choices: followed.choices } : {}) }) : null
  },
  timer: async ({ text, now }) => {
    const timer = await tryTimer(text, now, {
      send: executorSend,
      pen: matchActivityPen,
      remind: (what, when) => addReminder(what, when, "once"),
      dropReminder: (id) => useTaskStore.getState().deleteTask(id),
    })
    return timer ? bimLine(timer.text, { route: timer.route, kind: "tell", ...(timer.timerId ? { timerId: timer.timerId } : {}) }) : null
  },
  "flight-file": ({ text, now }) => tryFlights(text, now),
  owed: async ({ text, now }) => {
    const owed = await tryOwed(text, now)
    return owed ? bimLine(owed.text, { route: owed.route, kind: "tell", ...(owed.evidence ? { evidence: owed.evidence } : {}) }) : null
  },
  "list-actions": ({ text, now }) => {
    const r = tryListButtons(text, now, recentListShow(text, now))
    return r ? bimLine(r.text, { route: r.route, kind: "tell", ...(r.show ? { listShow: r.show } : {}), ...(r.choices?.length ? { choices: r.choices } : {}) }) : null
  },
  "list-about": async ({ text, now, opts }) => {
    const lists = useTaskStore.getState().lists
    const asked = asksAbout(text, recentListShow(text, now), lists, skipListIdsFor(lists), (bare) => cookShow(bare, lists))
    if (!asked) return null
    const crew = opts.llm ? await chatCrew().catch(() => null) : null
    const name = crew ? (crew.prose[0] ?? crew.main) : null
    const said = await describeShow(text, asked.show, {
      lists: () => useTaskStore.getState().lists,
      types: () => useItemTypeStore.getState().types,
      tasks: visibleTasks,
      model: name ? { call: ollamaCall(name, AbortSignal.timeout(90_000)), model: name } : null,
    })
    return bimLine(said.text, { route: said.route, kind: "tell", evidence: said.evidence, listRef: said.show })
  },
  // Clock math (`lib/clock-math/`): counted in code from the clock, told facts and calendar events, before any model.
  clock: ({ text, now }) => {
    const said = answerClock(text, now, clockRows(pruneFacts(useBimFactsStore.getState().facts, now), useEventStore.getState().events))
    return said ? withBefore(bimLine(said.text, { route: said.route, kind: "tell" }), text, now) : null
  },
  "list-show": ({ text, now }) => {
    const shown = tryListShow(text, now)
    return shown ? bimLine(shown.text, { route: shown.route, kind: "tell", listShow: shown.show }) : null
  },
  "item-show": ({ text }) => {
    const shown = tryItemShow(text)
    if (shown?.openItemId) noteItem(shown.openItemId)
    return shown
      ? bimLine(shown.text, {
          route: shown.route,
          kind: "tell",
          ...(shown.show ? { listShow: shown.show } : {}),
          ...(shown.openItemId ? { openItemId: shown.openItemId } : {}),
        })
      : null
  },
  "item-attrs": ({ text, opts }) => {
    const said = tryItemAttrs(text, opts.lastBim)
    return said ? bimLine(said.text, { route: said.route, kind: "tell", listShow: said.show }) : null
  },
  wants: async ({ text, opts }) => {
    // LLM on: the model guesses prices for "big" and "cheap" asks; LLM off, sizes are read from the names.
    const ask = readWantsAsk(text)
    if (!ask) return null
    const crew = opts.llm && ask.size ? await chatCrew().catch(() => null) : null
    const name = crew ? (crew.prose[0] ?? crew.main) : null
    const w = await tryWants(text, {
      lists: () => useTaskStore.getState().lists,
      tasks: visibleTasks,
      model: name ? { call: ollamaCall(name, AbortSignal.timeout(90_000)), model: name } : null,
    })
    return w ? bimLine(w.text, { route: w.route, kind: "tell", listShow: w.show }) : null
  },
  "list-build": ({ text }) => {
    const built = tryListBuild(text)
    if (!built) return null
    if (built.undoLabel) notePhoneWrite(BIM_CHAT_SOURCE.channel, BIM_CHAT_SOURCE.chatId, built.undoLabel)
    return bimLine(built.text, {
      route: built.route,
      kind: built.kind,
      ...(built.show ? { listShow: built.show } : {}),
    })
  },
  "list-add": async ({ text, now, opts }) => {
    const ask = readListAddFromStore(text)
    if (!ask) return null
    const [title] = await tidyTodos([ask.title], !!opts.llm)
    const added = fileListAdd({ ...ask, title: title || ask.title }, now, text)
    // The executor's `undo` takes back a write only when this chat named it.
    notePhoneWrite(BIM_CHAT_SOURCE.channel, BIM_CHAT_SOURCE.chatId, added.undoLabel)
    return bimLine(added.text, { route: added.route, kind: added.kind })
  },
  rename: ({ text }) => {
    const m = RENAME_CHAT.exec(text.trim())
    const title = m?.[1]?.trim()
    if (!title || title.length > 80) return null
    const convo = convoOfLine(text)
    useBimChatStore.getState().renameConvo(convo.id, title)
    return bimLine(`Renamed this chat “${title}”.`, { route: "RENAME · code", kind: "tell" })
  },
  "quick-keys": ({ text }) => {
    const ask = readQuickAsk(text, shownQuickKeys(useQuickKeysStore.getState().keys))
    if (!ask) return null
    return bimLine(answerQuickAsk(ask), { route: "QUICK KEYS · code", kind: "tell" })
  },
  kitchen: async ({ text, now }) => {
    const ctx = kitchenContext(text, now)
    // A recipe question reads the Google searches kept on this computer (Sources → Browser). Empty when none are saved.
    const visits = readKitchen(text, ctx)?.kind === "recipe" ? await loadKeptVisits().catch(() => []) : undefined
    const k = tryKitchen(text, now, undefined, ctx, visits)
    if (!k) return null
    // The executor's `undo` takes back a write only when this chat named it.
    if (k.undoLabel) notePhoneWrite(BIM_CHAT_SOURCE.channel, BIM_CHAT_SOURCE.chatId, k.undoLabel)
    return bimLine(k.text, { route: k.route, kind: k.kind, ...(k.show ? { listShow: k.show } : {}), ...(k.choices?.length ? { choices: k.choices } : {}) })
  },
  "brain2-idea": async ({ text, now }) => {
    const st = useBimChatStore.getState()
    const about = chatIsAboutBrain2(st.lines) || /\bbrain2\b/i.test(st.openMeta.title)
    if (!about || !isBrain2IdeaLine(text)) return null
    if (brain2IdeaDuplicate(text)) return bimLine("Already on your Brain2 list.", { route: "BRAIN2 IDEA · deduped · code" })
    const result = await ingestIncomingAsync({ source: BIM_CHAT_SOURCE, text: `brain2: ${text.trim()}`, receivedAt: now.toISOString() }, now)
    return bimLine(bimReplyText(result), { status: result.status, kind: result.kind, route: "BRAIN2 IDEA · code" })
  },
  room: ({ text, now }) => {
    const room = tryRoom(text, now)
    if (!room) return null
    // The executor's `undo` takes back a write only when this chat named it.
    if (room.undoLabel) notePhoneWrite(BIM_CHAT_SOURCE.channel, BIM_CHAT_SOURCE.chatId, room.undoLabel)
    return bimLine(room.text, { route: room.route, kind: room.kind })
  },
  before: ({ text, now }) => {
    const before = tryBefore(text, now)
    return before ? bimLine(before.text, { route: before.route, kind: before.kind }) : null
  },
  fanout: fanoutLane,
  dump: ({ text, now }) => {
    const ask = parsePatternAsk(text)
    if (ask) return bimLine(patternSummaryText(summarize(useThoughtPatternStore.getState().observations, now, ask.days), ask.days), { route: "PATTERNS · ledger · code", kind: "tell" })
    const dump = tryDump(text, now)
    return dump ? bimLine(dump.text, { route: dump.route, reportId: dump.reportId }) : null
  },
  food: async ({ text, now, opts }) => {
    const food = await tryFood(text, now, { llm: !!opts.llm })
    return food ? bimLine(food.text, { route: food.route, kind: "tell", ...(food.choices?.length ? { choices: food.choices } : {}) }) : null
  },
  "recap-reply": async ({ text, now, opts }) => {
    const said = await tryRecapReply(text, now, { llm: !!opts.llm })
    return said ? bimLine(said.text, { route: said.route, kind: "tell", ...(said.reportId ? { reportId: said.reportId } : {}), ...(said.choices ? { choices: said.choices } : {}) }) : null
  },
  "fill-day": async ({ text, now }) => {
    const said = await tryFillDay(text, now)
    return said ? bimLine(said.text, { route: said.route, kind: "tell", ...(said.reportId ? { reportId: said.reportId } : {}) }) : null
  },
  recap: async ({ text, now }) => {
    const said = await tryRecap(text, now)
    return said ? bimLine(said.text, { route: said.route, kind: "tell", ...(said.evidence ? { evidence: said.evidence } : {}) }) : null
  },
  "day-log": async ({ text, now, opts }) => {
    const said = (await tryDayLog(text, now, { llm: !!opts.llm })) ?? (await tryWeekLog(text, now, { llm: !!opts.llm }))
    return said ? bimLine(said.text, { route: said.route, kind: "tell" }) : null
  },
  self: async ({ text, opts }) => {
    if (asksAttributeDemo(text)) {
      const { ensureAttributeDemo } = await import("@/lib/attribute-demo")
      const id = await ensureAttributeDemo()
      noteItem(id)
      return bimLine(ATTRIBUTE_DEMO_REPLY, { route: "SELF · attribute demo · code", kind: "tell", openItemId: id })
    }
    const said = answerSelf(text, { llm: !!opts.llm })
    return said ? bimLine(said.text, { route: said.route, kind: "tell", evidence: said.evidence }) : null
  },
  remind: ({ text, now }) => {
    const said = tryRemind(text, now)
    return said ? bimLine(said.text, { route: said.route, kind: "tell" }) : null
  },
  coach: async ({ text, now, opts }) => {
    // Only "coach me" / "what should I do now?" uses a model: every other line skips the crew lookup.
    const crew = opts.llm && parseCoachAsk(text) ? await chatCrew().catch(() => null) : null
    const model = crew ? { call: ollamaCall(crew.main, AbortSignal.timeout(60_000)), model: crew.main, turns: earlierTurns(text) } : null
    const said = await tryCoach(text, now, model)
    return said ? bimLine(said.text, { route: said.route, kind: "tell" }) : null
  },
  keep: async ({ text, now, opts }) => {
    // "stop reminding me about …" starts with one of the executor's words, so the cue commands are read before the verb check.
    const said = tryCueCommand(text, now) ?? (looksLikeVerb(text, now) ? null : tryKeepCue(text, now))
    if (said) return bimLine(said.text, { route: said.route, kind: "tell" })
    if (looksLikeVerb(text, now)) return null
    const todos = parseKeepTodos(text)
    if (todos) return keepTodos(todos, now, !!opts.llm)
    const todo = parseKeepTodo(text)
    if (!todo) return null
    // Through the executor's own `todo today`, sent as if on that day, so `undo` and the To Do pin work as for a typed command.
    const day = new Date(now)
    day.setDate(day.getDate() + todo.dayOffset)
    const result = await ingestIncomingAsync({ source: BIM_CHAT_SOURCE, text: `todo today: ${todo.what}`, receivedAt: day.toISOString() }, day)
    const where = todo.dayOffset ? "tomorrow's To Do" : "today's To Do"
    const reply = result.status === "ok" ? `On ${where}: ${todo.what}.` : bimReplyText(result)
    return bimLine(reply, { status: result.status, kind: result.kind, route: "KEEP · to do · code" })
  },
  mark: async ({ text, now }) => {
    // The person a recent texts question named, newest first: "that text" in the line is theirs.
    const recent = useBimChatStore.getState().lines.filter((l) => l.who === "you" && l.text !== text).slice(-12).reverse().map((l) => l.text)
    let people: ReturnType<typeof snapshotFromStores>["people"] | null = null
    const named = (line: string) => {
      if (!mentionsTexts(line)) return null
      const hit = namedPeople((people ??= snapshotFromStores().people ?? []), line)
      return hit.length === 1 ? (hit[0]!.names[0] ?? hit[0]!.title) : null
    }
    const mark = readMark(text, recent, named)
    if (!mark) return null
    const result = await executorSend(`log: ${mark.body}`, now)
    const choices = bimChoices(result)
    return bimLine(bimReplyText(result), { status: result.status, kind: result.kind, route: `MARK · log · code${mark.person ? ` · ${mark.person}` : ""}`, ...(choices.length ? { choices } : {}) })
  },
  money: async ({ text, now, opts }) => {
    // An open question of the BIMBY's is only answered by the very next line, the one under the question.
    const answering = /Did you use it\?|keep your words with it/.test(opts.lastBim ?? "")
    const money = await tryMoney(text, now, { llm: !!opts.llm, ...(opts.llm ? {} : { call: null }), answering })
    return money ? bimLine(money.text, { route: money.route, kind: "tell", ...(money.choices?.length ? { choices: money.choices } : {}) }) : null
  },
  "flight-ask": ({ text, now }) => {
    const flown = answerFlightQuestion(text, now, useTaskStore.getState().tasks)
    return flown ? bimLine(flown, { kind: "tell" }) : null
  },
  today: ({ text, now, opts }) => {
    const today = tryToday(text, now, { llm: !!opts.llm, lastBim: opts.lastBim })
    return today ? bimLine(today.text, { route: today.route, ...(today.dayId ? { dayId: today.dayId } : {}), ...(today.choices?.length ? { choices: today.choices } : {}) }) : null
  },
  day: async ({ text, now, opts }) => {
    const day = await tryDay(text, now, { llm: !!opts.llm, lastBim: opts.lastBim })
    if (!day) return null
    // The plan kept a question for the web ("can you find out when the laundromats close?"): answered in a line of its own.
    if (day.webQuestion) void followWithWeb(day.webQuestion, now, !!opts.llm, day.dayId)
    return bimLine(day.text, { route: day.route, ...(day.dayId ? { dayId: day.dayId } : {}), ...(day.reportId ? { reportId: day.reportId } : {}), ...(day.choices?.length ? { choices: day.choices } : {}) })
  },
  stream: async ({ text, now, opts }) => {
    const stream = await tryStream(text, now, { llm: !!opts.llm })
    return stream ? bimLine(stream.text, { route: stream.route, reportId: stream.reportId, ...(stream.choices?.length ? { choices: stream.choices } : {}) }) : null
  },
  "person-tell": async ({ text, now, opts }) => {
    const told = await tryPersonTell(text, now, { llm: !!opts.llm })
    return told ? bimLine(told.text, { route: told.route, kind: "tell", ...(told.reportId ? { reportId: told.reportId } : {}) }) : null
  },
  social: async ({ text, now }) => {
    const social = await trySocial(text, now)
    return social ? bimLine(social.text, { route: social.route, reportId: social.reportId }) : null
  },
  texts: ({ text, now, opts }) => tryTexts(text, now, !!opts.llm),
  web: async ({ text, now, opts }) => {
    if (!looksLikeWebQuestion(text)) return null
    // Two things in one line: only the question is searched, and the thing to do is offered beside the answer.
    const aside = splitAside(text)
    const split = !!aside.todo && looksLikeWebQuestion(aside.question)
    // The chat before it says what "that" means ("how much broth to put in that?" under a soup recipe).
    const answer = await answerWeb(split ? aside.question : text, now, { llm: !!opts.llm, turns: earlierTurns(opts.raw?.said ?? text, !!opts.secrets, WEB_TURNS) })
    asideTodo = split && answer.askedHome ? aside.todo! : null
    return withTodo(webLine(answer), split && !answer.askedHome ? aside.todo : null)
  },
  fact: ({ text, now }) => tryFact(text, now),
  tell: ({ text, now }) => tryTell(text, now),
  wire: ({ text, now }) => {
    const wired = tryWire(text, now)
    return wired ? bimLine(wired.text, { route: wired.route, wireId: wired.wireId }) : null
  },
  "habit-auto": async ({ text, now, opts }) => {
    const handed = await tryHabitAuto(text, now, looksLikeVerb(text, now), { llm: !!opts.llm })
    return handed ? bimLine(handed.text, { route: handed.route, ...(handed.habitLineId ? { habitLineId: handed.habitLineId } : {}) }) : null
  },
  report: async ({ text, now }) => {
    const report = await tryReport(text, now)
    return report ? bimLine(report.text, { route: report.route, reportId: report.reportId }) : null
  },
  "resistance-outcome": async ({ text, now, opts }) => {
    const outcome = tryResistanceOutcome(text) ?? (await tryResistanceWhy(text, !!opts.llm, now))
    return outcome ? resistanceLine(outcome) : null
  },
  yield: ({ text, now }) => {
    if (looksLikeVerb(text, now) && parseMessage(text, now).kind !== "now-capture") return null
    const found = readYield(text, now)
    if (!found) return null
    const applied = applyYield(found, now, (draft) => {
      keepFact(draft, now)
    })
    return bimLine(applied.reply, { route: "YIELD · code", kind: "tell", ...(applied.choices ? { choices: applied.choices } : {}) })
  },
  grammar: async ({ text, now }) => {
    const pieces = readDayStream(text)
    return pieces ? grammarLine(pieces, now) : null
  },
  resistance: async ({ text, now, opts }) => {
    if (!routable(text, false, now)) return null
    const resisting = await tryResistance(text, !!opts.llm, now)
    return resisting ? resistanceLine(resisting, true) : null
  },
  ladder: ladderLane,
}

/**
 * One turn's routing, into the Trace `sendToBim` keeps (`lib/agents/trace.ts`): the correction read, the thread's
 * reading, every lane tried. `sendToBim` adds the follow-through read and the cues, then closes the Trace.
 */
async function routeToBim(
  text: string,
  now: Date,
  opts: SendOpts & { rec: TraceRecorder; turn: TurnStage },
  newestBefore: string | undefined,
  priorResend: RecentBimSend | null,
): Promise<BimLine> {
  const { rec } = opts
  if (!opts.photos?.length) {
    const t0 = rec.clock()
    const fixed = await tryCorrect(text, now, opts).catch(() => null)
    rec.add({ kind: "decision", actor: "correct", status: fixed ? "ok" : "pass", t0, ...(fixed?.route ? { note: fixed.route } : {}) })
    if (fixed) return fixed
  }
  let read: ReturnType<typeof followUp> = null
  try {
    read = opts.photos?.length ? null : followUp(text, now)
  } catch {
    read = null
  }
  if (read) rec.add({ kind: "decision", actor: "thread", status: "pass", note: `read as: ${read.text}` })
  const asked = read?.text ?? text
  const line = await sendLine(asked, now, opts)
  if (!opts.photos?.length && line.status !== "error" && looksLikeFactQuestion(asked)) {
    useBimThread.getState().setFocus({ question: asked.trim(), at: now.getTime() })
  }
  if (!opts.photos?.length) noteTurn(text, asked, now, line, newestBefore, priorResend)
  return read ? { ...line, readAs: read.text } : line
}

/**
 * Run one line through the bot's executor. Never throws. With `llm`, a line the
 * ladder would only capture is routed first (`bim-switchboard.ts`); a question
 * is answered and not filed. Without it, this is the grammar ladder alone.
 */
async function sendLine(text: string, now = new Date(), opts: SendOpts = {}): Promise<BimLine> {
  try {
    // A photo and its caption go straight to the executor, as on Telegram: no tell, no router.
    if (opts.photos?.length) {
      // A receipt for a purchase (its caption is a spend, or names one, or one was just told) is the Financial BIMBY's.
      const receipt = await tryMoneyPhoto(text, opts.photos, now, { llm: !!opts.llm }).catch(() => null)
      if (receipt) {
        opts.rec?.add({ kind: "decision", actor: "money", status: "ok", agent: "finance-bimby", note: receipt.route })
        return bimLine(receipt.text, { route: receipt.route, kind: "tell", ...(receipt.choices?.length ? { choices: receipt.choices } : {}) })
      }
      const t0 = opts.rec?.clock()
      const result = await ingestIncomingAsync(
        { source: BIM_CHAT_SOURCE, text, receivedAt: now.toISOString(), attachments: opts.photos },
        now,
      )
      opts.rec?.add({ kind: "decision", actor: "photo", status: "ok", t0, note: result.kind })
      const choices = bimChoices(result)
      return bimLine(bimReplyText(result), { status: result.status, kind: result.kind, ...(choices.length ? { choices } : {}) })
    }
    const ctx: LaneCtx = { text, now, opts }
    const hit = await runLanes(CHAT_LANES, LANE_BODIES, ctx, {
      is: (guard) => guardHolds(guard, ctx),
      rec: opts.rec,
      note: (line) => line.route ?? line.kind,
      onLane: (lane) => {
        if (opts.turn) opts.turn.stage = lane
      },
    })
    // The ladder is last and always answers, so this is only reached if the lane list is ever cut short.
    return hit?.line ?? (await LANE_BODIES.ladder(ctx))!
  } catch (error) {
    return bimLine(`Error: ${error instanceof Error ? error.message : String(error)}`, { status: "error" })
  }
}

/**
 * A conversation's name. `titleBy` says who gave it: the Title BIMBY (`ai`, `bim-chat-title.ts`), your first line
 * when no model answered (`line`), or you (`you`, never replaced). No `titleBy` yet: it is drawn as "New chat".
 * `titledAt` is how many lines of yours it had when the BIMBY named it, so it is asked once more at `RETITLE_AT`.
 */
export type ConvoMeta = { title: string; titleBy?: ConvoTitleBy; titledAt?: number }
/** One BIM chat conversation. The open one's lines are `BimChatState.lines`; the rest wait in `past`. `archived` is hidden from the chats list and found by search. */
export type BimConvo = ConvoMeta & { id: string; startedAt: string; lines: BimLine[]; archived?: boolean }

const NEW_META: ConvoMeta = { title: "" }

/** The name a list draws: the given title, else "New chat" until the Title BIMBY has named it. */
export function convoLabel(c: ConvoMeta): string {
  return (c.titleBy && stripSecretSpans(c.title).trim()) || "New chat"
}

/** When a conversation last moved: its newest line, else when it started. The list is sorted by this, newest first. */
export function convoLastAt(c: Pick<BimConvo, "lines" | "startedAt">): string {
  let last = c.startedAt || ""
  for (const l of c.lines) if (l.at > last) last = l.at
  return last
}

const byLastAt = (a: BimConvo, b: BimConvo) => (convoLastAt(b) > convoLastAt(a) ? 1 : convoLastAt(b) < convoLastAt(a) ? -1 : 0)

/** The open conversation as a list entry, empty or not. */
function openEntry(s: BimChatState): BimConvo {
  return { ...s.openMeta, id: s.openId, startedAt: s.openStartedAt || s.lines[0]?.at || "", lines: s.lines }
}

/**
 * Every conversation for the list: the open one (even a fresh, empty "New chat") and the past ones, by last
 * message, newest first. A fresh empty chat has no message yet, so it sorts on top, as a new chat does.
 * Archived chats are left out; `searchConvos` is how they are found.
 */
export function convoEntries(s: Pick<BimChatState, "lines" | "openId" | "openStartedAt" | "openMeta" | "past">): BimConvo[] {
  const open = openEntry(s as BimChatState)
  const rest = s.past.filter((c) => !c.archived).sort(byLastAt)
  if (!open.lines.length) return [open, ...rest]
  return [open, ...rest].sort(byLastAt)
}

/** True when `q` is in the chat's name or in a line, with secret spans left out. */
function convoHit(c: BimConvo, q: string): boolean {
  if (convoLabel(c).toLowerCase().includes(q)) return true
  return c.lines.some((l) => stripSecretSpans(l.text).toLowerCase().includes(q))
}

/**
 * Chats for the list's search box. An empty query is the list (`convoEntries`). A query also returns archived
 * chats whose name or lines match, so an archived chat can be opened again.
 */
export function searchConvos(s: Pick<BimChatState, "lines" | "openId" | "openStartedAt" | "openMeta" | "past">, query: string): BimConvo[] {
  const q = query.trim().toLowerCase()
  if (!q) return convoEntries(s)
  const open = openEntry(s as BimChatState)
  const rest = s.past.filter((c) => c.id !== open.id)
  return [open, ...rest].filter((c) => convoHit(c, q)).sort(byLastAt)
}

function convoId(): string {
  return `convo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

/** A conversation's title: its first line of yours, cut short. */
export function convoTitle(lines: BimLine[]): string {
  // Titles are always drawn, locked or not, so a secret span never becomes one.
  const first = lines.map((l) => (l.who === "you" ? stripSecretSpans(l.text).replace(/\s+/g, " ").trim() : "")).find(Boolean)
  if (!first) return "New chat"
  return first.length > 48 ? `${first.slice(0, 47)}…` : first
}

/**
 * Change the lines of the conversation that `has` matches: the open one first, then the past ones.
 * When none matches, the open one is changed.
 */
function inConvo(s: BimChatState, has: (lines: BimLine[]) => boolean, change: (lines: BimLine[]) => BimLine[]): Partial<BimChatState> {
  if (has(s.lines)) return { lines: change(s.lines) }
  const at = s.past.findIndex((c) => has(c.lines))
  if (at < 0) return { lines: change(s.lines) }
  return { past: s.past.map((c, i) => (i === at ? { ...c, lines: change(c.lines) } : c)) }
}

/** The lines of the conversation `has` matches, else the open one's. */
function convoLinesWhere(has: (lines: BimLine[]) => boolean): BimLine[] {
  const s = useBimChatStore.getState()
  if (has(s.lines)) return s.lines
  return s.past.find((c) => has(c.lines))?.lines ?? s.lines
}

/** Every line of every kept conversation, oldest conversation first, `\secret` spans cut. For readers that mine what you said. */
export function allBimLines(includeSecrets = false): BimLine[] {
  const s = useBimChatStore.getState()
  const all = [...[...s.past].reverse().flatMap((c) => c.lines), ...s.lines]
  // A reader never sees a `\secret` span unless it asks (`docs/SECRETS.md`).
  return includeSecrets ? all : stripSecretsDeep(all)
}

/** What BIM holds between messages: the open question, the to-do aside, the last write for `undo`, the thread. */
function forgetBetweenTurns(): void {
  pendingAsk = null
  pendingTell = null
  awaitingFact = null
  asideTodo = null
  lastTurn = null
  useBimThread.getState().setFocus(null)
}

/**
 * Each conversation keeps its own memory between messages. Turns run one at a time, so the memory a turn reads
 * is swapped in when it starts (`useMemoryOf`): a line in one chat never answers another chat's open question,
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
const convoMemory = new Map<string, ConvoMemory>()
/** The conversation whose memory is in the module's variables now. Null until the first swap: that memory is the open one's. */
let memoryOwner: string | null = null

function takeMemory(): ConvoMemory {
  return { ask: pendingAsk, tell: pendingTell, fact: awaitingFact, aside: asideTodo, last: lastTurn, focus: useBimThread.getState().focus }
}

function useMemoryOf(id: string): void {
  const owner = memoryOwner ?? useBimChatStore.getState().openId
  if (owner === id) {
    memoryOwner = id
    return
  }
  convoMemory.set(owner, takeMemory())
  const m = convoMemory.get(id)
  convoMemory.delete(id)
  memoryOwner = id
  if (!m) return forgetBetweenTurns()
  pendingAsk = m.ask
  pendingTell = m.tell
  awaitingFact = m.fact
  asideTodo = m.aside
  lastTurn = m.last
  useBimThread.getState().setFocus(m.focus)
}

/** Drop one conversation's memory. A turn running in it keeps the memory it is using. */
function forgetConvo(id: string, running: boolean): void {
  convoMemory.delete(id)
  if ((memoryOwner ?? useBimChatStore.getState().openId) === id && !running) forgetBetweenTurns()
}

/** The open conversation, as a past entry. Empty ones are not kept. Archived chats stay, past the chat cap. */
function shelve(s: BimChatState): BimConvo[] {
  const archived = s.past.filter((c) => c.archived && c.id !== s.openId)
  const live = s.past.filter((c) => !c.archived && c.id !== s.openId)
  const head = (s.lines.length ? [openEntry(s), ...live] : live).sort(byLastAt).slice(0, CONVO_CAP)
  return [...head, ...archived]
}

/** The chat as the hub should file it when you delete it. Waiting slots are not part of the record. */
function convoRecord(c: BimConvo): KeptConvo {
  return {
    id: c.id,
    title: c.title,
    ...(c.titleBy ? { titleBy: c.titleBy } : {}),
    ...(c.titledAt != null ? { titledAt: c.titledAt } : {}),
    startedAt: c.startedAt,
    lines: c.lines.filter((l) => !l.waiting),
  }
}

/** The name of conversation `id`, open or past. */
function metaOf(s: BimChatState, id: string): (ConvoMeta & { lines: BimLine[] }) | null {
  if (id === s.openId) return { ...s.openMeta, lines: s.lines }
  return s.past.find((c) => c.id === id) ?? null
}

function withMeta(s: BimChatState, id: string, meta: ConvoMeta): Partial<BimChatState> {
  if (id === s.openId) return { openMeta: meta }
  return { past: s.past.map((c) => (c.id === id ? { ...c, ...meta } : c)) }
}

/** Whether the Title BIMBY should (re)name a conversation now. Your own name is final. */
function wantsTitle(m: ConvoMeta & { lines: BimLine[] }): boolean {
  if (m.titleBy === "you") return false
  const yours = yourLineCount(m.lines)
  // Named after the first reply is in, like a chat app: before that it is "New chat".
  if (!yours || !m.lines.some((l) => l.who === "bim" && !l.waiting)) return false
  if (!m.titleBy) return true
  return (m.titledAt ?? 0) < RETITLE_AT && yours >= RETITLE_AT
}

/** Tests swap the model call out; the app asks the Title BIMBY. */
let titler: typeof askConvoTitle = askConvoTitle
export function setConvoTitler(next: typeof askConvoTitle | null): void {
  titler = next ?? askConvoTitle
}
const titling = new Map<string, Promise<void>>()
const triedUntitled = new Set<string>()
/** Resolves when every title being asked for now has landed. For tests and the backfill. */
export async function convoTitlesSettled(): Promise<void> {
  while (titling.size) await Promise.all([...titling.values()])
}

/** Ask the Title BIMBY to name conversation `id`, if it wants a name. One ask per chat at a time. */
function titleConvo(id: string, opts: { background?: boolean; force?: boolean } = {}): Promise<void> {
  const running = titling.get(id)
  if (running) return running
  const st = useBimChatStore.getState()
  const m = metaOf(st, id)
  // `force` (the backfill) also renames a first-line title; your own name is still final.
  if (!m || !(wantsTitle(m) || (opts.force && m.titleBy !== "you" && m.titleBy !== "ai" && yourLineCount(m.lines) > 0))) return Promise.resolve()
  const lines = m.lines
  const yours = yourLineCount(lines)
  const job = (async () => {
    const ai = await titler(lines, { background: opts.background })
    const now = useBimChatStore.getState()
    const cur = metaOf(now, id)
    // Deleted meanwhile, or you named it while the model thought: leave it.
    // Cleared meanwhile (same id, other lines) is the same: a name for lines it no longer holds would be wrong.
    if (!cur || cur.titleBy === "you" || !cur.lines.some((l) => l.id === lines[0]?.id)) return
    const meta: ConvoMeta = ai ? { title: ai, titleBy: "ai", titledAt: yours } : { title: convoTitle(cur.lines), titleBy: "line", titledAt: yours }
    // A first-line fallback never replaces a name the BIMBY already gave.
    if (!ai && cur.titleBy === "ai") return void useBimChatStore.setState((s) => withMeta(s, id, { title: cur.title, titleBy: "ai", titledAt: yours }))
    useBimChatStore.setState((s) => withMeta(s, id, meta))
  })().finally(() => titling.delete(id))
  titling.set(id, job)
  return job
}

type BimChatState = {
  /** The open conversation's lines. */
  lines: BimLine[]
  openId: string
  openStartedAt: string
  /** The open conversation's name (`ConvoMeta`). */
  openMeta: ConvoMeta
  /** Other conversations, newest first. A reply that lands after you switched goes to its own one here. */
  past: BimConvo[]
  /** A turn is running. The input never waits on it: lines sent meanwhile queue. */
  busy: boolean
  /** Lines sent and not yet answered, the running one included. */
  queued: number
  /**
   * Send a line. Never blocks: the line and its reply slot show at once, and the turn runs after the ones sent
   * before it. Resolves when this line's reply is in.
   */
  send: (text: string, photos?: IncomingAttachment[], about?: CardRef, line?: LineRef, lookup?: { query: string }) => Promise<void>
  /** BIM asks you something (a check-in). Without `kind` it alternates doing and mood. */
  checkIn: (kind?: "doing" | "mood") => void
  clear: () => void
  /** Start a new conversation. The open one is kept in `past`; what BIM held between messages is dropped. */
  newConvo: () => void
  /** Open a past conversation, archived ones included. Opening an archived chat brings it back to the list. */
  openConvo: (id: string) => void
  /** Delete a conversation from this person's chats. The hub keeps a copy. */
  dropConvo: (id: string) => void
  /** Hide a conversation from the chats list. Search still finds it, and opening it brings it back. */
  archiveConvo: (id: string) => void
  /** Name a conversation yourself. A blank name hands it back to the Title BIMBY. */
  renameConvo: (id: string, title: string) => void
  /** Ask the Title BIMBY to name every kept chat that has no name yet (chats from before it), one at a time, quietly. */
  nameUntitled: () => Promise<void>
  /** Right-click → Make secret: the line, the other side of its exchange, and its filed log row become secret (`make-secret.ts`). */
  makeSecret: (id: string) => void
  /** Right-click → Delete: that one line leaves this chat. What it already filed stays. The other device drops it too. */
  dropLine: (id: string) => void
}

/** The other side of an exchange: your line's reply, or the line of yours a BIM reply answered. */
function pairOf(line: LineRef, lines: BimLine[]): string | undefined {
  const at = lines.find((l) => l.id === line.id)
  if (line.who === "you") return lines.find((l) => l.replyTo === line.id && !l.waiting)?.text
  return at?.replyTo ? lines.find((l) => l.id === at.replyTo)?.text : undefined
}

const unwaited = (lines: BimLine[]): BimLine[] =>
  lines.map((l) => (l.waiting ? { ...l, waiting: undefined, status: "error" as const, text: "Not answered: BIM was closed before this line's turn ran. Send it again." } : l))

type BimChatActions = Pick<BimChatState, "send" | "checkIn" | "clear" | "newConvo" | "openConvo" | "dropConvo" | "archiveConvo" | "renameConvo" | "nameUntitled" | "makeSecret" | "dropLine">

function bimChatActions(set: StoreApi<BimChatState>["setState"], get: StoreApi<BimChatState>["getState"]): BimChatActions {
  return {
      send: async (raw, photos = [], about, line, lookup) => {
        const text = raw.trim()
        if (!text && !photos.length) return
        // "demo cards": a chat with every display BIM can draw, for testing on the Mac and the iPhone (`lib/bim-demo/cards.ts`).
        if (isCardsDemo(text) && !photos.length) {
          const now = new Date()
          const id = cardsDemoId(now)
          const lines = buildCardsDemo(now)
          set((s) => ({ past: shelve(s).filter((c) => c.id !== id), lines, openId: id, openStartedAt: lines[0]!.at, openMeta: { title: CARDS_DEMO_TITLE, titleBy: "you", titledAt: now.getTime() } }))
          if (!get().busy) useMemoryOf(id)
          return
        }
        const tag = photos.length ? `${photos.length === 1 ? "Photo" : `${photos.length} photos`}` : ""
        const sentAt = new Date()
        const mine: BimLine = { id: lineId(), at: sentAt.toISOString(), who: "you", text: [tag, text].filter(Boolean).join(" · "), ...(about ? { aboutCard: about.label } : {}), ...(line && !about ? { aboutLine: { ...line, text: quoteOf(line.text) } } : {}), ...(lookup ? { aboutLookup: quoteOf(lookup.query) } : {}) }
        const ahead = get().queued
        // The conversation this line belongs to, even after you switch away: its turn runs with that chat's memory.
        const convo = get().openId
        const slot: BimLine = { id: lineId(), at: sentAt.toISOString(), who: "bim", text: ahead ? `queued · ${ahead} ahead` : "…", waiting: true, replyTo: mine.id }
        set((s) => ({ queued: s.queued + 1, lines: [...s.lines, mine, slot].slice(-TRANSCRIPT_CAP), openStartedAt: s.openStartedAt || sentAt.toISOString() }))
        // The slot may be in a past conversation by the time it runs or is answered; find it by its id.
        const hasSlot = (ls: BimLine[]) => ls.some((l) => l.id === slot.id)
        const fast = isFastBimCommand(text, sentAt) && !photos.length
        const runTurn = async () => {
          if (!fast) set({ busy: true })
          useMemoryOf(convo)
          set((s) => inConvo(s, hasSlot, (ls) => ls.map((l) => (l.id === slot.id ? { ...l, text: "…" } : l))))
          let reply: BimLine
          try {
            // BIM's last reply before this line, finished ones only: what this line answers.
            const own = convoLinesWhere(hasSlot)
            const at = own.findIndex((l) => l.id === slot.id)
            const lastBim = own.slice(0, at < 0 ? undefined : at).reverse().find((l) => l.who === "bim" && !l.waiting)?.text
            // A turn that never ends must not hold every line sent after it: past TURN_LIMIT_MS this line is marked
            // failed (with "try again") and the next one runs.
            reply = await Promise.race([
              sendToBim(text, sentAt, { llm: useBimLlmMode.getState().on, lastBim, photos, chatId: convo, ...(lookup ? { learned: lookup } : {}), ...(about ? { about } : line ? { line: { ...line, pair: pairOf(line, own) } } : {}) }),
              new Promise<BimLine>((done) => setTimeout(() => done(bimLine(`No answer after ${TURN_LIMIT_MS / 1000}s, so I moved on to your next line.`, { status: "error" })), TURN_LIMIT_MS)),
            ])
          } catch (error) {
            reply = bimLine(`Error: ${error instanceof Error ? error.message : String(error)}`, { status: "error" })
          }
          // A failed turn marks only this line, and offers to send it again.
          if (replyFailed(reply) && text && !photos.length) reply = { ...reply, retry: text, choices: [...(reply.choices ?? []), { label: "try again", text }] }
          const { more, ...rest } = reply
          const done: BimLine = { ...rest, id: slot.id, replyTo: mine.id }
          // A fanned-out turn's parts with cards of their own land right under it (`fanoutLane`).
          const after = (more ?? []).map((l): BimLine => ({ ...l, replyTo: mine.id }))
          const place = (ls: BimLine[]) => ls.flatMap((l) => (l.id === slot.id ? [done, ...after] : [l]))
          // The slot is gone when its chat was cleared (the reply joins it again, if it is open) or deleted (dropped,
          // so it never lands in another chat).
          const home = (st: BimChatState) => hasSlot(st.lines) || st.past.some((c) => hasSlot(c.lines)) || st.openId === convo
          set((s) => ({
            busy: fast ? s.busy : false,
            queued: Math.max(0, s.queued - 1),
            ...(home(s) ? inConvo(s, hasSlot, (ls) => (hasSlot(ls) ? place(ls) : [...ls, done, ...after]).slice(-TRANSCRIPT_CAP)) : {}),
          }))
          // Idle again: the open chat's memory is the one screens read (its open question, check-ins).
          if (!get().queued && !get().busy) useMemoryOf(get().openId)
          // The reply is in: the Title BIMBY names the chat it landed in (after the first reply, again at RETITLE_AT).
          const owner = hasSlot(get().lines) ? get().openId : get().past.find((c) => hasSlot(c.lines))?.id
          if (owner) void titleConvo(owner)
        }
        // Serial queue: writes and model turns, in send order (`chat-queue.ts`). Fast commands run beside it.
        if (fast) await runTurn()
        else await bimTurns(BIM_CHAT_ID, runTurn)
      },
      checkIn: (kind) => {
        if (get().busy || get().queued) return
        const line = checkInLine(kind)
        set((s) => ({ lines: [...s.lines, line].slice(-TRANSCRIPT_CAP) }))
      },
      clear: () => {
        // The other device drops these lines too; a line it sent that this one never saw stays.
        noteLinesGone(get().openId, get().lines.filter((l) => !l.waiting).map((l) => l.id))
        forgetConvo(get().openId, get().busy)
        set({ lines: [], openStartedAt: "", openMeta: NEW_META })
      },
      // Switching never stops, clears or reorders a running turn: its reply finds its own chat by the slot id, and
      // each chat keeps its own memory. Only the screen changes. A turn already running swaps memory when it is done.
      newConvo: () => {
        if (!get().lines.length) {
          // Already a fresh chat; ＋ new on it drops what BIM held for it.
          forgetConvo(get().openId, get().busy)
          return
        }
        set((s) => ({ past: shelve(s), lines: [], openId: convoId(), openStartedAt: "", openMeta: NEW_META }))
        if (!get().busy) useMemoryOf(get().openId)
      },
      openConvo: (id) => {
        const target = get().past.find((c) => c.id === id)
        if (!target || id === get().openId) return
        set((s) => ({
          past: shelve(s).filter((c) => c.id !== id),
          lines: target.lines,
          openId: target.id,
          openStartedAt: target.startedAt,
          openMeta: { title: target.title, ...(target.titleBy ? { titleBy: target.titleBy } : {}), ...(target.titledAt != null ? { titledAt: target.titledAt } : {}) },
        }))
        if (!get().busy) useMemoryOf(id)
      },
      dropConvo: (id) => {
        const cur = get()
        const target = id === cur.openId ? openEntry(cur) : cur.past.find((c) => c.id === id)
        // Deleted on the other device too, and never sent back. The copy goes to the hub's kept file.
        noteChatGone(id, target?.lines.length ? convoRecord(target) : undefined)
        forgetConvo(id, true)
        // The open chat is in the list too: deleting it leaves a fresh "New chat" open. A turn still running in it
        // drops its reply (its chat id is gone), as for a past chat.
        if (id === get().openId) return set({ lines: [], openId: convoId(), openStartedAt: "", openMeta: NEW_META })
        set((s) => ({ past: s.past.filter((c) => c.id !== id) }))
      },
      archiveConvo: (id) => {
        const cur = get()
        const target = id === cur.openId ? (cur.lines.length ? openEntry(cur) : null) : cur.past.find((c) => c.id === id && c.lines.length)
        if (!target || target.archived) return
        const archived: BimConvo = { ...target, archived: true }
        // The chat stays, with its memory, so a reply still running lands in it and opening it restores the thread.
        if (id === cur.openId) {
          const live = cur.past.filter((c) => !c.archived).sort(byLastAt).slice(0, CONVO_CAP)
          const rest = cur.past.filter((c) => c.archived)
          set({ past: [...live, archived, ...rest], lines: [], openId: convoId(), openStartedAt: "", openMeta: NEW_META })
          if (!get().busy) useMemoryOf(get().openId)
          return
        }
        set((s) => ({ past: s.past.map((c) => (c.id === id ? archived : c)) }))
      },
      renameConvo: (id, raw) => {
        const title = cleanTitle(raw)
        const m = metaOf(get(), id)
        if (!m) return
        if (title) return set((s) => withMeta(s, id, { title, titleBy: "you" }))
        // Blank: the name goes back to the BIMBY, which names it again now.
        set((s) => withMeta(s, id, NEW_META))
        void titleConvo(id)
      },
      nameUntitled: async () => {
        const s = get()
        // Chats from before the BIMBY, and ones named by their first line while no model answered. Each is tried
        // once per page load, so a model giving junk is not asked again every time the list opens.
        const ids = convoEntries(s)
          .filter((c) => (!c.titleBy || c.titleBy === "line") && c.lines.length && !triedUntitled.has(c.id))
          .map((c) => c.id)
        for (const id of ids) {
          triedUntitled.add(id)
          await titleConvo(id, { background: true, force: true })
        }
      },
      makeSecret: (id) => {
        const has = (ls: BimLine[]) => ls.some((l) => l.id === id)
        const lines = convoLinesWhere(has)
        const line = lines.find((l) => l.id === id)
        if (!line || line.waiting) return
        // The other side: your line's reply, or the line of yours this reply answered.
        const pair = line.who === "you" ? lines.find((l) => l.replyTo === id && !l.waiting) : lines.find((l) => l.id === line.replyTo)
        const mine = line.who === "you" ? line : pair?.who === "you" ? pair : undefined
        const ids = new Set([id, ...(pair ? [pair.id] : [])])
        set((s) => inConvo(s, has, (ls) => ls.map((l) => (ids.has(l.id) ? { ...l, text: wholeSecret(l.text), ...(l.evidence ? { evidence: l.evidence.map(wholeSecret) } : {}) } : l))))
        if (mine) makeLoggedRowsSecret(mine.text, mine.at)
      },
      dropLine: (id) => {
        const has = (ls: BimLine[]) => ls.some((l) => l.id === id)
        const s = get()
        const home = has(s.lines) ? { id: s.openId, lines: s.lines } : s.past.find((c) => has(c.lines))
        const line = home?.lines.find((l) => l.id === id)
        // A reply still thinking is not a line you can take out: its turn has not landed.
        if (!home || !line || line.waiting) return
        noteLinesGone(home.id, [id])
        if (useLineReply.getState().target?.id === id) useLineReply.getState().set(null)
        set((st) => {
          const next = inConvo(st, has, (ls) => ls.filter((l) => l.id !== id))
          // An emptied past chat is not kept. The open one stays, empty, as clear leaves it.
          if (next.past) next.past = next.past.filter((c) => c.lines.length)
          return next
        })
      },
  }
}

function makeBimChatStore() {
  return create<BimChatState>()(
  persist(
    (set, get) => ({
      lines: [],
      openId: convoId(),
      openStartedAt: "",
      openMeta: NEW_META,
      past: [],
      busy: false,
      queued: 0,
      ...bimChatActions(set, get),
    }),
    {
      name: TRANSCRIPT_KEY,
      storage: createJSONStorage(() => localStorage),
      // A reply slot still waiting when the app closed never finishes: it is kept as a line that says so.
      // A saved transcript from before conversations has `lines` alone: it becomes the open conversation.
      partialize: (s) => ({ lines: unwaited(s.lines), openId: s.openId, openStartedAt: s.openStartedAt, openMeta: s.openMeta, past: s.past.map((c) => ({ ...c, lines: unwaited(c.lines) })) }),
    },
  ),
  )
}

/**
 * One chat store per page. A dev hot reload runs this file again; a second store made then left some
 * screens on the old one, so "chats N" jumped between two counts and ＋ new acted on a copy that held
 * no lines. Now the store made first is kept, and a reload only hands it this copy's actions.
 */
const pageStore = globalThis as { __brain2BimChatStore?: ReturnType<typeof makeBimChatStore> }
const reloaded = !!pageStore.__brain2BimChatStore
export const useBimChatStore = (pageStore.__brain2BimChatStore ??= makeBimChatStore())
if (reloaded) useBimChatStore.setState(bimChatActions(useBimChatStore.setState, useBimChatStore.getState))
// "When does …?" reads what you said earlier in the open chat (`apply-tell.ts` `findSaidDate`).
setSaidInChat(() => useBimChatStore.getState().lines.filter((l) => l.who === "you").map((l) => ({ text: l.text, at: l.at })))
