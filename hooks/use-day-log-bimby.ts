/**
 * hooks/use-day-log-bimby.ts — Start the Day Log BIMBY's automatic pipeline
 *
 * Mounted once from `app/page.tsx`. Desktop only (`startDayLogBimby` does
 * nothing on the phone). See `lib/day-log-bimby/README.md`.
 */
"use client"

import { useEffect } from "react"
import { startDayLogBimby } from "@/lib/day-log-bimby/run"
import { startWeekLogBimby } from "@/lib/week-log-bimby/run"
import { startReviewerBimby } from "@/lib/reviewer-bimby/run"

export function useDayLogBimby(): void {
  useEffect(() => startDayLogBimby(), [])
  // The Week Log BIMBY reads the Day Logs, so it starts two minutes after them (`lib/week-log-bimby/`).
  useEffect(() => startWeekLogBimby(), [])
  // The Reviewer BIMBY (`lib/reviewer-bimby/`): nightly day and week reviews on the Claude API, off until turned on.
  useEffect(() => startReviewerBimby(), [])
}
