import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { tryListFind } from "@/lib/list-find-bimby/run"

const nav = vi.hoisted(() => ({ goToPage: vi.fn(), toList: vi.fn() }))
vi.mock("@/lib/bim-go", async (orig) => ({ ...(await orig<object>()), goToPage: nav.goToPage }))
vi.mock("@/lib/app-navigation", async (orig) => ({ ...(await orig<object>()), requestNavigateToListAfterPaint: nav.toList }))

import { ListsFoundCard } from "./lists-found-card"

const task = (id: string, title: string, lists: string[], extra: Partial<Task> = {}) =>
  ({ id, title, lists, createdAt: new Date(), completed: false, status: "active", ...extra }) as unknown as Task

beforeEach(() => {
  nav.goToPage.mockReset()
  nav.toList.mockReset()
  useTaskStore.setState({
    lists: [
      { id: "groc", name: "grocery list" },
      { id: "amz", name: "Amazon" },
      { id: "iso", name: "Thrift Iso" },
      { id: "books", name: "Books I Own" },
    ] as never,
    tasks: [
      task("a", "eggs", ["groc"]),
      task("b", "oat milk", ["groc"]),
      task("c", "flour", ["groc"]),
      task("d", "rice", ["groc"]),
      task("e", "bread", ["groc"], { completed: true, status: "done" }),
      task("f", "desk lamp", ["amz"]),
      task("g", "Dune", ["books"]),
    ],
    folders: [],
  })
})

describe("ListsFoundCard", () => {
  it("draws one row per list under its group, with open counts and a peek", () => {
    const r = tryListFind("show me all my shopping lists")!
    render(<ListsFoundCard found={r.found} />)
    expect(screen.getByText(/3 LISTS/)).toBeTruthy()
    expect(screen.getByRole("region", { name: "Groceries and food" })).toBeTruthy()
    expect(screen.getByRole("region", { name: "Secondhand lookout" })).toBeTruthy()
    const groc = screen.getByRole("button", { name: /grocery list/ })
    expect(groc.textContent).toContain("4 OPEN")
    expect(groc.textContent).toContain("eggs · oat milk · flour · …")
    expect(groc.textContent).not.toContain("bread")
    expect(screen.getByRole("button", { name: /Thrift Iso/ }).textContent).toContain("0 OPEN")
    expect(screen.queryByText("Books I Own")).toBeNull()
  })

  it("a row opens that list in Lists", () => {
    render(<ListsFoundCard found={{ title: "Shopping and want lists", rows: [{ listId: "amz", group: "Stores and online" }] }} />)
    fireEvent.click(screen.getByRole("button", { name: /Amazon/ }))
    expect(nav.goToPage).toHaveBeenCalledWith("lists")
    expect(nav.toList).toHaveBeenCalledWith("amz", [])
  })

  it("a list deleted since shows as gone", () => {
    render(<ListsFoundCard found={{ title: "Shopping and want lists", rows: [{ listId: "nope", group: "Wants and needs" }] }} />)
    expect(screen.getByText("A list that is gone now")).toBeTruthy()
  })
})
