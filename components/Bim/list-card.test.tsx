import { beforeEach, describe, expect, it } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { NA_SMART_DAILY } from "@/lib/na-smart-ids"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { tryListShow } from "@/lib/list-show-bimby/run"
import { ListCard } from "./list-card"

const task = (id: string, title: string, extra: Partial<Task> = {}) =>
  ({ id, title, lists: ["own"], createdAt: new Date(), completed: false, status: "active", ...extra }) as unknown as Task

beforeEach(() => {
  useTaskStore.setState({
    lists: [{ id: "own", name: "Books I Own" }, { id: "want", name: "books i want to own" }] as never,
    tasks: [
      task("a", "Dune"),
      task("b", "Piranesi", { completed: true, status: "done" }),
      ...Array.from({ length: 10 }, (_, i) => task(`x${i}`, `Book ${i}`)),
      task("w", "Middlemarch", { lists: ["want"] }),
    ],
  })
})

describe("ListCard", () => {
  it("BIM finds Books I Own and the card lists it, open first, with a filter past 10", () => {
    const r = tryListShow("what books do i own?", new Date())!
    expect(r.text).toBe("Books I Own: 12 items, 1 done.")
    render(<ListCard show={r.show} />)
    const rows = screen.getAllByRole("listitem")
    expect(rows).toHaveLength(12)
    expect(rows[0]!.textContent).toBe("Dune")
    expect(rows.at(-1)!.textContent).toBe("Piranesi")
    expect(screen.queryByText("Middlemarch")).toBeNull()
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "dun" } })
    expect(screen.getAllByRole("listitem")).toHaveLength(1)
  })

  it("the box selects the item and does not complete it", () => {
    render(<ListCard show={{ title: "Books I Own", listIds: ["own"] }} />)
    fireEvent.click(screen.getByRole("checkbox", { name: "Select: Dune" }))
    expect(useTaskStore.getState().tasks.find((t) => t.id === "a")?.completed).toBe(false)
    expect(screen.getByRole("checkbox", { name: "Deselect: Dune" })).toBeTruthy()
    expect(screen.getByText(/1 SELECTED/)).toBeTruthy()
  })

  it("a list's button moves the selected; Done marks done; Undo puts it back", () => {
    useTaskStore.setState({
      lists: [
        { id: "own", name: "Books I Own" },
        { id: "want", name: "books i want to own", selectionActions: [{ id: "b1", label: "Mark owned", effects: [{ kind: "add-to-list", listId: "own" }, { kind: "leave-list" }], createdAt: "" }, { id: "b2", label: "Old", effects: [{ kind: "complete" }], until: "2020-01-01", createdAt: "" }] },
      ] as never,
    })
    render(<ListCard show={{ title: "books i want to own", listIds: ["want"] }} />)
    expect(screen.queryByRole("button", { name: "Old" })).toBeNull()
    const owned = screen.getByRole("button", { name: "Mark owned" }) as HTMLButtonElement
    expect(owned.disabled).toBe(true)
    fireEvent.click(screen.getByRole("checkbox", { name: "Select: Middlemarch" }))
    fireEvent.click(owned)
    expect(useTaskStore.getState().tasks.find((t) => t.id === "w")?.lists).toEqual(["own"])
    expect(screen.getByRole("status").textContent).toContain("Mark owned · 1 item")
    fireEvent.click(screen.getByRole("button", { name: "Undo" }))
    expect(useTaskStore.getState().tasks.find((t) => t.id === "w")?.lists).toEqual(["want"])
    fireEvent.click(screen.getByRole("checkbox", { name: "Select: Middlemarch" }))
    fireEvent.click(screen.getByRole("button", { name: "Done" }))
    expect(useTaskStore.getState().tasks.find((t) => t.id === "w")?.completed).toBe(true)
  })

  it("a period To Do card shows the daily list's Push and pressing it moves the item to tomorrow", () => {
    const day = new Date(2026, 11, 2)
    useTaskStore.setState({
      lists: [
        { id: "own", name: "Books I Own" },
        { id: NA_SMART_DAILY, name: "To Do - Dec 2, 2026", selectionActions: [{ id: "p1", label: "Push", effects: [{ kind: "push-period", period: "day" }], createdAt: "" }] },
      ] as never,
      tasks: [task("fish", "GO TO IT'S RAW FOR FISH", { lists: [], scheduledDate: day })],
    })
    render(<ListCard show={{ title: "To Do · Wed Dec 2", period: { kind: "day", date: "2026-12-02", label: "today" } }} />)
    fireEvent.click(screen.getByRole("checkbox", { name: "Select: GO TO IT'S RAW FOR FISH" }))
    fireEvent.click(screen.getByRole("button", { name: "Push" }))
    const moved = useTaskStore.getState().tasks.find((t) => t.id === "fish")!
    expect(moved.daysPushed).toBe(1)
    expect((moved.scheduledDate as Date).getDate()).toBe(3)
  })
})
