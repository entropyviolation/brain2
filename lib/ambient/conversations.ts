/**
 * lib/ambient/conversations.ts — Speech rows into conversations, and how each one happened
 *
 * Speech rows less than `GAP_MIN` minutes apart are one conversation. How it happened:
 *  - `phone`: it overlaps a call the phone marked, or a call in iPhone Calls.
 *  - `in person`: someone else's voice is in it (a row scored "other" by the owner's voice print), or a Company
 *    block was painted over it.
 *  - `you only`: every voice heard was the owner's (talking to someone quiet, to a pet, or to yourself).
 *  - `unclear`: no voice print yet, or every row was in between.
 * Pure.
 */
import { rowEnd, type HeardRow, type SongRow, type SoundRow, type SpeechRow } from "./types"

export const GAP_MIN = 5

export type ConversationMode = "phone" | "in person" | "you only" | "unclear"

/** A stretch of time someone was with you or on the line, from Tracking. */
export interface PersonSpan {
  kind: "call" | "company"
  /** The person's name as the pen shows it. */
  name: string
  from: number
  to: number
}

export interface Conversation {
  from: number
  to: number
  lines: SpeechRow[]
  mine: number
  others: number
  mode: ConversationMode
  /** People the time matches: on a call or in a Company block. */
  with: string[]
  songs: SongRow[]
  sounds: SoundRow[]
}

const overlaps = (aFrom: number, aTo: number, bFrom: number, bTo: number, slackMs = 0) => aFrom <= bTo + slackMs && bFrom <= aTo + slackMs

export function groupConversations(rows: readonly HeardRow[], spans: readonly PersonSpan[] = [], gapMin = GAP_MIN): Conversation[] {
  const speech = rows.filter((r): r is SpeechRow => r.kind === "speech").sort((a, b) => a.at - b.at)
  const groups: SpeechRow[][] = []
  for (const r of speech) {
    const last = groups.at(-1)
    if (last && r.at - rowEnd(last.at(-1)!) <= gapMin * 60_000) last.push(r)
    else groups.push([r])
  }
  const calls = rows.filter((r) => r.kind === "call")
  return groups.map((lines) => {
    const from = lines[0]!.at
    const to = Math.max(...lines.map(rowEnd))
    const mine = lines.filter((l) => l.voice === "me").length
    const others = lines.filter((l) => l.voice === "other").length
    const near = spans.filter((s) => overlaps(from, to, s.from, s.to, 60_000))
    const onCall = lines.some((l) => l.onCall) || calls.some((c) => overlaps(from, to, c.at, rowEnd(c))) || near.some((s) => s.kind === "call")
    const company = near.some((s) => s.kind === "company")
    const mode: ConversationMode = onCall ? "phone" : others > 0 || company ? "in person" : mine > 0 ? "you only" : "unclear"
    return {
      from,
      to,
      lines,
      mine,
      others,
      mode,
      with: [...new Set(near.map((s) => s.name))],
      songs: rows.filter((r): r is SongRow => r.kind === "song" && overlaps(from, to, r.at, rowEnd(r))),
      sounds: rows.filter((r): r is SoundRow => r.kind === "sound" && overlaps(from, to, r.at, rowEnd(r))),
    }
  })
}

/** "you", "someone", "?" for a speech row, for evidence lines and the model. */
export const voiceWord = (r: SpeechRow): string => (r.voice === "me" ? "you" : r.voice === "other" ? "someone" : "?")
