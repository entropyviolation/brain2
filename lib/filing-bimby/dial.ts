/**
 * lib/filing-bimby/dial.ts — The log ↔ chat dial: how much BIM says back when it files a line
 *
 * The first of "BIM can add its own sliders and switches" (2026-12-04). Per device, kept in `localStorage`
 * `bim-talk-dial`. `balanced` is the default: file quietly, talk when you ask something or something is urgent.
 * - `log`: one line back (a question if there is one, else "Filed N").
 * - `balanced`: the short reply, then the card.
 * - `chat`: the same, and the reasons for each lane are said in the reply too.
 * Set it in the BIM console's side panel (TALK), or say "talk dial log" / "more chat" / "less chat".
 */
"use client"

import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"
import type { TalkDial } from "./reply"

export const TALK_DIALS: TalkDial[] = ["log", "balanced", "chat"]

type DialState = { dial: TalkDial; setDial: (dial: TalkDial) => void }

export const useBimTalkDial = create<DialState>()(
  persist((set) => ({ dial: "balanced", setDial: (dial) => set({ dial }) }), {
    name: "bim-talk-dial",
    storage: createJSONStorage(() => localStorage),
  }),
)

/** "talk dial log", "set the dial to chat", "more chat", "less chat", "just log it from now on". */
export function readDialAsk(text: string, now: TalkDial): TalkDial | null {
  const t = text.trim().toLowerCase()
  const named = /^(?:set\s+(?:the\s+)?)?(?:talk\s+)?dial\s*(?:to\s*)?:?\s*(log|balanced|chat)\b/.exec(t)
  if (named) return named[1] as TalkDial
  if (/^(?:more\s+chat|talk\s+more|be\s+chattier)\b/.test(t)) return now === "log" ? "balanced" : "chat"
  if (/^(?:less\s+chat|talk\s+less|(?:just\s+)?log\s+(?:it\s+)?(?:quietly\s+)?from\s+now\s+on)\b/.test(t)) return now === "chat" ? "balanced" : "log"
  return null
}
