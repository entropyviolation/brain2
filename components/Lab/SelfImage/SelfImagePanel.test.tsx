/**
 * Self-image panel — claims land in their Me row and face chips filter them; the Stream shows the day's rows; the blind map shows coverage.
 */
import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { resetLocalStorage } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import { formatLocalDateKey } from "@/lib/date-utils"
import { CLAIM_TYPE_ID } from "@/lib/modas/claim-type"
import { claimFields } from "@/lib/modas/claim"
import type { Task } from "@/lib/types"
import { SelfImagePanel } from "./SelfImagePanel"

vi.mock("@/lib/bim-chat-sync/sync", () => ({ useBimChatSync: () => {} }))

function claimTask(id: string, title: string, fields: ReturnType<typeof claimFields>): Task {
  return { id, title, description: title, type: CLAIM_TYPE_ID, stage: "list", createdAt: new Date(), completed: false, lists: [], ...fields } as Task
}

describe("SelfImagePanel", () => {
  beforeEach(() => {
    resetLocalStorage()
    const today = formatLocalDateKey(new Date())
    useTaskStore.setState({
      tasks: [
        claimTask(
          "c1",
          "Saw Ada Lovelace 11 weeks in a row",
          claimFields({ text: "Saw Ada Lovelace 11 weeks in a row", me: "social:Ada Lovelace", kind: "relation", order: "counted", by: "derived", supportedBy: ["block:b1@2026-12-01"], seenFirst: "2026-09-20", seenLast: today }),
        ),
        claimTask(
          "c2",
          "I want a film camera",
          claimFields({ text: "I want a film camera", me: "material", kind: "wants", order: "said", by: "told", supportedBy: ["message:bim:x1"], seenLast: today }),
        ),
        { id: "t1", title: "Redo the merch site", description: "Redo the merch site", stage: "list", createdAt: new Date(), completed: false, lists: [] } as Task,
      ],
    })
  })

  it("draws claims by Me, filters them by face, and the day's Stream", async () => {
    render(<SelfImagePanel />)
    expect(await screen.findByText("2 claims · by Me, filtered by face")).toBeTruthy()
    expect(screen.getAllByText("Social · Ada Lovelace").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Material").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Saw Ada Lovelace 11 weeks in a row").length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText(/counted · relation/)).toBeTruthy()
    expect(screen.getByText(/· proposed/)).toBeTruthy()
    // The record and the blind map stay unmounted until their section opens.
    fireEvent.click(screen.getByRole("button", { name: "Record" }))
    expect(await screen.findByText("Redo the merch site")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Shape" }))
    expect(await screen.findByText(/of \d+ known · \d+ days of sources/)).toBeTruthy()
    expect(screen.getAllByText("blind").length).toBeGreaterThan(0)
  })

  it("face chips are filters over sources (M1b)", async () => {
    render(<SelfImagePanel />)
    await screen.findByText("2 claims · by Me, filtered by face")
    expect(screen.getByText(/from told/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Told 1" }))
    expect(screen.queryByText(/counted · relation/)).toBeNull()
    expect(screen.getByText(/said · wants/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Lived 1" }))
    expect(screen.getByText(/counted · relation/)).toBeTruthy()
    expect(screen.queryByText(/said · wants/)).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "All 2" }))
    expect(screen.getByText(/said · wants/)).toBeTruthy()
  })

  it("keeps the Calendar source off until turned on", async () => {
    render(<SelfImagePanel />)
    const read = (await screen.findByText("Read calendar")) as HTMLButtonElement
    expect(read.disabled).toBe(true)
    fireEvent.click(screen.getByRole("button", { name: "Record" }))
    expect(await screen.findByText(/0 calendar/)).toBeTruthy()
    fireEvent.click(screen.getByLabelText(/Calendar source/))
    expect(read.disabled).toBe(false)
    fireEvent.click(read)
    expect(screen.getByText(/calendar claim|No routine, people or plan/)).toBeTruthy()
  })
})

describe("The math sheet (M0)", () => {
  beforeEach(() => {
    resetLocalStorage()
    const today = formatLocalDateKey(new Date())
    useTaskStore.setState({
      tasks: [
        claimTask(
          "c2",
          "I want a film camera",
          claimFields({ text: "I want a film camera", me: "material", kind: "wants", order: "said", by: "told", supportedBy: ["message:bim:x1", "not-in-vault"], seenLast: today }),
        ),
      ],
    })
  })

  it("opens from a claim's Math key and shows each term, the formula, plots, and half-lives", async () => {
    render(<SelfImagePanel />)
    fireEvent.click(await screen.findByText("Math"))
    expect(screen.getByText("The math")).toBeTruthy()
    // The evidence table: one row per link, the unknown one skipped with its reason.
    expect(screen.getByLabelText("Stance for message:bim:x1")).toBeTruthy()
    expect(screen.getByText(/skipped: source not in the vault/)).toBeTruthy()
    expect(screen.getByText(/confidence = mass \/ \(mass \+ K\)/)).toBeTruthy()
    expect(screen.getByRole("img", { name: "Confidence against mass" })).toBeTruthy()
    expect(screen.getByRole("img", { name: "Freshness against days" })).toBeTruthy()
    expect(screen.getByLabelText("Half-life for disposition")).toBeTruthy()
    // One strong observation at trust 1, K 1: 0.5 + 0.5 x 1 x 0.5 = 0.75, just seen.
    expect(screen.getAllByTitle("0.75").length).toBeGreaterThan(0)
  })

  it("a what-if K moves the numbers and saves nothing until Make this my default", async () => {
    const { useMathSettingsStore } = await import("@/lib/modas/math-settings")
    render(<SelfImagePanel />)
    fireEvent.click(await screen.findByText("Math"))
    fireEvent.change(screen.getAllByLabelText("K")[0]!, { target: { value: "3" } })
    // confidence = 1 / (1 + 3) = 0.25, strength = 0.5 + 0.5 x 0.25 = 0.625.
    expect(screen.getAllByTitle("0.625").length).toBeGreaterThan(0)
    expect(useMathSettingsStore.getState().evidenceHalfMass).toBeNull()
    fireEvent.click(screen.getAllByText("Make this my default")[0]!)
    expect(useMathSettingsStore.getState().evidenceHalfMass).toBe(3)
  })
})
