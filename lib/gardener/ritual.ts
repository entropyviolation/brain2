/**
 * lib/gardener/ritual.ts — The Gardener tied to the Night and Morning rituals
 *
 * Night: the pass runs when the day's Night ritual is submitted (`endCompleted` turns true on the `day` review,
 * from the desktop form or BIM `gn`), or by the nightly loop after `NIGHT_HOUR` when Night was skipped. Each pass
 * is recorded on that night's `PeriodReview.gardener`. Morning: the live card is one skippable step of the next
 * Morning ritual, the Tidy-ups step of the desktop Morning Review and of BIM `gm`. All of it sits behind the
 * Gardener switch, and an empty pass shows no step: rules suggest, never block.
 */
"use client"

import { useReviewsStore } from "@/lib/reviews-store"
import { sleepOwnsTheNight } from "@/lib/sleep/store"
import type { PeriodReview } from "@/lib/types"
import { dayKey } from "./shared"
import { acceptTidyUps, dayBefore, dismissTidyUps, morningTidyCard, nightDue, runGardenerNow, useGardenerStore } from "./store"
import type { GardenerCard } from "./types"

export type NightPassBy = NonNullable<PeriodReview["gardener"]>["by"]

/** Write what a night's pass proposed onto that night's day review. A skipped Night stays not done. */
export function recordPassOnReview(night: string, card: GardenerCard, by: NightPassBy): void {
  const reviews = useReviewsStore.getState()
  const existing = reviews.getReview("day", night)
  reviews.upsertReview("day", night, {
    ...(existing ? {} : { endCompleted: false }),
    gardener: { at: card.at, by, headline: card.headline, counts: { ...card.counts }, tidyUpIds: card.tidyUps.map((t) => t.id) },
  })
}

/** Run the pass for one night and record it. Null while the Gardener is off. Never throws. */
export function runGardenerForNight(night: string, by: NightPassBy, now = new Date()): GardenerCard | null {
  try {
    if (!useGardenerStore.getState().enabled) return null
    const card = runGardenerNow(now, night)
    recordPassOnReview(night, card, by)
    return card
  } catch (e) {
    console.warn("[gardener] night pass", night, e)
    return null
  }
}

/** The nightly loop: last night's pass, when Night was skipped and nothing covered it yet. */
export function runGardenerNight(now = new Date()): GardenerCard | null {
  const g = useGardenerStore.getState()
  if (!g.enabled || !nightDue(g.lastRunDay, now)) return null
  return runGardenerForNight(dayBefore(dayKey(now)), "nightly-loop", now)
}

/** Night keys whose day review turned `endCompleted` true between two review lists. */
export function nightsSubmitted(before: readonly PeriodReview[], after: readonly PeriodReview[]): string[] {
  const was = new Set(before.filter((r) => r.period === "day" && r.endCompleted === true).map((r) => r.periodKey))
  return after.filter((r) => r.period === "day" && r.endCompleted === true && !was.has(r.periodKey)).map((r) => r.periodKey)
}

/**
 * Watch the reviews store and run the pass each time a Night is submitted. The pass runs after the save settles
 * (a timeout), never inside it. Returns the unsubscribe.
 */
export function watchNightRitual(): () => void {
  return useReviewsStore.subscribe((state, prev) => {
    if (state.reviews === prev.reviews) return
    for (const night of nightsSubmitted(prev.reviews, state.reviews)) {
      // While sleep is on, its Clean stage runs the pass (`lib/sleep/`).
      setTimeout(() => {
        if (!sleepOwnsTheNight()) runGardenerForNight(night, "night-ritual")
      }, 0)
    }
  })
}

// --- Morning: BIM `gm` ---------------------------------------------------------------------------------------

/** The Tidy-ups question for `gm`, or null when there is no step today. */
export function tidyPrompt(card = morningTidyCard()): string | null {
  if (!card) return null
  return [
    `${card.headline}. The Gardener found these last night:`,
    ...card.tidyUps.map((t, i) => `${i + 1}. ${t.line} (${t.reason})`),
    "",
    "Reply all to accept every one, numbers to accept some (1 3), no and numbers to never ask again (no 2), or skip to leave them on the card.",
  ].join("\n")
}

/** Apply a `gm` reply to the card. Accepts are one Undo step. Returns a line for the next prompt, or "". */
export function applyTidyReply(text: string, now = new Date()): string {
  const card = morningTidyCard()
  if (!card) return ""
  const t = text.trim().toLowerCase()
  if (/^(all|yes|y|accept all|accept)$/.test(t)) {
    const done = acceptTidyUps(card.tidyUps.map((x) => x.id), now)
    return `Tidy-ups: ${done.applied.length} applied.`
  }
  const accept: number[] = []
  const reject: number[] = []
  let no = false
  for (const tok of t.split(/[\s,]+/).filter(Boolean)) {
    if (tok === "no" || tok === "n") no = true
    else if (/^\d+$/.test(tok)) (no ? reject : accept).push(Number(tok))
  }
  const ids = (nums: number[]) => [...new Set(nums)].map((n) => card.tidyUps[n - 1]?.id).filter((x): x is string => !!x)
  const parts: string[] = []
  if (accept.length) parts.push(`${acceptTidyUps(ids(accept), now).applied.length} applied`)
  if (reject.length) {
    dismissTidyUps(ids(reject), now)
    parts.push(`${ids(reject).length} put away for good`)
  }
  return parts.length ? `Tidy-ups: ${parts.join(", ")}.` : ""
}
