import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import { OPERATION_ATTR, OPERATION_PRESETS, OPERATION_TYPE_ID } from "@/lib/operation-types"
import type { Task } from "@/lib/types"
import { OperationsView } from "./OperationsView"
import { pickOption } from "@/tests/native-select"

vi.mock("./OperationWorkspace", () => ({
  OperationWorkspace: ({ operationId, onBack }: { operationId: string; onBack?: () => void }) => (
    <div>
      <p>Workspace {operationId}</p>
      <button type="button" onClick={onBack}>
        Board
      </button>
    </div>
  ),
}))

function seedOperation(id: string, description: string, categories?: string[], stage = "active") {
  const op: Task = {
    id,
    description,
    type: OPERATION_TYPE_ID,
    stage: "clarified",
    createdAt: new Date("2026-01-01"),
    completed: false,
    lists: [],
    attributes: {
      [OPERATION_ATTR.stage]: stage,
      ...(categories ? { [OPERATION_ATTR.categories]: categories } : {}),
    },
    links: [],
  }
  useTaskStore.getState().addTask(op)
  return op
}

describe("OperationsView", () => {
  beforeEach(() => {
    resetAllStores()
  })

  it("renders command-center chrome, the preset picker, and the create control", () => {
    render(<OperationsView />)
    expect(screen.getByRole("heading", { name: "Operations — Command Center" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "New Operation" })).toBeEnabled()
    // Naming happens in the dialog, not inline on the board.
    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument()
    // An empty board offers pickable preset objects instead of a blank line.
    expect(screen.getByRole("group", { name: "Operation shapes" })).toBeInTheDocument()
  })

  it("creates an operation only through the New Operation button", async () => {
    const user = userEvent.setup()
    render(<OperationsView />)
    await user.click(screen.getByRole("button", { name: "New Operation" }))
    const dialog = screen.getByRole("dialog", { name: "New operation" })
    expect(within(dialog).getByRole("button", { name: "Create" })).toBeDisabled()
    await user.type(within(dialog).getByLabelText("Name"), "Moonshot")
    pickOption(within(dialog).getByLabelText("Shape"), "trip")
    await user.click(within(dialog).getByRole("button", { name: "Create" }))
    expect(screen.getByText(/^Workspace /)).toBeInTheDocument()

    const created = useTaskStore.getState().tasks.find((t) => t.description === "Moonshot")
    expect(created?.attributes?.[OPERATION_ATTR.panels]).toContain("locations")
    expect(created?.attributes?.[OPERATION_ATTR.categories]).toEqual(["trip"])
  })

  it("groups operations by category, listing a multi-category op in each group", () => {
    seedOperation("op_fox", "Foxtide rebuild", ["paid", "foxtide job"])
    seedOperation("op_trip", "Iceland", ["trip"])
    seedOperation("op_loose", "Inbox zero")
    render(<OperationsView />)

    const groups = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)
    expect(groups?.[0]).toContain("foxtide job")
    expect(groups?.[groups.length - 1]).toContain("Uncategorized")
    // Filed under both "paid" and "foxtide job".
    expect(screen.getAllByRole("button", { name: /Foxtide rebuild/ })).toHaveLength(2)
    expect(screen.getAllByRole("button", { name: /Inbox zero/ })).toHaveLength(1)
  })

  it("cards show progress and last worked, and a multi-category copy names the other groups", () => {
    seedOperation("op_fox", "Foxtide rebuild", ["paid", "foxtide job"])
    render(<OperationsView />)

    const [underFoxtide, underPaid] = screen.getAllByRole("button", { name: /Foxtide rebuild/ })
    expect(underFoxtide).toHaveTextContent(/Also in\s*paid/)
    expect(underPaid).toHaveTextContent(/Also in\s*foxtide job/)
    expect(underFoxtide).toHaveTextContent("0% · no to-dos")
    // Seeded in January and never worked: past the neglect line, so it says how long.
    expect(underFoxtide).toHaveTextContent(/Untouched \d+ days/)
    expect(underFoxtide).not.toHaveTextContent("Never worked")
    expect(underFoxtide).not.toHaveTextContent(/panels/i)
  })

  it("filters by category checkbox and can hide the uncategorized bucket", async () => {
    const user = userEvent.setup()
    seedOperation("op_trip", "Iceland", ["trip"])
    seedOperation("op_loose", "Inbox zero")
    render(<OperationsView />)

    const filter = screen.getByRole("group", { name: "Filter categories" })
    await user.click(within(filter).getByRole("checkbox", { name: "Uncategorized" }))
    expect(screen.queryByRole("button", { name: /Inbox zero/ })).not.toBeInTheDocument()

    await user.click(within(filter).getByRole("checkbox", { name: "trip" }))
    expect(screen.getByText(/No operations match the selected categories/i)).toBeInTheDocument()
  })

  it("can switch grouping off for a flat sorted board", async () => {
    const user = userEvent.setup()
    seedOperation("op_fox", "Foxtide rebuild", ["paid", "foxtide job"])
    render(<OperationsView />)

    await user.click(screen.getByRole("checkbox", { name: /Group by category/ }))
    expect(screen.queryByRole("heading", { level: 3 })).not.toBeInTheDocument()
    expect(screen.getAllByRole("button", { name: /Foxtide rebuild/ })).toHaveLength(1)
  })

  it("hides completed and inactive operations until Show archived", async () => {
    const user = userEvent.setup()
    seedOperation("op_live", "Fashion magazine", ["paid"])
    seedOperation("op_done", "Old catalog", ["paid"], "done")
    seedOperation("op_paused", "Winter pause", undefined, "paused")
    render(<OperationsView />)

    expect(screen.getByRole("button", { name: /Fashion magazine/ })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Old catalog/ })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Winter pause/ })).not.toBeInTheDocument()
    expect(screen.getByText(/2 archived hidden/)).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Show archived" }))
    expect(screen.getByRole("button", { name: /Old catalog/ })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Winter pause/ })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Hide archived" })).toBeInTheDocument()
  })

  it("opens the New operation dialog on the shape picked from the empty board", async () => {
    const user = userEvent.setup()
    render(<OperationsView />)
    const shapes = screen.getByRole("group", { name: "Operation shapes" })
    await user.click(within(shapes).getAllByRole("button")[1])
    const dialog = screen.getByRole("dialog", { name: "New operation" })
    expect(within(dialog).getByLabelText("Shape")).toHaveTextContent(OPERATION_PRESETS[1].name)
  })

  it("searches by name, mission, or category, and reaches archived operations", async () => {
    const user = userEvent.setup()
    seedOperation("op_live", "Fashion magazine", ["paid"])
    seedOperation("op_trip", "Iceland", ["trip"])
    seedOperation("op_done", "Old catalog", ["paid"], "done")
    render(<OperationsView />)

    const search = screen.getByRole("searchbox", { name: "Search operations" })
    await user.type(search, "iceland")
    expect(screen.getByRole("button", { name: /Iceland/ })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Fashion magazine/ })).not.toBeInTheDocument()

    await user.clear(search)
    await user.type(search, "catalog")
    expect(screen.getByRole("button", { name: /Old catalog/ })).toBeInTheDocument()

    await user.clear(search)
    await user.type(search, "nothing here")
    expect(screen.getByText(/No operations match "nothing here"/)).toBeInTheDocument()

    await user.keyboard("{Escape}")
    expect(screen.getByRole("button", { name: /Fashion magazine/ })).toBeInTheDocument()
  })

  it("reopens the last operation after remount", async () => {
    const user = userEvent.setup()
    seedOperation("op_keep", "Keep this mission", ["paid"])
    const { unmount } = render(<OperationsView />)
    await user.click(screen.getAllByRole("button", { name: /Keep this mission/ })[0])
    expect(screen.getByText("Workspace op_keep")).toBeInTheDocument()
    unmount()
    render(<OperationsView />)
    expect(screen.getByText("Workspace op_keep")).toBeInTheDocument()
  })
})
