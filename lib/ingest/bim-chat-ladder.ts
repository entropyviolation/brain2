/**
 * lib/ingest/bim-chat-ladder.ts — The last lane, and the replies it and the web lanes make
 *
 * Split out of `bim-chat.ts` on 2026-12-03. `ladderLane` (the switchboard, then the executor), the Ask and chat
 * lanes' answers as lines, the web fallback, and the to-do offered beside a web answer.
 */
import { snapshotFromStores } from "@/lib/bim-flow/store-snapshot"
import { groundLine } from "@/lib/bim-flow/chat-lane"
import type { ResistanceReply } from "./bim-resistance"
import { NO_MODEL_REACHABLE, codeAnswer, runSwitchboard, type SwitchboardResult } from "./bim-switchboard"
import { ingestIncomingAsync } from "./executor"
import { useIngestStore } from "./ingest-store"
import { catchPlan } from "@/lib/stream-bimby/catches"
import { beforeAppendix } from "@/lib/before-bimby/run"
import { answerWeb, type WebAnswer } from "@/lib/bim-flow/web-ask"
import { hasSecretSpans, hiddenTexts, secretsMayAnswer } from "@/lib/secrets"
import { useSecretsStore } from "@/lib/secrets-store"
import { useReportStore } from "@/lib/report-bimby/store"
import { BIM_CHAT_ID, BIM_CHAT_SOURCE, type BimLine, type LaneCtx, TRANSCRIPT_CAP, bimChoices, bimLine, bimReplyText, executorHolds, lineId } from "./bim-chat-line"
import { type BimChatState, chatStore, earlierTurns, inConvo } from "./bim-chat-convos"
import { mem } from "./bim-chat-memory"
import { contextScope, WIDE_TURNS } from "@/lib/context-bimby/run"
import { SKIP, askLine } from "./bim-chat-asks"
import { readLinePrefix } from "./bim-chat-prefix"
import { whereLine } from "./bim-where"
import { busyNote, withBusy } from "./main-thread-busy"
import { CORRECT_TTL_MS } from "./bim-correct"
import { isUndoCommand } from "./phone-undo"
import { parseMessage } from "./parse-message"
import { looksLikeQuestion } from "@/lib/bim-flow/chat-router"

/** Clarify kinds that are the ladder failing to read a line, not a name to pick or a ritual in progress. */
export const RESCUABLE = new Set<string>(["start", "mood", "location"])

/**
 * The notes could not answer a question that is not about you ("how do I convert Celsius to Fahrenheit?"): look it
 * up on the web instead of saying "I don't know" and asking you. A question with "I/my", a time, or anything the
 * vault knows by name in it is about your own data and still asks you. Null keeps the "I don't know" line; so does a failed search.
 */
export async function webInstead(board: SwitchboardResult, question: string, now: Date, secrets = false): Promise<BimLine | null> {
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
export const WEB_TURNS = 24

/** Confidence too low to say: BIM says it does not know and asks you instead. */
export const UNSURE = new Set(["none", "low"])

/**
 * True when a passphrase is set and a secret the reply did not read shares a topic word with the question
 * (`secretsMayAnswer`). Only then is "secrets are off" the honest reason BIM does not know.
 */
export function secretsKept(question: string): boolean {
  if (!useSecretsStore.getState().record) return false
  return secretsMayAnswer(question, hiddenTexts(snapshotFromStores(true)))
}

/**
 * The Ask lane's answer as a chat line. `secrets` is whether this line included them (`secretsAskedFor`).
 * - Secrets off and BIM does not know: it says the secrets were not read, and does not ask you to tell it again.
 * - Secrets on and the answer stands on a secret span: the whole answer is a secret span, so the line is gone
 *   from chat while the switch is off (`use-bim-chat.ts` drops a line that masking left empty).
 */
export function answerLine(board: SwitchboardResult, question: string, secrets = false): BimLine {
  const answer = board.answer!
  const unsure = UNSURE.has(answer.confidence)
  const locked = unsure && !secrets && secretsKept(question)
  if (unsure && !locked) mem.ask = { kind: "fact", question }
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
export function chatLine(board: SwitchboardResult, text: string, now: Date): BimLine {
  const chat = board.chat!
  const plan = chat.catches?.length ? catchPlan(text, now, chat.catches) : null
  if (plan) useReportStore.getState().put(plan)
  return {
    id: lineId(),
    at: new Date().toISOString(),
    who: "bim",
    // Under every chat reply, what was saved: nothing, or how many wait on the card (2026-12-04 review).
    text: `${chat.text}\n\n${plan ? `Nothing saved yet: ${chat.catches!.length} on the card below.` : "Nothing saved."}`,
    status: "ok",
    route: board.route,
    ...(chat.general ? { general: true } : {}),
    ...(chat.evidence.length ? { evidence: chat.evidence } : {}),
    ...(plan ? { reportId: plan.id } : {}),
  }
}

export function resistanceLine(r: ResistanceReply, tag = false): BimLine {
  return { id: lineId(), at: new Date().toISOString(), who: "bim", text: r.text, status: "ok", route: r.route, ...(r.choices.length ? { choices: r.choices } : {}), ...(tag ? { tag: "resistance" as const } : {}) }
}

/** The Ask lane ran and failed: say so plainly instead of handing the question to the ladder. */
export function failedLine(board: SwitchboardResult): BimLine {
  const text = board.failed === NO_MODEL_REACHABLE ? NO_MODELS : `I tried to look that up in your data, but the model run failed (${board.failed}). Ask again in a minute.`
  return askLine(text, {
    status: "error",
    route: board.route,
  })
}

export const NO_MODELS =
  "I can't reach the local models (Ollama on the Mac), so I can't look that up right now, and nothing was logged. Turn LLM off to use plain routing, or send log: and the line to file it."

/** Said once while no model can be reached; a turn a model answers resets it. */
export const MODELS_QUIET = "The models are quiet (I can't reach Ollama on the Mac), so I can't look things up until they are back."
let quietSaid = false

/**
 * The models-quiet sentence the first time, then nothing until a model answers again. _2026-12-21:_ with the
 * model off, every question got the same paragraph.
 */
export function quietOnce(): string {
  if (quietSaid) return ""
  quietSaid = true
  return MODELS_QUIET
}
export const modelsBack = () => void (quietSaid = false)

export const webLine = (a: WebAnswer): BimLine => bimLine(a.text, { route: a.route, kind: "tell", ...(a.evidence.length ? { evidence: a.evidence } : {}) })
/**
 * A to-do said beside a web question ("i prob will have to do my laundry can you find out what time …?", `splitAside`).
 * It is only offered, as one key that sends the executor's own `todo today:`; nothing is filed until it is tapped.
 * While BIM waits for home, the to-do waits in `mem.aside` and is offered with the answer.
 */
export const withTodo = (line: BimLine, todo: string | null | undefined): BimLine =>
  todo ? { ...line, text: `${line.text}\n\nPut "${todo}" on today's To Do?`, choices: [...(line.choices ?? []), { label: `add to do: ${todo}`, text: `todo today: ${todo}` }] } : line

/** A web answer that comes after the line that asked for it (the day plan's kept question). Appended when it is ready. */
export async function followWithWeb(question: string, now: Date, llm: boolean, afterDayId?: string): Promise<void> {
  let line: BimLine
  try {
    line = webLine(await answerWeb(question, now, { llm }))
  } catch (error) {
    line = bimLine(`The web search failed: ${error instanceof Error ? error.message : String(error)}`, { status: "error" })
  }
  // `send` adds the line that asked only once `sendToBim` returns; wait for it (up to 10 s) so this one lands under it.
  const hasDay = (st: BimChatState) => [st.lines, ...st.past.map((c) => c.lines)].some((ls) => ls.some((l) => l.dayId === afterDayId))
  if (afterDayId && !hasDay(chatStore().getState())) {
    await new Promise<void>((done) => {
      const timer = setTimeout(() => (stop(), done()), 10_000)
      const stop = chatStore().subscribe((st) => {
        if (hasDay(st)) (clearTimeout(timer), stop(), done())
      })
    })
  }
  // Into the conversation the day line is in, even if another one is open now.
  chatStore().setState((s) => inConvo(s, (ls) => !!afterDayId && ls.some((l) => l.dayId === afterDayId), (ls) => [...ls, line].slice(-TRANSCRIPT_CAP)))
}

/**
 * The last lane. With `llm`, a line the ladder would only capture is routed first (`bim-switchboard.ts`): a
 * question is answered and not filed. Then the bot's executor. Without `llm` this is the grammar ladder alone.
 */
export async function ladderLane({ text, now, opts }: LaneCtx): Promise<BimLine> {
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
      () => runSwitchboard(text, now, BIM_CHAT_SOURCE, opts.lastBim, { ...(force ? { force } : {}), turns: earlierTurns(opts.raw?.said ?? text, !!opts.secrets, contextScope(text) === "wide" ? WIDE_TURNS : 8), stage, rec: opts.rec }),
      (b) => b?.route ?? "not routed",
    )
  // Your exact words, spans and all, are what gets filed; every read above saw them stripped.
  const asWritten = (said: string) => (opts.raw && said === opts.raw.seen ? opts.raw.said : said)
  // A turn past its time limit never writes (`TurnCancelled`): the router may answer late, the executor still refuses.
  // The note says how long the page was blocked during the write: a slow write that waited and one the page was too busy to run look alike otherwise.
  let busy: number | null = null
  const execute = (said: string) =>
    timed(
      "executor",
      async () => {
        opts.signal?.throwIfAborted()
        const { out, busyMs } = await withBusy(() => ingestIncomingAsync({ source: BIM_CHAT_SOURCE, text: said, receivedAt: now.toISOString() }, now))
        busy = busyMs
        return out
      },
      (r) => `${r.status} · ${r.kind}${busyNote(busy)}`,
    )
  // A prefix (`brain2:`, `inbox:`, `todo:` …) already says where the words go: no router, so no chat reply in place of
  // the filing. On the 2026-12-05 rerun, 5 of 11 `brain2:` lines got a chat reply and a card with LLM on, none filed.
  // A bare "undo" is the executor's own command (the last write this chat named), never a line for the router: on
  // 2026-12-05 "undo" after an Operations create was routed `correct` and asked to say “undo that”.
  let board = opts.llm && !readLinePrefix(text) && !isUndoCommand(text) ? await switchboard(false) : null
  if (board) board = fixOnlyWhenFixShaped(board, text, turnToFix(now))
  if (board && !board.failed && !board.route?.includes(NO_MODEL_REACHABLE)) modelsBack()
  // No model reachable: only a sure question gets here (`noModelReply`); any other line is filed below as usual.
  if (board && !board.passThrough && (board.failed === NO_MODEL_REACHABLE || board.route?.includes(NO_MODEL_REACHABLE))) return questionWhileQuiet(asWritten(text), board)
  if (board?.chat && !board.passThrough) return chatLine(board, text, now)
  if (board?.answer && !board.passThrough) return (await webInstead(board, text, now, !!opts.secrets)) ?? withBefore(answerLine(board, text, !!opts.secrets), text, now)
  if (board?.failed && !board.passThrough) return withBefore(failedLine(board), text, now)
  // A bare thing ("2 color tights", "Shelby birthday gift necklace") could be shopping, a list or a log; no rule can
  // tell, and the executor filed every one as "Logged". BIM asks where it goes, or files it where you said last time.
  // Ahead of `askWhichReading`: the router calls such a line "unclear", and "log it or a question?" is the wrong ask.
  const where = heldBefore ? null : await whereLine(asWritten(text), now, board)
  if (where) return where
  // "correct" and "unclear" were dead ends: about 11 of 14 corrections and every unclear line ended "Logged" (2026-12-04
  // review). Code corrections ran before the lanes, so what is left is asked once, with a key for each reading.
  const asked = board ? askWhichReading(board, text) : null
  if (asked) return asked
  // "i wanna make confit + bread and put everything into brain2" was Logged (2026-12-08 loop): a want or a plan with
  // no clock is a To Do, an idea or a log, and no rule can tell which. Asked once, with a key for each (`bim-ask-when-unsure`).
  const lean = heldBefore || board?.sure ? null : wantAsk(asWritten(text))
  if (lean) return lean
  // LLM off, a question no lane took, and the executor would only capture it: it was "Logged: why is …?" or declined.
  // Asked back instead (R5: filed, asked or logged on purpose).
  if (!opts.llm && !heldBefore && !readLinePrefix(text) && looksLikeQuestion(text) && parseMessage(text, now).kind === "capture") return questionInCode(asWritten(text), now)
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
  // A question no lane could answer was declined: "That reads as a question, so I did not log it" (2026-12-05
  // loop). Every line ends filed, asked or logged (rule ladder R5, `lib/rule-ladder/laws.ts`), so it is asked
  // back with a key for each reading instead of ending there.
  if (!opts.llm && "summary" in result && result.summary === "Question, not filed") return questionInCode(asWritten(text), now)
  const choices = bimChoices(result)
  // LLM on, but no model answered: the ladder's "needs LLM on" would be wrong.
  if (opts.llm && !board && "summary" in result && result.summary === "Question, not filed") return questionWhileQuiet(asWritten(text))
  const filed = bimReplyText(result)
  return bimLine(board?.answer ? `${filed}\n\n${board.answer.text}` : filed, {
    status: result.status,
    kind: result.kind,
    ...(choices.length ? { choices } : {}),
    ...(board ? { route: board.route } : {}),
    ...(board?.answer?.evidence.length ? { evidence: board.answer.evidence } : {}),
  })
}

/** "i wanna …", "i want to …", "gonna …", "thinking of …": a plan said as a want, with the thing after it. */
const WANT_LEAD = /^(?:(?:ok(?:ay)?|so|also|and|maybe|honestly|lowkey|really)\s+)*(?:i\s+)?(?:really\s+)?(?:wanna|want\s+to|would\s+like\s+to|'?d\s+like\s+to|gonna|am\s+gonna|i'?m\s+gonna|im\s+gonna|going\s+to|i'?m\s+going\s+to|im\s+going\s+to)\s+(.{3,120})$/i
/** Words that tie it to a moment: a clock, a "now", "quickly" or "before I …" is a start happening now or a plan with a time, which other lanes read ("gonna quickly start some confit garlic", 2026-12-16). */
const MOMENT = /\b(?:now|rn|right\s+now|quickly|real\s+quick|first|before\s+(?:i|we|bed|work|the)|today|tonight|tomorrow|in\s+an?\s+(?:hour|minute|bit)|in\s+\d+|at\s+\d|\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i

/**
 * A want or a plan with no clock, asked once instead of Logged: "To Do today", "To Do later" or "log it". Each key
 * sends a line BIM already files (`todo today:`, `inbox:`, `log:`). Null for a question, a clock, a long line or a
 * line that names no thing to do.
 */
export function wantAsk(text: string): BimLine | null {
  const t = text.trim().replace(/\s+/g, " ")
  if (!t || t.includes("\n") || /\?/.test(t) || t.length > 160 || MOMENT.test(t)) return null
  const m = WANT_LEAD.exec(t)
  if (!m) return null
  const what = m[1]!.replace(/[.!]+$/, "").trim()
  if (what.split(/\s+/).length < 2 || /^(?:be|feel|die|cry|sleep|scream)\b/i.test(what)) return null
  const thing = what[0]!.toUpperCase() + what.slice(1)
  return bimLine(`That reads as something you want to do: “${thing}”. Should it go on To Do, or is it just a note? Nothing filed yet.`, {
    status: "needs_clarify",
    route: "LADDER · want · asked · code",
    choices: [
      { label: "to do today", text: `todo today: ${thing}` },
      { label: "to do later", text: `inbox: ${thing}` },
      { label: "just log it", text: `log: ${t}` },
    ],
  })
}

/**
 * A question with LLM off that no code lane answers. Not a dead end: it is asked back, with "log it" and
 * "never mind" keys, and the status says BIM is waiting on you (outcome `asked`).
 */
/** LLM off: what code finds in your data on the question, with the same keys; else the plain ask. */
async function questionInCode(text: string, now: Date): Promise<BimLine> {
  const asked = declinedAsAsk(text)
  const found = await codeAnswer(text, now, "LLM is off").catch(() => null)
  if (!found) return asked
  return { ...asked, text: `${found.text.replace(/^The model did not finish \(LLM is off\)\. /, "LLM is off, so this is code's own look. ")}\n\nNothing filed yet.`, route: "LADDER · question · code look", ...(found.evidence.length ? { evidence: found.evidence } : {}) }
}

/**
 * A question with LLM on and no model reachable: what code found, if anything, then the models-quiet sentence once,
 * with the same "log it" and "never mind" keys. A question is never logged unasked: that was a silent drop
 * (`lib/bim-scorecard/gate.test.ts`, 2026-12-21).
 */
function questionWhileQuiet(text: string, board?: SwitchboardResult): BimLine {
  const found = board?.answer?.text
  const said = [found, quietOnce() || (found ? "" : "I still can't look that up."), "Nothing filed yet."].filter(Boolean).join("\n\n")
  return {
    ...declinedAsAsk(text),
    text: said,
    route: board?.route ?? `ASK · code · ${NO_MODEL_REACHABLE}`,
    ...(board?.answer?.evidence.length ? { evidence: board.answer.evidence } : {}),
  }
}

export function declinedAsAsk(text: string): BimLine {
  const words = text.trim().replace(/[?.!]+$/, "")
  return bimLine(
    "I can't answer that one in code, and LLM is off, so no model can look. Nothing filed yet. Log it as a line, or turn LLM on and ask again.",
    { status: "needs_clarify", route: "LADDER · question · asked · code", choices: [{ label: "log it", text: `log: ${words}` }, { label: "never mind", text: "nothing" }] },
  )
}

/** Words a fix to the last reply carries: a no, a swap, a ref to a row, a verb that changes what was filed. */
const FIX_SHAPE =
  /\b(?:no|nope|not|nah|wrong|actually|instead|meant|mean|undo|remove|delete|drop|change|fix|rename|move|wasn'?t|isn'?t|didn'?t|was|were|should\s+(?:be|have)|earlier|i\s+said)\b|\b[EHT]\d+\b|^\s*(?:it'?s|that'?s|make\s+(?:it|that))\b/i

/**
 * The router's `correct` with nothing fix-shaped in the line is read as `unclear` instead. On the 2026-12-05 rerun
 * "resubmit ebt" and "Selecting thing totally fixed" were asked "that reads as a fix to my last reply": a to-do and
 * a note. As `unclear` the line gets the where-ask or "log it, or a question?".
 */
export function fixOnlyWhenFixShaped(board: SwitchboardResult, text: string, hasTurn = true): SwitchboardResult {
  if (board.intent !== "correct") return board
  // A fix needs a turn to fix. On 2026-12-05 the first line of a new chat ("MUST FIX ON IOS: …") and the line right
  // after BIM's own "Nothing filed yet" were both asked "that reads as a fix to my last reply".
  if (!hasTurn) return { ...board, intent: "unclear", sure: false, route: `${board.route} · nothing to fix` }
  if (FIX_SHAPE.test(text)) return board
  return { ...board, intent: "unclear", sure: false, route: `${board.route} · not fix-shaped` }
}

/** A recent turn the correction lane could still fix (`noteTurn` keeps it; an ask or an error leaves none, and a question asked back wrote nothing to fix). */
export function turnToFix(now: Date): boolean {
  const turn = mem.last
  if (!turn || turn.askedBack) return false
  const age = now.getTime() - turn.sentAt.getTime()
  return age >= 0 && age <= CORRECT_TTL_MS
}

/**
 * One question for a line the router called `correct` or `unclear`, instead of filing it as a log line. Each key sends
 * a line BIM already knows: `log:` files the words, a "?" asks them, "nothing" is the short lane's "Nothing filed".
 */
export function askWhichReading(board: SwitchboardResult, text: string): BimLine | null {
  if (!board.passThrough || board.answer || board.chat || board.failed) return null
  if (board.intent !== "correct" && board.intent !== "unclear") return null
  // A prefixed line, or a long one, is not a fix to the last reply: it has its own place and the lanes below must
  // read it. On 2026-12-04 “brain2: much to do before the first multiuser rollout…” was asked as a fix and dropped.
  if (board.intent === "correct" && (readLinePrefix(text) || text.trim().length > 120)) return null
  const words = text.trim().replace(/[?.!]+$/, "")
  // A "fix it" key would correct this question, not the reply before it, so a correction is asked for in words.
  const choices =
    board.intent === "correct"
      ? [{ label: "log it", text: `log: ${words}` }, { label: "never mind", text: "nothing" }]
      : [{ label: "log it", text: `log: ${words}` }, { label: "it's a question", text: `${words}?` }]
  const q =
    board.intent === "correct"
      ? "That reads as a fix to my last reply, but I can't tell what to change. Say the change (“no, it was yesterday”, “undo that”), or log it."
      : "Should I log that, or were you asking?"
  return bimLine(`${q} Nothing filed yet.`, { route: `${board.route} · asked`, choices })
}

/**
 * An answer to a question that names an event ("how many minutes until carl gets back?"), with everything you said
 * today you had to do before it under the model's words (`lib/before-bimby/`). Unchanged when nothing was said.
 */
export function withBefore(line: BimLine, text: string, now: Date): BimLine {
  let more: string | null = null
  try {
    more = beforeAppendix(text, now)
  } catch {
    more = null
  }
  return more ? { ...line, text: `${line.text}\n\n${more}` } : line
}
