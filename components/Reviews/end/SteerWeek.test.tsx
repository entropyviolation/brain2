/**
 * The week steer block: an empty scoreboard, then one seeded row, a small scorecard, and no map.
 */
import { act, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Prediction } from "@/lib/follow-through/predict"
import { usePredictStore } from "@/lib/follow-through/predict-store"
import { useStrategyStore } from "@/lib/strategy-library/store"
import { SteerWeek } from "./SteerWeek"

vi.mock("@/lib/thought-see/store", () => ({
  loadThoughtMeta: async () => null,
}))

function scored(id: string, outcome: 0 | 1): Prediction {
  return {
    stepId: id,
    intentionId: "i",
    at: "2026-12-10T15:00:00.000Z",
    day: "2026-12-10",
    model: "base-v1",
    pDone: 0.7,
    pBase: 0.5,
    hedge: "must",
    push: "unknown",
    n: 4,
    shown: false,
    outcome,
    scoredAt: "2026-12-10T20:00:00.000Z",
  }
}

describe("SteerWeek", () => {
  beforeEach(() => {
    useStrategyStore.setState({ arms: {} })
    usePredictStore.setState({ predictions: [] })
  })

  it("shows an empty scoreboard, then one seeded row and a small scorecard", async () => {
    render(<SteerWeek />)
    expect(screen.getByText("No strategy scores yet.")).toBeInTheDocument()

    act(() => {
      useStrategyStore.setState({
        arms: { morning: { "next-action": { a: 7, b: 3, mutes: 0, down: true } } },
      })
      usePredictStore.setState({
        predictions: [scored("a", 1), scored("b", 1), scored("c", 1), scored("d", 0)],
      })
    })

    expect(screen.getByText("next-action · morning · 70% · down")).toBeInTheDocument()
    expect(screen.queryByText("No strategy scores yet.")).toBeNull()
    expect(screen.getByText(/not enough yet/i)).toBeInTheDocument()
    expect(screen.getByText("said 70%, happened 75% (4)")).toBeInTheDocument()
    expect(screen.getAllByText(/^said /)).toHaveLength(1)
    expect(await screen.findByText("No thought map yet.")).toBeInTheDocument()
  })
})
