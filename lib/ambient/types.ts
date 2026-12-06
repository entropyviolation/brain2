/**
 * lib/ambient/types.ts — What the phone heard, as rows
 *
 * The iPhone's always-on listener (`ios/App/App/AmbientPlugin.swift`) keeps these in a journal on the phone. The
 * app ships them to the Mac (`/api/ambient`), which keeps them in `data/private/ambient/heard.jsonl`. No audio is
 * kept anywhere: only what the phone understood. Times are epoch ms.
 */

/** Who said a speech row, by the owner's voice print. Only the owner (user 1) has a print. */
export type HeardVoice = "me" | "other" | "unknown"

interface Base {
  id: string
  at: number
  end?: number
}

export interface SpeechRow extends Base {
  kind: "speech"
  text: string
  voice: HeardVoice
  /** Similarity to the owner's print, 0 to 1. Missing with no print or too few voiced frames. */
  me?: number
  /** Mean loudness, dBFS. */
  db?: number
  /** Heard while a call was live (rare: iOS takes the mic from other apps during calls). */
  onCall?: boolean
}

export interface SoundRow extends Base {
  kind: "sound"
  /** A SoundAnalysis class (`music`, `laughter`, `dog_bark`, …). */
  label: string
  conf?: number
}

export interface SongRow extends Base {
  kind: "song"
  title?: string
  artist?: string
  appleMusicId?: string
  isrc?: string
}

export interface CallRow extends Base {
  kind: "call"
  outgoing?: boolean
}

export interface GapRow extends Base {
  kind: "gap"
  /** `call`, `interrupted`, `route` (the audio route changed and the engine restarted), `stalled` (the watchdog restarted it). */
  why?: string
}

export type HeardRow = SpeechRow | SoundRow | SongRow | CallRow | GapRow

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined)
const str = (v: unknown, max = 4000): string | undefined => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined)

/** One row from the phone or the file, checked. Null for anything malformed. */
export function parseHeardRow(raw: unknown): HeardRow | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as Record<string, unknown>
  const id = str(r.id, 120)
  const at = num(r.at)
  if (!id || at === undefined) return null
  const end = num(r.end)
  const base = { id, at, ...(end !== undefined && end >= at ? { end } : {}) }
  switch (r.kind) {
    case "speech": {
      const text = str(r.text)
      if (!text) return null
      const voice: HeardVoice = r.voice === "me" || r.voice === "other" ? r.voice : "unknown"
      const me = num(r.me)
      const db = num(r.db)
      return { kind: "speech", ...base, text, voice, ...(me !== undefined ? { me } : {}), ...(db !== undefined ? { db } : {}), ...(r.onCall === true ? { onCall: true } : {}) }
    }
    case "sound": {
      const label = str(r.label, 80)
      if (!label) return null
      const conf = num(r.conf)
      return { kind: "sound", ...base, label, ...(conf !== undefined ? { conf } : {}) }
    }
    case "song": {
      const title = str(r.title, 200)
      const artist = str(r.artist, 200)
      if (!title && !artist) return null
      const appleMusicId = str(r.appleMusicId, 40)
      const isrc = str(r.isrc, 40)
      return { kind: "song", ...base, ...(title ? { title } : {}), ...(artist ? { artist } : {}), ...(appleMusicId ? { appleMusicId } : {}), ...(isrc ? { isrc } : {}) }
    }
    case "call":
      return { kind: "call", ...base, ...(typeof r.outgoing === "boolean" ? { outgoing: r.outgoing } : {}) }
    case "gap": {
      const why = str(r.why, 40)
      return { kind: "gap", ...base, ...(why ? { why } : {}) }
    }
    default:
      return null
  }
}

export function parseHeardRows(raw: unknown): HeardRow[] {
  if (!Array.isArray(raw)) return []
  const out: HeardRow[] = []
  for (const r of raw) {
    const row = parseHeardRow(r)
    if (row) out.push(row)
  }
  return out
}

export const rowEnd = (r: HeardRow): number => r.end ?? r.at
