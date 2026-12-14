/**
 * lib/modas/self-image/told-run.ts — Run the Told reader on BIM chat lines and place what it finds
 *
 * Called by `useBimChatStore.send` for each line you send, and by the Self-image view for every chat line on the
 * device. Placing is idempotent: a sentence already held is fed (new reason, wider seen span), a rejected one stays
 * a tombstone. Off in `useSelfImageReadersStore` writes nothing.
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { stripSecretsDeep } from "@/lib/secrets"
import { placeClaim } from "@/lib/modas/self-image/place"
import { toldProposals, type ToldChatLine } from "@/lib/modas/self-image/told"
import { activateLiveRow, chatLineRow } from "@/lib/modas/activation/live"

interface ReadersState {
  /** The Told reader: lines you say about yourself in BIM chat become told claims. */
  told: boolean
  setTold: (on: boolean) => void
}

export const useSelfImageReadersStore = create<ReadersState>()(
  persist(
    (set) => ({
      told: true,
      setTold: (on) => set({ told: on }),
    }),
    { name: persistKey("self-image-readers"), storage: createCogsJSONStorage(), version: 1 },
  ),
)

export interface ToldRunCount {
  read: number
  placed: number
  fed: number
  same: number
  refused: number
  tombstone: number
}

/** Place every told claim in these lines. Secrets are stripped first. */
export function placeToldFromLines(lines: readonly ToldChatLine[], now = new Date()): ToldRunCount {
  const count: ToldRunCount = { read: 0, placed: 0, fed: 0, same: 0, refused: 0, tombstone: 0 }
  for (const proposal of toldProposals(stripSecretsDeep([...lines]))) {
    count.read += 1
    const done = placeClaim(proposal, now)
    if (done.kind === "new") count.placed += 1
    else if (done.kind === "feed") count.fed += 1
    else if (done.kind === "same") count.same += 1
    else if (done.kind === "tombstone") count.tombstone += 1
    else count.refused += 1
  }
  return count
}

/** One line just sent. Never throws into the chat turn. */
export function readToldOnSend(line: ToldChatLine): void {
  // M5 shadow: activation sees the line and writes only its trace. Off by default; never changes what Told places.
  const row = chatLineRow(stripSecretsDeep(line))
  if (row) activateLiveRow(row)
  try {
    if (!useSelfImageReadersStore.getState().told) return
    placeToldFromLines([line])
  } catch (e) {
    console.warn("[self-image] told reader", e)
  }
}
