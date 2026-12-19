/**
 * lib/ingest/bim-chat-asks.ts — Told facts, and the questions BIM asks you
 *
 * Split out of `bim-chat.ts` on 2026-12-03. The `tell` and `fact` lanes, the told-facts store, check-ins, and the
 * line that answers BIM's open question. The open questions themselves live in `mem` (`bim-chat-memory.ts`).
 */
import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"
import { applyTextMirror } from "./apply-text-mirror"
import { applyTripPrep } from "./apply-trip-prep"
import { answerTell, applyTell, type TellReply } from "./apply-tell"
import { aboutFacts, answerFact, askedNote, formatMoment, instantsIn, sameKindAhead, looksLikeFactQuestion, matchFact, parseBareWhen, parseInstantStatement, parseNoteStatement, pruneFacts, rememberedText, rememberFact, toYou, type Fact } from "./bim-facts"
import { parseTell } from "./bim-tell"
import { ingestIncomingAsync } from "./executor"
import { makeIngestEventId, useIngestStore } from "./ingest-store"
import { looksLikeVerb } from "./parse-message"
import { looksLikeDayPlan } from "@/lib/plan-bimby/day/read"
import type { FactDraft } from "@/lib/learn-bimby/run"
import { useMeStore } from "@/lib/coach-bimby/me-store"
import { BIM_CHAT_ID, BIM_CHAT_SOURCE, type BimChoice, type BimLine, bimChoices, bimReplyText, lineId } from "./bim-chat-line"
import { mem } from "./bim-chat-memory"
import { answerWhere } from "./bim-where"

export function tellLine(reply: TellReply): BimLine {
  return {
    id: lineId(),
    at: new Date().toISOString(),
    who: "bim",
    text: reply.text,
    status: reply.status,
    kind: "tell",
  }
}

export function logTell(raw: string, reply: TellReply, now: Date): void {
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
 * Facts, questions, and widget commands in plain words (`bim-tell.ts`). Runs
 * ahead of the executor, only here: Telegram's ladder is unchanged. An open
 * ritual or clarify question owns the line, and a real command (`log:`, `groc`)
 * is never read as a fact. Null sends the line to the executor.
 */
export function tryTell(text: string, now: Date): BimLine | null {
  const executorBusy = useIngestStore.getState().getPending(BIM_CHAT_SOURCE.channel, BIM_CHAT_ID)
  const held = mem.tell
  mem.tell = null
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
  mem.tell = reply.pending ?? null
  logTell(text, reply, now)
  return tellLine(reply)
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

export function factLine(text: string, extra: Partial<BimLine> = {}): BimLine {
  return { id: lineId(), at: new Date().toISOString(), who: "bim", text, status: "ok", kind: "tell", ...extra }
}

export function keepFact(draft: Omit<Fact, "id" | "toldAt">, now: Date): BimLine {
  const store = useBimFactsStore.getState()
  const full = { ...draft, toldAt: now.getTime() }
  store.set(rememberFact(pruneFacts(store.facts, now), full, `fact-${now.getTime().toString(36)}`))
  return factLine(rememberedText(full, now))
}

/**
 * Told facts and questions about them. Runs after `tryTell` and before the router, only in chat. A statement is
 * kept; a question that matches a kept fact is answered from it, with no model. Null leaves the line to the rest.
 */
export function tryFact(text: string, now: Date): BimLine | null {
  if (useIngestStore.getState().getPending(BIM_CHAT_SOURCE.channel, BIM_CHAT_ID) || looksLikeVerb(text, now)) return null
  // "what I'd like to finish before then is stretch, finish amazon order, …" opens like a question but is a plan:
  // the day lane splits it into tasks. It was answered from a note about you instead (2026-12-18).
  if (looksLikeDayPlan(text)) return null
  const waiting = mem.fact
  mem.fact = null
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
  // "When is my next … reset?": with two of the kind ahead, the soonest answers and the others are named after it.
  const ahead = hit.kind === "instant" ? sameKindAhead(facts, hit, now) : [hit]
  const first = /\bnext\b/i.test(text) ? ahead[0]! : hit
  const answer = answerFact(first, now)
  if (answer.state === "unknown" || answer.state === "just-passed") mem.fact = { label: hit.label, tokens: hit.tokens }
  const others = ahead.filter((f) => f !== first)
  const also = answer.state === "upcoming" && others.length ? `\n${first.label}. Also: ${others.map((f) => `${f.label} ${f.approx ? "around " : "at "}${formatMoment(f.at!, now)}`).join("; ")}.` : ""
  return factLine(`${answer.text}${also}`, { route: "FACT · memory · code" })
}

/**
 * The moments a long line tells ("Resets at around 6pm. The other account resets at 4 something"), kept quietly as
 * instant facts. Returns the line BIM adds, or null. A question about them later is arithmetic (`tryFact`); a week
 * on, "I don't know" (`answerFact`, `pruneFacts`).
 */
export function keepMomentsIn(text: string, now: Date): string | null {
  const found = instantsIn(text, now)
  if (!found.length) return null
  const store = useBimFactsStore.getState()
  let facts = pruneFacts(store.facts, now)
  found.forEach((f, i) => {
    facts = rememberFact(facts, { ...f, toldAt: now.getTime() }, `fact-${now.getTime().toString(36)}-${i}`)
  })
  store.set(facts)
  return `Kept for today: ${found.map((f) => `${f.label} ${f.approx ? "around" : "at"} ${formatMoment(f.at!, now)}`).join("; ")}.`
}

// ---------------------------------------------------------------- BIM asks you

export const CHECK_INS: { kind: "doing" | "mood"; question: string; choices: string[] }[] = [
  { kind: "doing", question: "What are you doing right now?", choices: [] },
  { kind: "mood", question: "How are you feeling right now?", choices: ["good", "okay", "tired", "anxious", "sad"] },
]
export const SKIP: BimChoice = { label: "skip", text: "skip" }
export const CHECKIN_KEY = "bimchat-checkin-at"
/** BIM checks in on its own when the chat opens this long after the last check-in. */
export const CHECKIN_EVERY_MS = 2 * 60 * 60 * 1000

export function lastCheckIn(): { at: number; kind?: string } {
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
  mem.ask = { kind: pick.kind, question: pick.question }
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
  if (mem.ask || mem.tell || useIngestStore.getState().getPending(BIM_CHAT_SOURCE.channel, BIM_CHAT_ID)) return false
  return now.getTime() - lastCheckIn().at >= CHECKIN_EVERY_MS
}

export function askLine(text: string, extra: Partial<BimLine> = {}): BimLine {
  return { id: lineId(), at: new Date().toISOString(), who: "bim", text, ...extra }
}

/** The line that answers BIM's open question, filed as what was asked; null when nothing is open or the line is a command. */
export async function answerAskBack(text: string, now: Date): Promise<BimLine | null> {
  const held = mem.ask
  if (!held) return null
  mem.ask = null
  // "Where should … go?": a list name, shopping, log it or never mind (`bim-where.ts`).
  if (held.kind === "where") return answerWhere(held, text, now)
  // "When are you going home for Christmas?" → "the 20th": told as a plan, so it becomes a calendar event.
  if (held.kind === "plan") {
    if (/^(skip|no|nah|not now|pass|idk|i don'?t know|not sure)$/i.test(text.trim())) return askLine("Okay. Tell me when you know.", { status: "ok" })
    if (looksLikeVerb(text, now) || /\?\s*$/.test(text)) return null
    const when = text.trim().replace(/[.!]+$/, "")
    const joined = /^(on|at|in|by|around|next|this|tomorrow|today|tonight)\b/i.test(when) ? when : `on ${when}`
    const told = tryTell(`I'm ${held.phrase} ${joined}`, now)
    if (told) return told
    const note = askedNote(held.question, text)
    if (note) keepFact(note, now)
    return askLine(`Kept: ${held.phrase}, ${when}. I could not read a day from it, so it is not on the calendar.`, { status: "ok", route: "SELF-ASK · plan answer · fact · code" })
  }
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

/** The Learn BIMBY's facts go in with the ones you tell BIM. Undo puts the list back. */
export function rememberLearned(facts: FactDraft[]): { undo: () => void; redo: () => void } | null {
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
