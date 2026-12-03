/**
 * lib/mobile/notes-bridge.ts — The JS side of the iPhone Notes reader
 *
 * The native side is `ios/App/App/NotesPlugin.swift` (jsName `BrainNotes`).
 * It opens the Brain2 Docs Notes shortcut, which posts each note to the Mac.
 * On the web and in Electron nothing is available.
 */
import { Capacitor, registerPlugin } from "@capacitor/core"

interface BrainNotesPlugin {
  openReader(options: { url: string }): Promise<void>
  installReader(): Promise<void>
}

const BrainNotes = registerPlugin<BrainNotesPlugin>("BrainNotes")

export function iosNotesReaderAvailable(): boolean {
  if (typeof window === "undefined") return false
  return Capacitor.getPlatform() === "ios" && Capacitor.isPluginAvailable("BrainNotes")
}

export async function openIosNotesReader(url: string): Promise<void> {
  await BrainNotes.openReader({ url })
}

export async function installIosNotesReader(): Promise<void> {
  await BrainNotes.installReader()
}
