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

/** The line itself names the app or its phone surface, so no Brain2 chat is needed around it. */
const SELF_ABOUT = /\b(?:brain2|bim\s+chat|bim\s+app|iphone\s+app|ios\s+(?:app|interface|keyboard|build|version)|on\s+ios)\b/i
/** Wider than `IDEA` because the line names the app: "you should be better at chatting", "it erases everything". */
const SELF_IDEA =
  /\b(?:bug|broken|crash(?:es|ed)?|fix|feature|idea|wish|should|better\s+at|needs?\s+to|must|interface|keyboard|button|ui|ux|glitch|regression|eras(?:e|es|ed|ing)|restarts?|starts?\s+over|freez(?:e|es|ing)|lag(?:s|gy)?|slow)\b/i

/**
 * A bug or idea line that names the app itself ("MUST FIX ON IOS: dictation erases everything", "… about brain2 and the
 * iOS interface for bim chat, you should be better at chatting"). Filed in any chat. A feeling word does not stop it
 * here: "super sad" about a bug is still the bug. Added 2026-12-14 from the nightly loop (both had gone to a dump or
 * the day's must).
 */
export function isSelfNamedBrain2Idea(text: string): boolean {
  const t = text.trim()
  if (t.length < 8 || t.length > 400 || t.includes("\n\n")) return false
  if (/^(log:|inbox:|brain2\s*:)/i.test(t) || QUESTION.test(t)) return false
  // "put everything into brain2" names the app as a place to file, not a thing to fix.
  return SELF_ABOUT.test(t) && SELF_IDEA.test(t)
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