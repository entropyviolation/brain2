/**
 * lib/ingest/bim-chat-lane-bodies.ts — What each BIM chat lane runs
 *
 * Split out of `bim-chat.ts` on 2026-12-03. The order, guards and reasons live in `CHAT_LANES` (`bim-lanes.ts`);
 * this is a body per lane (`LANE_BODIES`), what each guard means now (`guardHolds`), and the Fan-out step.
 */
import { snapshotFromStores } from "@/lib/bim-flow/store-snapshot"
import { answerFlightQuestion } from "@/lib/flight-bimby/ask"
import { maskPaste } from "@/lib/flight-bimby/car"
import { addFlightFromInfo } from "@/lib/flight-bimby/file"
import { useTaskStore } from "@/lib/task-store"
import { looksLikeFlightConfirmation } from "@/lib/flight-bimby/extract"
import { mediaAnswer } from "./apply-media"
import { clausesOf as factClauses, factRest, parseInstantStatement, pruneFacts } from "./bim-facts"
import { tryResistance, tryResistanceOutcome, tryResistanceWhy } from "./bim-resistance"
import { askSelf } from "@/lib/self-ask/run"
import { tryReviewChat } from "@/lib/reviewer-bimby/chat"
import { tryReframe } from "@/lib/reframe-bimby/run"
import { routable } from "./bim-switchboard"
import { tryHabitAuto, tryHabitPurge, tryHandoff } from "./bimby-handoff"
import { readDayStream } from "./bim-grammar"
import { fanoutClauses, fanoutReasons, planFanout, type FanPart } from "./bim-fanout"
import { fanoutOpener, fanoutReplyByModel, gatheredLines, recordGathered } from "./bim-fanout-gather"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { appUse, appUseText, asksScreenTime, namedApps } from "@/lib/screentime/app-use"
import { answerPlaceFollowUp, answerPlaceVisit, askedPlace, setPlacePeople, trySavePlaceVisit } from "@/lib/phone-sync/place-ask"
import { answerTopPlaces } from "@/lib/phone-sync/place-top"
import { livePlacePeople, tryPlaceTell } from "@/lib/phone-sync/place-tell-run"
import { answerHeardQuestion, parseHeardAsk, personSpans } from "@/lib/ambient/ask"
import { loadHeard } from "@/lib/ambient/client"
import { screenTimeOngoingDates, syncScreenTime } from "@/lib/screentime/sync"
import { parseKeepTodo, parseKeepTodos, tryCueCommand, tryKeepCue } from "./bim-keep"
import { tryMoney } from "@/lib/finance-bimby/run"
import { tryFood } from "@/lib/food-bimby/run"
import { looksLikeFoodLog } from "@/lib/food-bimby/read"
import { tryDayLog } from "@/lib/day-log-bimby/run"
import { tryWeekLog } from "@/lib/week-log-bimby/run"
import { tryRecap, tryRecapReply } from "@/lib/recap-bimby/run"
import { tryThreadAsk } from "@/lib/threads/run"
import { tryFillDay } from "@/lib/tracking-helper/fill-run"
import { tryTimer } from "@/lib/timer-bimby/run"
import { tryStats } from "@/lib/stats-bimby/ask"
import { useTimerStore } from "@/lib/timer-bimby/store"
import { tryMedication } from "@/lib/medication-bimby/ask"
import { medContextFromStores } from "@/lib/medication-bimby/apply"
import { askNutrients } from "@/lib/nutrient-bimby/run"
import { tryListShow, visibleTasks } from "@/lib/list-show-bimby/run"
import { tryRecall } from "@/lib/recall-bimby/run"
import { tryItemShow } from "@/lib/item-show-bimby/run"
import { noteItem, tryItemAttrs } from "@/lib/item-show-bimby/attrs"
import { tryWants } from "@/lib/wants-bimby/run"
import { tryListFind } from "@/lib/list-find-bimby/run"
import { readWantsAsk } from "@/lib/wants-bimby/parse"
import { asksAbout, describeShow } from "@/lib/list-show-bimby/about"
import { tryListButtons } from "@/lib/list-actions-bimby/run"
import { skipListIdsFor } from "@/lib/bim-flow/vault-search"
import { useItemTypeStore } from "@/lib/item-type-store"
import { addReminder } from "@/lib/reminders"
import { CHAT_LANES, runLanes, type ChatLaneId, type LaneBody, type LaneGuard } from "./bim-lanes"
import { talkMore } from "@/lib/bim-talk/more"
import { useBimTalkDial } from "@/lib/filing-bimby/dial"
import { isBareGreeting, isSmallTalk } from "./greeting"
import { answerTextQuestion, mentionsTexts, namedPeople, TEXTS_ASK_DAYS } from "./bim-texts"
import { readMark } from "./bim-mark"
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall } from "@/lib/bim-flow/ollama"
import { loadTexts } from "@/lib/bim-flow/texts-client"
import { isPhoneWebStorage } from "@/lib/phone-device"
import { ingestIncomingAsync } from "./executor"
import { claimsPeriodSongFollowUp } from "./apply-period-song"
import { makeIngestEventId, useIngestStore } from "./ingest-store"
import { looksLikeVerb, parseMessage } from "./parse-message"
import { readYield } from "@/lib/yield-bimby/read"
import { applyYield } from "@/lib/yield-bimby/apply"
import { notePhoneWrite } from "./phone-undo"
import { tryRoom } from "@/lib/room-bimby/run"
import { readKitchen } from "@/lib/kitchen-bimby/parse"
import { loadKeptVisits } from "@/lib/browser-history-store"
import { cookShow, moreThanShown, tryKitchen } from "@/lib/kitchen-bimby/run"
import { brain2IdeaDuplicate, chatIsAboutBrain2, isBrain2IdeaLine, isBrain2ProgressNote, isSelfNamedBrain2Idea, noteBrain2Progress } from "./brain2-chat-idea"
import { answerQuickAsk, readQuickAsk, shownQuickKeys, useQuickKeysStore } from "@/lib/bim-quick-keys"
import { tryReport } from "@/lib/report-bimby/run"
import { tryCycle } from "@/lib/cycle-bimby/run"
import { tryCorrect } from "@/lib/correct/run"
import { tryCommands } from "@/lib/commands-bimby/run"
import { answerWhich } from "@/lib/lists-helper/books"
import { askNotes, tryNotes, type NotesReply } from "@/lib/notes-bimby/run"
import { liveSessionDeps, trySocial } from "@/lib/social-bimby/run"
import { trySocialFollow } from "@/lib/social-bimby/session"
import { tryStream } from "@/lib/stream-bimby/run"
import { tryFiling } from "@/lib/filing-bimby/run"
import { tryLinkBack } from "@/lib/stream-bimby/link-back"
import { tryAmendSaid, tryDump } from "@/lib/dump-bimby/run"
import { answerDeepAsk, tryDeep } from "@/lib/dump-bimby/deep-run"
import { tryBefore } from "@/lib/before-bimby/run"
import { fileListAdd, readFromStore as readListAddFromStore } from "@/lib/list-add-bimby/run"
import { readColonAdd } from "@/lib/list-add-bimby/parse"
import { runAsAction } from "@/lib/action-history"
import { readShownAddAsk } from "@/lib/list-add-bimby/shown"
import { tryListBuild } from "@/lib/list-build-bimby/run"
import { tryOps, type OpsReply } from "@/lib/ops-bimby/run"
import { tryOperationSetup } from "@/lib/operation-setup/run"
import { tryOpsSnapshot } from "@/lib/ops-bimby/snapshot-run"
import { tryOpsAsk, tryOpsAskFresh } from "@/lib/ops-bimby/ask-run"
import { tryHeadList } from "@/lib/head-list-bimby/run"
import { tryTold } from "@/lib/told-bimby/run"
import { tryWorkSpan } from "@/lib/screentime/work-span-run"
import { tryGraphTell, tryPersonTell } from "@/lib/graph-bimby/run"
import { summarizeNamed } from "@/lib/record-summary/run"
import { readSummaryAsk } from "@/lib/record-summary/read"
import { owedList, tryOwed } from "./bim-owed-run"
import { parseCheckTexts } from "./bim-owed"
import { asksBeforeOrOwed } from "./bim-question-owner"
import { parsePatternAsk, patternSummaryText, summarize, useThoughtPatternStore } from "@/lib/thought-patterns/store"
import { tryWire } from "@/lib/wire-bimby/run"
import { tryDay } from "@/lib/plan-bimby/day/run"
import { tryToday } from "@/lib/today-bimby/run"
import { answerWeb, looksLikeWebQuestion, takeHome } from "@/lib/bim-flow/web-ask"
import { splitAside } from "@/lib/bim-flow/web-lane"
import { answerSelf, asksAttributeDemo, ATTRIBUTE_DEMO_REPLY } from "./bim-self"
import { answerKeyQuestion } from "@/lib/key-help"
import { habitsAnswer, readHabitsQuery } from "./bim-chat-habits"
import { readLinePrefix } from "./bim-chat-prefix"
import { answerClock, answerDuration, clockRows } from "@/lib/clock-math"
import { useEventStore } from "@/lib/event-store"
import { tryCoach, tryRemind } from "@/lib/coach-bimby/apply"
import { stripSecretSpans } from "@/lib/secrets"
import { parseCoachAsk } from "@/lib/coach-bimby/read"
import { tryFollowAnswer, tryFollowCommand, type MineSources } from "@/lib/follow-through/run"
import { useOvercomeStore } from "@/lib/overcome-bimby/store"
import { useReportStore } from "@/lib/report-bimby/store"
import type { ApplyResult } from "./types"
import { shortReply } from "./short-reply"
import { BIM_CHAT_ID, BIM_CHAT_SOURCE, type BimLine, type LaneCtx, bimChoices, bimLine, bimReplyText, executorSend, lineId } from "./bim-chat-line"
import { allBimLines, chatStore, convoOfLine, earlierTurns, kitchenContext, recentListShow } from "./bim-chat-convos"
import { mem } from "./bim-chat-memory"
import { answerAskBack, keepFact, tryFact, tryTell, useBimFactsStore } from "./bim-chat-asks"
import { WEB_TURNS, followWithWeb, ladderLane, resistanceLine, webLine, withBefore, withTodo } from "./bim-chat-ladder"
import { grammarLine, keepTodos, matchActivityPen, tidyTodos } from "./bim-chat-filing"
import { applyTell } from "./apply-tell"
import { parseTell } from "./bim-tell"

/** A Notes BIMBY reply as a chat line: its card (the kept doc), tap answers and the paragraphs it used. */
/** Clock math over the kept facts and the calendar: the `clock` lane's answer, and the check `before` makes first. */
const clockSaid = (text: string, now: Date) => answerClock(text, now, clockRows(pruneFacts(useBimFactsStore.getState().facts, now), useEventStore.getState().events))

function notesLine(said: NotesReply | null): BimLine | null {
  if (!said) return null
  return bimLine(said.text, {
    route: said.route,
    kind: "tell",
    ...(said.show ? { listShow: said.show } : {}),
    ...(said.choices?.length ? { choices: said.choices } : {}),
    ...(said.evidence?.length ? { evidence: said.evidence } : {}),
  })
}

/**
 * The pasted line as kept in chat, with loyalty, account and card numbers and emails masked (`maskPaste`). Filing
 * read the whole paste first. Only your newest line with exactly these words is changed. 2026-12-14 loop.
 */
function maskKeptPaste(text: string): void {
  const masked = maskPaste(text)
  if (masked === text) return
  const st = chatStore()
  const lines = st.getState().lines
  let at = -1
  for (let i = lines.length - 1; i >= 0; i--) if (lines[i]!.who === "you" && lines[i]!.text === text) { at = i; break }
  if (at === -1) return
  st.setState({ lines: lines.map((l, i) => (i === at ? { ...l, text: masked } : l)) })
}

/**
 * A pasted flight confirmation (the Flight BIMBY, `lib/flight-bimby/`): every flight in it becomes a
 * Flight item with its booking details and a calendar event, blanks filled from facts and never guessed.
 * Chatter left on the last fact's line ("…now it's time to order…") goes on through the normal path.
 */
export async function tryFlights(text: string, now: Date): Promise<BimLine | null> {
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
    raw: maskPaste(text),
    kind: "tell",
    status: "applied",
    itemIds: done.filed.map((f) => f.taskId),
    summary: `Flights: ${done.filed.map((f) => `${f.draft.from}→${f.draft.to} ${f.status}`).join(", ")}${done.car ? ` · car ${done.car.rental.pickPlace ?? ""} ${done.car.eventStatus}` : ""}`,
  })
  maskKeptPaste(text)
  return { id: lineId(), at: new Date().toISOString(), who: "bim", text: reply, status, kind: "tell" }
}

/**
 * "What was Marilyn talking about in her last text to me?" (`bim-texts.ts`). Answered from the hub's texts, in ROUTER and
 * LLM mode alike; the model only sums up the texts it is handed, and only with LLM on. The iPhone asks the Mac hub.
 */
export async function tryTexts(text: string, now: Date, llm: boolean): Promise<BimLine | null> {
  if (parseCheckTexts(text)) {
    const t0 = Date.now()
    const said = await owedList(now, () => `TEXTS · check · code · ${((Date.now() - t0) / 1000).toFixed(1)}s`)
    return bimLine(said.text, { route: said.route, kind: "tell", ...(said.evidence ? { evidence: said.evidence } : {}) })
  }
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

/** What the app already holds that the follow-through ledger can be read from. */
export function mineSources(): MineSources {
  const said = allBimLines().filter((l) => l.who === "you").map((l) => ({ text: l.text, at: l.at }))
  const plans = Object.values(useReportStore.getState().plans).map((p) => ({ text: stripSecretSpans(p.text), at: p.at }))
  return { texts: [...plans, ...said], overcome: useOvercomeStore.getState().log }
}

/** "rename this conversation "grocery and cooking"", "call this chat cooking". */
export const RENAME_CHAT = /^(?:please\s+)?(?:rename|retitle|name|call|title)\s+(?:this|the|our)\s+(?:conversation|chat|convo|thread)\s+(?:to\s+|as\s+)?["“'‘]?(.+?)["”'’]?\s*[.!]*$/i

/** What each lane guard (`bim-lanes.ts`) means right now. Read when the lane comes up: `tell` closes the tell question as it runs. */
export function guardHolds(guard: LaneGuard, ctx: LaneCtx): boolean {
  switch (guard) {
    case "tell-open":
      return !!mem.tell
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

/** A reply that draws something of its own under the text: it stays a line of its own in a fanned-out turn. */
export const hasCard = (l: BimLine) => !!(l.reportId || l.wireId || l.dayId || l.timerId || l.listShow || l.onboardId || l.habitLineId || l.openItemId || l.goNow)
export const FAN_LABEL: Record<FanPart["aspect"], string> = {
  grocery: "Grocery",
  list: "List",
  note: "Note",
  brain2: "Brain2",
  ask: "Ask of",
  wait: "Waits on",
  timed: "At a time",
  money: "Money",
  report: "Report",
  food: "Food",
  wish: "Wish",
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
/** How far into a turn the fan-out still asks the model for its opener (2026-12-05: a 233 s turn waited on one). */
export const FANOUT_OPENER_BY_MS = 60_000

export async function fanoutLane(ctx: LaneCtx): Promise<BimLine | null> {
  const { text, now, opts } = ctx
  if (opts.inFanout) return null
  const plan = planFanout(text)
  if (!plan) return swarmFanout(ctx)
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
    const catchAll: { error?: unknown } = {}
    const hit = await runLanes(CHAT_LANES, LANE_BODIES, c, { is: (guard) => guardHolds(guard, c), rec: opts.rec, note: (l) => l.route ?? l.kind, catchAll })
    if (hit) return hit.line
    if (catchAll.error) {
      const message = catchAll.error instanceof Error ? catchAll.error.message : String(catchAll.error)
      return bimLine(`Error: ${message}`, { status: "error" })
    }
    return (await LANE_BODIES.ladder(c))!
  }
  const done: { label: string; line: BimLine }[] = []
  // Past the turn's limit no part writes: the cut reply already said what was saved.
  for (const part of plan.parts) {
    opts.signal?.throwIfAborted()
    done.push({ label: FAN_LABEL[part.aspect], line: await runPart(part) })
  }
  opts.signal?.throwIfAborted()
  if (plan.rest) {
    const result = await executorSend(plan.rest, now)
    done.push({ label: "Kept", line: bimLine(bimReplyText(result), { status: result.status, kind: result.kind, route: "LOG · rest · code" }) })
  }
  // A part with a card, or a long answer of its own (the Food BIMBY's priced plates), is a line of its own below.
  const own = (l: BimLine) => hasCard(l) || l.text.split("\n").filter(Boolean).length > 3
  const inline = done.filter((d) => !own(d.line))
  const cards = done.filter((d) => own(d.line))
  const lines = done.map((d) => `• ${d.label}: ${own(d.line) ? "below." : d.line.text.split("\n").filter(Boolean).join(" ")}`)
  // Everything no lane files: thought patterns to the ledger, the whole picture as one Day Log row.
  const kept = recordGathered(plan, now)
  // The model's opener is a nicety: past `FANOUT_OPENER_BY_MS` into the turn (slow writes), the code opener is said.
  const late = (opts.rec?.clock() ?? 0) > FANOUT_OPENER_BY_MS || !!opts.signal?.aborted
  const opener = (opts.llm && !late ? await fanoutReplyByModel(text, plan).catch(() => null) : null) ?? fanoutOpener(plan)
  const evidence = [...reasons, ...done.map((d) => `${d.label} → ${d.line.route ?? d.line.kind ?? "reply"}`), ...kept.evidence]
  const choices = inline.flatMap((d) => d.line.choices ?? []).slice(0, 4)
  const failed = done.find((d) => d.line.status === "error")
  const route = `FAN-OUT · ${done.map((d) => d.label.toLowerCase()).join(" + ")} · code`
  return bimLine([...(opener ? [opener] : []), `That had ${done.length} things in it, so each went its own way:`, ...lines, ...gatheredLines(plan, kept)].join("\n"), {
    route,
    kind: "tell",
    evidence,
    ...(failed ? { status: "error" as const } : {}),
    ...(choices.length ? { choices } : {}),
    ...(cards.length ? { more: cards.map((d) => d.line) } : {}),
  })
}

/**
 * The swarm's fan-out (off unless `opts.nominateLanes` is set): when the code readers left a multi-clause line whole,
 * the swarm names the lanes with a part of it. If more than one is picked, each clause is offered only to those lanes
 * (in ladder order); a clause none of them takes is kept as a `log:` line. One pick or no nomination returns null and
 * the ladder has the line whole, as before. Each pick and each clause leave an event on the Trace.
 */
export async function swarmFanout(ctx: LaneCtx): Promise<BimLine | null> {
  const { text, now, opts } = ctx
  if (!opts.nominateLanes || opts.inFanout || opts.signal?.aborted) return null
  const clauses = fanoutClauses(text)
  if (!clauses) return null
  const nom = await opts.nominateLanes(text).catch(() => null)
  const known = new Set<string>(CHAT_LANES.map((l) => l.id))
  const picked = (nom?.picked ?? []).filter((id) => known.has(id) && id !== "fanout")
  opts.rec?.add({ kind: "decision", actor: "fanout:swarm", status: nom?.fanOut && picked.length > 1 ? "ok" : "skip", note: `nominated ${picked.join(", ") || "nothing"}` })
  if (!nom?.fanOut || picked.length < 2) return null
  const lanes = CHAT_LANES.filter((l) => picked.includes(l.id))
  const done: { label: string; line: BimLine }[] = []
  const left: string[] = []
  for (const clause of clauses) {
    opts.signal?.throwIfAborted()
    const c: LaneCtx = { text: clause, now, opts: { ...opts, inFanout: true, raw: undefined } }
    const hit = await runLanes(lanes, LANE_BODIES, c, { is: (guard) => guardHolds(guard, c), rec: opts.rec, note: (l) => l.route ?? l.kind, signal: opts.signal })
    if (hit) done.push({ label: hit.lane.toUpperCase(), line: hit.line })
    else left.push(clause)
  }
  // One lane took everything, or none did: that is not a fan-out, so the ladder gets the whole line.
  if (new Set(done.map((d) => d.label)).size < 2 && !left.length) return null
  if (!done.length) return null
  if (left.length) {
    const result = await executorSend(`log: ${left.join(" ")}`, now)
    done.push({ label: "Kept", line: bimLine(bimReplyText(result), { status: result.status, kind: result.kind, route: "LOG · rest · code" }) })
  }
  const lines = done.map((d) => `• ${d.label}: ${d.line.text.split("\n").filter(Boolean).join(" ")}`)
  const failed = done.find((d) => d.line.status === "error")
  return bimLine([`That had ${done.length} things in it, so each went its own way:`, ...lines].join("\n"), {
    route: `FAN-OUT · swarm · ${done.map((d) => d.label.toLowerCase()).join(" + ")}`,
    kind: "tell",
    evidence: [`swarm nominated ${picked.join(", ")}`, ...done.map((d) => `${d.label} → ${d.line.route ?? d.line.kind ?? "reply"}`)],
    ...(failed ? { status: "error" as const } : {}),
  })
}

/** Offer `c` to every lane after `lane`, in order, ending at the ladder. A review answer's words go on this way. */
async function afterLane(lane: ChatLaneId, c: LaneCtx): Promise<BimLine> {
  const at = CHAT_LANES.findIndex((l) => l.id === lane)
  const catchAll: { error?: unknown } = {}
  const hit = await runLanes(CHAT_LANES.slice(at + 1), LANE_BODIES, c, { is: (guard) => guardHolds(guard, c), rec: c.opts.rec, note: (l) => l.route ?? l.kind, catchAll, ...(c.opts.signal ? { signal: c.opts.signal } : {}) })
  if (hit) return hit.line
  if (catchAll.error) return bimLine(`Error: ${catchAll.error instanceof Error ? catchAll.error.message : String(catchAll.error)}`, { status: "error" })
  return (await LANE_BODIES.ladder(c))!
}

/** An Operations BIMBY reply as a chat line: its undo is the phone's too, and the item it opened is the one "open it" means. */
function opsLine(said: OpsReply | null): BimLine | null {
  if (!said) return null
  if (said.undoLabel) notePhoneWrite(BIM_CHAT_SOURCE.channel, BIM_CHAT_SOURCE.chatId, said.undoLabel)
  if (said.openItemId) noteItem(said.openItemId)
  return bimLine(said.text, {
    route: said.route,
    kind: "tell",
    ...(said.show ? { listShow: said.show } : {}),
    ...(said.choices?.length ? { choices: said.choices } : {}),
    ...(said.evidence?.length ? { evidence: said.evidence } : {}),
  })
}

/**
 * A body for every lane in `CHAT_LANES`. The order, the guards and what each lane is for live in that table;
 * this is only what each one runs. A body returns null to leave the line for the next lane.
 */
export const LANE_BODIES: Record<ChatLaneId, LaneBody<LaneCtx, BimLine>> = {
  hello: async ({ text, opts }) => {
    if (isBareGreeting(text)) return bimLine("Hi.", { route: "HELLO · code" })
    if (!opts.llm || !isSmallTalk(text)) return null
    // Said to BIM, so it is answered, not logged. No model leaves it to the lanes below.
    const say = await talkMore(text, earlierTurns(text), opts.signal, { hello: useBimTalkDial.getState().dial })
    return say ? bimLine(say, { route: "CHAT · hello" }) : null
  },
  handoff: async ({ text, opts }) => {
    // LLM off means no model anywhere in the turn, the BIMBY handed to included: it runs its rules alone.
    const handed = await tryHandoff(text, { llm: !!opts.llm })
    return handed ? bimLine(handed.text, { route: handed.route, ...(handed.habitLineId ? { habitLineId: handed.habitLineId } : {}), ...(handed.reportId ? { reportId: handed.reportId } : {}) }) : null
  },
  reframe: ({ text, now, opts }) => {
    if (opts.photos?.length) return null
    const said = tryReframe(text, now, (t) => looksLikeVerb(t, now))
    return said ? bimLine(said.text, { route: said.route, kind: "tell", ...(said.choices.length ? { choices: said.choices } : {}) }) : null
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
  "which-of": ({ text }) => {
    const s = useTaskStore.getState()
    const said = answerWhich(
      { tasks: s.tasks, lists: s.lists, types: useItemTypeStore.getState().types, folders: s.folders },
      text,
      earlierTurns(text, false, 12).flatMap((t) => (t.who === "you" ? [t.text] : [])),
    )
    return said ? bimLine(said, { route: "lists-helper", kind: "tell" }) : null
  },
  notes: async ({ text, now, opts }) => {
    if (opts.photos?.length) return null
    const said = await tryNotes(text, now, { llm: !!opts.llm, isVerb: (t) => looksLikeVerb(t, now), notPaste: (t) => looksLikeFlightConfirmation(t, now) })
    // "That's not brain2, that's the tide clock app": the note is ruled out, and the question is asked again of Operations.
    const again = said?.reask ? tryOpsAsk(said.reask, now) : null
    return notesLine(again && said ? { ...said, text: `${said.text}\n\n${again.text}`, route: `${said.route} + ${again.route}` } : said)
  },
  "record-summary": async ({ text, opts }) => {
    const asked = readSummaryAsk(text)
    if (!asked) return null
    const said = await summarizeNamed(asked.name, { llm: !!opts.llm })
    return said ? bimLine(said.text, { route: said.route, kind: "tell", summaryFor: said.itemId }) : null
  },
  "thread-ask": ({ text, now, opts }) => {
    if (opts.photos?.length) return null
    const said = tryThreadAsk(text, now)
    if (!said) return null
    if (said.undoLabel) notePhoneWrite(BIM_CHAT_SOURCE.channel, BIM_CHAT_SOURCE.chatId, said.undoLabel)
    return bimLine(said.text, {
      route: said.route,
      kind: "tell",
      ...(said.itemIds?.length ? { listShow: { title: said.text.split("\n")[0]!.replace(/^■\s*/, ""), itemIds: said.itemIds } } : {}),
      ...(said.choices?.length ? { choices: said.choices } : {}),
      ...(said.evidence.length ? { evidence: said.evidence } : {}),
    })
  },
  "head-list": ({ text, now, opts }) => {
    if (opts.photos?.length) return null
    const said = tryHeadList(text, now)
    if (!said) return null
    if (said.undoLabel) notePhoneWrite(BIM_CHAT_SOURCE.channel, BIM_CHAT_SOURCE.chatId, said.undoLabel)
    return bimLine(said.text, { route: said.route, kind: "tell", ...(said.choices?.length ? { choices: said.choices } : {}), ...(said.evidence?.length ? { evidence: said.evidence } : {}) })
  },
  "work-span": async ({ text, now, opts }) => {
    const said = await tryWorkSpan(text, now, { lastBim: opts.lastBim, ready: (date) => syncScreenTime({ now, dates: [date] }) })
    if (!said) return null
    if (said.undoLabel) notePhoneWrite(BIM_CHAT_SOURCE.channel, BIM_CHAT_SOURCE.chatId, said.undoLabel)
    return bimLine(said.text, { route: said.route, kind: "tell", ...(said.evidence?.length ? { evidence: said.evidence } : {}) })
  },
  "ops-ask": async ({ text, now, opts }) => {
    if (opts.photos?.length) return null
    return opsLine(await tryOpsAskFresh(text, now))
  },
  "ops-snapshot": ({ text, now, opts }) => {
    if (opts.photos?.length) return null
    return opsLine(tryOpsSnapshot(text, now))
  },
  "ops-setup": ({ text, now, opts }) => {
    if (opts.photos?.length) return null
    const said = tryOperationSetup(text, now)
    if (!said) return null
    if (said.undoLabel) notePhoneWrite(BIM_CHAT_SOURCE.channel, BIM_CHAT_SOURCE.chatId, said.undoLabel)
    return bimLine(said.text, {
      route: said.route,
      kind: "tell",
      ...(said.reportId ? { reportId: said.reportId } : {}),
      ...(said.choices?.length ? { choices: said.choices } : {}),
      ...(said.evidence?.length ? { evidence: said.evidence } : {}),
    })
  },
  ops: ({ text, now, opts }) => {
    if (opts.photos?.length) return null
    return opsLine(tryOps(text, now))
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
    const todo = took.askedHome ? null : mem.aside
    if (!took.askedHome) mem.aside = null
    return withTodo(webLine(took), todo)
  },
  "social-follow": async ({ text, now }) => {
    const follow = await trySocialFollow(text, now, liveSessionDeps())
    return follow ? bimLine(follow.text, { route: follow.route, ...(follow.reportId ? { reportId: follow.reportId } : {}) }) : null
  },
  "ask-back": ({ text, now }) => answerAskBack(text, now),
  review: async ({ text, now, opts }) => {
    const said = tryReviewChat(text, now, opts.lastBim)
    if (!said) return null
    const asLine = (x: typeof said) => bimLine(x.text, { route: x.route, kind: "tell", ...(x.choices?.length ? { choices: x.choices } : {}) })
    if (!said.goOn) return asLine(said)
    // A worded answer is recorded above and is also an ordinary line: the lanes after this one file it cold (no
    // `lastBim`, so no lane reads it as the answer to a question), the aside first. The next question comes last,
    // as its own line, so the next line you send answers it.
    const parts = [said.goOn.aside, said.goOn.text].filter((t): t is string => !!t?.trim())
    const done: BimLine[] = []
    for (const part of parts) {
      opts.signal?.throwIfAborted()
      done.push(await afterLane("review", { text: part, now, opts: { ...opts, lastBim: undefined } }))
    }
    if (!done.length) return asLine(said)
    const [head, ...rest] = done
    const next = asLine(said.goOn.next)
    opts.rec?.add({ kind: "decision", actor: "review:go-on", status: "ok", note: done.map((l) => l.route ?? l.kind ?? "reply").join(" + ") })
    return { ...head!, route: `REVIEW · answer + ${head!.route ?? head!.kind ?? "line"}`, more: [...(head!.more ?? []), ...rest.flatMap((l) => [l, ...(l.more ?? [])]), next] }
  },
  told: ({ text, now, opts }) => {
    if (opts.photos?.length) return null
    const said = tryTold(text, now)
    if (!said) return null
    if (said.undoLabel) notePhoneWrite(BIM_CHAT_SOURCE.channel, BIM_CHAT_SOURCE.chatId, said.undoLabel)
    return bimLine(said.text, {
      route: said.route,
      kind: "tell",
      ...(said.reportId ? { reportId: said.reportId } : {}),
      ...(said.choices?.length ? { choices: said.choices } : {}),
      ...(said.evidence?.length ? { evidence: said.evidence } : {}),
    })
  },
  "self-ask": async ({ text, now, opts }) => {
    const model = opts.llm ? () => chatCrew().then((crew) => (crew ? ollamaCall(crew.main, AbortSignal.timeout(45_000)) : null)) : null
    const said = await askSelf(text, now, model)
    return said
      ? bimLine(said.text, { route: said.route, ...(said.evidence?.length ? { evidence: said.evidence } : {}), ...(said.choices?.length ? { choices: said.choices } : {}), ...(said.reportId ? { reportId: said.reportId } : {}) })
      : null
  },
  "self-correct": async ({ text, now }) => {
    const said = await tryCorrect(text, now)
    return said ? bimLine(said.text, { route: said.route, ...(said.reportId ? { reportId: said.reportId } : {}) }) : null
  },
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
    // "Marie's house is 12 Elm St (Marie is Irene's mom)": kept on her card, and the question that waited is answered.
    const told = await tryPlaceTell(text, now, { llm: !!opts.llm, lastBim: opts.lastBim })
    if (told) {
      if (told.undoLabel) notePhoneWrite(BIM_CHAT_SOURCE.channel, BIM_CHAT_SOURCE.chatId, told.undoLabel)
      return bimLine(told.text, { route: told.route, kind: "tell", ...(told.reportId ? { reportId: told.reportId } : {}) })
    }
    setPlacePeople(livePlacePeople)
    const saved = await trySavePlaceVisit(text, opts.lastBim, (cmd, when) => executorSend(cmd, when), now)
    if (saved) return bimLine(saved, { route: "LOCATION · save · code", kind: "tell" })
    const follow = await answerPlaceFollowUp(text, opts.lastBim)
    if (follow) return bimLine(follow, { route: "LOCATION · follow-up · code", kind: "tell" })
    const tt = useTimeTrackingStore.getState()
    const pens = tt.scopes.find((s) => s.id === "location")?.pens ?? []
    // "where have I been most this week?", "top 5 locations": no place named, so ranked by time (`place-top.ts`).
    const top = await answerTopPlaces(text, tt.entries, pens, now)
    if (top) return bimLine(top, { route: "LOCATION · top · code", kind: "tell" })
    if (!askedPlace(text)) return null
    const said = await answerPlaceVisit(text, tt.entries, pens, now)
    return said ? bimLine(said, { route: "LOCATION · code", kind: "tell" }) : null
  },
  heard: async ({ text, now, opts }) => {
    const snap = snapshotFromStores()
    if (!parseHeardAsk(text, now, snap.people ?? [])) return null
    const found = await answerHeardQuestion(text, now, {
      snap,
      load: loadHeard,
      spans: (from, to) => {
        const tt = useTimeTrackingStore.getState()
        return personSpans(tt.entries, tt.scopes, from, to)
      },
      ...(opts.llm
        ? { model: () => chatCrew().then((crew) => (crew ? { call: ollamaCall(crew.main, AbortSignal.timeout(60_000)), name: crew.main } : null)) }
        : {}),
    })
    return found ? bimLine(found.text, { route: found.route, kind: "tell", ...(found.evidence.length ? { evidence: found.evidence } : {}) }) : null
  },
  medication: ({ text, now }) => {
    const a = tryMedication(text, medContextFromStores(), now)
    return a ? bimLine(a.text, { route: a.route, kind: "tell", evidence: a.evidence }) : null
  },
  stats: ({ text, now }) => {
    const a = tryStats(text, snapshotFromStores(), now, useTimerStore.getState().timers)
    return a ? bimLine(a.text, { route: `STATS · code · ${a.samples} sample${a.samples === 1 ? "" : "s"}`, kind: "tell", evidence: a.evidence }) : null
  },
  nutrients: ({ text, now }) => {
    const a = askNutrients(text, now)
    return a ? bimLine(a.text, { route: `NUTRIENTS · code · ${a.plates} entr${a.plates === 1 ? "y" : "ies"}`, kind: "tell", evidence: a.evidence }) : null
  },
  habits: ({ text, now }) => {
    const q = readHabitsQuery(text, now)
    if (!q) return null
    const tags = [q.scope, ...(q.day ? [q.day] : []), ...(q.filter !== "all" ? [q.filter] : [])].join(" · ")
    return bimLine(habitsAnswer(now, q), { route: `HABITS · ${tags} · board · code`, kind: "tell", go: [{ page: "habits" }] })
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
  recall: ({ text, now }) => {
    const said = tryRecall(
      text,
      {
        tasks: visibleTasks,
        lists: () => useTaskStore.getState().lists,
        chat: () => allBimLines().filter((l) => l.who === "you"),
      },
      now,
    )
    return said ? bimLine(said.text, { route: said.route, kind: "tell", evidence: said.evidence }) : null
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
    const said = clockSaid(text, now)
    return said ? withBefore(bimLine(said.text, { route: said.route, kind: "tell" }), text, now) : null
  },
  // How long a named item takes (`lib/clock-math/duration.ts`): its estimate, or your usual time on it.
  duration: ({ text }) => {
    const said = answerDuration(text, visibleTasks())
    return said ? bimLine(said.text, { route: said.route, kind: "tell" }) : null
  },
  "notes-ask": async ({ text, now, opts }) => (opts.photos?.length ? null : notesLine(await askNotes(text, now, { llm: !!opts.llm }))),
  // Lists of a kind, as rows to open (`lib/list-find-bimby/`): "find all my lists that look like shopping lists".
  "list-find": ({ text }) => {
    const found = tryListFind(text)
    return found ? bimLine(found.text, { route: found.route, kind: "tell", listsFound: found.found }) : null
  },
  "list-show": ({ text, now }) => {
    const shown = tryListShow(text, now)
    return shown ? bimLine(shown.text, { route: shown.route, kind: "tell", listShow: shown.show }) : null
  },
  "list-add-shown": async ({ text, now, opts }) => {
    const show = recentListShow(text, now)
    const ask = readShownAddAsk(text, show, now)
    if (!ask || !show) return null
    const [title] = await tidyTodos([ask.title], !!opts.llm)
    const added = fileListAdd({ ...ask, title: title || ask.title }, now, text)
    notePhoneWrite(BIM_CHAT_SOURCE.channel, BIM_CHAT_SOURCE.chatId, added.undoLabel)
    return bimLine(added.text, { route: added.route.replace(/^LIST ADD/, "LIST ADD · shown"), kind: added.kind, listShow: show })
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
          ...(shown.go?.length ? { go: shown.go } : {}),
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
    const colon = readColonAdd(text)
    if (colon) {
      const asks = colon.items.map((item) => readListAddFromStore(`add ${item} to ${colon.listPart}`))
      if (asks.length && asks.every((a) => a && a.targets.some((t) => t.kind !== "missing"))) {
        // One undo step for every item: nested actions join one batch.
        const label = `BIM: add ${colon.items.length} to ${colon.listPart}`
        const added = runAsAction(label, () => (asks as NonNullable<(typeof asks)[number]>[]).map((ask) => fileListAdd(ask, now, text)))
        notePhoneWrite(BIM_CHAT_SOURCE.channel, BIM_CHAT_SOURCE.chatId, label)
        const places = [...new Set((asks as NonNullable<(typeof asks)[number]>[]).flatMap((a) => a.targets.filter((t) => t.kind === "list").map((t) => (t as { name: string }).name)))]
        const fresh = added.every((a) => a.text.startsWith("Added "))
        const reply = fresh
          ? [`Added to ${places.join(" and ")}:`, ...(asks as NonNullable<(typeof asks)[number]>[]).map((a) => `• ${a.title}`), "Your words are kept as a note on each. Send undo to take them all back."].join("\n")
          : added.map((a) => a.text).join("\n\n")
        return bimLine(reply, { route: `LIST · add ${added.length} · code`, kind: added[0]!.kind })
      }
    }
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
    chatStore().getState().renameConvo(convo.id, title)
    return bimLine(`Renamed this chat “${title}”.`, { route: "RENAME · code", kind: "tell" })
  },
  "quick-keys": ({ text }) => {
    const ask = readQuickAsk(text, shownQuickKeys(useQuickKeysStore.getState().keys))
    if (!ask) return null
    return bimLine(answerQuickAsk(ask), { route: "QUICK KEYS · code", kind: "tell" })
  },
  kitchen: async ({ text, now }) => {
    const more = moreThanShown(text, recentListShow(text, now))
    if (more) return bimLine(more.text, { route: more.route, kind: more.kind, ...(more.show ? { listShow: more.show } : {}) })
    const ctx = kitchenContext(text, now)
    // A recipe question reads the Google searches kept on this computer (Sources → Browser). Empty when none are saved.
    const visits = readKitchen(text, ctx)?.kind === "recipe" ? await loadKeptVisits().catch(() => []) : undefined
    const k = tryKitchen(text, now, undefined, ctx, visits)
    if (!k) return null
    // The executor's `undo` takes back a write only when this chat named it.
    if (k.undoLabel) notePhoneWrite(BIM_CHAT_SOURCE.channel, BIM_CHAT_SOURCE.chatId, k.undoLabel)
    return bimLine(k.text, { route: k.route, kind: k.kind, ...(k.show ? { listShow: k.show } : {}), ...(k.choices?.length ? { choices: k.choices } : {}) })
  },
  // The app's own keys, answered from one sheet (`lib/key-help.ts`): never filed (`bim-lanes.ts`, 2026-12-04).
  keys: ({ text }) => {
    // "brain2: create a shortcut for a new chat" is an idea to file, not a question about the keys (2026-12-05 rerun).
    if (readLinePrefix(text)) return null
    const answer = answerKeyQuestion(text)
    return answer ? bimLine(answer.text, { route: answer.route, kind: "tell" }) : null
  },
  "brain2-idea": async ({ text, now }) => {
    // A sitting or a vision is a note on the Brain2 item and operation, not a new Inbox item (2026-12-17).
    const noted = noteBrain2Progress(text, now)
    if (noted) {
      if (noted.undoLabel) notePhoneWrite(BIM_CHAT_SOURCE.channel, BIM_CHAT_SOURCE.chatId, noted.undoLabel)
      return bimLine(noted.text, { route: "BRAIN2 NOTE · code", kind: "tell", ...(noted.openId ? { openItemId: noted.openId } : {}) })
    }
    const st = chatStore().getState()
    const about = chatIsAboutBrain2(st.lines) || /\bbrain2\b/i.test(st.openMeta.title)
    if (!(about && isBrain2IdeaLine(text)) && !isSelfNamedBrain2Idea(text)) return null
    if (brain2IdeaDuplicate(text)) return bimLine("Already on your Brain2 list.", { route: "BRAIN2 IDEA · deduped · code" })
    // A header of its own ("MUST FIX ON IOS: …") would be read as a list name after "brain2:", so it becomes a dash.
    const body = text.trim().replace(/^([^:\n]{2,40}):\s+/, "$1 — ")
    const result = await ingestIncomingAsync({ source: BIM_CHAT_SOURCE, text: `brain2: ${body}`, receivedAt: now.toISOString() }, now)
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
    // No clock in today's lines, but a kept fact or the calendar has the time: the `clock` lane, next, answers and
    // adds the before-list itself.
    if (before?.noClock && clockSaid(text, now)) return null
    return before ? bimLine(before.text, { route: before.route, kind: before.kind }) : null
  },
  "long-read": async ({ text, now, opts }) => {
    if (opts.photos?.length || opts.inFanout || readLinePrefix(text)) return null
    const mine = allBimLines()
    const answered = await answerDeepAsk(text, [...mine].reverse().find((l) => l.who === "bim" && !l.waiting))
    if (answered) return bimLine(answered.text, { route: answered.route, kind: "tell", ...(answered.about ? { asksCard: answered.about } : {}) })
    if (text.length < 160) return null
    const deep = await tryDeep(text, now, { llm: !!opts.llm, ...(opts.signal ? { signal: opts.signal } : {}) })
    return deep ? bimLine(deep.text, { route: deep.route, reportId: deep.reportId }) : null
  },
  fanout: fanoutLane,
  dump: ({ text, now }) => {
    const ask = parsePatternAsk(text)
    if (ask) return bimLine(patternSummaryText(summarize(useThoughtPatternStore.getState().observations, now, ask.days), ask.days), { route: "PATTERNS · ledger · code", kind: "tell" })
    const dump = tryDump(text, now) ?? tryAmendSaid(text, now)
    return dump ? bimLine(dump.text, { route: dump.route, reportId: dump.reportId, ...(dump.choices?.length ? { choices: dump.choices } : {}) }) : null
  },
  food: async ({ text, now, opts }) => {
    // A run-on line that also says when someone gets home is the fact lane's: it keeps its clause and hands
    // the eaten part back here (`fact` below), so one turn files both.
    if (factRest(text) && parseInstantStatement(text, now)) return null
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
    const recent = chatStore().getState().lines.filter((l) => l.who === "you" && l.text !== text).slice(-12).reverse().map((l) => l.text)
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
    // `before` and `owed` sit after this lane. A before/owed question taken here reads as a plan line
    // ("Added: before marilyn gets home") or a time question ("the day runs to 23:00") whenever the
    // day's clock or texts are gone (2026-12-04 S1). Leave those shapes to their lanes.
    if (asksBeforeOrOwed(text)) return null
    const today = tryToday(text, now, { llm: !!opts.llm, lastBim: opts.lastBim })
    return today ? bimLine(today.text, { route: today.route, ...(today.dayId ? { dayId: today.dayId } : {}), ...(today.choices?.length ? { choices: today.choices } : {}) }) : null
  },
  "day-ask": ({ text, now }) => {
    const tell = parseTell(text, now)
    if (tell?.kind !== "ask-day") return null
    const said = applyTell(tell, now)
    return said ? bimLine(said.text, { route: "DAY · plan + to do · code", kind: "tell", go: [{ page: "plan" }] }) : null
  },
  day: async ({ text, now, opts }) => {
    const day = await tryDay(text, now, { llm: !!opts.llm, lastBim: opts.lastBim })
    if (!day) return null
    // The plan kept a question for the web ("can you find out when the laundromats close?"): answered in a line of its own.
    if (day.webQuestion) void followWithWeb(day.webQuestion, now, !!opts.llm, day.dayId)
    return bimLine(day.text, { route: day.route, ...(day.dayId ? { dayId: day.dayId } : {}), ...(day.reportId ? { reportId: day.reportId } : {}), ...(day.choices?.length ? { choices: day.choices } : {}) })
  },
  filing: async ({ text, now, opts }) => {
    // Filing sits before `before` and `owed` too, and answered "who do I need to text back?" from To Do
    // alone ("No to-do says to text someone back"), never reading the texts (2026-12-05 S1). Same guard as `today`.
    if (asksBeforeOrOwed(text)) return null
    // "MUST FIX ON IOS: dictation erases everything" was made the day's must (2026-12-14 loop). A bug or idea that
    // names the app is the brain2-idea lane's, a few lanes on.
    if (isSelfNamedBrain2Idea(text) || isBrain2ProgressNote(text)) return null
    const filed = await tryFiling(text, now, { llm: !!opts.llm, photos: opts.photos?.length ?? 0 })
    return filed ? bimLine(filed.text, { route: filed.route, kind: "tell", ...(filed.reportId ? { reportId: filed.reportId } : {}), ...(filed.choices?.length ? { choices: filed.choices } : {}), ...(filed.evidence?.length ? { evidence: filed.evidence } : {}) }) : null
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
    mem.aside = split && answer.askedHome ? aside.todo! : null
    return withTodo(webLine(answer), split && !answer.askedHome ? aside.todo : null)
  },
  fact: async ({ text, now, opts }) => {
    const kept = tryFact(text, now)
    // "Just had two truffles and three wings … Ada supposed to be home in an hour": the fact keeps its own clause;
    // food said before it goes to the Food BIMBY in the same turn, one reply for both (2026-12-13).
    const rest = kept ? factRest(text) : ""
    const eaten = rest ? factClauses(rest).filter(looksLikeFoodLog).join(". ") : ""
    if (!kept || !eaten) return kept
    const food = await tryFood(eaten, now, { llm: !!opts.llm })
    return food ? { ...kept, text: `${food.text}\n${kept.text}`, route: `${kept.route ?? "FACT · code"} + ${food.route}` } : kept
  },
  tell: ({ text, now }) => tryTell(text, now),
  wire: ({ text, now }) => {
    const wired = tryWire(text, now)
    return wired ? bimLine(wired.text, { route: wired.route, wireId: wired.wireId }) : null
  },
  "habit-auto": async ({ text, now, opts }) => {
    const handed = await tryHabitAuto(text, now, looksLikeVerb(text, now), { llm: !!opts.llm })
    return handed ? bimLine(handed.text, { route: handed.route, ...(handed.habitLineId ? { habitLineId: handed.habitLineId } : {}) }) : null
  },
  cycle: async ({ text, now }) => {
    const cycle = tryCycle(text, now)
    return cycle ? bimLine(cycle.text, { route: cycle.route, ...(cycle.reportId ? { reportId: cycle.reportId } : {}), ...(cycle.choices ? { choices: cycle.choices } : {}) }) : null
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
  short: async ({ text, opts }) => {
    const said = shortReply(text, opts.lastBim)
    return said ? bimLine(said.text, { route: `SHORT · ${said.kind} · code`, kind: "tell" }) : null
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
