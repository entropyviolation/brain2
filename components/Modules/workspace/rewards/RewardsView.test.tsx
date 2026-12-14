/**
 * RewardsView — the desk reads three lists and writes through task-store.
 * The store is mocked, so this file never writes a persist key.
 */
import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Task } from "@/lib/types"
import type { ModuleView } from "@/lib/modules-store"
import { buildModuleTemplate } from "@/lib/module-templates"
import { RewardsView } from "./RewardsView"

const state = vi.hoisted(() => ({
  tasks: [] as Task[],
  lists: [] as unknown[],
  addTask: vi.fn(),
  updateTask: vi.fn(),
}))

vi.mock("@/lib/task-store", () => ({
  useTaskStore: (pick: (s: typeof state) => unknown) => pick(state),
}))

describe("RewardsView", () => {
  let view: ModuleView

  beforeEach(() => {
    const built = buildModuleTemplate("rewards", Date.now())
    state.tasks = built.seedTasks
    state.lists = built.lists
    state.addTask.mockReset()
    state.updateTask.mockReset()
    view = built.module.views![0]
  })

  it("shows the worth, the queue, and each program's login", () => {
    render(<RewardsView view={view} />)
    expect(screen.getByText("Worth about")).toBeTruthy()
    expect(screen.getByText(/has not posted/)).toBeTruthy()
    expect(screen.getByText(/Airline fee credit — use by/)).toBeTruthy()
    expect(screen.getAllByText("Log in")[0].getAttribute("href")).toBe("https://example.com/airline")
    expect(screen.getByText(/password: Password manager: airline/)).toBeTruthy()
  })

  it("marks a late credit posted", () => {
    render(<RewardsView view={view} />)
    fireEvent.click(screen.getByRole("button", { name: "Posted" }))
    const written = state.updateTask.mock.calls[0][0] as Task
    expect(written.title).toBe("Flight out, round trip")
    expect(written.attributes?.posted).toBe(true)
  })

  it("adds a new program as a Secret row", () => {
    render(<RewardsView view={view} />)
    fireEvent.change(screen.getByLabelText("New program name"), { target: { value: "Coffee shop stars" } })
    fireEvent.click(screen.getByRole("button", { name: "Add" }))
    const added = state.addTask.mock.calls[0][0] as Task
    expect(added.title).toBe("Coffee shop stars")
    expect(added.secret).toBe(true)
    expect(added.lists).toEqual([view.config.categoryId])
  })

  it("reads a pasted statement and saves only on Save", () => {
    render(<RewardsView view={view} />)
    fireEvent.change(screen.getByLabelText("Statement text"), {
      target: { value: "Example airline miles\nAvailable balance: 51,350 miles\nEX1234 credited" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Read" }))
    expect(screen.getByText("48,250 → 51,350")).toBeTruthy()
    expect(state.updateTask).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    const writes = state.updateTask.mock.calls.map((c) => c[0] as Task)
    expect(writes.find((t) => t.title === "Example airline miles")?.attributes?.balance).toBe(51350)
    expect(writes.find((t) => t.title === "Flight out, round trip")?.attributes?.posted).toBe(true)
    expect(screen.getByText(/Saved: balance 51,350, 1 credit posted/)).toBeTruthy()
  })

  it("checks a transfer without writing anything", () => {
    render(<RewardsView view={view} />)
    fireEvent.change(screen.getByLabelText("Award price (partner points)"), { target: { value: "60,000" } })
    fireEvent.change(screen.getByLabelText("Cash price ($)"), { target: { value: "1400" } })
    fireEvent.change(screen.getByLabelText("Award taxes ($)"), { target: { value: "80" } })
    expect(screen.getByText(/Transfers cannot be undone/)).toBeTruthy()
    expect(state.updateTask).not.toHaveBeenCalled()
    expect(state.addTask).not.toHaveBeenCalled()
  })
})
