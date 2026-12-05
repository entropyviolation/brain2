/**
 * lib/ingest/brain2-chat-idea.ts — Product bug/idea lines in a Brain2-focused BIM chat
 */
import { itemTitle } from "@/lib/item-utils"
import { useTaskStore } from "@/lib/task-store"
type TranscriptLine = { text: string; aboutLine?: { text: string }; aboutCard?: string }

const ABOUT =
  /\b(?:brain2(?::|\b)|bim\s+chat|bim\s+app|phone\s+keyboard|keyboard\s+on\s+the\s+phone|iphone\s+app)\b/i
const IDEA =
  /\b(?:bug|broken|crash|fix|feature|idea|wish|should(?:n't| not)|keyboard|button|ui\b|ux\b|glitch|regression)\b/i
const FEELING = /\b(?:feeling|feel\s+(?:so|really|kind)|mood:|lonely|anxious|depressed|sad|tired\s+of\s+life)\b/i
/** A question about the app is answered by the `keys` or `self` lane, never filed as an idea (2026-12-04). */
const QUESTION = /\?\s*$|^(?:what|whats|what'?s|where|how|which|who|when|why|is there|are there|can you tell|do you know)\b/i

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ").replace(/[?.!]+$/, "")

export function chatIsAboutBrain2(lines: readonly TranscriptLine[]): boolean {
  const bits = lines
    .slice(-14)
    .flatMap((l) => [l.text, l.aboutLine?.text, l.aboutCard].filter((x): x is string => !!x))
  return bits.some((t) => ABOUT.test(t))
}

export function isBrain2IdeaLine(text: string): boolean {
  const t = text.trim()
  if (t.length < 8 || t.length > 320 || t.includes("\n\n")) return false
  if (FEELING.test(t) || /^(log:|inbox:)/i.test(t)) return false
  if (/^brain2:/i.test(t)) return false
  // "what's the hotkey to pull up bim chat" matched on “keyboard” and became an Inbox item (2026-12-04).
  if (QUESTION.test(t)) return false
  return IDEA.test(t)
}

/** True when an open task on the brain2 list already has the same words. */
export function brain2IdeaDuplicate(text: string): boolean {
  const key = norm(text)
  const list = useTaskStore.getState().lists.find((l) => /^brain2$/i.test(l.name.trim()))
  if (!list) return false
  return useTaskStore
    .getState()
    .tasks.some((t) => !t.completed && t.lists?.includes(list.id) && norm(itemTitle(t)) === key)
}