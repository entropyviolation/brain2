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
import { addComment, dropComment, toggleMark, type BimFeedback } from "@/lib/bim-feedback"
import { buildCardsDemo, cardsDemoId, CARDS_DEMO_TITLE, isCardsDemo } from "@/lib/bim-demo/cards"
import { create, type StoreApi } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"
import { linkText } from "@/lib/bim-flow/entity-link"
import { snapshotFromStores } from "@/lib/bim-flow/store-snapshot"
import { awardCapturePoints } from "@/lib/capture-points"
import { setSaidInChat } from "./apply-tell"
import { askedNote, looksLikeFactQuestion } from "./bim-facts"
import { useBimLlmMode } from "./bim-switchboard"
import { editSummarized } from "@/lib/record-summary/run"
import { readsAsRecordEdit } from "@/lib/record-summary/read"
import { daysBack } from "./log-relative-day"
import { liveFocus, resolveFollowUp, useBimThread } from "./bim-thread"
import { contextScope, readInContext } from "@/lib/context-bimby/run"
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall } from "@/lib/bim-flow/ollama"
import { BIG_RETRY_LABEL, bigRetryText, cloudReady, readBigAsk, withBigModel } from "@/lib/bim-flow/cloud"
import { fireCues } from "./bim-keep"
import { applyAnswerMoney, tryMoneyPhoto } from "@/lib/finance-bimby/run"
import { isDayStory } from "@/lib/recap-bimby/story"
import { gateData, gateNote } from "@/lib/bim-gate/trace-gate"
import { shadowTurn } from "@/lib/bim-gate/shadow"
import { CHAT_LANES, runLanes, type ChatLaneId } from "./bim-lanes"
import { BIM_CHAT_AGENT_ID, BIM_CHAT_REV } from "@/lib/agents/adapters/bim-chat"
import { recorder, type StopReason, type TraceOrigin, type TraceRecorder } from "@/lib/agents/trace"
import { saveTrace } from "@/lib/agents/trace-store"
import { watchModelCalls, watchModelLive } from "@/lib/bim-flow/ollama"
import { ingestIncomingAsync } from "./executor"
import { useIngestStore } from "./ingest-store"
import { trySetup, type SetupReply } from "@/lib/onboard-bimby/run"
import { createChatQueue } from "./chat-queue"
import { carriedPrefix, emptyPrefixReply, readLinePrefix, canonicalPrefix } from "./bim-chat-prefix"
import { PAGE_ID, beat, claim, quiet, release } from "./bim-chat-resume"
import { isFastBimCommand } from "./bim-fast-command"
import { isTapAnswerTurn, tapAnswerLine } from "./bim-tap-answer"
import { askConvoTitle, cleanTitle, RETITLE_AT, yourLineCount } from "./bim-chat-title"
import { notePassing } from "@/lib/passing-bimby/run"
import type { WebSearch } from "@/lib/bim-flow/web-lane"
import { replyToCard } from "@/lib/report-bimby/card-reply"
import { readResolution, replyToLine, quoteOf, useLineReply, type LineRef } from "./line-reply"
import { isReviewRoute, takeReplyQuestion } from "@/lib/reviewer-bimby/chat"
import { cueBody, readLoopClose } from "./loop-reply-read"
import { readTodoAmend } from "./todo-amend"
import { learnFrom } from "@/lib/learn-bimby/run"
import { parseLearnedLine } from "@/lib/learn-bimby/read"
import { makeLoggedRowsSecret, wholeSecret } from "./make-secret"
import { noteChatGone, noteLinesGone } from "@/lib/bim-chat-sync/store"
import type { CardRef } from "@/lib/report-bimby/reply-target"
import { hasSecretSpans, stripSecretSpans, stripSecretsDeep } from "@/lib/secrets"
import { secretsAskedFor } from "@/lib/secrets-store"
import { mayAskGap, nextQuestion } from "@/lib/follow-through/ask"
import { openAskBudget, type AskBudget } from "./ask-budget"
import { observeLine } from "@/lib/follow-through/run"
import { followLedger } from "@/lib/follow-through/store"
import type { IncomingAttachment } from "./types"
import { BIM_CHAT_ID, BIM_CHAT_SOURCE, type BimLine, CONVO_CAP, type LaneCtx, type SendOpts, TRANSCRIPT_CAP, TURN_LIMIT_MS, TurnCancelled, type TurnLive, type TurnStage, bimChoices, liveLine, bimLine, bimReplyText, executorSend, lineId, replyFailed } from "./bim-chat-line"
import { attachmentTag } from "./chat-drop"
import { type BimChatState, type BimConvo, type ConvoMeta, NEW_META, allBimLines, earlierTurns, byLastAt, convoEntries, convoId, convoLinesWhere, convoRecord, convoTitle, inConvo, metaOf, openEntry, pairOf, shelve, unwaited, withMeta } from "./bim-chat-convos"
import { forgetConvo, mem, memoryOwnerId, switchMemoryTo } from "./bim-chat-memory"
import { checkInLine, keepFact, keepMomentsIn, rememberLearned } from "./bim-chat-asks"
import { ASK_ME_ROUTE, askAnswerText, readAskAnswer, useAskFeedbackStore } from "@/lib/ask-me/answer"
import { settleAskMe } from "@/lib/ask-me/run"
import { cutReplyText, noteTurn, tryCorrect, undoTop, writesSince } from "./bim-chat-correct-run"
import { cueGate, learnModelRead, learnQuietly, modelEvent, resolveGate } from "./bim-chat-models"
import { LANE_BODIES, guardHolds } from "./bim-chat-lane-bodies"
import { observeQuietly } from "./bim-chat-observe"
import { dropObservations } from "./bim-observations"
import { useBimTalkDial } from "@/lib/filing-bimby/dial"
import { talkMore } from "@/lib/bim-talk/more"
import { terse, wantsMore } from "@/lib/bim-talk/talk"
import { inArea, LINE_FACTS_V, stampFacts } from "./bim-line-facts"
import { newItemWriteRunId, peekItemWriteAttribution, withItemWriteSource } from "@/lib/item-write-source"

// Everything screens and tests import from here. The parts live in the `bim-chat-*.ts` files beside this one.
export { BIM_CHAT_ID, BIM_CHAT_SOURCE, TURN_LIMIT_MS, TRANSCRIPT_CAP, CONVO_CAP, replyFailed, bimChoices, bimReplyText } from "./bim-chat-line"
export type { BimChoice, BimLine } from "./bim-chat-line"
export { convoLabel, convoLastAt, convoEntries, searchConvos, archivedConvos, convoTitle, allBimLines } from "./bim-chat-convos"
export type { ConvoMeta, BimConvo } from "./bim-chat-convos"
export { openTellQuestion, openAskBack } from "./bim-chat-memory"
export type { AskBack } from "./bim-chat-memory"
export { useBimFactsStore, CHECK_INS, CHECKIN_EVERY_MS, checkInLine, checkInDue } from "./bim-chat-asks"

/** BIM chat's turns, one at a time in send order. Fast commands skip this queue (see `bim-fast-command.ts`). */
const bimTurns = createChatQueue()
/** Vitest only: artificial delay inside `sendToBim` to assert fast commands finish first. */
let bimTurnDelayMs = 0
export function setBimTurnDelayForTests(ms: number): void {
  bimTurnDelayMs = Math.max(0, ms)
}
const TRANSCRIPT_KEY = "bimchat-transcript"
/** After load, how long before lines queued when BIM closed run again. */
const RESUME_AFTER_MS = 5000

/**
 * The thread (`bim-thread.ts`): a short follow-up to the last question ("and last week?", "what about
 * Carl?", "where did she go?") becomes the whole question, in code, before any lane reads it. An open
 * question owns the line instead; a new question is the one thing that may follow BIM's "Do you know?".
 */
function followUp(text: string, now: Date) {
  const focus = liveFocus(now)
  if (!focus || mem.tell || mem.fact) return null
  if (mem.ask && !/\?\s*$/.test(text)) return null
  if (useIngestStore.getState().getPending(BIM_CHAT_SOURCE.channel, BIM_CHAT_ID)) return null
  let snap: ReturnType<typeof snapshotFromStores> | null = null
  return resolveFollowUp(text, focus, (t) => linkText((snap ??= snapshotFromStores()), t, { kind: "person" }))
}

/**
 * The Context BIMBY (`lib/context-bimby/run.ts`): with LLM on, a line that points back at the chat ("log that",
 * "the first one", "like you said earlier") is rewritten whole from the turns before it. Same guards as the thread:
 * an open question owns the line. A reply-to line already says what it answers; a line with secrets keeps its words.
 */
async function inContext(text: string, now: Date, opts: SendOpts & { line?: unknown }) {
  if (!opts.llm || opts.line || opts.raw || !contextScope(text)) return null
  if (mem.tell || mem.fact || mem.ask) return null
  if (useIngestStore.getState().getPending(BIM_CHAT_SOURCE.channel, BIM_CHAT_ID)) return null
  const crew = await chatCrew().catch(() => null)
  if (!crew) return null
  return readInContext(text, earlierTurns(text, !!opts.secrets, 40), now, { call: ollamaCall(crew.main, AbortSignal.timeout(20_000)), crew })
}

/**
 * One line from you. Never throws. A follow-up is made whole from the thread first; the reply carries
 * `readAs` so you can see what BIM took it to mean. Any question becomes the thread's new focus.
 */
type SendToBimOpts = { llm?: boolean; lastBim?: string; photos?: IncomingAttachment[]; origin?: TraceOrigin; about?: CardRef; line?: LineRef & { pair?: string }; search?: WebSearch; chatId?: string; learned?: { query: string }; lineId?: string; signal?: AbortSignal; onLive?: (live: TurnLive) => void; summaryFor?: string; askMe?: string }

/**
 * One turn is one write run (graph integrity G1): every item write any lane makes in it shares one `runId`, names
 * the lane that made it (`runLanes`' `wrap`), and says the line it came from. The reply carries the run id, so
 * the turn can be undone or judged as one run. A nested turn (`big:`) shares the outer run.
 */
export function sendToBim(text: string, now = new Date(), opts: SendToBimOpts = {}): Promise<BimLine> {
  const outer = peekItemWriteAttribution()
  const runId = outer?.surface === "bim" && outer.runId ? outer.runId : newItemWriteRunId(now.getTime())
  return withItemWriteSource({ surface: "bim", name: "BIM chat", actor: "machine", runId, ...(opts.lineId ? { from: [opts.lineId] } : {}) }, async () => {
    const line = await sendToBimTurn(text, now, opts)
    return line.runId ? line : { ...line, runId }
  })
}

async function sendToBimTurn(text: string, now: Date, opts: SendToBimOpts): Promise<BimLine> {
  // Secret spans (`docs/SECRETS.md`): unless this line EXPLICITLY includes secrets (passphrase typed), every reader
  // of the turn — router, lanes, patterns, cues, follow-through, learning, the Trace — gets the line with its
  // `\secret` spans cut out. Only the executor's write keeps your exact words (`raw`), so the span stays in the
  // vault for a later unlocked read and the covert tallies.
  // `big: …` runs this one turn on the big cloud model (`lib/bim-flow/cloud.ts`), when BIG is on.
  const big = opts.photos?.length ? null : readBigAsk(text)
  if (big) {
    if (!big.body) return bimLine("Nothing after “big:”. What should the big model read?")
    if (!opts.llm || !cloudReady()) return bimLine("Big models are off. Turn on BIG in BIM's side panel and pick a model, then send it again.", { status: "error" })
    return withBigModel(() => sendToBim(big.body, now, opts))
  }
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
  const unwatchCalls = watchModelCalls((call) => rec.add(modelEvent(call, turn.stage, rec.clock())))
  // The waiting line's live text: which step asks which model, and its words as they stream (`watchModelLive`).
  const unwatchLive = opts.onLive ? watchModelLive((live) => opts.onLive!({ stage: turn.stage, model: live.model, text: live.text })) : () => {}
  const unwatch = () => {
    unwatchCalls()
    unwatchLive()
  }
  // A cancelled turn stops counting model calls at once: a call it still makes is not the next turn's (2026-12-05).
  opts.signal?.addEventListener("abort", unwatch, { once: true })
  const newestBefore = useIngestStore.getState().events[0]?.id
  const fastTurn = !opts.photos?.length && (isFastBimCommand(text, now) || isTapAnswerTurn(text, now, opts.lastBim))
  if (bimTurnDelayMs && !fastTurn) await new Promise<void>((done) => setTimeout(done, bimTurnDelayMs))
  let learn = false
  let route: string | undefined
  const close = (line: BimLine): BimLine => {
    route = line.route
    try {
      const stop: StopReason = line.status === "error" ? "error" : line.status === "needs_clarify" ? "needs-person" : "done"
      const proposals = line.reportId || line.wireId || line.dayId || line.habitLineId || line.onboardId ? 1 : 0
      const trace = rec.finish(stop, { text: line.text, proposals, wrote: writesSince(newestBefore).map((e) => e.kind ?? "write") })
      saveTrace(secrets ? trace : stripSecretsDeep(trace))
    } catch {}
    return { ...stampFacts(line), traceId: rec.id }
  }
  try {
    // A paste of what you learned, after the Google key on a line (`lib/learn-bimby/`), or a line that starts "learned:".
    const learned = opts.photos?.length ? null : opts.learned ? { query: opts.learned.query, body: text } : parseLearnedLine(text)
    if (learned) {
      turn.stage = "learn"
      const t0 = rec.clock()
      const step = await prep(() => learnFrom(learned.body, learned.query, now, { remember: rememberLearned, ...(opts.llm ? { modelRead: learnModelRead } : {}) }))
      const kept = step.got
      rec.add({ kind: "tool-call", actor: "learn", status: prepStatus(step), t0, ...prepNote(step) })
      if (kept) return close(bimLine(kept.text, { route: kept.route, kind: "tell" as BimLine["kind"] }))
      turn.stage = "correct"
    }
    // A line sent as a reply to one change on a card goes to the Card Reply BIMBY first (`lib/report-bimby/card-reply.ts`).
    if (opts.about) {
      turn.stage = "card-reply"
      const t0 = rec.clock()
      const step = await prep(() => replyToCard(text, opts.about!, now, { search: opts.search }))
      const replied = step.got
      rec.add({ kind: "tool-call", actor: "card-reply", status: prepStatus(step), t0, ...prepNote(step) })
      if (replied) return close(bimLine(replied.text, { route: replied.route, ...(replied.reportId ? { reportId: replied.reportId } : {}), ...(replied.evidence?.length ? { evidence: replied.evidence } : {}) }))
      turn.stage = "correct"
    }
    // The line after an Ask me line (or a reply to one) answers its questions: each answer is kept on its question,
    // critique of the questions is kept for the next Ask me, and nothing becomes a Tracking log (`lib/ask-me/answer.ts`).
    if (opts.askMe && !opts.photos?.length) {
      const plan = readAskAnswer(opts.askMe, text)
      if (plan) {
        turn.stage = "ask-me"
        for (const p of plan.pairs) {
          const note = askedNote(p.question, p.answer)
          if (note) keepFact(note, now)
        }
        if (plan.feedback.length) useAskFeedbackStore.getState().add(plan.feedback, now)
        // A purchase in an answer (its words, or a pasted order confirmation) is the Financial BIMBY's too.
        const moneyText = applyAnswerMoney(plan.pairs.map((p) => ({ answer: p.answer, paste: p.paste })), opts.askMe, now)
        const reply = moneyText ? `${askAnswerText(plan)}\n\n${moneyText}` : askAnswerText(plan)
        const route = `ASK ME · answers ${plan.pairs.length}${plan.feedback.length ? " · feedback" : ""}${moneyText ? " · money" : ""} · code`
        rec.add({ kind: "decision", actor: "ask-me", status: "ok", note: route })
        return close(bimLine(reply, { route, kind: "tell" as BimLine["kind"] }))
      }
    }
    // A line sent as a reply to an earlier chat line (right-click → Reply to): a to-do that line made may be done or
    // dropped (`line-reply.ts`). Anything else goes on through the chat with the quoted line as what it answers.
    // A reply to a line that shows an open review question is its answer: the review lane takes it, with that line as `lastBim`.
    if (opts.line?.who === "bim" && takeReplyQuestion(opts.line.text)) {
      rec.add({ kind: "decision", actor: "line-reply", status: "skip", note: "review question" })
      opts = { ...opts, lastBim: opts.line.text, line: undefined }
    }
    if (opts.line) {
      turn.stage = "line-reply"
      const t0 = rec.clock()
      const step = await prep(() => replyToLine(text, opts.line!, now, opts.llm ? resolveGate : undefined))
      const replied = step.got
      rec.add({ kind: "tool-call", actor: "line-reply", status: prepStatus(step), t0, ...prepNote(step) })
      if (replied) return close(bimLine(replied.text, { route: replied.route, kind: "todo-today" as BimLine["kind"] }))
      opts = { ...opts, lastBim: opts.line.who === "bim" ? opts.line.text : opts.line.pair ?? opts.lastBim }
      turn.stage = "correct"
    }
    // The line right under an "Open loop:" cue that says it is done ("sent it yesterday"), or to close it ("close
    // this", "never mind", "not a loop"), closes it without Reply to.
    if (!opts.line && opts.lastBim && cueBody(opts.lastBim) && (readResolution(text) === "done" || readLoopClose(text)) && text.length <= 160) {
      turn.stage = "line-reply"
      const t0 = rec.clock()
      const step = await prep(() => replyToLine(text, { id: "last-bim", who: "bim", text: opts.lastBim! }, now))
      const replied = step.got
      rec.add({ kind: "tool-call", actor: "line-reply", status: prepStatus(step), t0, note: step.failed ? `loop cue · ${step.failed}` : "loop cue" })
      if (replied) return close(bimLine(replied.text, { route: replied.route, kind: "todo-today" as BimLine["kind"] }))
      turn.stage = "correct"
    }
    // The next line after BIM filed a to-do can amend it without Reply to: not today, a price, a list.
    // An "Open loop:" cue is not a filed to-do: the line after it never amends one by itself.
    if (!opts.line && opts.lastBim && !cueBody(opts.lastBim) && readTodoAmend(text)) {
      turn.stage = "line-reply"
      const t0 = rec.clock()
      const step = await prep(() => replyToLine(text, { id: "last-bim", who: "bim", text: opts.lastBim! }, now))
      const replied = step.got
      rec.add({ kind: "tool-call", actor: "line-reply", status: prepStatus(step), t0, note: step.failed ? `last-bim · ${step.failed}` : "last-bim" })
      if (replied) return close(bimLine(replied.text, { route: replied.route, kind: "todo-today" as BimLine["kind"] }))
      turn.stage = "correct"
    }
    // The line after a record summary, when it states something, proposes edits to that record. A question stays a question.
    if (opts.summaryFor && !opts.photos?.length && readsAsRecordEdit(text) && !useIngestStore.getState().getPending(BIM_CHAT_SOURCE.channel, BIM_CHAT_ID)) {
      turn.stage = "record-edit"
      const t0 = rec.clock()
      const step = await prep(() => editSummarized(opts.summaryFor!, text, now, { llm: !!opts.llm }))
      const edited = step.got
      rec.add({ kind: "tool-call", actor: "record-summary", status: prepStatus(step), t0, ...prepNote(step) })
      if (edited) return close(bimLine(edited.text, { route: edited.route, kind: "tell", reportId: edited.reportId, summaryFor: edited.itemId }))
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
    // Review and follow-through taps: code only, before correction, lanes, router, cues, passing.
    if (!opts.photos?.length) {
      const tap = tapAnswerLine(text, now, opts.lastBim)
      if (tap) {
        turn.stage = "review"
        rec.add({ kind: "decision", actor: tap.route?.startsWith("FOLLOW ·") ? "follow-through" : "review", status: "ok", note: tap.route })
        return close(tap)
      }
    }
    opts.signal?.throwIfAborted()
    const routed = await routeToBim(text, now, { ...opts, ...kept, rec, turn }, newestBefore)
    // Past the time limit nothing more is written: no follow-through, no passing notes, no cues.
    opts.signal?.throwIfAborted()
    // One question per turn, granted by the switchboard: the reply's own question spends it, and none is granted on a
    // filing or an urgent line (`ask-budget.ts`, `docs/AGENT_LAB_TEST_PROPOSAL.md` Architecture 2).
    const budget = openAskBudget(routed, text)
    turn.stage = "follow-through"
    let t0 = rec.clock()
    // TALK on `log`: hints and small talk go, and no question is added (`lib/bim-talk/talk.ts`).
    const dial = useBimTalkDial.getState().dial
    const quiet = dial === "log" && routed.status !== "error" && routed.status !== "needs_clarify" ? { ...routed, text: terse(routed.text) } : routed
    const followedLine = dial === "log" ? quiet : await followed(routed, text, now, opts, budget)
    // Waiting review questions are the REVIEW key's count under the message box (`components/Bim/proposal-board.tsx`),
    // not a line in the reply. The once-a-day nudge line left chat on 2026-12-18.
    const line = followedLine
    rec.add({ kind: "tool-call", actor: "follow-through", status: line === routed || line === quiet ? "pass" : "ok", t0, ...(budget.refused.length ? { note: `ask refused: ${budget.refused.map((r) => `${r.lane} (${r.why})`).join(", ")}` } : {}) })
    // BIM learns lasting things about you from what you say, after the reply, off the turn (`lib/coach-bimby/learn.ts`).
    // Started in `finally`, once this turn's Trace stops counting model calls.
    learn = !!opts.llm && !opts.photos?.length && line.status !== "error" && !inArea(line, "ME", "COACH", "REMIND")
    // A cue (“remind me if I'm thinking about ordering food”) is checked against every line, after BIM has answered it.
    if (opts.photos?.length || line.status === "error" || inArea(line, "KEEP", "CORRECT")) return close(line)
    // Things said in passing ("spent a few hrs building playlists", "Carl gets home 2pm") go on today's Tracking
    // notes (`lib/passing-bimby/`), unless this turn already filed tracking or the stream card is proposing it.
    turn.stage = "passing"
    opts.signal?.throwIfAborted()
    t0 = rec.clock()
    const filedTracking = writesSince(newestBefore).some((e) => TRACKING_KINDS.has(String(e.kind)))
    // A card about a person (PERSON, GRAPH) is about who they are, not what you did today: "been dating ever since" is no activity.
    // A kitchen line (KITCHEN) is filed whole: "… ok go tomorrow" became "Can get, about 1 PM" on Tracking.
    // A recap correction is about that day. Passing used to shred it onto today ("least · pick up the").
    // A line that says it was another day ("went to the gym a week ago") is not today's (2026-12-04 review).
    // An Operations reply is about that operation: "how much time have i spent working on <it>?" put "working on
    // <it>" on today's Tracking (2026-12-06).
    // A turn that filed Tracking still keeps the mood it said: "currently painting a sign … weeping all morning" (2026-12-19).
    const passing = inArea(line, "LONG-READ", "STREAM", "PERSON", "GRAPH", "KITCHEN", "RECAP", "YIELD", "SHORT", "OPS") || line.status === "needs_clarify" || daysBack(text) ? null : notePassing(text, now, filedTracking ? "mood" : undefined)
    rec.add({ kind: "tool-call", actor: "passing", status: passing ? "ok" : "pass", t0, ...(passing ? { note: `${passing.notes.length} note(s) on ${passing.date}` } : {}) })
    let said = passing && dial !== "log" ? { ...line, text: `${line.text}\n\n${passing.reply}` } : line
    // TALK on `chat`: a line that was only filed gets a few words and a question back.
    if (dial === "chat" && opts.llm && wantsMore(text, line)) {
      turn.stage = "talk"
      t0 = rec.clock()
      const more = await talkMore(text, earlierTurns(raw), opts.signal)
      opts.signal?.throwIfAborted()
      rec.add({ kind: "tool-call", actor: "talk", status: more ? "ok" : "pass", t0 })
      if (more) said = { ...said, text: `${more}\n\n${said.text}` }
    }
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
  } catch (error) {
    // A turn that throws (or is cancelled at its time limit) still closes and saves its Trace, so the thought strip
    // shows where it stopped. Before 2026-12-05 only `close` saved it, and a thrown turn kept none.
    const cut = !!opts.signal?.aborted
    rec.add({ kind: "error", actor: turn.stage, status: "error", note: cut ? `cancelled after ${TURN_LIMIT_MS / 1000}s` : error instanceof Error ? error.message : String(error) })
    return close(bimLine(cut ? `No answer after ${TURN_LIMIT_MS / 1000}s, so I stopped.` : `Error: ${error instanceof Error ? error.message : String(error)}`, { status: "error" }))
  } finally {
    unwatch()
    if (learn && !opts.signal?.aborted) void learnQuietly(text, now)
    // Every line, read by every code reader after the reply, off the turn: one observation row, and an `observe`
    // event on this turn's Trace (`bim-chat-observe.ts`). Lanes still decide the reply and the filing.
    observeQuietly({ raw, lineId: opts.lineId ?? rec.id, traceId: rec.id, at: now, ...(route ? { route } : {}) })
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
 * A prep stage's answer, or null. A throw is kept, so the Trace says `error` and names it. These stages used to
 * `.catch(() => null)` and record `pass`, which reads as "not mine" (2026-12-05).
 */
async function prep<T>(run: () => Promise<T | null> | T | null): Promise<{ got: T | null; failed?: string }> {
  try {
    return { got: await run() }
  } catch (error) {
    return { got: null, failed: error instanceof Error ? error.message : String(error) }
  }
}
const prepStatus = (step: { got: unknown; failed?: string }) => (step.got ? "ok" : step.failed ? "error" : "pass")
const prepNote = (step: { failed?: string }) => (step.failed ? { note: step.failed } : {})

/** The follow-through ledger's read of a plain line, and its one-tap question. */
async function followed(line: BimLine, text: string, now: Date, opts: { photos?: IncomingAttachment[] }, budget: AskBudget = openAskBudget(line, text)): Promise<BimLine> {
  if (opts.photos?.length || line.wireId || line.dayId || line.reportId || line.choices?.length || line.status === "needs_clarify" || line.status === "error" || inArea(line, "STREAM", "FOLLOW", "DAY", "SOCIAL", "TODAY", "RECAP") || isDayStory(text)) return line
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

/** Executor writes that already put this line on Tracking, so the Passing BIMBY leaves it alone. */
const TRACKING_KINDS = new Set(["track", "location", "mood", "sleep", "start", "stop", "count", "note", "switch", "log", "intake", "activity"])

/**
 * One turn's routing, into the Trace `sendToBim` keeps (`lib/agents/trace.ts`): the correction read, the thread's
 * reading, every lane tried. `sendToBim` adds the follow-through read and the cues, then closes the Trace.
 */
async function routeToBim(
  said: string,
  now: Date,
  opts: SendOpts & { rec: TraceRecorder; turn: TurnStage },
  newestBefore: string | undefined,
): Promise<BimLine> {
  const { rec } = opts
  // The item after a bare prefix: BIM just asked “What's the item?”, so this line takes that prefix (`carriedPrefix`).
  const carried = opts.photos?.length ? null : carriedPrefix(opts.lastBim, said)
  if (carried) rec.add({ kind: "decision", actor: "prefix", status: "pass", note: `carried ${carried}: from the line before` })
  // "brain2 note: x" is filed as "brain2: x" (`canonicalPrefix`).
  const text = carried ? `${carried}: ${said.trim()}` : opts.photos?.length ? said : canonicalPrefix(said)
  // A prefix says where the words go, so it is read before the correction lane and the router. On 2026-12-04 three
  // prefixed lines were answered “that reads as a fix to my last reply” and nothing was filed.
  const prefix = opts.photos?.length ? null : readLinePrefix(text)
  if (prefix?.empty) {
    rec.add({ kind: "decision", actor: "prefix", status: "ok", note: prefix.name })
    return bimLine(emptyPrefixReply(prefix), { kind: "tell", route: "PREFIX · code" })
  }
  if (!opts.photos?.length && !prefix) {
    const t0 = rec.clock()
    const step = await prep(() => tryCorrect(text, now, opts, sendLine))
    const fixed = step.got
    rec.add({ kind: "decision", actor: "correct", status: prepStatus(step), t0, ...(fixed?.route ? { note: fixed.route } : prepNote(step)) })
    if (fixed) return fixed
  }
  let read: { text: string } | null = null
  try {
    read = opts.photos?.length ? null : followUp(text, now)
  } catch {
    read = null
  }
  if (read) rec.add({ kind: "decision", actor: "thread", status: "pass", note: `read as: ${read.text}` })
  if (!read && !opts.photos?.length && !prefix) {
    const t0 = rec.clock()
    opts.turn.stage = "context"
    const whole = await inContext(text, now, opts)
    opts.turn.stage = "correct"
    rec.add({ kind: "decision", actor: "context", status: whole ? "ok" : "pass", t0, ...(whole ? { note: `read as (${whole.scope}, ${whole.turns} turns): ${whole.text}` } : {}) })
    if (whole) read = { text: whole.text }
  }
  const asked = read?.text ?? text
  const undoBefore = undoTop()
  const line = await sendLine(asked, now, opts)
  // A cancelled turn leaves the thread and the correction memory alone: they belong to the line running now.
  opts.signal?.throwIfAborted()
  if (!opts.photos?.length && line.status !== "error" && looksLikeFactQuestion(asked)) {
    useBimThread.getState().setFocus({ question: asked.trim(), at: now.getTime() })
  }
  if (!opts.photos?.length) noteTurn(asked, now, line, newestBefore, undoBefore)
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
    // Shadow always records. The flag narrows only when it is on, the kind is sure, and no replay filter is set.
    const shadow = shadowTurn(text, now.getHours(), learnedGateOn())
    const narrowed = !!shadow?.allow && !evalLaneFilter
    if (shadow) opts.rec?.add({ kind: "decision", actor: "gate", status: "pass", note: gateNote(shadow.pick, narrowed), data: gateData(shadow.pick, narrowed) })
    const catchAll: { error?: unknown } = {}
    const hit = await runLanes(CHAT_LANES, LANE_BODIES, ctx, {
      ...(evalLaneFilter ? { allow: evalLaneFilter } : shadow?.allow ? { allow: shadow.allow } : {}),
      ...(opts.signal ? { signal: opts.signal } : {}),
      is: (guard) => guardHolds(guard, ctx),
      rec: opts.rec,
      note: (line) => line.route ?? line.kind,
      catchAll,
      onLane: (lane) => {
        if (opts.turn) opts.turn.stage = lane
      },
      wrap: (lane, run) => withItemWriteSource({ surface: "bim", name: `BIM chat · ${lane}`, actor: "machine" }, run),
    })
    // The ladder is last and always answers, so a miss here means the lane list was cut short.
    // A throw from that lane already ran the body (`catchAll`); it is not run again.
    // The lane that took the turn is a typed fact on the reply (`bim-line-facts.ts`), not read back from its label.
    if (hit) return withMoments({ ...hit.line, facts: { ...hit.line.facts, v: LINE_FACTS_V, lane: hit.lane } }, text, now, hit.lane)
    if (catchAll.error) {
      const message = catchAll.error instanceof Error ? catchAll.error.message : String(catchAll.error)
      return bimLine(`Error: ${message}`, { status: "error" })
    }
    return (await LANE_BODIES.ladder(ctx))!
  } catch (error) {
    return bimLine(`Error: ${error instanceof Error ? error.message : String(error)}`, { status: "error" })
  }
}

/**
 * A long line that tells moments ("resets at around 6pm") keeps them as facts, whatever lane filed the rest, and the
 * reply says so. A short line is the fact lane's own. Never throws.
 */
function withMoments(line: BimLine, text: string, now: Date, lane: string): BimLine {
  if (text.length <= 160 || lane === "fact" || line.status === "error") return line
  try {
    const kept = keepMomentsIn(text, now)
    return kept ? { ...line, text: `${line.text}\n${kept}` } : line
  } catch {
    return line
  }
}

let evalLaneFilter: ((lane: ChatLaneId) => boolean) | null = null

/**
 * The one switch for C2 (`docs/AGENT_COST_PLAN.md`). Default off, so a real turn offers every lane.
 * On, a sure kind offers only its lanes (`shadowTurn`). Read here, beside the replay filter.
 */
export function learnedGateOn(): boolean {
  try {
    return typeof process !== "undefined" && process.env.BRAIN2_LEARNED_GATE === "1"
  } catch {
    return false
  }
}

/**
 * Scorecard replays only: keep some lanes out of the next turns (the learned gate's G1.5 test, `lib/bim-gate/`).
 * The app never sets it. A real turn offers every lane unless `learnedGateOn` is set. Pass null to clear.
 * When this is set it wins over the flag, so a replay's own filter stays the one that runs.
 */
export function setEvalLaneFilter(filter: ((lane: ChatLaneId) => boolean) | null): void {
  evalLaneFilter = filter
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

type BimChatActions = Pick<BimChatState, "send" | "checkIn" | "askMe" | "clear" | "newConvo" | "openConvo" | "dropConvo" | "archiveConvo" | "unarchiveConvo" | "renameConvo" | "nameUntitled" | "makeSecret" | "dropLine" | "markLine" | "commentLine" | "dropLineComment" | "resumeQueued">

type QueuedTurn = { text: string; photos: IncomingAttachment[]; about?: CardRef; line?: LineRef; lookup?: { query: string }; convo: string; sentAt: Date; mine: BimLine; slot: BimLine; fast: boolean }

function bimChatActions(set: StoreApi<BimChatState>["setState"], get: StoreApi<BimChatState>["getState"]): BimChatActions {
  /** Fast commands running beside the queue; a slow turn waits for them before it swaps `mem`. */
  const fastInFlight = new Set<Promise<void>>()
  /** Changes one finished reply's feedback, in whichever chat holds it. A new line object, so sync sends it. */
  const patchFeedback = (id: string, change: (fb: BimFeedback | undefined) => BimFeedback | undefined) => {
    const has = (ls: BimLine[]) => ls.some((l) => l.id === id && l.who === "bim" && !l.waiting)
    if (!has(get().lines) && !get().past.some((c) => has(c.lines))) return
    set((s) =>
      inConvo(s, has, (ls) =>
        ls.map((l) => {
          if (l.id !== id) return l
          const feedback = change(l.feedback)
          if (feedback === l.feedback) return l
          const { feedback: _old, ...rest } = l
          return feedback ? { ...rest, feedback } : rest
        }),
      ),
    )
  }
  /**
   * A reply marked down, while BIG is on, offers to send your line again on the big cloud model. Taking the
   * mark off takes the offer away. Only a plain text line of yours is offered (no photo, card or quoted line).
   */
  const offerBigRetry = (id: string) => {
    const has = (ls: BimLine[]) => ls.some((l) => l.id === id && l.who === "bim")
    const lines = convoLinesWhere(has)
    const reply = lines.find((l) => l.id === id)
    const mine = reply && lines.find((l) => l.id === reply.replyTo && l.who === "you")
    if (!reply || !mine) return
    const plain = !!mine.text.trim() && !mine.aboutCard && !mine.aboutLine && !mine.aboutLookup && !/^(?:\d+ )?photos? · /i.test(mine.text)
    const want = plain && cloudReady() && reply.feedback?.mark === "down"
    const had = (reply.choices ?? []).some((c) => c.label === BIG_RETRY_LABEL)
    if (want === had) return
    const rest = (reply.choices ?? []).filter((c) => c.label !== BIG_RETRY_LABEL)
    const choices = want ? [...rest, { label: BIG_RETRY_LABEL, text: bigRetryText(mine.text) }] : rest
    set((st) =>
      inConvo(st, has, (ls) =>
        ls.map((l) => {
          if (l.id !== id) return l
          const { choices: _old, ...bare } = l
          return choices.length ? { ...bare, choices } : bare
        }),
      ),
    )
  }
  /** One line's turn, in the serial queue (beside it for a fast command). Resolves when its reply is in. */
  const queueTurn = async ({ text, photos, about, line, lookup, convo, sentAt, mine, slot, fast: fastCommand }: QueuedTurn) => {
    beat()
    // A fast command runs beside a slow turn only in the chat whose memory that turn holds. In another chat it
    // waits its turn, so it never swaps `mem` under the running turn (2026-12-05).
    const fast = fastCommand && (!get().busy || memoryOwnerId() === convo)
    // The slot may be in a past conversation by the time it runs or is answered; find it by its id.
    const hasSlot = (ls: BimLine[]) => ls.some((l) => l.id === slot.id)
    const runTurn = async () => {
      if (!fast) {
        set({ busy: true })
        // And a slow turn waits for fast commands still running, so it never swaps `mem` under them either.
        while (fastInFlight.size) await Promise.all([...fastInFlight])
      }
      switchMemoryTo(convo)
      // Started: from here on a closed page saves it as cut short, never runs it twice (`unwaited`).
      set((s) => inConvo(s, hasSlot, (ls) => ls.map((l) => (l.id === slot.id ? { ...l, text: "…", ...(l.resume ? { resume: { ...l.resume, started: true } } : {}) } : l))))
      let reply: BimLine
      const stop = new AbortController()
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        // BIM's last reply before this line, finished ones only: what this line answers.
        const own = convoLinesWhere(hasSlot)
        const at = own.findIndex((l) => l.id === slot.id)
        const earlier = own.slice(0, at < 0 ? undefined : at).reverse()
        const prevBim = earlier.find((l) => l.who === "bim" && !l.waiting)
        const lastBim = prevBim?.text
        const replied = line ? own.find((l) => l.id === line.id) : undefined
        const summaryFor = replied?.summaryFor ?? (line ? undefined : prevBim?.summaryFor)
        const askedLine = line ? replied : prevBim
        const askMe = askedLine?.who === "bim" && ASK_ME_ROUTE.test(askedLine.route ?? "") ? askedLine.text : undefined
        const newestBefore = useIngestStore.getState().events[0]?.id
        // A turn that never ends must not hold every line sent after it: past TURN_LIMIT_MS this line is marked
        // failed (with "try again") and the next one runs.
        // The timer also aborts the turn's signal: every later stage, lane and ladder write is refused, so a late
        // turn never writes or touches `mem` while the next line runs (2026-12-05).
        // The slot shows what the turn is doing while it waits: "route · qwen3.5:4b · lane: lists".
        const onLive = (live: TurnLive) => {
          if (stop.signal.aborted) return
          const said = liveLine(live)
          set((s) => inConvo(s, hasSlot, (ls) => ls.map((l) => (l.id === slot.id && l.waiting && l.text !== said ? { ...l, text: said } : l))))
        }
        reply = await Promise.race([
          sendToBim(text, sentAt, { llm: useBimLlmMode.getState().on, lastBim, photos, chatId: convo, lineId: mine.id, signal: stop.signal, onLive, ...(summaryFor ? { summaryFor } : {}), ...(askMe ? { askMe } : {}), ...(lookup ? { learned: lookup } : {}), ...(about ? { about } : line ? { line: { ...line, pair: pairOf(line, own) } } : {}) }),
          new Promise<BimLine>((done) => {
            timer = setTimeout(() => {
              stop.abort(new TurnCancelled())
              const cut = cutReplyText(newestBefore, TURN_LIMIT_MS / 1000)
              done(bimLine(cut.text, { status: cut.saved ? "ok" : "error" }))
            }, TURN_LIMIT_MS)
          }),
        ])
      } catch (error) {
        reply = bimLine(`Error: ${error instanceof Error ? error.message : String(error)}`, { status: "error" })
      } finally {
        clearTimeout(timer)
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
      release(slot.id)
      if (!get().queued) quiet()
      // Idle again: the open chat's memory is the one screens read (its open question, check-ins).
      if (!get().queued && !get().busy) switchMemoryTo(get().openId)
      // The reply is in: the Title BIMBY names the chat it landed in (after the first reply, again at RETITLE_AT).
      const owner = hasSlot(get().lines) ? get().openId : get().past.find((c) => hasSlot(c.lines))?.id
      if (owner) void titleConvo(owner)
    }
    // Serial queue: writes and model turns, in send order (`chat-queue.ts`). Fast commands run beside it.
    if (!fast) return void (await bimTurns(BIM_CHAT_ID, runTurn))
    const job = runTurn()
    fastInFlight.add(job)
    try {
      await job
    } finally {
      fastInFlight.delete(job)
    }
  }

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
          if (!get().busy) switchMemoryTo(id)
          return
        }
        const tag = attachmentTag(photos)
        const sentAt = new Date()
        const mine: BimLine = { id: lineId(), at: sentAt.toISOString(), who: "you", text: [tag, text].filter(Boolean).join(" · "), ...(about ? { aboutCard: about.label } : {}), ...(line && !about ? { aboutLine: { ...line, text: quoteOf(line.text) } } : {}), ...(lookup ? { aboutLookup: quoteOf(lookup.query) } : {}) }
        const ahead = get().queued
        // The conversation this line belongs to, even after you switch away: its turn runs with that chat's memory.
        const convo = get().openId
        const lastBim = [...get().lines].reverse().find((l) => l.who === "bim" && !l.waiting)?.text
        // A plain text line can run again if BIM closes before its turn starts (`unwaited`, `resumeQueued`).
        const plain = !!text && !photos.length && !about && !line && !lookup
        const slot: BimLine = { id: lineId(), at: sentAt.toISOString(), who: "bim", text: ahead ? `queued · ${ahead} ahead` : "…", waiting: true, replyTo: mine.id, ...(plain ? { resume: { convo, page: PAGE_ID } } : {}) }
        set((s) => ({ queued: s.queued + 1, lines: [...s.lines, mine, slot].slice(-TRANSCRIPT_CAP), openStartedAt: s.openStartedAt || sentAt.toISOString() }))
        // Told reader (`lib/modas/self-image/told.ts`): "I love …", "I value …" said here becomes a told self-claim citing this line.
        if (plain) void import("@/lib/modas/self-image/told-run").then((m) => m.readToldOnSend(mine)).catch(() => {})
        if (plain) void import("@/lib/graph/extract/line-run").then((m) => m.extractOnSend(text)).catch(() => {})
        await queueTurn({ text, photos, about, line, lookup, convo, sentAt, mine, slot, fast: !photos.length && (isFastBimCommand(text, sentAt) || isTapAnswerTurn(text, sentAt, lastBim)) })
        // Cues (`lib/open-loops/cues.ts`): a person or thing an open loop names comes up, so the loop comes back once today.
        if (plain)
          void import("@/lib/open-loops/run")
            .then((m) => {
              // Never under a review question: the line after it is the question's answer, so a cue there would take it.
              const lastRoute = [...convoLinesWhere((ls) => ls.some((l) => l.id === mine.id))].reverse().find((l) => l.who === "bim" && !l.waiting)?.route
              if (isReviewRoute(lastRoute)) return
              const cue = m.cueOnSend(mine)
              if (!cue) return
              const note: BimLine = { id: lineId(), at: new Date().toISOString(), who: "bim", text: cue.text, route: "OPEN LOOP · cue · code", evidence: cue.evidence }
              set((st) => inConvo(st, (ls) => ls.some((l) => l.id === mine.id), (ls) => [...ls, note]))
            })
            .catch(() => {})
      },
      resumeQueued: () => {
        const s = get()
        const all = [...s.lines, ...s.past.flatMap((c) => c.lines)]
        const slots = all.filter((l) => l.waiting && l.resume && !l.resume.started).sort((a, b) => a.at.localeCompare(b.at))
        for (const slot of slots) {
          const mine = all.find((l) => l.id === slot.replyTo && l.who === "you")
          if (!mine || !slot.resume || !claim(slot.id, slot.resume.page)) continue
          const owned: BimLine = { ...slot, resume: { ...slot.resume, page: PAGE_ID } }
          set((st) => ({ queued: st.queued + 1, ...inConvo(st, (ls) => ls.some((l) => l.id === slot.id), (ls) => ls.map((l) => (l.id === slot.id ? owned : l))) }))
          // Its own send time: "tonight", "at 2pm" and "yesterday" mean what they meant when it was sent.
          void queueTurn({ text: mine.text, photos: [], convo: slot.resume.convo, sentAt: new Date(mine.at), mine, slot: owned, fast: false })
        }
      },
      checkIn: (kind) => {
        if (get().busy || get().queued) return
        const line = checkInLine(kind)
        set((s) => ({ lines: [...s.lines, line].slice(-TRANSCRIPT_CAP) }))
      },
      askMe: () => {
        if (get().busy || get().queued) return
        const source = get().lines
        const slotId = lineId()
        const at = new Date().toISOString()
        const waitingLine: BimLine = { id: slotId, at, who: "bim", text: "reading this chat", waiting: true }
        set((s) => ({ busy: true, lines: [...s.lines, waitingLine].slice(-TRANSCRIPT_CAP) }))
        const place = (reply: { text: string; route: string; status: "error" | "needs_clarify"; traceId: string }) => {
          const has = (ls: BimLine[]) => ls.some((l) => l.id === slotId)
          const done: BimLine = { id: slotId, at, who: "bim", text: reply.text, status: reply.status, route: reply.route, traceId: reply.traceId }
          set((s) => {
            const held = has(s.lines) || s.past.some((c) => has(c.lines))
            return { busy: s.queued ? s.busy : false, ...(held ? inConvo(s, has, (ls) => ls.map((l) => (l.id === slotId ? done : l))) : {}) }
          })
        }
        void settleAskMe(source).then(place, () => place({ text: "The models are quiet, so I can't ask from this chat right now.", route: "ASK ME · models quiet", status: "error", traceId: "" }))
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
        if (!get().busy) switchMemoryTo(get().openId)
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
        if (!get().busy) switchMemoryTo(id)
      },
      dropConvo: (id) => {
        const cur = get()
        const target = id === cur.openId ? openEntry(cur) : cur.past.find((c) => c.id === id)
        // Deleted on the other device too, and never sent back. The copy goes to the hub's kept file.
        noteChatGone(id, target?.lines.length ? convoRecord(target) : undefined)
        // Forgotten now unless a turn is running in it; that turn keeps the memory it is using.
        forgetConvo(id, get().busy)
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
          if (!get().busy) switchMemoryTo(get().openId)
          return
        }
        set((s) => ({ past: s.past.map((c) => (c.id === id ? archived : c)) }))
      },
      unarchiveConvo: (id) => {
        const target = get().past.find((c) => c.id === id && c.archived)
        if (!target) return
        const { archived: _a, ...back } = target
        // Back in the list by its last message; the cap applies again at the next shelve.
        set((s) => ({ past: s.past.map((c) => (c.id === id ? back : c)) }))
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
        // A line made secret keeps no plain reading of itself.
        if (mine) dropObservations([mine.id])
      },
      markLine: (id, mark) => {
        patchFeedback(id, (fb) => toggleMark(fb, mark, new Date()))
        offerBigRetry(id)
      },
      commentLine: (id, text) => patchFeedback(id, (fb) => addComment(fb, text, new Date())),
      dropLineComment: (id, at) => patchFeedback(id, (fb) => dropComment(fb, at)),
      dropLine: (id) => {
        const has = (ls: BimLine[]) => ls.some((l) => l.id === id)
        const s = get()
        const home = has(s.lines) ? { id: s.openId, lines: s.lines } : s.past.find((c) => has(c.lines))
        const line = home?.lines.find((l) => l.id === id)
        // A reply still thinking is not a line you can take out: its turn has not landed.
        if (!home || !line || line.waiting) return
        noteLinesGone(home.id, [id])
        dropObservations([id])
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
      // A reply slot still waiting when the app closed: a plain text line not yet started stays queued and runs
      // again after load; any other is saved as failed with "try again" (`unwaited`). The 5 s wait lets the
      // stores a turn writes to finish loading first.
      // A saved transcript from before conversations has `lines` alone: it becomes the open conversation.
      onRehydrateStorage: () => (state) => {
        if (state && typeof window !== "undefined" && [...state.lines, ...state.past.flatMap((c) => c.lines)].some((l) => l.waiting)) setTimeout(() => useBimChatStore.getState().resumeQueued(), RESUME_AFTER_MS)
      },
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
