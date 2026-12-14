/**
 * lib/mobile/ambient-bridge.ts — The JS side of the iOS always-on listener
 *
 * The native side is `ios/App/App/AmbientPlugin.swift` (jsName `BrainAmbient`). While on, it listens in the
 * background and keeps a journal on the phone of what it understood: speech (transcribed on the phone), sounds,
 * songs, calls and gaps. No audio is kept. `shipAmbientJournal` sends new journal rows to the Mac hub
 * (`/api/ambient`), and moves its cursor only after the hub took them.
 *
 * On the web and in Electron every call is a no-op that reports `available: false`.
 */
import { Capacitor, registerPlugin } from "@capacitor/core"
import { parseHeardRows } from "@/lib/ambient/types"

export interface AmbientStatus {
  /** False on the web, in Electron, and on a phone build without the plugin. */
  available: boolean
  /** The person turned it on (it restarts each time the app comes forward). */
  on: boolean
  /** The microphone is running now. */
  listening: boolean
  mic: "granted" | "denied" | "notDetermined" | "unknown"
  speech: "granted" | "denied" | "notDetermined" | "unknown"
  /** The owner's voice print is kept. */
  voiceKnown: boolean
  /** Similarity at or over this is "me". */
  meAt: number
  /** Newest journal row number. */
  seq: number
  songs: number
  enrolling: boolean
  lastRowAt?: number
  lastError?: string
  songError?: string
  /** The last speech recognition failure that was not a quiet window. Cleared when words land. */
  speechError?: string
  unsupported?: boolean
}

interface BrainAmbientPlugin {
  getStatus(): Promise<Partial<AmbientStatus>>
  start(): Promise<void>
  stop(): Promise<void>
  enrollVoice(options: { seconds: number }): Promise<{ frames: number }>
  forgetVoice(): Promise<void>
  setVoiceThreshold(options: { value: number }): Promise<void>
  readJournal(options: { afterSeq: number; limit?: number }): Promise<{ rows?: unknown; lastSeq?: number; more?: boolean }>
}

const BrainAmbient = registerPlugin<BrainAmbientPlugin>("BrainAmbient")

const OFF: AmbientStatus = { available: false, on: false, listening: false, mic: "unknown", speech: "unknown", voiceKnown: false, meAt: 0.9, seq: 0, songs: 0, enrolling: false }

export function isAmbientPluginAvailable(): boolean {
  return Capacitor.getPlatform() === "ios" && Capacitor.isPluginAvailable("BrainAmbient")
}

export async function getAmbientStatus(): Promise<AmbientStatus> {
  if (!isAmbientPluginAvailable()) return OFF
  try {
    return { ...OFF, ...(await BrainAmbient.getStatus()), available: true }
  } catch (err) {
    return { ...OFF, available: true, lastError: err instanceof Error ? err.message : String(err) }
  }
}

/** Ask for the microphone and speech recognition, then start. Rejects with the reason in words. */
export async function startAmbient(): Promise<void> {
  if (isAmbientPluginAvailable()) await BrainAmbient.start()
}

export async function stopAmbient(): Promise<void> {
  if (isAmbientPluginAvailable()) await BrainAmbient.stop()
}

/** Listen `seconds` while the owner reads aloud and keep the voice print. Resolves with the voiced frames heard. */
export async function enrollAmbientVoice(seconds = 20): Promise<number> {
  if (!isAmbientPluginAvailable()) return 0
  return (await BrainAmbient.enrollVoice({ seconds })).frames
}

export async function forgetAmbientVoice(): Promise<void> {
  if (isAmbientPluginAvailable()) await BrainAmbient.forgetVoice()
}

export async function setAmbientVoiceThreshold(value: number): Promise<void> {
  if (isAmbientPluginAvailable()) await BrainAmbient.setVoiceThreshold({ value })
}

/** The chip on the card: what is happening, in a few words. */
export function ambientChip(s: AmbientStatus): { label: string; tone: "ok" | "warn" | "off" } {
  if (s.unsupported) return { label: "Needs iOS 16", tone: "warn" }
  if (s.mic === "denied" || s.speech === "denied") return { label: "Mic or speech is off in Settings", tone: "warn" }
  if (!s.on) return { label: "Off", tone: "off" }
  if (!s.listening) return { label: "On, paused (opens again when the app comes forward)", tone: "warn" }
  return { label: s.voiceKnown ? "Listening" : "Listening, voice not taught", tone: s.voiceKnown ? "ok" : "warn" }
}

/**
 * Send journal rows after `afterSeq` to the hub, a page at a time. Returns the new cursor: the last row the hub
 * took. `push` is the hub call (`pushHeard`); null from it stops, and the cursor stays where the hub left it.
 */
export async function shipAmbientJournal(
  afterSeq: number,
  push: (rows: unknown[]) => Promise<{ added: number } | null>,
  pages = 40,
): Promise<{ seq: number; sent: number; added: number; stopped: boolean }> {
  let seq = afterSeq
  let sent = 0
  let added = 0
  if (!isAmbientPluginAvailable()) return { seq, sent, added, stopped: false }
  // A reinstall starts the phone's numbering over. Send from the top; the hub skips ids it has.
  const now = await getAmbientStatus()
  if (now.seq < seq) seq = 0
  for (let i = 0; i < pages; i++) {
    const page = await BrainAmbient.readJournal({ afterSeq: seq, limit: 500 })
    const raw = Array.isArray(page.rows) ? page.rows : []
    const last = typeof page.lastSeq === "number" ? page.lastSeq : seq
    if (!raw.length) return { seq: Math.max(seq, last), sent, added, stopped: false }
    const rows = parseHeardRows(raw)
    const took = rows.length ? await push(rows) : { added: 0 }
    if (!took) return { seq, sent, added, stopped: true }
    seq = last
    sent += rows.length
    added += took.added
    if (!page.more) break
  }
  return { seq, sent, added, stopped: false }
}
