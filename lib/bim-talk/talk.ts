/**
 * lib/bim-talk/talk.ts — What the TALK dial does to a reply, in every lane (pure)
 *
 * The dial (`lib/filing-bimby/dial.ts`) used to reach one lane. Now it shapes each reply:
 * - `log`: the shortest true reply. Hints and small talk are cut, no question is added, and the chat model answers in
 *   one short technical line.
 * - `balanced`: replies as each lane writes them.
 * - `chat`: the chat model talks longer and asks back, and a plain line that was only filed gets a few words and a
 *   question (`more.ts`).
 * A fact, a count, an error and a question the lane needs answered are never cut.
 */
import type { TalkDial } from "@/lib/filing-bimby/reply"

/** What each stop does, as the panel says it. */
export const TALK_SAYS: Record<TalkDial, string> = {
  log: "Shortest reply. No small talk, no extra questions.",
  balanced: "Short reply. One question when something is unclear.",
  chat: "Longer replies. Talks back and asks more.",
}

/** The words added to the chat model's prompt, and the extra room its answer gets. Null leaves the prompt as it is. */
export function talkPrompt(dial: TalkDial): { say: string; room: number } | undefined {
  if (dial === "log")
    return {
      say: "LENGTH, over any length given above: answer in one line of at most 15 words, technical and plain, fragments are fine. No small talk, no comfort, no suggestion, and ask nothing back. ",
      room: 0,
    }
  if (dial === "chat")
    return {
      say: "LENGTH, over any length given above: this person wants to talk. Write four to eight sentences. Pick up the details they gave, say what you make of them, connect them to EARLIER IN THIS CHAT or ABOUT THEM when those bear on it, and end with one or two specific, open questions about what they said. ",
      room: 260,
    }
  return undefined
}

/** Sentences that explain the app and carry no result. */
const HINT = /^(?:send undo\b.*|say undo\b.*|(?:your words are|the words are) kept\b.*|nothing is (?:filed|saved)(?: yet)?\b.*|(?:nice|morning|got it|noted|done|ok|okay|sure|great)[.!]?|you can (?:also )?(?:say|send|type)\b.*|say “[^”]*” to\b.*)$/i

/** A reply at the `log` stop: the same facts, without the hints. Never empty, never cuts a question or a list row. */
export function terse(text: string): string {
  const out = text
    .split("\n")
    .map((l) => {
      if (/^\s*(?:[•\-*]|\d+[.)])\s/.test(l)) return l
      const kept = l.split(/(?<=[.!?])\s+(?=[A-Z“"])/).filter((s) => !HINT.test(s.trim()))
      return kept.join(" ").trimEnd()
    })
    .join("\n")
    .replace(/\n{2,}/g, "\n")
    .trim()
  return out || text.trim()
}

export interface TalkLine {
  text: string
  kind?: string
  status?: string
  route?: string
  choices?: readonly unknown[]
}

const FILED = new Set(["note", "log", "event-log", "mood", "capture", "inbox", "tell", "thought-process", "track", "currently", "journal"])
const COMMANDISH = /^\s*(?:[a-z0-9 ]{2,14}:|\/|undo\b|gm\b|gn\b|help\b|info\b|status\b|today\b)/i

/**
 * Whether the `chat` stop adds words after a line that was only filed: something they told BIM, in plain words, with
 * no card, no question already open, and nothing urgent. A command, a list add and an answer from data stay as is.
 */
export function wantsMore(said: string, line: TalkLine & { evidence?: readonly unknown[]; reportId?: string; listShow?: unknown; general?: boolean }): boolean {
  if (said.trim().split(/\s+/).length < 6 || COMMANDISH.test(said) || /\?\s*$/.test(said.trim())) return false
  if (line.status === "error" || line.status === "needs_clarify" || line.choices?.length || line.reportId || line.listShow || line.evidence?.length || line.general) return false
  if (/\?\s*$/.test(line.text.trim())) return false
  return !!line.kind && FILED.has(line.kind)
}
