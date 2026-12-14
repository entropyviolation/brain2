import { act, fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import type { List, Task } from "@/lib/types"
import { ListContentDefault } from "./ListContentDefault"
import { DefaultWithFeatures } from "./ViewFeatureBars"

vi.mock("@/lib/item-type-store", () => ({
  useItemTypeStore: (sel: (s: { types: unknown[] }) => unknown) => sel({ types: [] }),
}))
// The model is off here, so ranking falls back to words.
vi.mock("@/lib/bim-flow/ollama", () => ({ embedScores: async () => null }))

const own: List = {
  id: "own",
  name: "Books I Own",
  color: "#111",
  createdAt: new Date("2026-01-01"),
  itemAttributes: [
    { id: "subj", name: "Dewey subjects", type: "multistring" },
    { id: "author", name: "Author", type: "string" },
  ],
  defaultView: { features: [{ id: "semantic-subject-search", kind: "semantic-search", label: "Semantic Subject Search", attributeId: "subj" }] },
}

const book = (id: string, subj: string[] = []): Task =>
  ({ id, description: id, title: id, lists: ["own"], stage: "list", completed: false, createdAt: new Date("2026-01-01"), attributes: { subj, author: "Someone" } }) as Task

function show(tasks: Task[]) {
  return render(
    <DefaultWithFeatures
      openCategory={own}
      tasks={tasks}
      render={(shown, lead) => (
        <ListContentDefault tasks={shown} lead={lead} openCategory={own} categories={[own]} onTaskSelect={vi.fn()} onCompleteTask={vi.fn()} onTaskDragStart={vi.fn()} onDragEnd={vi.fn()} />
      )}
    />,
  )
}

describe("view feature bars on Default", () => {
  it("draws the labelled bar; typing ranks rows, leads with the attribute, and lights each hit", async () => {
    vi.useFakeTimers()
    const { container } = show([book("Cookbook", ["Cooking"]), book("Apology", ["Mathematics"]), book("Tables", ["Mathematics", "Math tables"])])
    expect(screen.getByText("Semantic Subject Search")).toBeTruthy()
    expect(container.querySelector(".fm-read-lead")).toBeNull()
    fireEvent.change(screen.getByLabelText("Semantic Subject Search"), { target: { value: "math" } })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400)
    })
    vi.useRealTimers()
    const names = [...container.querySelectorAll(".fm-read-name")].map((n) => n.textContent)
    expect(names).toEqual(["Tables", "Apology", "Cookbook"])
    const first = container.querySelector(".fm-read-row")!
    // The lead sits right after the name.
    expect(first.querySelector(".fm-read-name + .fm-read-lead")).toBeTruthy()
    expect(first.querySelectorAll(".fm-lead-term.hit")).toHaveLength(2)
    expect(container.querySelectorAll(".fm-read-row.no-hit")).toHaveLength(1)
    expect(screen.getByText("by words")).toBeTruthy()
    // Clearing the bar puts the rows back.
    fireEvent.change(screen.getByLabelText("Semantic Subject Search"), { target: { value: "" } })
    expect([...container.querySelectorAll(".fm-read-name")].map((n) => n.textContent)).toEqual(["Cookbook", "Apology", "Tables"])
  })

  it("toggles a hide button and drops rows whose attributes match", () => {
    const list: List = {
      ...own,
      itemAttributes: [...(own.itemAttributes ?? []), { id: "status", name: "Status", type: "selection", options: ["Built", "Partial"] }],
      defaultView: {
        features: [
          {
            id: "hide-built",
            kind: "hide-toggle",
            label: "hide built",
            showLabel: "show built",
            attributeId: "status",
            matches: [{ attributeId: "status", value: "Built" }],
          },
        ],
      },
    }
    const row = (id: string, status: string): Task =>
      ({ id, description: id, title: id, lists: ["own"], stage: "list", completed: false, createdAt: new Date("2026-01-01"), attributes: { status } }) as Task
    const { container } = render(
      <DefaultWithFeatures
        openCategory={list}
        tasks={[row("Login", "Built"), row("Search", "Partial"), row("Dock", "Built")]}
        render={(shown) => <ListContentDefault tasks={shown} lead={null} openCategory={list} categories={[list]} onTaskSelect={vi.fn()} onCompleteTask={vi.fn()} onTaskDragStart={vi.fn()} onDragEnd={vi.fn()} />}
      />,
    )
    expect([...container.querySelectorAll(".fm-read-name")].map((n) => n.textContent)).toEqual(["Login", "Search", "Dock"])
    fireEvent.click(screen.getByRole("button", { name: "hide built" }))
    expect(screen.getByRole("button", { name: "show built" }).getAttribute("aria-pressed")).toBe("true")
    expect([...container.querySelectorAll(".fm-read-name")].map((n) => n.textContent)).toEqual(["Search"])
    fireEvent.click(screen.getByRole("button", { name: "show built" }))
    expect([...container.querySelectorAll(".fm-read-name")].map((n) => n.textContent)).toEqual(["Login", "Search", "Dock"])
  })
})
