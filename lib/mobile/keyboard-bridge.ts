/**
 * lib/mobile/keyboard-bridge.ts — Tell the iPhone app the keycap deck is up
 *
 * The native side is `BrainKeyboard` in `ios/App/App/AppViewController.swift`.
 * While the deck is open the bottom screen edge is deferred, so taps on the
 * bottom row are not held back for a home swipe. Elsewhere this does nothing.
 *
 * `lastExitNotes` reads what the app noted natively for the deck's crash log
 * (`components/Mobile/keyboard/deck-log.ts`): an uncaught native exception
 * from the last run, and recent iOS memory warnings. Reading clears them.
 */
import { Capacitor, registerPlugin } from "@capacitor/core"

interface BrainKeyboardPlugin {
  setDeck(options: { open: boolean }): Promise<void>
  lastExit(): Promise<{ exception?: string; memoryWarnings?: string[] }>
}

const BrainKeyboard = registerPlugin<BrainKeyboardPlugin>("BrainKeyboard")

export function setDeckOpen(open: boolean): void {
  if (Capacitor.getPlatform() !== "ios" || !Capacitor.isPluginAvailable("BrainKeyboard")) return
  void BrainKeyboard.setDeck({ open }).catch(() => undefined)
}

/** The native notes since the last read, or null off the iPhone app or when there are none. */
export async function lastExitNotes(): Promise<Record<string, unknown> | null> {
  if (Capacitor.getPlatform() !== "ios" || !Capacitor.isPluginAvailable("BrainKeyboard")) return null
  const notes = await BrainKeyboard.lastExit().catch(() => null)
  if (!notes || (!notes.exception && !notes.memoryWarnings?.length)) return null
  return notes
}
