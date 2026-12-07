import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import type { HeardRow } from "@/lib/ambient/types"

const now = Date.now()
const rows: HeardRow[] = [
  { kind: "speech", id: "a", at: now - 3_600_000, end: now - 3_590_000, text: "Did you finish the analytical engine notes?", voice: "other" },
  { kind: "speech", id: "b", at: now - 3_580_000, end: now - 3_570_000, text: "Almost, the Bernoulli part is left", voice: "me" },
  { kind: "speech", id: "c", at: now - 7_200_000, end: now - 7_190_000, text: "where are my keys", voice: "me" },
  { kind: "call", id: "k", at: now - 10_000_000, end: now - 9_400_000, outgoing: false },
]
vi.mock("@/lib/ambient/client", () => ({ loadHeardSpan: vi.fn(async () => rows) }))

import { AmbientTranscriptsView, CallTranscriptsView } from "./TranscriptsView"

describe("Data → Transcripts", () => {
  it("lists talks and narrows them by a search", async () => {
    render(<AmbientTranscriptsView />)
    expect(await screen.findByText(/where are my keys/)).toBeTruthy()
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "bernoulli" } })
    expect(screen.queryByText(/where are my keys/)).toBeNull()
    expect(screen.getByText("Bernoulli").tagName).toBe("MARK")
  })

  it("lists a call with no words and says why", async () => {
    render(<CallTranscriptsView />)
    expect(await screen.findByText("Incoming call")).toBeTruthy()
    expect(screen.getByText(/iOS keeps the microphone/)).toBeTruthy()
  })
})
