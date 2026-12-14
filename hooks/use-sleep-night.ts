/**
 * hooks/use-sleep-night.ts — Sleep: run the night's stages when due
 *
 * Mounted once from `app/page.tsx`. Does nothing while sleep is off, and the old night hooks then run as before.
 * While on, a submitted Night ritual runs the stages (`watchSleepRitual`); otherwise the nightly loop tries on open,
 * every half hour, and when the window comes back, and sleeps last night once after 3. See `lib/sleep/README.md`.
 */
"use client"

import { useEffect } from "react"
import { runSleepNight, watchSleepRitual } from "@/lib/sleep/run"

const EVERY_MS = 30 * 60_000

export function useSleepNight(): void {
  useEffect(() => watchSleepRitual(), [])
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== "hidden") void runSleepNight()
    }
    const first = window.setTimeout(tick, 150_000)
    const every = window.setInterval(tick, EVERY_MS)
    document.addEventListener("visibilitychange", tick)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(every)
      document.removeEventListener("visibilitychange", tick)
    }
  }, [])
}
