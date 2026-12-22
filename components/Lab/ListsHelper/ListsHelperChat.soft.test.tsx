import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { teach } from "@/lib/lists-helper/taught"
import { useTaskStore } from "@/lib/task-store"
import { resetAllStores } from "@/tests/test-utils"
import { ListsHelperChat } from "./ListsHelperChat"

// No model in a test, whatever this machine runs.
vi.mock("@/lib/bim-flow/chat-models", () => ({ chatCrew: async () => null }))

const say = (line: string) => {
  fireEvent.change(screen.getByRole("textbox"), { target: { value: line } })
  fireEvent.click(screen.getByRole("button", { name: "Send" }))
}

describe("Lists BIMBY chat when code misses a line", () => {
  beforeEach(() => {
    localStorage.clear()
    resetAllStores()
    useTaskStore.setState({ tasks: [], lists: [{ id: "wish", name: "Wishlist", color: "#111", description: "", createdAt: new Date(2026, 0, 1) }] })
  })

  it("offers the closest tools with no model, and a key fills the box without sending", async () => {
    render(<ListsHelperChat />)
    say("fold Wishlist into Groceries")
    fireEvent.click((await screen.findAllByTitle("Puts this in the box to change"))[0]!)
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toContain("merge")
    expect(screen.getAllByText(/Did you mean one of these/)).toHaveLength(1)
  })

  it("plans a taught wording, writes on yes, and forgets it on cancel", async () => {
    teach("put a new pen on the Wishlist", "add-items", { list: "Wishlist", titles: ["pen"] })
    render(<ListsHelperChat />)
    say("put a new pen on the Wishlist")
    fireEvent.click(await screen.findByText("Yes, do it"))
    expect(useTaskStore.getState().tasks.map((t) => t.title)).toEqual(["pen"])
    say("undo")
    expect(useTaskStore.getState().tasks).toHaveLength(0)
    say("put a new pen on the Wishlist")
    await waitFor(() => expect(screen.getAllByText(/You accepted these words before/)).toHaveLength(2))
    fireEvent.click((await screen.findAllByText("Cancel")).at(-1)!)
    expect(useTaskStore.getState().tasks).toHaveLength(0)
    expect(localStorage.getItem("listshelper-taught")).toBe("[]")
  })
})
