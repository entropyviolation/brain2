/**
 * lib/bim-talk/more.ts — The `chat` stop's words after a filing: one model call, then code checks
 *
 * A line that was only filed ("Logged.") gets one to three sentences and a question back. The model sees the line, what
 * BIM did, and the turns before it. It says nothing about saving: code already did that. No model, a slow one or an
 * empty answer leaves the reply as it was.
 */
import { dropSaveClaim, type ChatTurn } from "@/lib/bim-flow/chat-lane"
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { contentWords, overlap } from "@/lib/dump-bimby/deep-read"
import type { TalkDial } from "@/lib/filing-bimby/reply"
import { talkPrompt } from "./talk"
import { ollamaCall, type ModelCall } from "@/lib/bim-flow/ollama"

const SYSTEM =
  "You are BIM, the assistant inside one person's own tracking app. The person told you something and code already saved it. " +
  "Talk back: one to three plain sentences that react to what they said, then one specific, open question about it. Never repeat their line back to them. " +
  "If they share a feeling, acknowledge it plainly first. Be direct and warm. Never flatter, no exclamation marks, no emoji, no advice unless they asked, and never explain their character, motives or mind. " +
  "Say nothing about their life that is not in their line or the earlier lines. Never say you saved, logged or noted anything. " +
  "Refer to people by name. Never use he, she, him, her, his or hers for anyone. JSON only."
const HELLO =
  "You are BIM, the assistant inside one person's own tracking app. The person said hello and asked how you are. " +
  "Answer that first, in a few plain words, as a program would: you are running fine. Then react to anything else they said, and ask what they feel like doing or talking about. " +
  "Two to four short sentences. Direct and warm. Never flatter, no exclamation marks, no emoji. Do not recap what they did today. JSON only. "
const SCHEMA = { type: "object", properties: { say: { type: "string", maxLength: 500 } }, required: ["say"] }

/** A small model recaps. A sentence, not a question, that only says again one line of the chat is cut. */
export function withoutEcho(say: string, heard: readonly string[]): string {
  const parts = say.split(/(?<=[.!?])\s+/)
  return parts.filter((s) => /\?$/.test(s) || !heard.some((h) => contentWords(s).length > 2 && overlap(s, h) >= 0.65)).join(" ")
}

export async function talkMore(said: string, turns: readonly ChatTurn[], signal?: AbortSignal, deps: { call?: ModelCall; model?: string; hello?: TalkDial } = {}): Promise<string | null> {
  try {
    const crew = deps.call ? null : await chatCrew()
    const model = deps.model ?? crew?.prose[0] ?? crew?.main
    if (!model) return null
    const limit = AbortSignal.timeout(20_000)
    const call = deps.call ?? ollamaCall(model, signal ? AbortSignal.any([signal, limit]) : limit)
    const before = turns.slice(-6).map((t) => `${t.who === "you" ? "THEM" : "BIM"}: ${t.text.slice(0, 240)}`)
    const out = (await call({ model, system: deps.hello ? HELLO + (deps.hello === "log" ? talkPrompt("log")!.say : "") : SYSTEM, user: [before.length ? `EARLIER:\n${before.join("\n")}` : "", `THEM: ${said.slice(0, 1500)}`].filter(Boolean).join("\n\n"), schema: SCHEMA, maxTokens: 220, temperature: 0.5 })) as { say?: string }
    return withoutEcho(dropSaveClaim(String(out?.say ?? "").trim()), [said, ...turns.slice(-6).map((t) => t.text)]) || null
  } catch {
    return null
  }
}
