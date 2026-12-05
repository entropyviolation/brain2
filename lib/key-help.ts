/**
 * lib/key-help.ts — The app's own keys, in one sheet
 *
 * “What's the hotkey to open BIM chat?” is a question about the app, so it is answered from here in code and
 * never filed. The `keys` lane and the Self BIMBY both read this sheet, so BIM and the header key can never
 * disagree. Keep it true: `components/Bim/bim-key.tsx` owns ⌘J, `components/Search/useGlobalSearchHotkey.ts`
 * owns ⌘K, `hooks/useQuickCaptureHotkey.ts` owns ⇧⌘A, `hooks/useUndoHotkey.ts` owns ⌘Z.
 *
 * Reads only. No store, no model, no network.
 */

export interface KeyRow {
  /** Stable id: the route and the tests name it. */
  id: "bim" | "search" | "capture" | "undo" | "redo" | "save"
  /** The keys as the app writes them. */
  keys: string
  /** Windows and Linux. */
  also: string
  does: string
  /** Words that name it in a line. */
  words: RegExp
}

export const KEY_ROWS: readonly KeyRow[] = [
  { id: "bim", keys: "⌘J", also: "Ctrl+J", does: "opens and closes BIM Chat, anywhere in the app", words: /\b(?:bim|chat|console)\b/i },
  { id: "search", keys: "⌘K", also: "Ctrl+K", does: "search everything", words: /\b(?:search|searches|palette)\b/i },
  { id: "capture", keys: "⇧⌘A", also: "Ctrl+Shift+A", does: "quick capture", words: /\b(?:capture|quick ?add|quick ?capture)\b/i },
  { id: "undo", keys: "⌘Z", also: "Ctrl+Z", does: "undo", words: /\bundo\b/i },
  { id: "redo", keys: "⇧⌘Z", also: "Ctrl+Shift+Z", does: "redo", words: /\bredo\b/i },
  { id: "save", keys: "⌘S", also: "Ctrl+S", does: "save the item open in its card", words: /\bsave\b/i },
]

/** “hotkey”, “shortcut”, “keyboard”, “key”: the line is asking about keys at all. */
const KEY_WORD = /\b(?:hot ?key|shortcut|short cut|key ?binding|key ?binding|keystroke|keyboard|keys?)\b/i
/** “how do I open BIM chat”: the ask without the word “key”. */
const HOW_OPEN = /^(?:how (?:do|can|should) i|how to|where (?:do|can) i|where'?s|what'?s the way)\s+(?:open|get to|pull up|bring up|find|show)\b/i
/** A change to the keys is a request for the Brain2 list, not a question. */
const REQUESTS = /^(?:add|make|create|set|change|remove|delete|give|put|bind|let|i want|i need|can you (?:add|make|set|change|remove|bind)|make it)\b/i
/** The line is asking, not telling. */
const ASKS = /\?|^(?:what|whats|what'?s|which|where|how|is there|are there|any|tell me|do i)\b/i

/** The key row a line names, or "all" for the whole sheet, or null when the line is not about keys. */
export function readKeyAsk(text: string): KeyRow["id"] | "all" | null {
  const t = text.trim().replace(/\s+/g, " ")
  if (!t || t.length > 240 || t.includes("\n")) return null
  if (REQUESTS.test(t)) return null
  const names = KEY_WORD.test(t) || HOW_OPEN.test(t)
  if (!names) return null
  // A key word with no target is the whole sheet, but only when the line is a question ("keyboard shortcuts?").
  const row = KEY_ROWS.find((r) => r.words.test(t))
  if (row) return row.id
  // "how do I open the kitchen list" is a page question: the lanes that open pages own it.
  if (HOW_OPEN.test(t) && !KEY_WORD.test(t)) return null
  return ASKS.test(t) ? "all" : null
}

/** The key that does `id`, in the words BIM says it in. */
export function keyAnswer(id: KeyRow["id"]): string {
  const row = KEY_ROWS.find((r) => r.id === id)!
  if (id === "bim") return `${row.keys} opens and closes BIM Chat, anywhere in the app. ${row.also} on Windows.\n\n⌘K is search. ⇧⌘A is quick capture. On the phone, the BIM key in the bar does it.`
  const others = id === "search" ? "It is the search palette." : ""
  return `${row.keys} is ${row.does}. ${row.also} on Windows.${others ? ` ${others}` : ""}`
}

/** The whole sheet, for "what keyboard shortcuts are there?". */
export function keySheet(): string {
  return ["The app's keys:", ...KEY_ROWS.map((r) => `• ${r.keys} — ${r.does}`), "", "⌘K also reaches every page by name."].join("\n")
}

/** The answer to a line about keys, or null when the line is about something else. */
export function answerKeyQuestion(text: string): { text: string; route: string } | null {
  const asked = readKeyAsk(text)
  if (!asked) return null
  if (asked === "all") return { text: keySheet(), route: "KEYS · sheet · code" }
  return { text: keyAnswer(asked), route: `KEYS · ${asked} · code` }
}
