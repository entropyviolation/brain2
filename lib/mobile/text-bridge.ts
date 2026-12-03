/**
 * lib/mobile/text-bridge.ts — Spelling and the clipboard for the deck's text menu
 *
 * The native side is `BrainText` in `ios/App/App/TextPlugin.swift` (UITextChecker and UIPasteboard).
 * Outside the iPhone app there is no spelling, and the clipboard is the browser's.
 */
import { Capacitor, registerPlugin } from "@capacitor/core"

export type Spelling = { misspelled: boolean; guesses: string[] }

interface BrainTextPlugin {
  check(options: { word: string }): Promise<Spelling>
  learn(options: { word: string }): Promise<void>
  copy(options: { text: string }): Promise<void>
  paste(): Promise<{ text?: string }>
  canPaste(): Promise<{ text?: boolean }>
}

const BrainText = registerPlugin<BrainTextPlugin>("BrainText")

function native(): boolean {
  return Capacitor.getPlatform() === "ios" && Capacitor.isPluginAvailable("BrainText")
}

const known = new Map<string, Spelling>()
const CORRECT: Spelling = { misspelled: false, guesses: [] }

/** The checker's word on one word. Words already asked are remembered for the session. */
export async function checkWord(word: string): Promise<Spelling> {
  if (!native() || word.length < 2) return CORRECT
  const hit = known.get(word)
  if (hit) return hit
  try {
    const said = await BrainText.check({ word })
    const spelling = { misspelled: !!said?.misspelled, guesses: said?.guesses ?? [] }
    known.set(word, spelling)
    return spelling
  } catch {
    return CORRECT
  }
}

/** Add a word to the phone's dictionary, so it is no longer flagged. */
export async function learnWord(word: string): Promise<void> {
  known.set(word, CORRECT)
  if (native()) await BrainText.learn({ word }).catch(() => undefined)
}

export async function copyText(text: string): Promise<void> {
  if (native()) return BrainText.copy({ text }).catch(() => undefined)
  await navigator.clipboard?.writeText(text).catch(() => undefined)
}

export async function pasteText(): Promise<string> {
  if (native()) return (await BrainText.paste().catch(() => ({ text: "" })))?.text ?? ""
  return (await navigator.clipboard?.readText().catch(() => "")) ?? ""
}

/** Whether Paste belongs in the menu. Never reads the clipboard, so iOS never asks. */
export async function canPaste(): Promise<boolean> {
  if (native()) return !!(await BrainText.canPaste().catch(() => ({ text: false })))?.text
  return typeof navigator !== "undefined" && !!navigator.clipboard?.readText
}
