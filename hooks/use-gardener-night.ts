/**
 * hooks/use-gardener-night.ts — Run the Gardener's nightly pass when it is due
 *
 * Mounted once from `app/page.tsx`. Does nothing while the Gardener is off. When on, a submitted Night ritual runs
 * the pass (`watchNightRitual`); otherwise the nightly loop tries on open, every half hour, and when the window
 * comes back, and runs last night's pass once after `NIGHT_HOUR`. While sleep is on (`lib/sleep/`) both stand
 * down: the Clean stage runs the pass. See `lib/gardener/README.md`.
 */
"use client"

import { useEffect } from "react"
import { runGardenerNight, watchNightRitual } from "@/lib/gardener/ritual"
import { sleepOwnsTheNight } from "@/lib/sleep/store"

const EVERY_MS = 30 * 60_000

export function useGardenerNight(): void {
  useEffect(() => watchNightRitual(), [])
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== "hidden" && !sleepOwnsTheNight()) runGardenerNight()
    }
    const first = window.setTimeout(tick, 90_000)
    const every = window.setInterval(tick, EVERY_MS)
    document.addEventListener("visibilitychange", tick)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(every)
      document.removeEventListener("visibilitychange", tick)
    }
  }, [])
}
