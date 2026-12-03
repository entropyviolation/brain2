/**
 * lib/learn-bimby/lookup.ts — The Google key on a chat line, and the lookup it leaves armed
 *
 * The key opens a Google search for your exact words in the browser (the desktop shell hands any http link to the
 * system browser). It also arms a lookup: the next long line you send (a paste of what you learned, such as
 * Google's AI summary) is read by the Learn BIMBY (`run.ts`) instead of the usual lanes. A short line leaves the
 * lookup armed. ✕ on the well's tag, or six hours, disarms it.
 *
 * Only the query leaves the device, and only when you press the key. `\secret` spans are cut from it first.
 */
"use client"

import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"
import { stripSecretSpans } from "@/lib/secrets"

export interface Lookup {
  /** The words searched, as sent to Google. */
  query: string
  /** When the key was pressed, ms. */
  at: number
}

export const LOOKUP_TTL_MS = 6 * 60 * 60 * 1000

export const useLookup = create<{ target: Lookup | null; set: (target: Lookup | null) => void }>()(
  persist((set) => ({ target: null, set: (target) => set({ target }) }), {
    name: "bimchat-lookup",
    storage: createJSONStorage(() => localStorage),
  }),
)

/** The words of a line as a search: secrets cut, one line, at most 300 characters. */
export function lookupQuery(text: string): string {
  return stripSecretSpans(text).replace(/\s+/g, " ").trim().slice(0, 300)
}

export function googleUrl(query: string): string {
  return `https://www.google.com/search?q=${encodeURIComponent(query)}`
}

/** The armed lookup, or null when none is armed or it is older than `LOOKUP_TTL_MS`. */
export function liveLookup(target: Lookup | null, now = Date.now()): Lookup | null {
  return target && now - target.at < LOOKUP_TTL_MS ? target : null
}

/** A line long enough to be a paste of what you learned: 60 characters, or more than one line. */
export function isLearnPaste(text: string): boolean {
  const t = text.trim()
  return t.length >= 60 || (t.includes("\n") && t.length >= 20)
}

/** Open Google on these words and arm the lookup. Returns the query, or null when nothing was left to search. */
export function startLookup(text: string): string | null {
  const query = lookupQuery(text)
  if (!query) return null
  window.open(googleUrl(query), "_blank", "noopener,noreferrer")
  useLookup.getState().set({ query, at: Date.now() })
  return query
}
