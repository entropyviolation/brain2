import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { resetLocalStorage } from "@/tests/test-utils"
import { formatLocalDateKey } from "@/lib/date-utils"
import { APP_NAV_KEYS, readStoredDate } from "@/lib/app-navigation"
import {
  HOME_SNAP_AWAY_MS,
  HOME_SNAP_TODAY_EVENT,
  msUntilLocalMidnight,
  pinHomeCursor,
  resetHomeLaunchForTests,
} from "./use-current-date"

describe("msUntilLocalMidnight", () => {
  it("returns ms until next local midnight", () => {
    const from = new Date("2026-06-20T14:30:00")
    expect(msUntilLocalMidnight(from)).toBe(9.5 * 60 * 60 * 1000)
  })

  it("returns a full day until the next local midnight when called at local midnight", () => {
    const from = new Date(2026, 5, 21, 0, 0, 0, 0)
    expect(msUntilLocalMidnight(from)).toBe(24 * 60 * 60 * 1000)
  })
})

describe("useCurrentDate", () => {
  beforeEach(() => {
    resetLocalStorage()
    resetHomeLaunchForTests()
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-06-20T23:59:00"))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("rolls over at local midnight", async () => {
    const { renderHook, act } = await import("@testing-library/react")
    const { useCurrentDate } = await import("./use-current-date")

    const { result } = renderHook(() => useCurrentDate())
    expect(result.current.currentDate.getDate()).toBe(20)

    await act(async () => {
      vi.advanceTimersByTime(msUntilLocalMidnight(new Date("2026-06-20T23:59:00")) + 1)
    })

    expect(result.current.currentDate.getDate()).toBe(21)
  })

  it("keeps a chosen earlier day through local midnight", async () => {
    const { renderHook, act } = await import("@testing-library/react")
    pinHomeCursor(new Date(2026, 5, 10), false)
    const { useCurrentDate } = await import("./use-current-date")

    const { result } = renderHook(() => useCurrentDate())
    expect(result.current.currentDate.getDate()).toBe(10)

    await act(async () => {
      vi.advanceTimersByTime(msUntilLocalMidnight(new Date("2026-06-20T23:59:00")) + 1)
    })

    expect(result.current.currentDate.getDate()).toBe(10)
  })

  it("opens on today when the saved cursor is a previous today", async () => {
    vi.setSystemTime(new Date("2026-09-26T09:11:00"))
    const { writeStoredDate } = await import("./app-navigation")
    writeStoredDate(APP_NAV_KEYS.homeDate, new Date(2026, 8, 24))
    const { renderHook } = await import("@testing-library/react")
    const { useCurrentDate } = await import("./use-current-date")

    const { result } = renderHook(() => useCurrentDate())

    expect(formatLocalDateKey(result.current.currentDate)).toBe("2026-09-26")
    expect(formatLocalDateKey(readStoredDate(APP_NAV_KEYS.homeDate)!)).toBe("2026-09-26")
  })

  it("keeps a day pinned a moment before Home mounts", async () => {
    vi.setSystemTime(new Date("2026-09-26T09:11:00"))
    pinHomeCursor(new Date(2026, 8, 24), false)
    const { renderHook } = await import("@testing-library/react")
    const { useCurrentDate } = await import("./use-current-date")

    const { result } = renderHook(() => useCurrentDate())

    expect(formatLocalDateKey(result.current.currentDate)).toBe("2026-09-24")
  })

  it("opens on today after a relaunch, even when another day was picked", async () => {
    vi.setSystemTime(new Date("2026-09-26T09:11:00"))
    pinHomeCursor(new Date(2026, 8, 24), false)
    vi.setSystemTime(new Date("2026-09-26T09:12:00"))
    const { renderHook } = await import("@testing-library/react")
    const { useCurrentDate } = await import("./use-current-date")

    const { result } = renderHook(() => useCurrentDate())

    expect(formatLocalDateKey(result.current.currentDate)).toBe("2026-09-26")
    expect(formatLocalDateKey(readStoredDate(APP_NAV_KEYS.homeDate)!)).toBe("2026-09-26")
  })

  it("a reader that mounts after Home reads Home's picked day", async () => {
    vi.setSystemTime(new Date("2026-09-26T09:11:00"))
    const { renderHook, act } = await import("@testing-library/react")
    const { useCurrentDate } = await import("./use-current-date")
    const home = renderHook(() => useCurrentDate())
    await act(async () => {
      home.result.current.setCurrentDate(new Date(2026, 8, 20))
    })
    vi.setSystemTime(new Date("2026-09-26T09:30:00"))

    const reader = renderHook(() => useCurrentDate())

    expect(formatLocalDateKey(reader.result.current.currentDate)).toBe("2026-09-20")
    expect(formatLocalDateKey(home.result.current.currentDate)).toBe("2026-09-20")
  })

  it("snaps a picked day back to today after the app was away a while", async () => {
    vi.setSystemTime(new Date("2026-09-26T09:11:00"))
    const { renderHook, act } = await import("@testing-library/react")
    const { useCurrentDate } = await import("./use-current-date")
    const { result } = renderHook(() => useCurrentDate())
    await act(async () => {
      result.current.setCurrentDate(new Date(2026, 8, 20))
    })
    const snaps = vi.fn()
    window.addEventListener(HOME_SNAP_TODAY_EVENT, snaps)

    await act(async () => {
      window.dispatchEvent(new Event("blur"))
      vi.setSystemTime(new Date(Date.now() + HOME_SNAP_AWAY_MS))
      window.dispatchEvent(new Event("focus"))
    })

    window.removeEventListener(HOME_SNAP_TODAY_EVENT, snaps)
    expect(formatLocalDateKey(result.current.currentDate)).toBe("2026-09-26")
    expect(snaps).toHaveBeenCalled()
  })

  it("keeps a picked day through a brief switch away", async () => {
    vi.setSystemTime(new Date("2026-09-26T09:11:00"))
    const { renderHook, act } = await import("@testing-library/react")
    const { useCurrentDate } = await import("./use-current-date")
    const { result } = renderHook(() => useCurrentDate())
    await act(async () => {
      result.current.setCurrentDate(new Date(2026, 8, 20))
    })

    await act(async () => {
      window.dispatchEvent(new Event("blur"))
      vi.setSystemTime(new Date(Date.now() + 10_000))
      window.dispatchEvent(new Event("focus"))
    })

    expect(formatLocalDateKey(result.current.currentDate)).toBe("2026-09-20")
  })

  it("follows today across a relaunch days later", async () => {
    vi.setSystemTime(new Date("2026-09-24T18:00:00"))
    const { renderHook, act } = await import("@testing-library/react")
    const { useCurrentDate } = await import("./use-current-date")
    const first = renderHook(() => useCurrentDate())
    await act(async () => {
      first.result.current.setCurrentDate(new Date(2026, 8, 24, 18))
    })
    first.unmount()

    vi.setSystemTime(new Date("2026-09-26T09:11:00"))
    const second = renderHook(() => useCurrentDate())
    expect(formatLocalDateKey(second.result.current.currentDate)).toBe("2026-09-26")
  })

  it("catches up when the window becomes visible after missed days", async () => {
    vi.setSystemTime(new Date("2026-09-24T18:00:00"))
    const { renderHook, act } = await import("@testing-library/react")
    const { useCurrentDate } = await import("./use-current-date")
    const { result } = renderHook(() => useCurrentDate())
    expect(formatLocalDateKey(result.current.currentDate)).toBe("2026-09-24")

    vi.setSystemTime(new Date("2026-09-26T09:11:00"))
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"))
    })

    expect(formatLocalDateKey(result.current.currentDate)).toBe("2026-09-26")
  })

  it("does not move a picked day on a visibility event with no time away", async () => {
    vi.setSystemTime(new Date("2026-09-26T09:11:00"))
    pinHomeCursor(new Date(2026, 8, 24), false)
    const { renderHook, act } = await import("@testing-library/react")
    const { useCurrentDate } = await import("./use-current-date")
    const { result } = renderHook(() => useCurrentDate())

    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"))
    })

    expect(formatLocalDateKey(result.current.currentDate)).toBe("2026-09-24")
  })
})
