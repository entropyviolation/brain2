import { act, fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import { ListsBimbyHost } from "../ListsBimbyHost"
import { useListsBimbyWindow } from "@/lib/lists-helper/window"
import { ListsHelperKey } from "./ListsHelperKey"

describe("ListsHelperKey", () => {
  beforeEach(() => {
    localStorage.clear()
    act(() => useListsBimbyWindow.setState({ state: "shut", chatId: undefined, queued: undefined }))
  })

  it("opens the helper over the window and closes on Escape", async () => {
    render(<><ListsHelperKey /><ListsBimbyHost /></>)
    expect(screen.queryByRole("dialog")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "BIMBY" }))
    expect(await screen.findByRole("dialog", { name: "Lists BIMBY" })).toBeTruthy()
    fireEvent.keyDown(window, { key: "Escape" })
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("minimizes onto the dock and opens again from it", async () => {
    render(<><ListsHelperKey /><ListsBimbyHost /></>)
    fireEvent.click(screen.getByRole("button", { name: "BIMBY" }))
    fireEvent.click(await screen.findByRole("button", { name: "Minimize Lists BIMBY" }, { timeout: 8000 }))
    expect(screen.queryByRole("dialog", { name: "Lists BIMBY" })).toBeNull()
    fireEvent.click(await screen.findByRole("button", { name: "Lists BIMBY" }, { timeout: 8000 }))
    expect(screen.getByRole("dialog", { name: "Lists BIMBY" })).toBeTruthy()
  })

  it("gives each list its own chat, and NEW starts another", async () => {
    render(<><ListsHelperKey listId="a" /><ListsBimbyHost /></>)
    fireEvent.click(screen.getByRole("button", { name: "BIMBY" }))
    const box = await screen.findByRole("textbox", { name: "Message the Lists BIMBY" }, { timeout: 8000 })
    fireEvent.change(box, { target: { value: "help" } })
    fireEvent.keyDown(box, { key: "Enter" })
    const first = useListsBimbyWindow.getState().chatId
    fireEvent.click(screen.getByRole("button", { name: /NEW/ }))
    const second = useListsBimbyWindow.getState().chatId
    expect(second).not.toBe(first)
    act(() => useListsBimbyWindow.getState().openFor("b"))
    expect(useListsBimbyWindow.getState().chatId).not.toBe(first)
    act(() => useListsBimbyWindow.getState().openFor("a"))
    expect(useListsBimbyWindow.getState().chatId).toBe(first)
  })
})
