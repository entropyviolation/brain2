/**
 * lib/ingest/executor.ts — Parse + apply one incoming message
 *
 * Pairing and allowlist live here so adapters only deliver payloads.
 * Simulate skips pairing. Unknown senders get no reply. Photos and PDFs
 * go through `ingestIncomingAsync`. Matching precedence: dedupe → help/pair
 * → explicit commands → `nfc:` / habit/discrete triggers → everything else.
 * A message whose first token is a link goes to Inbox → Links
 * (`apply-link.ts`) before anything else reads it.
 * Text with no verb, no list path, and no capture flag is a `log:` line,
 * not Inbox. `inbox:` is the explicit Inbox verb. A trailing `-i` / `-inbox`
 * also files the message in Inbox after it lands wherever it was going.
 * An open morning review skips that ladder until the message is exactly STOP.
 * Blank text waits. Live Location is dropped while any text ritual is open
 * and resumes on the next edit after that ritual ends. When the iOS app has
 * shared location, a Live Location update stays quiet (`location-share-order.ts`).
 * A typed `gps:` still paints. An open photo question answers only
 * journal / outfit / log / skip (or 1 / 2 / 3). Live Location and every other
 * text run as themselves and leave the photo waiting. They do not ask again.
 */
import { withItemWriteSource } from "@/lib/item-write-source"
import { INGEST_HELP } from "./help"
import { BIM_PAIR_OK } from "./bim"
import { tryApplyGlossary } from "./apply-glossary"
import { holdMorningReview, isMorningVoiceAdvance, isTelegramLocationPin } from "./apply-morning-gm"
import { UNPAIRED_SUMMARY, pairingCodeValid } from "./pairing"
import { intakeClassFromMessage, looksLikeQuestion, looksLikeVerb, parseMessage } from "./parse-message"
import { applyCycle } from "./apply-cycle"
import { expandIngestText } from "./expand"
import { applyNowCapture } from "./apply-now"
import { applyQuicklists } from "./apply-quicklists"
import { claimIngestDedupeKeys, ingestDedupeKey, ingestDedupeKeys } from "./dedupe"
import { isRestoring, peekUndoLabel, runAsAction, undoLastAction } from "@/lib/action-history"
import { parseSmartCapture } from "@/lib/smart-parse"
import {
  isReplayableWrite,
  isUndoCommand,
  notePhoneWrite,
  undoNamedPhoneWrite,
} from "./phone-undo"
import { applyCapture } from "./apply-capture"
import { applyLink } from "./apply-link"
import { noteSpotifyLink, prefetchSpotifyTitle, tryLinkWithPeriod, tryPeriodSongFollowUp } from "./apply-period-song"
import { feedRowFromIncoming } from "./telegram-feed"
import { useTelegramFeedStore } from "./telegram-feed-store"
import { telegramCaptureOrigin } from "@/lib/capture-origin"
import { applyBulk, isDuplicateFollowup, resolveDuplicateClarify } from "./apply-bulk"
import { applyHabit, writeHabit } from "./apply-habit"
import { tryApplyHabitTrigger } from "./apply-habit-trigger"
import {
  applyDiscreteLog,
  applyDiscreteTriggerLine,
  applyIntake,
  applyLogCategories,
  applyThoughtProcess,
  applyScopeSwitch,
  applySwitchObjective,
  applySwitchTask,
  applyTransit,
} from "./apply-discrete-event"
import { applyGoodTime } from "./apply-good-time"
import { messageSentAt } from "./message-time"
import { applyCurrently, applyStoppedActivity, applySwitchedTo } from "./apply-activity-span"
import { applyNeeded } from "./apply-needed"
import {
  applyLocation,
  spokenAtMatches,
  applyMood,
  applyTrack,
  applySleep,
  applyStart,
  applyStop,
  applyPenById,
  createAndApplyPen,
} from "./apply-tracking"
import { applyIphoneScreen } from "./apply-phone-screen"
import { applyIphoneCall, applyIphoneText } from "./apply-phone-life"
import {
  applyCount,
  applyFoldersCatalog,
  applyHabitsDump,
  applyInboxDump,
  applyInfo,
  applyListsCatalog,
  applyOps,
  applyPing,
  applyPlan,
  applyRead,
  applySearch,
  applyStatus,
  applyTags,
  applyToday,
  dumpReadCandidate,
} from "./apply-read"
import { applyBought, applyBoughtCandidate, applyGrocery, groceryCardText, matchesOpenGroceryLines } from "./apply-grocery"
import { applyNote } from "./apply-note"
import { applyIphoneNotes } from "./apply-iphone-notes"
import { applyPlanForNow, applyReadPlanToday } from "./apply-plan-text"
import { applyDoNext, applyReadTodoToday, applyTodoPinReply, applyTodoToday } from "./apply-todos"
import { applyGps } from "./apply-gps"
import { bimLocationUpdateShouldApply } from "@/lib/phone-sync/location-share-order"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { advanceRitual, startMorningReview, startNightRitual, startPeriodReview, startReviewsBoard } from "./apply-ritual"
import { advanceMenu, menuClaims, menuPeriodFromText, openMenu } from "./apply-menu"
import { applyPin } from "./apply-pin"
import { applyInventory } from "./apply-inventory"
import { applyReceiptAnswer, applyReceiptText } from "./apply-receipt"
import { applyJournalText, applyMedia, fileWaitingPhoto, releaseMediaHold, resolveMediaChoice } from "./apply-media"
import { isGpsTrackingLogEvent, useGpsIngestLog } from "./gps-log"
import { applyNfcScan } from "./apply-nfc"
import { makeIngestEventId, useIngestStore } from "./ingest-store"
import { useHabitsStore } from "@/lib/habits-store"
import type { ApplyResult, IncomingMessage, IngestEvent, IngestIntent, PendingClarify } from "./types"

const PRIORITY_EXPLICIT = new Set<IngestIntent["kind"]>([
  "help",
  "info",
  "pair",
  "grocery",
  "needed",
  "plan-now",
  "currently",
  "stopped-activity",
  "switched-to",
  "event-log",
  "thought-process",
  "good-time",
  "log-categories",
  "habit-trigger",
  "nfc",
  "intake",
  "cycle",
  "switch",
  "switch-task",
  "switch-objective",
  "transit",
])

/**
 * Drop a Live Location update while any text ritual is open. The Telegram
 * share stays on; the next edit after the ritual ends is recorded again.
 */
export function dropLocationDuringRitual(input: {
  channel: IncomingMessage["source"]["channel"]
  chatId: string
  text?: string
  locationUpdate?: boolean
}): boolean {
  const pin = Boolean(input.locationUpdate) || isTelegramLocationPin(String(input.text ?? ""))
  if (!pin) return false
  const pending = useIngestStore.getState().getPending(input.channel, input.chatId)
  return pending?.kind === "ritual"
}

/**
 * Live Location edits and empty text are not answers. Pending stays put,
 * and nothing is sent back.
 */
function holdMorningNoise(message: IncomingMessage, _now: Date): ApplyResult | null {
  const pending = useIngestStore.getState().getPending(message.source.channel, message.source.chatId)
  if (pending?.kind !== "ritual" || pending.ritual?.flow !== "morning") return null
  if (isMorningVoiceAdvance(message.attachments)) return null
  const raw = String(message.text ?? "").replace(/^\uFEFF/, "").trim()
  if (
    dropLocationDuringRitual({
      channel: message.source.channel,
      chatId: message.source.chatId,
      text: raw,
    })
  ) {
    return { status: "ignored", kind: "morning", summary: "Live location paused during review" }
  }
  if (!raw && !message.attachments?.length) {
    return { status: "ignored", kind: "morning", summary: "Waiting for a morning-review reply" }
  }
  return null
}

/**
 * The Telegram feed keeps every text from a paired chat, before anything reads
 * it. It sits outside routing: a throw here must never stop the message from
 * being applied, and the feed never decides what happens to the text.
 */
let feedBackfilled = false

function recordInFeed(message: IncomingMessage, now: Date): void {
  try {
    // Once per process: lines the 200-line ingest log still holds from before the feed existed.
    if (!feedBackfilled) {
      feedBackfilled = true
      useTelegramFeedStore.getState().backfillFromIngestLog(useIngestStore.getState().events, UNPAIRED_SUMMARY)
    }
    const row = feedRowFromIncoming(message, now)
    if (!row) return
    const store = useIngestStore.getState()
    const { source } = message
    if (source.isGroup && !store.allowGroups) return
    const allowed =
      store.isAllowed(source.chatId) ||
      (source.userId != null && source.userId !== "" && store.isAllowed(source.userId))
    if (!allowed) return
    useTelegramFeedStore.getState().record(row)
  } catch {
    /* the feed is a courtesy copy; routing goes on */
  }
}

function markFeedOutcome(
  message: IncomingMessage,
  outcome: { kind: string; status: IngestEvent["status"]; summary: string; entryId?: string },
): void {
  try {
    const row = feedRowFromIncoming(message)
    if (row) useTelegramFeedStore.getState().markOutcome(row.id, outcome)
  } catch {
    /* see recordInFeed */
  }
}

/** BIM writes (capture, links, lists, notes, reminders) share this frame. Node leaves client off. */
export function ingestIncoming(message: IncomingMessage, now = new Date()): ApplyResult {
  return withItemWriteSource({ surface: "bim" }, () => ingestIncomingBody(message, now))
}

function ingestIncomingBody(message: IncomingMessage, now = new Date()): ApplyResult {
  recordInFeed(message, now)
  const when = messageSentAt(message, now)
  const blocked = authorizeIncoming(message, when)
  if (blocked) return blocked
  const undo = refuseOrUndo(message)
  if (undo) return finishIngest(message, undo)
  const waiting = holdMorningNoise(message, when)
  if (waiting) return waiting
  return finishIngest(message, applyTextIntent(message, when))
}

export async function ingestIncomingAsync(message: IncomingMessage, now = new Date()): Promise<ApplyResult> {
  return withItemWriteSource({ surface: "bim" }, () => ingestIncomingAsyncBody(message, now))
}

/** A write while an undo/restore settles is dropped by the stores. Wait it out (up to 5s) before applying. */
async function untilSettled(): Promise<void> {
  for (let i = 0; i < 50 && isRestoring(); i += 1) await new Promise((resolve) => setTimeout(resolve, 100))
}

async function ingestIncomingAsyncBody(message: IncomingMessage, now = new Date()): Promise<ApplyResult> {
  await untilSettled()
  // A Spotify link's title, so a song filed on a week or month is named.
  if (!message.attachments?.length) await prefetchSpotifyTitle(String(message.text ?? ""))
  recordInFeed(message, now)
  const when = messageSentAt(message, now)
  const blocked = authorizeIncoming(message, when)
  if (blocked) return blocked
  const undo = refuseOrUndo(message)
  if (undo) return finishIngest(message, undo)

  // Morning review swallows every message until STOP. Photos wait; voice counts as a reply.
  const waiting = holdMorningNoise(message, when)
  if (waiting) return waiting
  const store = useIngestStore.getState()
  const pending = store.getPending(message.source.channel, message.source.chatId)
  if (pending?.kind === "ritual" && pending.ritual?.flow === "morning") {
    const raw = String(message.text ?? "").replace(/^\uFEFF/, "").trim()
    if (isMorningVoiceAdvance(message.attachments)) {
      return finishIngest(message, advanceRitual(pending, raw || "skip", when))
    }
    if (message.attachments?.length && raw !== "STOP") {
      return finishIngest(message, holdMorningReview(pending, when))
    }
    return finishIngest(message, advanceRitual(pending, raw, when))
  }

  if (pending?.kind === "media" && !message.attachments?.length && !message.locationUpdate) {
    const choice = await resolveMediaChoice(pending, String(message.text ?? ""), when)
    if (choice) return finishIngest(message, choice)
    // A photo does not need a caption, and it does not keep the next line.
    // File it under the words it already has (or its own name) and go on.
    await fileWaitingPhoto(pending)
    store.setPending(message.source.channel, message.source.chatId, null)
  }

  if (message.attachments?.length) {
    const onlyVoice = message.attachments.every((a) => a.kind === "voice" || a.kind === "audio")
    if (onlyVoice) {
      // No ritual open — acknowledge so the user isn't stuck.
      return finishIngest(message, {
        status: "ok",
        kind: "morning",
        reply: "Got your voice note. Start gm for morning review — voice advances affirmations there.",
        summary: "Voice note (no ritual)",
      })
    }
    if (pending?.kind === "media") await releaseMediaHold(pending)
    const result = await applyMedia(message, when)
    return finishIngest(message, result)
  }
  return finishIngest(message, applyTextIntent(message, when))
}

function authorizeIncoming(message: IncomingMessage, now: Date): ApplyResult | null {
  const store = useIngestStore.getState()
  const { source } = message
  const text = expandIngestText(message.text)

  const dedupeKeys = ingestDedupeKeys(message)
  if (source.channel !== "simulate" && dedupeKeys.length === 0) {
    return logAndReturn(message, {
      status: "ignored",
      kind: "unknown",
      summary: "Null dedupe key",
    })
  }
  if (
    !claimIngestDedupeKeys(
      dedupeKeys,
      (k) => store.hasSeenIngestKey(k),
      (k) => store.rememberIngestKey(k),
    )
  ) {
    return {
      status: "ignored",
      kind: "unknown",
      summary: source.channel === "hub" ? "Duplicate scan" : "Duplicate Telegram update",
    }
  }

  if (!store.enabled && source.channel !== "simulate") {
    return ignore("Ingest is disabled in Settings.", "unknown")
  }

  if (source.isGroup && !store.allowGroups) {
    return logAndReturn(message, { status: "ignored", kind: "unknown", summary: "Ignored group" })
  }

  const intent = parseMessage(text, now)
  const isPair = intent.kind === "pair"

  // The bearer token on POST /api/scan is the check. A hub line is not a Telegram chat.
  if (source.channel === "hub") {
    if (isPair) {
      return logAndReturn(message, {
        status: "ignored",
        kind: "pair",
        summary: "Scan door accepts nfc: only",
      })
    }
    return null
  }

  if (source.channel !== "simulate") {
    const allowed =
      store.isAllowed(source.chatId) ||
      (source.userId != null && source.userId !== "" && store.isAllowed(source.userId))
    if (!allowed && !isPair) {
      return logAndReturn(message, { status: "ignored", kind: intent.kind, summary: UNPAIRED_SUMMARY })
    }
    if (isPair) {
      return handlePair(message, intent, now)
    }
  } else if (isPair) {
    return handlePair(message, intent, now)
  }

  return null
}

function replyTargetsLivePin(message: IncomingMessage, kind: string): boolean {
  const replyId = message.replyToMessageId
  if (typeof replyId !== "number") return false
  const pin = useIngestStore.getState().livePins[kind]
  return !!pin && pin.messageId === replyId && pin.chatId === message.source.chatId
}

/** A reply to the live grocery pin checks that text off. Any other reply stays ordinary text. */
function groceryPinReplyPayload(message: IncomingMessage, text: string, now: Date): string | null {
  if (!replyTargetsLivePin(message, "grocery")) return null
  if (looksLikeVerb(text, now)) return null
  const trimmed = text.trim()
  const loose = /^(got|bought)\s+([\s\S]+)$/i.exec(trimmed)
  return loose ? loose[2]!.trim() : trimmed
}

function refuseOrUndo(message: IncomingMessage): ApplyResult | null {
  const raw = String(message.text ?? "").replace(/^\uFEFF/, "").trim()
  if (!isUndoCommand(raw)) return null
  const pending = useIngestStore.getState().getPending(message.source.channel, message.source.chatId)
  if (pending?.kind === "ritual") {
    return {
      status: "ok",
      kind: "unknown",
      reply: "A ritual is open, so I left it where it is.",
      summary: "Undo refused during ritual",
    }
  }
  return undoNamedPhoneWrite(message.source.channel, message.source.chatId)
}

function rememberNamedWrite(
  source: IncomingMessage["source"],
  label: string,
  apply: () => ApplyResult,
): ApplyResult {
  const result = runAsAction(label, apply)
  if (!isReplayableWrite(result)) {
    if (peekUndoLabel() === label) undoLastAction()
    return result
  }
  if (peekUndoLabel() === label) notePhoneWrite(source.channel, source.chatId, label)
  return result
}

function applyTextIntent(message: IncomingMessage, now: Date): ApplyResult {
  const store = useIngestStore.getState()
  const { source } = message
  const pending = store.getPending(source.channel, source.chatId)
  // An open walkthrough owns the reply. Commands (including log:) wait until it ends.
  // `gm` still starts or continues the morning ritual the way it does outside one.
  if (pending?.kind === "ritual" && !message.attachments?.length) {
    const raw = String(message.text ?? "").replace(/^\uFEFF/, "").trim()
    if (pending.ritual?.flow === "morning") return advanceRitual(pending, raw, now)
    if (/^(gm|good morning|goodmorning)$/i.test(raw)) return startMorningReview(now)
    if (/^(cancel|nevermind|never mind|quit)$/i.test(raw)) {
      return { status: "ok", kind: "cancel", reply: "Stopped.", summary: "Cancelled" }
    }
    return advanceRitual(pending, raw, now)
  }
  // An open phone menu answers only replies that read as menu answers.
  // Anything else closes it and runs as an ordinary message.
  if (pending?.kind === "menu" && !message.attachments?.length) {
    const raw = String(message.text ?? "").replace(/^\uFEFF/, "").trim()
    if (menuClaims(pending, raw, now)) {
      return rememberNamedWrite(source, `menu: ${raw.slice(0, 70)}`, () => advanceMenu(pending, raw, now))
    }
    store.setPending(source.channel, source.chatId, null)
  }
  const menuPeriod = menuPeriodFromText(String(message.text ?? ""))
  if (menuPeriod) return openMenu(menuPeriod, now)
  const expanded = expandIngestText(message.text)
  const label = expanded.trim().slice(0, 80) || "text"
  const { text, alsoInbox } = splitInboxFlag(expanded)
  return rememberNamedWrite(source, label, () => {
    const primary = applyNamedText(message, now, text)
    return alsoInbox ? alsoFileInInbox(message, text, primary, now) : primary
  })
}

/** Trailing `-i` / `-inbox` on the whole message. A message that is only the flag keeps it. */
const INBOX_FLAG_RE = /\s+-(?:inbox|i)\s*$/i

export function splitInboxFlag(text: string): { text: string; alsoInbox: boolean } {
  const match = INBOX_FLAG_RE.exec(text)
  if (!match) return { text, alsoInbox: false }
  const rest = text.slice(0, match.index).trimEnd()
  if (!rest) return { text, alsoInbox: false }
  return { text: rest, alsoInbox: true }
}

/**
 * `-i` / `-inbox`: the message already went where it was going. Also file the
 * body (the text after the verb) in Inbox. A message that already landed in
 * Inbox (`inbox:`, `add:`, a list path, `-mb`, `-p`) is not filed twice.
 * Both writes share one undo.
 */
function alsoFileInInbox(message: IncomingMessage, text: string, primary: ApplyResult, now: Date): ApplyResult {
  if (primary.kind === "capture") return primary
  const intent = parseMessage(text, now)
  const body = (intent.kind !== "capture" && intent.payload.trim()) || text
  const inbox = applyCapture(body, {
    sendToInbox: true,
    now,
    origin: telegramCaptureOrigin(message, text),
  })
  if (inbox.status !== "ok") return primary
  const lead = "reply" in primary && primary.reply ? primary.reply : ""
  const reply = lead ? `${lead}\n${inbox.reply}` : inbox.reply
  if (primary.status === "ok" && isReplayableWrite(primary)) {
    return { ...primary, reply, itemIds: [...(primary.itemIds ?? []), ...(inbox.itemIds ?? [])] }
  }
  if (primary.status === "needs_clarify") return { ...primary, reply }
  // A readout, a refusal, or an error is not a write, so the Inbox line carries the undo.
  return { ...inbox, reply, ...(primary.ritualCardMessageId != null ? { ritualCardMessageId: primary.ritualCardMessageId } : {}) }
}

function applyNamedText(message: IncomingMessage, now: Date, text: string): ApplyResult {
  const store = useIngestStore.getState()
  const { source } = message
  const pending = store.getPending(source.channel, source.chatId)
  // A message that starts with a link is a saved link, ahead of clarify answers and pin replies.
  if (!message.attachments?.length) {
    // A Spotify song for a week or a month: in the link's note, or the line after a bare link.
    const song = tryLinkWithPeriod(text, now) ?? tryPeriodSongFollowUp(message, text, now)
    if (song) return song
    const link = applyLink(text, { now, origin: telegramCaptureOrigin(message, text) })
    if (link) {
      noteSpotifyLink(message, link, text, now)
      return link
    }
  }
  if (pending && pending.kind !== "media" && !message.attachments?.length) {
    if (pending.kind === "duplicate" && isDuplicateFollowup(text)) {
      return resolveDuplicateClarify(pending, text, now)
    }
    // "no", "skip", "never mind": the pick question closes and nothing is written.
    if (PICK_KINDS.has(pending.kind) && isPickEscape(text)) {
      return { status: "ok", kind: "cancel", reply: "Okay, left it.", summary: "Pick skipped" }
    }
    const intent = parseMessage(text, now)
    const receiptFollowup =
      pending.kind === "receipt" && intent.kind === "inventory" && !intent.payload.trim()
    if (!looksLikeVerb(text, now) || receiptFollowup) {
      const answered = resolveClarify(pending, receiptFollowup ? "inv" : text, now)
      // A reply that picks nothing is not a new name to ask about ("Which activity for “no”?" forever).
      // The question closes and the line runs as an ordinary message.
      const asksAgain =
        PICK_KINDS.has(pending.kind) && answered.status === "needs_clarify" && answered.pending.kind === pending.kind
      if (!asksAgain) return answered
    }
  }

  const trimmed = text.trim()
  const pinCheckout = groceryPinReplyPayload(message, text, now)
  if (pinCheckout != null) return applyBought(pinCheckout, now)

  if (replyTargetsLivePin(message, "todo") && !looksLikeVerb(text, now)) {
    return applyTodoPinReply(text, now)
  }

  if (/^\d+$/.test(trimmed)) return applyQuicklists(trimmed, now)

  const intent = parseMessage(text, now)

  const glossary = tryApplyGlossary(text)
  if (glossary) return glossary

  // Precedence: help/info already in PRIORITY; then other explicit commands;
  // then whole-message habit / discrete triggers; then remaining verbs + capture.
  if (PRIORITY_EXPLICIT.has(intent.kind)) {
    return dispatchIntent(message, intent, now)
  }

  const looseBought = /^(got|bought)\s+([\s\S]+)$/i.exec(trimmed)
  if (intent.kind === "capture" && looseBought && matchesOpenGroceryLines(looseBought[2]!)) {
    return applyBought(looseBought[2]!.trim(), now)
  }

  const discreteHit = applyDiscreteTriggerLine(text, store.discreteEventTriggers, now)
  if (discreteHit) return discreteHit

  return dispatchIntent(message, intent, now)
}

/** `now` is the send time (`message.date`), so a backlog is not stamped when the poller woke up. */
function dispatchIntent(message: IncomingMessage, intent: IngestIntent, now: Date): ApplyResult {
  // A lone `x` with no grocery line to check off is a one-letter log, not "Got what?".
  if (intent.kind === "bought" && !intent.payload.trim() && /^x$/i.test((intent.raw ?? "").trim())) {
    const logged = applyDiscreteLog("x", now, { keywordQuery: false })
    if (logged.status === "ok") return logged
  }
  if (intent.kind === "capture") {
    const raw = intent.raw || intent.payload
    if (isDefaultLogText(raw, now) && looksLikeQuestion(raw)) {
      return {
        status: "ignored",
        kind: "capture",
        summary: "Question, not filed",
        reply: "That reads as a question, so I did not log it. Questions about your data need BIM chat with LLM on. To log it anyway, send log: and the line.",
      }
    }
    if (isDefaultLogText(raw, now)) {
      const logged = applyDiscreteLog(raw, now, { keywordQuery: false })
      if (logged.status === "ok") return logged
    }
    return applyCapture(intent.payload || intent.raw, {
      sendToInbox: true,
      now,
      origin: telegramCaptureOrigin(message, raw),
    })
  }
  if (intent.kind === "gps" && message.locationUpdate && !bimLocationUpdateShouldApply(now, useTimeTrackingStore.getState().entries)) {
    return { status: "ignored", kind: "gps", summary: "iOS app is sharing location" }
  }
  return dispatch(intent, now, message.source.channel === "simulate" && message.source.chatId === "bim-chat")
}

/**
 * Text with no verb goes to the Tracking log, the same as `log:`.
 * A leading list path (`brain2: item`), `cat:`, `-mb`, or `-p` still names a
 * capture, so those stay Inbox. If the log cannot read it, it falls back to Inbox.
 */
function isDefaultLogText(raw: string, now: Date): boolean {
  if (!raw.trim() || looksLikeVerb(raw, now)) return false
  const { suggestion } = parseSmartCapture(raw, { now })
  return !(
    suggestion.plain ||
    suggestion.monkeyBrain ||
    suggestion.category ||
    (suggestion.folderPath?.length ?? 0) > 0
  )
}

function finishIngest(message: IncomingMessage, result: ApplyResult): ApplyResult {
  const store = useIngestStore.getState()
  const prev = store.getPending(message.source.channel, message.source.chatId)
  const cardId = prev?.kind === "ritual" ? prev.ritualCardMessageId : undefined
  let next = result
  if (cardId != null) {
    next = { ...result, ritualCardMessageId: cardId }
    if (next.status === "needs_clarify" && next.pending.kind === "ritual") {
      next = {
        ...next,
        pending: { ...next.pending, ritualCardMessageId: next.pending.ritualCardMessageId ?? cardId },
      }
    }
  }
  const keepRitual = prev?.kind === "ritual" && "summary" in result && result.summary === "Undo refused during ritual"
  const photoSettled = (next.status === "ok" || next.status === "error") && next.mediaSettled === true
  const replacedPhoto = message.attachments?.some((row) => row.kind === "photo" || row.kind === "pdf") ?? false
  const keepMedia = prev?.kind === "media" && !replacedPhoto && next.status !== "needs_clarify" && !photoSettled
  if (next.status === "needs_clarify") {
    if (prev?.kind === "media" && next.pending.kind !== "media") void releaseMediaHold(prev)
    store.setPending(message.source.channel, message.source.chatId, next.pending)
  } else if (keepRitual || keepMedia) {
    store.setPending(message.source.channel, message.source.chatId, prev)
  } else {
    store.setPending(message.source.channel, message.source.chatId, null)
  }
  return logAndReturn(message, next)
}

function handlePair(message: IncomingMessage, intent: IngestIntent, now: Date): ApplyResult {
  const store = useIngestStore.getState()
  const ok = pairingCodeValid(store.pairing, intent.payload, now.getTime())
  if (!ok) {
    return logAndReturn(message, { status: "ignored", kind: "pair", summary: "Bad or expired pairing code" })
  }
  store.allowChat({
    chatId: message.source.chatId,
    userId: message.source.userId,
    username: message.source.username,
    pairedAt: now.toISOString(),
  })
  const pinText = groceryCardText() ?? undefined
  return logAndReturn(message, {
    status: "ok",
    kind: "pair",
    reply: BIM_PAIR_OK,
    summary: `Paired ${message.source.chatId}`,
    pinText,
  })
}

function dispatch(intent: IngestIntent, now: Date, chat = false): ApplyResult {
  switch (intent.kind) {
    case "help":
      return { status: "ok", kind: "help", reply: INGEST_HELP, summary: "Help" }
    case "bulk":
      return applyBulk(intent.payload, { sendToInbox: false, now })
    case "habit":
      return applyHabit(intent.payload, now)
    case "nfc":
      return applyNfcScan(intent.payload, now)
    case "habit-trigger":
      return (
        tryApplyHabitTrigger(intent.payload, now) ?? {
          status: "error",
          kind: "habit-trigger",
          reply: "No habit matched that keyword. Send dh: and the phrase from the habit.",
        }
      )
    case "intake":
      return applyIntake(intent.payload, now, intakeClassFromMessage(intent.raw))
    case "cycle":
      return applyCycle(intent.payload, now)
    case "log-categories":
      return applyLogCategories()
    case "switch":
      return applyScopeSwitch(intent.payload, intent.scope, now)
    case "switch-task":
      return applySwitchTask(intent.payload, now)
    case "switch-objective":
      return applySwitchObjective(intent.payload, now)
    case "transit":
      return applyTransit(intent.payload, now)
    case "location":
      // A spoken "at the show, hungry" with no such place is a log line, not a question (S3).
      if (/^at\s/i.test(intent.raw) && !spokenAtMatches(intent.payload)) return applyDiscreteLog(intent.raw, now)
      return applyLocation(intent.payload, now)
    case "track":
      return applyTrack(intent.payload, now)
    case "iphone-screen":
      return applyIphoneScreen(intent.payload, now)
    case "iphone-call":
      return applyIphoneCall(intent.payload, now)
    case "iphone-text":
      return applyIphoneText(intent.payload, now)
    case "mood":
      return applyMood(intent.payload, now)
    case "sleep":
      return applySleep(intent.payload, now)
    case "start":
      return applyStart(intent.payload, now)
    case "stop":
      return applyStop(now)
    case "currently":
      return applyCurrently(intent.payload, now)
    case "stopped-activity":
      return applyStoppedActivity(intent.payload, now)
    case "switched-to":
      return applySwitchedTo(intent.payload, now)
    case "event-log":
      return applyDiscreteLog(intent.payload, now)
    case "thought-process":
      return applyThoughtProcess(intent.payload, now)
    case "good-time":
      return applyGoodTime(intent.payload, now)
    case "info":
      return applyInfo(chat)
    case "read":
      return applyRead(intent.payload, now)
    case "lists":
      return intent.payload.trim() ? applyRead(intent.payload, now) : applyListsCatalog()
    case "folders":
      return intent.payload.trim() ? applyRead(`folder: ${intent.payload}`, now) : applyFoldersCatalog()
    case "inbox":
      return applyInboxDump()
    case "search":
      return applySearch(intent.payload)
    case "today":
      return applyToday(now)
    case "habits":
      return applyHabitsDump(now)
    case "status":
      return applyStatus(now)
    case "now-capture":
      return applyNowCapture(intent.payload, now)
    case "quicklists":
      return applyQuicklists(intent.payload, now)
    case "ops":
      return applyOps()
    case "count":
      return applyCount(intent.payload)
    case "tags":
      return applyTags()
    case "plan":
      return applyPlan(now)
    case "plan-now":
      return applyPlanForNow(intent.payload, now)
    case "read-plan":
      return applyReadPlanToday(now, "latest")
    case "read-plans":
      return applyReadPlanToday(now, "all")
    case "do":
      return applyDoNext(intent.payload, now)
    case "todo-today":
      return applyTodoToday(intent.payload, now)
    case "read-todo-today":
      return applyReadTodoToday(now)
    case "gps":
      return applyGps(intent.payload, now)
    case "morning":
    case "night":
    case "reviews":
    case "review":
    case "cancel":
      return dispatchRitual(intent, now)
    case "ping":
      return applyPing()
    case "grocery":
      return applyGrocery(intent.payload, now)
    case "needed":
      return applyNeeded(intent.payload, now)
    case "bought":
      return applyBought(intent.payload, now)
    case "note":
      return applyNote(notePayload(intent), now)
    case "iphone-notes":
      return applyIphoneNotes(intent.payload, now)
    case "pin":
      return applyPin(now, intent.payload)
    case "receipt":
      return applyReceiptText(intent.payload, now)
    case "journal":
      return applyJournalText(intent.payload, now)
    case "pdf":
      return {
        status: "error",
        kind: "pdf",
        reply: "Forward a PDF (or caption it pdf). Typed pdf: needs the file.",
      }
    case "inventory":
      return applyInventory(intent.payload, now)
    case "pair":
      return { status: "ignored", kind: "pair", summary: "Pair requires a code" }
    default:
      return { status: "error", kind: "unknown", reply: "Unrecognized. Send info for commands." }
  }
}

function dispatchRitual(intent: IngestIntent, now: Date): ApplyResult {
  if (intent.kind === "cancel") {
    return { status: "ok", kind: "cancel", reply: "Stopped.", summary: "Cancelled" }
  }
  if (intent.kind === "morning") return startMorningReview(now)
  if (intent.kind === "night") return startNightRitual(now)
  if (intent.kind === "reviews") {
    return intent.payload.trim() ? startPeriodReview(intent.payload, now) : startReviewsBoard(now)
  }
  return startPeriodReview(intent.payload, now)
}

function resolveClarify(pending: PendingClarify, text: string, now: Date): ApplyResult {
  if (pending.kind === "ritual") return advanceRitual(pending, text, now)
  if (pending.kind === "duplicate") return resolveDuplicateClarify(pending, text, now)
  const trimmed = text.trim()
  const lower = trimmed.toLowerCase()

  if (pending.kind === "bought") {
    const picked =
      pickIndex(trimmed, pending.candidates) ??
      pending.candidates.find((c) => c.name.toLowerCase() === lower)
    if (picked) return applyBoughtCandidate(picked.id)
    return applyBought(trimmed, now)
  }

  if (pending.kind === "receipt") {
    return applyReceiptAnswer(pending, trimmed, now)
  }

  if (pending.kind === "read") {
    const picked =
      pickIndex(trimmed, pending.candidates) ??
      pending.candidates.find((c) => c.name.toLowerCase() === lower) ??
      pending.candidates.find((c) => stripClarifyLabel(c.name).toLowerCase() === lower)
    if (picked) return dumpReadCandidate(picked.id)
    return applyRead(trimmed, now)
  }

  if (pending.kind === "habit") {
    const habits = useHabitsStore.getState().tasks
    const byIndex = pickIndex(trimmed, pending.candidates)
    const habit = habits.find(
      (h) => h.id === (byIndex?.id ?? pending.candidates.find((c) => c.name.toLowerCase() === lower)?.id),
    )
    if (habit) return writeHabit(habit, pending.remainder ?? "", now)
    return applyHabit(`${trimmed} ${pending.remainder ?? ""}`.trim(), now)
  }

  if (lower === "new" || lower === "create") {
    if (!pending.createName || !pending.scopeId) {
      return { status: "error", kind: pending.kind === "media" ? "unknown" : pending.kind, reply: "Nothing to create." }
    }
    return createAndApplyPen(pending.kind, pending.scopeId, pending.createName, pending.remainder ?? "", now)
  }

  const picked = pickIndex(trimmed, pending.candidates)
  if (picked && pending.scopeId) {
    return applyPenById(pending.kind, pending.scopeId, picked.id, pending.remainder ?? "", now)
  }

  const named = pending.candidates.find((c) => c.name.toLowerCase() === lower)
  if (named && pending.scopeId) {
    return applyPenById(pending.kind, pending.scopeId, named.id, pending.remainder ?? "", now)
  }

  if (pending.kind === "location") return applyLocation(trimmed, now)
  if (pending.kind === "mood") return applyMood(trimmed, now)
  if (pending.kind === "track") return applyTrack(`${trimmed} ${pending.remainder ?? ""}`.trim(), now)
  return applyStart(trimmed, now)
}

function notePayload(intent: IngestIntent): string {
  const raw = intent.raw.trim().toLowerCase()
  if (raw === "daynote" || raw.startsWith("daynote:") || raw.startsWith("day note") || raw.startsWith("dnote")) {
    return `day: ${intent.payload}`.trim()
  }
  return intent.payload
}

/** Numbered pick questions: an escape word closes them, and an answer that picks nothing never re-asks. */
const PICK_KINDS = new Set<PendingClarify["kind"]>(["location", "habit", "track", "start", "mood", "read", "bought"])
const PICK_ESCAPE = /^(?:no+|nope|nah|skip|cancel|stop|quit|none|neither|never\s*mind|nvm|leave it|forget it|not that|wrong one)(?:[\s,.!]+(?:no+|nope|nah|skip|cancel|stop))*[\s,.!]*$/i

export function isPickEscape(text: string): boolean {
  return PICK_ESCAPE.test(text.trim())
}

function pickIndex(text: string, candidates: { id: string }[]) {
  const n = Number(text.trim())
  if (!Number.isInteger(n) || n < 1 || n > candidates.length) return null
  return candidates[n - 1]
}

function stripClarifyLabel(name: string): string {
  return name.replace(/\s*\((list|folder)\)\s*$/i, "").trim()
}

function ignore(summary: string, kind: ApplyResult["kind"]): ApplyResult {
  return { status: "ignored", kind, summary }
}

function logAndReturn(message: IncomingMessage, result: ApplyResult): ApplyResult {
  const status =
    result.status === "ok"
      ? "applied"
      : result.status === "needs_clarify"
        ? "clarify"
        : result.status === "ignored"
          ? "ignored"
          : "error"
  const summary =
    result.status === "ok"
      ? result.summary
      : result.status === "needs_clarify"
        ? "Needs clarification"
        : result.status === "ignored"
          ? result.summary || "Ignored"
          : result.reply

  const event: IngestEvent = {
    id: makeIngestEventId(),
    at: message.receivedAt || new Date().toISOString(),
    channel: message.source.channel,
    chatId: message.source.chatId,
    userId: message.source.userId,
    username: message.source.username,
    raw: message.text || (message.attachments?.length ? `(${message.attachments.length} scan)` : ""),
    kind: result.kind,
    status,
    summary,
    itemIds: result.status === "ok" ? result.itemIds : undefined,
    ...(message.telegramMessageId != null ? { telegramMessageId: message.telegramMessageId } : {}),
    ...(message.source.channel !== "simulate" ? { dedupeKey: ingestDedupeKey(message) } : {}),
  }
  // Location still paints. Tracking points must not fill the 200-line log
  // or rewrite the persist hub on every Live Location tick.
  if (isGpsTrackingLogEvent(event)) useGpsIngestLog.getState().push(event)
  else useIngestStore.getState().appendEvent(event)
  const entryId = result.status === "ok" ? result.itemIds?.[0] : undefined
  markFeedOutcome(message, {
    kind: result.kind,
    status,
    summary,
    ...(entryId ? { entryId } : {}),
  })
  return result
}
