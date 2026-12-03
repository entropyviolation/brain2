/**
 * lib/ingest/bim-chat-title.ts — the Title BIMBY: names a BIM chat conversation
 *
 * One job: read the first lines of a conversation and give it a short title, like a chat app's sidebar.
 * The store (`bim-chat.ts`) asks after the first reply lands, and once more when you have said three
 * things, so the name follows what the chat turned out to be about. A name you typed is never replaced.
 *
 * The smallest resident model does it (`crew.route[0]`, the 3B), so it is quick. With no model reachable,
 * or a reply that is empty or junk, the title falls back to your first line, cut short (`convoTitle`).
 * Secret spans are cut before the model sees anything (`ollamaCall` does it for every call).
 */

import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall, type ModelCall } from "@/lib/bim-flow/ollama"
import { stripSecretSpans } from "@/lib/secrets"

/** Who named a conversation: the Title BIMBY, your first line (no model), or you. */
export type ConvoTitleBy = "ai" | "line" | "you"

/** The longest title kept, AI or typed. */
export const TITLE_MAX = 48
/** Lines read for a title. The opening says what a chat is about; more only slows the 3B. */
const READ_LINES = 10
const LINE_CHARS = 220

export const TITLE_SYSTEM = [
  "You name a chat conversation for a sidebar list, like a chat app does.",
  "The chat is between the user (YOU) and their assistant (BIM).",
  "Give a title of 2 to 6 words that says what the chat is about.",
  "Sentence case. No quotes, no emoji, no ending period. Do not start with 'Chat about' or 'Conversation'.",
  "Name the topic, not the greeting: 'hi, what's my name?' becomes 'Asking BIM my name'.",
  'Answer JSON: {"title": "..."}',
].join("\n")

const SCHEMA = { type: "object", properties: { title: { type: "string" } }, required: ["title"] }

type TitleLine = { who: "you" | "bim"; text: string; waiting?: boolean }

/** The transcript the model reads: finished lines only, secret spans cut, each clipped. */
export function titlePrompt(lines: TitleLine[]): string {
  return lines
    .filter((l) => !l.waiting)
    .map((l) => ({ who: l.who, text: stripSecretSpans(l.text).replace(/\s+/g, " ").trim() }))
    .filter((l) => l.text)
    .slice(0, READ_LINES)
    .map((l) => `${l.who === "you" ? "YOU" : "BIM"}: ${l.text.length > LINE_CHARS ? `${l.text.slice(0, LINE_CHARS - 1)}…` : l.text}`)
    .join("\n")
}

/** A model's or your title, made tidy: one line, no wrapping quotes or end period, no emoji, cut to `TITLE_MAX`. */
export function cleanTitle(raw: unknown): string {
  if (typeof raw !== "string") return ""
  let t = raw
    .replace(/\p{Extended_Pictographic}|️/gu, "")
    .replace(/\s+/g, " ")
    .trim()
  t = t.replace(/^(title|chat title)\s*:\s*/i, "")
  t = t.replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, "").trim()
  t = t.replace(/[.。]+$/, "").trim()
  if (t.length > TITLE_MAX) t = `${t.slice(0, TITLE_MAX - 1).trimEnd()}…`
  return t
}

/** How many lines of yours, finished, a conversation holds. The store re-asks once this reaches `RETITLE_AT`. */
export const yourLineCount = (lines: TitleLine[]): number => lines.filter((l) => l.who === "you" && !l.waiting).length
/** A second, better-informed title once you have said this many things. */
export const RETITLE_AT = 3

/**
 * Ask the model for a title. Null when no model answers or the answer is unusable: the caller falls back.
 * `call` is for tests; `background` (old chats being named) yields to chat like the other quiet BIMBIES.
 */
export async function askConvoTitle(lines: TitleLine[], opts: { call?: ModelCall; background?: boolean } = {}): Promise<string | null> {
  const user = titlePrompt(lines)
  if (!user) return null
  try {
    let call = opts.call
    if (!call) {
      const crew = await chatCrew()
      const model = crew?.route[0] ?? crew?.main
      if (!model) return null
      call = ollamaCall(model, AbortSignal.timeout(opts.background ? 180_000 : 30_000), opts.background ? { background: true } : {})
    }
    const out = (await call({ system: TITLE_SYSTEM, user, schema: SCHEMA, maxTokens: 40, temperature: 0 })) as { title?: unknown } | null
    const title = cleanTitle(out?.title)
    // A one-letter answer or a refusal-shaped one is not a name.
    if (title.length < 2 || /^(new chat|untitled|chat|conversation)$/i.test(title)) return null
    return title
  } catch {
    return null
  }
}
