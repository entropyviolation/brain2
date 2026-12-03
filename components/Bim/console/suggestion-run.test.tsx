import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { Suggestion } from "@/lib/bim-flow/suggestions"
import { resetAllStores } from "@/tests/test-utils"
import { LlmSuggestions } from "./llm-suggestions"
import { getSuggestionRun, resetSuggestionRun, stopSuggestionRun } from "./suggestion-run"

vi.mock("@/lib/bim-flow/ollama", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/bim-flow/ollama")>()
  return { ...actual, listOllamaModels: vi.fn(async () => ["test-model"]) }
})

const suggestWeek = vi.hoisted(() => vi.fn())

vi.mock("@/lib/bim-flow/suggestions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/bim-flow/suggestions")>()
  return { ...actual, suggestWeek: (...args: unknown[]) => suggestWeek(...args) }
})

const block: Suggestion = {
  id: "keep",
  kind: "timeblock",
  title: "Laundry",
  detail: "",
  at: new Date(2026, 9, 29, 9).toISOString(),
  end: new Date(2026, 9, 29, 10).toISOString(),
  source: "bim",
  why: "said so",
  evidence: [],
}

describe("suggestion pass", () => {
  beforeEach(() => {
    resetAllStores()
    resetSuggestionRun()
    suggestWeek.mockReset()
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline") }))
  })

  it("keeps finding suggestions after the view unmounts, and Stop is what ends it", async () => {
    let signal: AbortSignal | undefined
    suggestWeek.mockImplementation((input: { signal?: AbortSignal; onSuggestions?: (all: Suggestion[]) => void }) => {
      signal = input.signal
      input.onSuggestions?.([block])
      return new Promise((resolve) => {
        input.signal?.addEventListener("abort", () => resolve([]))
      })
    })

    const view = render(<LlmSuggestions />)
    fireEvent.click(screen.getByRole("button", { name: /suggest from the last week/i }))
    await waitFor(() => expect(screen.getByText("Laundry")).toBeTruthy())
    view.unmount()

    expect(signal?.aborted).toBe(false)
    expect(getSuggestionRun().phase).toBe("running")
    expect(getSuggestionRun().suggestions.map((s) => s.title)).toEqual(["Laundry"])

    render(<LlmSuggestions />)
    expect(screen.getByText("Laundry")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy()

    stopSuggestionRun()
    await waitFor(() => expect(signal?.aborted).toBe(true))
    expect(getSuggestionRun().progress).toBe("Stopped")
  })
})
