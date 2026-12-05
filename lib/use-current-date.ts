/**
 * lib/use-current-date.ts — Shared Home day cursor with wall-clock catch-up
 *
 * Home overview tiles, Habits Day View, Hide Completed, Plan, the To Do day
 * lens, Time Grid, Activity Log, Day Log, and day notes share this cursor. The
 * date plate uses `useLiveToday` and does not follow it.
 *
 * Home snaps to today. Every launch and refresh opens on today, and coming
 * back after the app was hidden or unfocused for `HOME_SNAP_AWAY_MS` does too,
 * so a habit is not marked on a day left open from earlier. A day picked while
 * the app is in use stays until then. The one carry-over is a pin written in
 * the last `HOME_PIN_CARRY_MS` (Show in Time Grid pins a day, then Home mounts).
 * A cursor on today still catches up at midnight.
 *
 * A snap sends `HOME_SNAP_TODAY_EVENT`. Local lenses (Habits week / month /
 * season, the Habits phone day, To Do week / month / season / year) listen with
 * `useHomeSnapToToday` and drop back to following the shared day.
 *
 * Coarser period anchors (`weekAnchorFromDay`, `monthAnchorFromDay`,
 * `quarterAnchorFromDay`, `periodAnchorsFromDay`) are pure facts derived from
 * that day. Habits / To Do chrome may keep a local lens offset; they must not
 * invent a second shell day.
 */
"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { APP_NAV_KEYS, readStoredDate, writeStoredDate } from "@/lib/app-navigation"
import { formatLocalDateKey, getWeekStartDate } from "@/lib/date-utils"
import { quarterStartDate } from "@/lib/seasons"
import { readAliasedLocal, writeAliasedLocal } from "@/lib/storage-keys"

/** Monday that opens the week containing `day`. */
export function weekAnchorFromDay(day: Date): Date {
  return getWeekStartDate(day)
}

/** First-of-month for the month containing `day`. */
export function monthAnchorFromDay(day: Date): Date {
  return new Date(day.getFullYear(), day.getMonth(), 1)
}

/** Season (quarter) start for the quarter containing `day`. */
export function quarterAnchorFromDay(day: Date): Date {
  return quarterStartDate(day)
}

/** Week / month / season anchors derived from one Home day. */
export function periodAnchorsFromDay(day: Date): {
  day: Date
  weekStart: Date
  monthStart: Date
  quarterStart: Date
} {
  return {
    day,
    weekStart: weekAnchorFromDay(day),
    monthStart: monthAnchorFromDay(day),
    quarterStart: quarterAnchorFromDay(day),
  }
}

export function msUntilLocalMidnight(from = new Date()): number {
  const next = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1)
  return Math.max(0, next.getTime() - from.getTime())
}

/** Away at least this long (hidden or unfocused), Home snaps back to today. */
export const HOME_SNAP_AWAY_MS = 60_000

/** A pin this fresh survives a mount: a jump that pins a day, then opens Home. */
export const HOME_PIN_CARRY_MS = 15_000

/** Window event sent when Home snaps back to today. */
export const HOME_SNAP_TODAY_EVENT = "brain2:home-snap-today"

// The first cursor of a page load opens on today. A reader that mounts later
// (the log dialog) reads the day Home already holds.
let launchedThisPage = false

/** Tests only: act as a fresh page load. */
export function resetHomeLaunchForTests(): void {
  launchedThisPage = false
}

function announceSnapToToday(): void {
  if (typeof window === "undefined") return
  window.dispatchEvent(new CustomEvent(HOME_SNAP_TODAY_EVENT))
}

/** Run `onSnap` whenever Home snaps back to today. */
export function useHomeSnapToToday(onSnap: () => void): void {
  const ref = useRef(onSnap)
  ref.current = onSnap
  useEffect(() => {
    const handler = () => ref.current()
    window.addEventListener(HOME_SNAP_TODAY_EVENT, handler)
    return () => window.removeEventListener(HOME_SNAP_TODAY_EVENT, handler)
  }, [])
}

function readPinnedAt(): number | null {
  const raw = readAliasedLocal(APP_NAV_KEYS.homeDatePinnedAt)
  const n = raw == null ? NaN : Number(raw)
  return Number.isFinite(n) ? n : null
}

function readFollowsToday(): boolean | null {
  const raw = readAliasedLocal(APP_NAV_KEYS.homeDateFollowsToday)
  if (raw === "1") return true
  if (raw === "0") return false
  return null
}

function writeFollowsToday(follows: boolean): void {
  writeAliasedLocal(APP_NAV_KEYS.homeDateFollowsToday, follows ? "1" : "0")
}

/** Persist a Home day and whether it should keep following the wall clock. */
export function pinHomeCursor(date: Date, followsToday: boolean): void {
  writeStoredDate(APP_NAV_KEYS.homeDate, date)
  writeFollowsToday(followsToday)
  writeAliasedLocal(APP_NAV_KEYS.homeDatePinnedAt, String(Date.now()))
}

/**
 * The day Home opens on at `now`: today, unless a pin was written in the last
 * `HOME_PIN_CARRY_MS`. Writes today back so readers agree.
 */
export function launchHomeCursor(now = new Date()): Date {
  const stored = readStoredDate(APP_NAV_KEYS.homeDate)
  if (stored && formatLocalDateKey(stored) !== formatLocalDateKey(now)) {
    const pinnedAt = readPinnedAt()
    if (pinnedAt != null && now.getTime() - pinnedAt >= 0 && now.getTime() - pinnedAt < HOME_PIN_CARRY_MS) {
      return stored
    }
  }
  writeStoredDate(APP_NAV_KEYS.homeDate, now)
  writeFollowsToday(true)
  return now
}

/**
 * The saved cursor as it stands at `now`, for readers that mount after Home.
 * An explicit other day stays. A cursor that was still today — or a legacy
 * save with no flag — moves ahead by every missed day.
 */
export function resolveHomeCursor(now = new Date()): Date {
  return settleHomeCursor(readStoredDate(APP_NAV_KEYS.homeDate), now)
}

function settleHomeCursor(candidate: Date | null, now: Date): Date {
  if (!candidate) return now

  const storedKey = formatLocalDateKey(candidate)
  const todayKey = formatLocalDateKey(now)
  const follows = readFollowsToday()

  if (storedKey === todayKey) {
    if (follows !== true) writeFollowsToday(true)
    return candidate
  }

  if (storedKey > todayKey) {
    if (follows !== false) writeFollowsToday(false)
    return candidate
  }

  if (follows === false) return candidate

  writeStoredDate(APP_NAV_KEYS.homeDate, now)
  writeFollowsToday(true)
  return now
}

export function useCurrentDate() {
  const [currentDate, setCurrentDateState] = useState(() =>
    launchedThisPage ? resolveHomeCursor(new Date()) : new Date(),
  )

  const setCurrentDate = useCallback((date: Date) => {
    const now = new Date()
    setCurrentDateState(date)
    pinHomeCursor(date, formatLocalDateKey(date) === formatLocalDateKey(now))
  }, [])

  useEffect(() => {
    let timeoutId = 0
    let cancelled = false

    const catchUp = () => {
      if (cancelled) return
      const now = new Date()
      setCurrentDateState((prev) => {
        // A sibling hook can still be sitting on an older "today" after the
        // owner navigates. Only a cursor that is still following the clock
        // moves, and only forward.
        if (readFollowsToday() === false) return prev
        if (formatLocalDateKey(prev) >= formatLocalDateKey(now)) return prev
        writeStoredDate(APP_NAV_KEYS.homeDate, now)
        writeFollowsToday(true)
        return now
      })
    }

    const arm = () => {
      timeoutId = window.setTimeout(() => {
        catchUp()
        if (!cancelled) arm()
      }, Math.max(1000, msUntilLocalMidnight()))
    }

    // Hidden (phone in the background, window minimized) or unfocused
    // (another app in front). Coming back after HOME_SNAP_AWAY_MS snaps.
    let awaySince: number | null = null
    const leave = () => {
      if (awaySince == null) awaySince = Date.now()
    }
    const snapToToday = () => {
      const now = new Date()
      setCurrentDateState(now)
      writeStoredDate(APP_NAV_KEYS.homeDate, now)
      writeFollowsToday(true)
      announceSnapToToday()
    }
    const back = () => {
      const since = awaySince
      awaySince = null
      if (since != null && Date.now() - since >= HOME_SNAP_AWAY_MS) snapToToday()
      else catchUp()
      window.clearTimeout(timeoutId)
      arm()
    }
    const onVisibility = () => {
      if (document.visibilityState === "visible") back()
      else leave()
    }

    // The server has no localStorage, so the first paint is the wall clock.
    // Open on today unless a day was pinned a moment ago.
    const opened = launchedThisPage ? resolveHomeCursor(new Date()) : launchHomeCursor(new Date())
    launchedThisPage = true
    setCurrentDateState(opened)
    arm()
    document.addEventListener("visibilitychange", onVisibility)
    window.addEventListener("blur", leave)
    window.addEventListener("focus", back)
    return () => {
      cancelled = true
      window.clearTimeout(timeoutId)
      document.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("blur", leave)
      window.removeEventListener("focus", back)
    }
  }, [])

  const goToToday = useCallback(() => setCurrentDate(new Date()), [setCurrentDate])

  return { currentDate, setCurrentDate, goToToday }
}

/** The clock's calendar day. Does not follow the Home date cursor. */
export function useLiveToday(): Date {
  const [today, setToday] = useState(() => new Date())

  useEffect(() => {
    let timeoutId: ReturnType<typeof setTimeout>
    const arm = () => {
      const now = new Date()
      setToday(now)
      timeoutId = setTimeout(arm, Math.max(1000, msUntilLocalMidnight(now)))
    }
    timeoutId = setTimeout(arm, Math.max(1000, msUntilLocalMidnight()))
    return () => clearTimeout(timeoutId)
  }, [])

  return today
}
