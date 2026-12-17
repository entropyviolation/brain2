/**
 * lib/hunches/run.ts — Keep tonight's hunches as weak claims, and read the shelf (G9)
 *
 * `placeHunches` runs in Sleep's `clean` stage. Each hunch seen `minCount` times or more is placed as a proposed,
 * counted claim by the Hunches BIMBY (`placeClaim`): a new one is written, a repeat feeds the claim already there,
 * one you rejected stays a tombstone. It never writes a link, a list or a type; the Gardener's card offers those.
 */
"use client"

import { useGardenerStore } from "@/lib/gardener/store"
import type { ItemWriteAttribution } from "@/lib/item-write-source"
import { placeClaim } from "@/lib/modas/self-image/place"
import { useTaskStore } from "@/lib/task-store"
import { hunchOptionsNow } from "@/lib/graph-integrity/settings"
import { findHunches, hunchProposal, hunchStanding, type Hunch, type HunchStanding } from "./find"

export const HUNCHES_WRITER: ItemWriteAttribution = { surface: "agent", name: "Hunches BIMBY" }

export interface HunchRunCount {
  seen: number
  placed: number
  fed: number
  same: number
  refused: number
}

export function placeHunches(now = new Date()): HunchRunCount {
  const opts = hunchOptionsNow()
  const count: HunchRunCount = { seen: 0, placed: 0, fed: 0, same: 0, refused: 0 }
  for (const h of findHunches(useTaskStore.getState().tasks, now, opts)) {
    if (h.count < opts.minCount) continue
    count.seen += 1
    const done = placeClaim(hunchProposal(h, opts), now, HUNCHES_WRITER)
    if (done.kind === "new") count.placed += 1
    else if (done.kind === "feed") count.fed += 1
    else if (done.kind === "same") count.same += 1
    else count.refused += 1
  }
  return count
}

/** The shelf: every hunch seen at least once, strongest first, with where it stands. */
export function hunchShelf(now = new Date()): (Hunch & { standing: HunchStanding })[] {
  const opts = hunchOptionsNow()
  const dismissed = new Set(useGardenerStore.getState().dismissed)
  return findHunches(useTaskStore.getState().tasks, now, opts).map((h) => ({ ...h, standing: hunchStanding(h, now, dismissed, opts) }))
}
