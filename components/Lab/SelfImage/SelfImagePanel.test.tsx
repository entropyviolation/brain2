/**
 * Self-image panel — claims land in their Me row and face column; the Stream shows the day's rows; the blind map shows coverage.
 */
import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { resetLocalStorage } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import { formatLocalDateKey } from "@/lib/date-utils"
import { CLAIM_TYPE_ID } from "@/lib/self-image/claim-type"
import { claimFields } from "@/lib/self-image/claim"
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
          claimFields({ text: "Saw Ada Lovelace 11 weeks in a row", me: "social:Ada Lovelace", face: "lived", kind: "relation", order: "counted", by: "derived", supportedBy: ["block:b1@2026-12-01"], seenFirst: "2026-09-20", seenLast: today }),
        ),
        claimTask(
          "c2",
          "I want a film camera",
          claimFields({ text: "I want a film camera", me: "material", face: "told", kind: "wants", order: "said", by: "told", supportedBy: ["message:bim:x1"], seenLast: today }),
        ),
        { id: "t1", title: "Redo the merch site", description: "Redo the merch site", stage: "list", createdAt: new Date(), completed: false, lists: [] } as Task,
      ],
    })
  })

  it("draws claims by Me and face, and the day's Stream", async () => {
    render(<SelfImagePanel />)
    expect(await screen.findByText("2 claims · by Me and face")).toBeTruthy()
    // Once on the claim board, once on the blind map, once as a Running self sheet.
    expect(screen.getAllByText("Social · Ada Lovelace")).toHaveLength(3)
    expect(screen.getAllByText("Material")).toHaveLength(3)
    // The claim shows on the board and again in a sheet that quotes claims (merged slices each add a sheet).
    expect(screen.getAllByText("Saw Ada Lovelace 11 weeks in a row").length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText(/counted · relation/)).toBeTruthy()
    expect(screen.getByText(/· proposed/)).toBeTruthy()
    expect(screen.getByText("Redo the merch site")).toBeTruthy()
    // The blind map (S11): spiritual has no claims, so its row reads blind.
    expect(screen.getByText(/of \d+ known · \d+ days of sources/)).toBeTruthy()
    expect(screen.getAllByText("blind").length).toBeGreaterThan(0)
  })

  it("keeps the Calendar source off until turned on", async () => {
    render(<SelfImagePanel />)
    const read = (await screen.findByText("Read calendar")) as HTMLButtonElement
    expect(read.disabled).toBe(true)
    expect(screen.getByText(/0 calendar/)).toBeTruthy()
    fireEvent.click(screen.getByLabelText(/Calendar source/))
    expect(read.disabled).toBe(false)
    fireEvent.click(read)
    expect(screen.getByText(/calendar claim|No routine, people or plan/)).toBeTruthy()
  })
})
