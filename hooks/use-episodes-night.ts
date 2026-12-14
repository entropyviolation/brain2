/**
 * hooks/use-episodes-night.ts — Run the Episodes pass once a night, when it is on
 *
 * Mounted once from `app/page.tsx`. Does nothing while Episodes are off. When on, tries on open, every half hour,
 * and when the window comes back; the pass runs once per day after `NIGHT_HOUR`. While sleep is on
 * (`lib/sleep/`) this stands down: the Consolidate stage runs it. See `lib/episodes/README.md`.
 */
"use client"

import { useEffect } from "react"
import { runEpisodesIfDue } from "@/lib/episodes/store"
import { sleepOwnsTheNight } from "@/lib/sleep/store"

const EVERY_MS = 30 * 60_000

export function useEpisodesNight(): void {
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== "hidden" && !sleepOwnsTheNight()) runEpisodesIfDue()
    }
    const first = window.setTimeout(tick, 120_000)
    const every = window.setInterval(tick, EVERY_MS)
    document.addEventListener("visibilitychange", tick)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(every)
      document.removeEventListener("visibilitychange", tick)
    }
  }, [])
}
