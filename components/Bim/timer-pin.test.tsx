/** A running timer is pinned to the top of the log once its card scrolls away, until it is stopped (2026-12-06). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, render, screen } from "@testing-library/react"
import { useTimerStore } from "@/lib/timer-bimby/store"
import { TimerCard } from "./timer-card"
import { TimerPins, resetTimerPins } from "./timer-pin"

let fire: ((visible: boolean) => void) | null = null

beforeEach(() => {
  resetTimerPins()
  class IO {
    constructor(private cb: IntersectionObserverCallback) {
      fire = (visible) => this.cb([{ isIntersecting: visible, intersectionRatio: visible ? 1 : 0 } as IntersectionObserverEntry], this as never)
    }
    observe() {}
    disconnect() {}
  }
  vi.stubGlobal("IntersectionObserver", IO)
  useTimerStore.setState({ timers: [{ id: "t1", label: "laundry", startedAt: new Date(Date.now() - 65_000).toISOString() }] } as never)
})
afterEach(() => vi.unstubAllGlobals())

describe("TimerPins", () => {
  it("draws nothing while the card is in view, pins the timer when it scrolls away, and lets go when stopped", () => {
    const send = vi.fn()
    render(
      <div>
        <TimerPins onSend={send} />
        <TimerCard timerId="t1" onSend={send} />
      </div>,
    )
    expect(screen.queryByLabelText("Running timers")).toBeNull()
    act(() => fire!(false))
    expect(screen.getByLabelText("Running timers")).toBeTruthy()
    act(() => screen.getAllByLabelText("Stop the timer and log it")[0]!.click())
    expect(send).toHaveBeenCalledWith("stop the timer")
    act(() => fire!(true))
    expect(screen.queryByLabelText("Running timers")).toBeNull()
    act(() => fire!(false))
    act(() => useTimerStore.setState({ timers: [{ ...useTimerStore.getState().timers[0]!, stoppedAt: new Date().toISOString() }] }))
    expect(screen.queryByLabelText("Running timers")).toBeNull()
  })
})
