/**
 * components/Settings/SteerPrefs.test.tsx — Stored switches, blunt off until turned on
 */
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it } from "vitest"
import { DEFAULT_STRATEGY_PREFS } from "@/lib/strategy-library/strategies"
import { useStrategyStore } from "@/lib/strategy-library/store"
import { SteerPrefs } from "./SteerPrefs"

function freshPrefs() {
  return {
    ...DEFAULT_STRATEGY_PREFS,
    kinds: { ...DEFAULT_STRATEGY_PREFS.kinds },
    tones: { ...DEFAULT_STRATEGY_PREFS.tones },
    arms: { ...DEFAULT_STRATEGY_PREFS.arms },
  }
}

describe("SteerPrefs", () => {
  beforeEach(() => {
    localStorage.clear()
    useStrategyStore.setState({ prefs: freshPrefs() })
  })

  it("shows blunt off, then stores it on without turning loss framing on", async () => {
    render(<SteerPrefs />)
    const blunt = screen.getByRole("switch", { name: "Blunt" })
    expect(blunt).toHaveAttribute("aria-checked", "false")
    expect(screen.getByRole("switch", { name: "Plain" })).toHaveAttribute("aria-checked", "true")
    expect(useStrategyStore.getState().prefs.arms["loss-framing"]).toBe(false)

    await userEvent.setup().click(blunt)

    const prefs = useStrategyStore.getState().prefs
    expect(prefs.tones.blunt).toBe(true)
    expect(prefs.arms["loss-framing"]).toBe(false)
    expect(prefs.selfCompassion).toBe(true)
    expect(screen.getByRole("switch", { name: "Blunt" })).toHaveAttribute("aria-checked", "true")
  })

  it("starts cost of waiting off, then stores that arm on", async () => {
    render(<SteerPrefs />)
    const cost = screen.getByRole("switch", { name: "Cost of waiting" })
    expect(cost).toHaveAttribute("aria-checked", "false")

    await userEvent.setup().click(cost)

    expect(useStrategyStore.getState().prefs.arms["loss-framing"]).toBe(true)
    expect(useStrategyStore.getState().prefs.tones.blunt).toBe(false)
    expect(screen.getByRole("switch", { name: "Cost of waiting" })).toHaveAttribute("aria-checked", "true")
  })
})
