/**
 * The week-review card: pick two, then the stored fortnight and the quiet result.
 */
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it } from "vitest"
import { ThinkingTrialCard } from "./ThinkingTrialCard"
import { useThinkingTrialStore } from "@/lib/thinking-trial/store"

describe("ThinkingTrialCard", () => {
  beforeEach(() => {
    useThinkingTrialStore.setState({ trial: null })
  })

  it("starts a fortnight and shows the two names without a winner", async () => {
    const user = userEvent.setup()
    render(<ThinkingTrialCard />)
    await user.click(screen.getByRole("button", { name: "Worry postponement" }))
    await user.click(screen.getByRole("button", { name: "Write the next action" }))
    await user.click(screen.getByRole("button", { name: "Start" }))
    expect(screen.getByText(/Worry postponement and Write the next action/)).toBeInTheDocument()
    expect(screen.getByText(/1 of 14 days/)).toBeInTheDocument()
    expect(screen.getByText(/not enough yet/i)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Start" })).toBeNull()
    const day = useThinkingTrialStore.getState().trial!.days[0]!
    const arm = useThinkingTrialStore.getState().trial!.assignment[day]
    render(<ThinkingTrialCard />)
    expect(useThinkingTrialStore.getState().trial!.assignment[day]).toBe(arm)
  })
})
