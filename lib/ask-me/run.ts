/**
 * lib/ask-me/run.ts — The Ask-me BIMBY: clarifying questions from this chat
 *
 * The console's ask me key. One model call reads the open conversation and
 * asks the one thing still unclear; a question the chat already answered is dropped. No vault, no write. The next line the person
 * sends is an ordinary turn.
 */
import { recorder } from "@/lib/agents/trace"
import { saveTrace } from "@/lib/agents/trace-store"
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall, watchModelCalls, type ModelCall } from "@/lib/bim-flow/ollama"
import { modelEvent } from "@/lib/ingest/bim-chat-models"
import { contentWords } from "@/lib/bim-flow/vault-search"
import { stripSecretSpans, stripSecretsDeep } from "@/lib/secrets"
import { feedbackForPrompt } from "./answer"

/** Room for the conversation inside the chat models' 4096-token window. */
export const ASK_CHAR_BUDGET = 9000

export const ASK_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    questions: { type: "array", minItems: 1, maxItems: 2, items: { type: "string" } },
  },
  required: ["questions"],
}

export const ASK_SYSTEM = `You ask clarifying questions about one chat. The conversation below is the whole chat that fits. Ask what is still unclear, unfinished, or easy to take two ways. Use the person's own words. One short question, the one that matters most. No advice. No facts they did not say. Do not ask something they already answered. If the chat is already clear, ask the one question that would make the next reply specific. Never ask for what the person's own records already hold (browser history, calendar, places, spend, listening): ask only what only they know.`

export type AskLine = { who: "you" | "bim"; text: string; waiting?: boolean }

export type ClarifyOutcome =
  | { ok: true; text: string; questions: string[]; model: string; dropped: number }
  | { ok: false; why: "empty" | "offline" | "unreadable" | "answered" }

export type AskMeReply = { text: string; route: string; status: "error" | "needs_clarify"; traceId: string }

/** The chat the model reads: secret spans cut, waiting lines skipped, oldest lines dropped only when they would not fit. */
export function conversationForAsk(lines: AskLine[], budget = ASK_CHAR_BUDGET): { text: string; kept: number; dropped: number } {
  const rows: string[] = []
  for (const line of lines) {
    if (line.waiting) continue
    const body = stripSecretSpans(line.text).replace(/\s+/g, " ").trim()
    if (!body || body === "…") continue
    const who = line.who === "you" ? "YOU" : "BIM"
    rows.push(`${who}: ${body.length > 600 ? `${body.slice(0, 600)}…` : body}`)
  }
  let dropped = 0
  while (rows.join("\n").length > budget && rows.length > 1) {
    rows.shift()
    dropped += 1
  }
  const text = dropped ? `(earlier lines omitted)\n${rows.join("\n")}` : rows.join("\n")
  return { text, kept: rows.length, dropped }
}

function asQuestion(raw: string): string {
  const text = raw.replace(/\s+/g, " ").trim()
  if (text.length < 3 || text.length > 240) return ""
  return /[?？]$/.test(text) ? text : `${text.replace(/[.!]+$/, "")}?`
}

/** One to three questions from a schema reply. Null when the shape is wrong or empty. */
export function readQuestions(raw: unknown): string[] | null {
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as { questions?: unknown }).questions)) return null
  const out: string[] = []
  for (const item of (raw as { questions: unknown[] }).questions) {
    if (typeof item !== "string") continue
    const question = asQuestion(item)
    if (question && !out.includes(question)) out.push(question)
    if (out.length === 3) break
  }
  return out.length ? out : null
}

export function questionsText(questions: string[]): string {
  if (questions.length <= 1) return questions[0] ?? ""
  return questions.map((question, i) => `${i + 1}. ${question}`).join("\n")
}

/**
 * Whether the chat already answered this question: BIM asked something with half its words or more, and you wrote
 * after that. _2026-12-21:_ Ask me asked again what a reply had just settled, three questions at a time.
 */
export function answeredAlready(question: string, lines: AskLine[]): boolean {
  const words = new Set(contentWords(question))
  if (!words.size) return false
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!
    if (l.who !== "bim" || l.waiting || !/\?/.test(l.text)) continue
    const shared = contentWords(l.text).filter((w) => words.has(w)).length
    if (shared / words.size >= 0.5 && lines.slice(i + 1).some((r) => r.who === "you" && r.text.trim())) return true
  }
  return false
}

/** One structured call. `call` omitted means the models are quiet. */
export async function clarifyFromChat(lines: AskLine[], call?: ModelCall, model = ""): Promise<ClarifyOutcome> {
  const convo = conversationForAsk(lines)
  if (!convo.kept) return { ok: false, why: "empty" }
  if (!call || !model) return { ok: false, why: "offline" }
  let raw: unknown
  try {
    raw = await call({
      model,
      system: ASK_SYSTEM + feedbackForPrompt(),
      user: `CONVERSATION:\n${convo.text}`,
      schema: ASK_SCHEMA,
      maxTokens: 280,
      temperature: 0.2,
    })
  } catch {
    return { ok: false, why: "offline" }
  }
  const read = readQuestions(raw)
  if (!read) return { ok: false, why: "unreadable" }
  // At most one question, and never one the chat already answered.
  const questions = read.filter((q) => !answeredAlready(q, lines)).slice(0, 1)
  if (!questions.length) return { ok: false, why: "answered" }
  return { ok: true, text: questionsText(questions), questions, model, dropped: convo.dropped }
}

async function clarifyThisChat(lines: AskLine[]): Promise<ClarifyOutcome> {
  const crew = await chatCrew().catch(() => null)
  const model = crew?.prose[0] || crew?.main
  if (!model) return clarifyFromChat(lines)
  return clarifyFromChat(lines, ollamaCall(model, AbortSignal.timeout(45_000)), model)
}

let runner: (lines: AskLine[]) => Promise<ClarifyOutcome> = clarifyThisChat

/** Tests hand in a scripted reader. Null restores the live model. */
export function setClarifyRunner(next: typeof runner | null): void {
  runner = next ?? clarifyThisChat
}

export function askMeWords(got: ClarifyOutcome): Omit<AskMeReply, "traceId"> {
  if (got.ok) {
    const n = got.questions.length
    const omitted = got.dropped ? " · earlier lines omitted" : ""
    return { text: got.text, route: `ASK ME · ${n} · ${got.model}${omitted}`, status: "needs_clarify" }
  }
  if (got.why === "empty") return { text: "Nothing in this chat yet. What should we go into?", route: "ASK ME · empty", status: "needs_clarify" }
  if (got.why === "answered") return { text: "You already answered what I would ask. Nothing new to ask from this chat yet.", route: "ASK ME · answered", status: "error" }
  if (got.why === "unreadable") return { text: "I read this chat and could not form a question.", route: "ASK ME · unreadable", status: "error" }
  return { text: "The models are quiet, so I can't ask from this chat right now.", route: "ASK ME · models quiet", status: "error" }
}

/** Read the chat, keep a Trace, and return the line to post. Never throws. */
export async function settleAskMe(lines: AskLine[]): Promise<AskMeReply> {
  const rec = recorder({ blueprint: { id: "ask-me", rev: "1" }, input: "ask me", origin: "app" })
  const unwatch = watchModelCalls((call) => rec.add(modelEvent(call, "ask-me", rec.clock())))
  try {
    const got = conversationForAsk(lines).kept ? await runner(lines) : ({ ok: false, why: "empty" } as const)
    const words = askMeWords(got)
    rec.add({ kind: "decision", actor: "ask-me", status: got.ok ? "ok" : "error", note: words.route })
    const trace = rec.finish(words.status === "error" ? "error" : "needs-person", { text: words.text })
    try {
      saveTrace(stripSecretsDeep(trace))
    } catch {
      /* the line still posts */
    }
    return { ...words, traceId: rec.id }
  } catch {
    const words = askMeWords({ ok: false, why: "offline" })
    const trace = rec.finish("error", { text: words.text })
    try {
      saveTrace(trace)
    } catch {
      /* same */
    }
    return { ...words, traceId: rec.id }
  } finally {
    unwatch()
  }
}
