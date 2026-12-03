/**
 * components/Home/Tracking/block-editor/companion-section.test.tsx
 */
import { render, screen, fireEvent } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { entriesForDay } from "@/lib/time-entries"
import { EntryDialog } from "../entry-dialog"

const KEY = "2026-09-17"

/** Hugh's House, 1–5pm — the BBQ. */
function paintIan(startMin = 780, endMin = 1020) {
  const store = useTimeTrackingStore.getState()
  const penId = store.addPen("location", { name: "Hugh's House", color: "#0f0" })
  store.paintMinutes(KEY, "location", startMin, endMin, penId)
  return {
    penId,
    entry: useTimeTrackingStore.getState().entriesFor(KEY, "location")[0],
  }
}

const activityOn = (date = KEY) => entriesForDay(useTimeTrackingStore.getState().entries, date, "activity")
const locationPen = (penId: string) =>
  useTimeTrackingStore.getState().scopes.find((s) => s.id === "location")?.pens.find((p) => p.id === penId)

beforeEach(() => {
  resetAllStores()
})

describe("Also happening", () => {
  it("reports what each other scope says about the window", () => {
    const { entry } = paintIan()
    useTimeTrackingStore.getState().paintMinutes(KEY, "activity", 780, 840, "act-work")

    render(<EntryDialog entry={entry} onClose={() => {}} />)

    expect(screen.getByText("Also happening")).toBeInTheDocument()
    expect(screen.getByText(/3h of 4h still blank/)).toBeInTheDocument()
    expect(screen.getByText(/1h of this block/)).toBeInTheDocument()
    // Mood and Company have nothing at all for these minutes.
    expect(screen.getAllByText("nothing here yet").length).toBeGreaterThanOrEqual(2)
  })

  it("attaches an activity across the block's window in one click", () => {
    const { entry } = paintIan()
    render(<EntryDialog entry={entry} onClose={() => {}} />)

    fireEvent.click(screen.getByRole("button", { name: /Attach activity/ }))
    fireEvent.click(screen.getByRole("button", { name: "Social" }))

    expect(activityOn()).toHaveLength(1)
    expect(activityOn()[0]).toMatchObject({ penId: "act-social", startMin: 780, endMin: 1020 })
  })

  it("fills around time the other scope already has, never over it", () => {
    const { entry } = paintIan()
    useTimeTrackingStore.getState().paintMinutes(KEY, "activity", 780, 840, "act-work")

    render(<EntryDialog entry={entry} onClose={() => {}} />)
    fireEvent.click(screen.getByRole("button", { name: /Attach activity/ }))
    fireEvent.click(screen.getByRole("button", { name: "Social" }))

    expect(activityOn().map((e) => [e.penId, e.startMin, e.endMin])).toEqual([
      ["act-work", 780, 840],
      ["act-social", 840, 1020],
    ])
  })

  it("annotates the attached block with who was there, without leaving the dialog", () => {
    const { entry } = paintIan()
    useTimeTrackingStore.getState().addVariant("activity", "act-social", "Carl")

    render(<EntryDialog entry={entry} onClose={() => {}} />)
    fireEvent.click(screen.getByRole("button", { name: /Attach activity/ }))
    fireEvent.click(screen.getByRole("button", { name: "Social" }))
    fireEvent.click(screen.getByRole("button", { name: "Carl" }))

    const carl = useTimeTrackingStore
      .getState()
      .scopes.find((s) => s.id === "activity")
      ?.pens.find((p) => p.id === "act-social")
      ?.variants?.[0]
    expect(activityOn()[0].variantIds).toEqual([carl?.id])
  })

  it("creates a new name on the spot and attaches it to the party", () => {
    const { entry } = paintIan()
    render(<EntryDialog entry={entry} onClose={() => {}} />)

    fireEvent.click(screen.getByRole("button", { name: /Attach activity/ }))
    fireEvent.click(screen.getByRole("button", { name: "Social" }))

    // "Add option" is the companion row's creator; the Location pen's own is
    // "Add detail", since Hugh's House has no variant label.
    fireEvent.click(screen.getByRole("button", { name: "Add option" }))
    fireEvent.change(screen.getByPlaceholderText("Who with?"), { target: { value: "Margaret" } })
    fireEvent.keyDown(screen.getByPlaceholderText("Who with?"), { key: "Enter" })

    const social = useTimeTrackingStore
      .getState()
      .scopes.find((s) => s.id === "activity")
      ?.pens.find((p) => p.id === "act-social")
    expect(social?.variants?.map((v) => v.name)).toEqual(["Margaret"])
    expect(activityOn()[0].variantIds).toEqual([social?.variants?.[0].id])
  })

  it("keeps a one-off attachment a one-off — no rule is written", () => {
    const { entry, penId } = paintIan()
    render(<EntryDialog entry={entry} onClose={() => {}} />)

    fireEvent.click(screen.getByRole("button", { name: /Attach activity/ }))
    fireEvent.click(screen.getByRole("button", { name: "Social" }))

    expect(locationPen(penId)?.links).toBeUndefined()
  })

  it("promotes a pairing to a standing rule that fires on later strokes", () => {
    const { entry, penId } = paintIan()
    render(<EntryDialog entry={entry} onClose={() => {}} />)

    fireEvent.click(screen.getByRole("button", { name: /Attach activity/ }))
    fireEvent.click(screen.getByRole("button", { name: "Social" }))
    fireEvent.click(screen.getByRole("button", { name: /Make it always/ }))

    expect(locationPen(penId)?.links).toEqual([{ scopeId: "activity", penId: "act-social", variantIds: undefined }])
    const social = useTimeTrackingStore
      .getState()
      .scopes.find((s) => s.id === "activity")
      ?.pens.find((p) => p.id === "act-social")
    expect(social?.links).toBeUndefined()
    expect(screen.getByText(/Hugh's House always means Social/)).toBeInTheDocument()
    expect(screen.getByText(/Social does not always mean Hugh's House/)).toBeInTheDocument()

    // A later afternoon at Hugh's now paints Social by itself. Painting Social does not paint Hugh's House.
    useTimeTrackingStore.getState().paintMinutes("2026-09-24", "location", 600, 660, penId)
    expect(activityOn("2026-09-24")).toHaveLength(1)
    expect(activityOn("2026-09-24")[0]).toMatchObject({ penId: "act-social", startMin: 600, endMin: 660 })
    useTimeTrackingStore.getState().paintMinutes("2026-09-25", "activity", 600, 660, "act-social")
    expect(entriesForDay(useTimeTrackingStore.getState().entries, "2026-09-25", "location")).toHaveLength(0)
  })

  it("shows Screen Time, calls, and texts only when a value is already there", () => {
    const { entry } = paintIan()
    const { unmount } = render(<EntryDialog entry={entry} onClose={() => {}} />)

    expect(screen.queryByText("Screen Time")).not.toBeInTheDocument()
    expect(screen.queryByText("iPhone Screen Time")).not.toBeInTheDocument()
    expect(screen.queryByText("iPhone Calls")).not.toBeInTheDocument()
    expect(screen.queryByText("iPhone Texts")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Attach screen time/i })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Attach iphone/i })).not.toBeInTheDocument()
    unmount()

    useTimeTrackingStore.getState().paintMinutes(KEY, "screentime", 780, 840, "st-cat-media")
    render(<EntryDialog entry={entry} onClose={() => {}} />)

    expect(screen.getByText("Screen Time")).toBeInTheDocument()
    expect(screen.getByText("Media")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Attach screen time/i })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Make it always/ })).not.toBeInTheDocument()
    expect(screen.queryByText("iPhone Calls")).not.toBeInTheDocument()
  })

  it("drops the rule again when un-pinned", () => {
    const { entry, penId } = paintIan()
    useTimeTrackingStore.getState().setPenLinks("location", penId, [{ scopeId: "activity", penId: "act-social" }])
    useTimeTrackingStore.getState().paintMinutes(KEY, "activity", 780, 1020, "act-social")

    render(<EntryDialog entry={entry} onClose={() => {}} />)
    fireEvent.click(screen.getByRole("button", { name: /^Always/ }))

    expect(locationPen(penId)?.links).toBeUndefined()
  })

  it("suggests the pen this one is usually painted with", () => {
    const store = useTimeTrackingStore.getState()
    const penId = store.addPen("location", { name: "Hugh's House", color: "#0f0" })
    store.paintMinutes("2026-09-10", "location", 780, 1020, penId)
    store.paintMinutes("2026-09-10", "activity", 780, 1020, "act-social")
    store.paintMinutes(KEY, "location", 780, 1020, penId)
    const entry = useTimeTrackingStore.getState().entriesFor(KEY, "location")[0]

    render(<EntryDialog entry={entry} onClose={() => {}} />)
    fireEvent.click(screen.getByRole("button", { name: /Attach Social — your usual pairing/ }))

    expect(activityOn()[0]).toMatchObject({ penId: "act-social", startMin: 780, endMin: 1020 })
  })

  it("waits for unsaved times to be saved before attaching", () => {
    const { entry } = paintIan()
    render(<EntryDialog entry={entry} onClose={() => {}} />)

    fireEvent.change(screen.getByLabelText("Start"), { target: { value: "14:00" } })

    expect(screen.getByText(/Save the new start and end first/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Attach activity/ })).not.toBeInTheDocument()
  })

  it("lists a Company block's people in one roster with a Present | Talking switch", () => {
    const store = useTimeTrackingStore.getState()
    const oey = store.addPen("company", { name: "oey", color: "#39f" })
    const aba = store.addPen("company", { name: "aba", color: "#963" })
    store.paintMinutes(KEY, "company", 780, 1020, oey)
    const block = useTimeTrackingStore.getState().entriesFor(KEY, "company")[0]
    useTimeTrackingStore.getState().updateEntry(block.id, { secondaryPenIds: [aba] })
    const { entry } = paintIan()

    render(<EntryDialog entry={entry} onClose={() => {}} />)
    const roster = screen.getByRole("group", { name: "People on this Company block" })
    expect(roster).toHaveTextContent("oey")
    expect(roster).toHaveTextContent("aba")
    // The main person cannot be removed here; the extra can.
    expect(screen.queryByRole("button", { name: "Remove oey" })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole("group", { name: "aba: present" }).querySelectorAll("button")[1]!)
    expect(useTimeTrackingStore.getState().entriesFor(KEY, "company")[0].talkingPenIds).toEqual([aba])

    fireEvent.click(screen.getByRole("button", { name: "Remove aba" }))
    expect(useTimeTrackingStore.getState().entriesFor(KEY, "company")[0].secondaryPenIds ?? []).toEqual([])
  })
})
