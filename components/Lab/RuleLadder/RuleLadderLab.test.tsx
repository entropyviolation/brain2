import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))

import { RuleLadderLab } from "./RuleLadderLab"

const view = {
  at: "2026-12-16T22:00:00.000Z",
  note: "The rung on a card is its room's.",
  earned: "2 of 4 Trusted and Code cards have a replay case behind them.",
  waiting: [{ id: "lane:notes-ask", name: "notes-ask", storeRung: 2, canJudge: true }],
  unproven: [{ id: "lane:song", name: "song", rung: 3 }],
  contradicted: [{ id: "lane:before", name: "before", rung: 3, evidence: 4, against: 3, note: "never takes its own line" }],
  moves: [{ id: "lane:notes-ask", name: "notes-ask", kind: "drop", from: 1, to: 0, why: "1 new counterexample." }],
}

describe("RuleLadderLab", () => {
  it("shows the door's moves, an unproven card, and accepts a waiting one", async () => {
    const calls: { url: string; method?: string; body?: string }[] = []
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method, body: init?.body as string })
      const body = init?.method === "POST" ? { ...view, waiting: [], moves: [{ id: "lane:notes-ask", name: "notes-ask", kind: "judged", from: 1, to: 2, why: "A person accepted it, seeing its evidence.", by: "person" }] } : view
      return new Response(JSON.stringify(body), { status: 200 })
    })
    render(<RuleLadderLab />)
    await waitFor(() => expect(screen.getByText(/never takes its own line/)).toBeTruthy())
    expect(screen.getByText("lane:song")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Accept" }))
    await waitFor(() => expect(screen.getByText("Nothing is waiting.")).toBeTruthy())
    expect(calls[1]).toMatchObject({ url: "/api/rule-ladder", method: "POST", body: JSON.stringify({ id: "lane:notes-ask" }) })
  })
})
