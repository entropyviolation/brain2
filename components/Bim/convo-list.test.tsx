import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { act, fireEvent, render, screen } from "@testing-library/react"
import { resetAllStores } from "@/tests/test-utils"
import { setConvoTitler, useBimChatStore } from "@/lib/ingest/bim-chat"
import { ConvoKeys, ConvoList, isNewChatKey } from "./convo-list"

const line = (id: string, at: string, who: "you" | "bim", text: string) => ({ id, at, who, text })

describe("BIM chat list", () => {
  beforeEach(() => {
    resetAllStores()
    setConvoTitler(async () => null)
    useBimChatStore.setState({
      lines: [],
      openId: "open",
      openStartedAt: "",
      openMeta: { title: "" },
      busy: false,
      queued: 0,
      past: [
        { id: "old", title: "Store run", titleBy: "ai", startedAt: "2026-11-22T01:00:00.000Z", lines: [line("o1", "2026-11-22T01:04:00.000Z", "you", "have to go to the store tomorrow")] },
        { id: "recent", title: "My name", titleBy: "ai", startedAt: "2026-11-24T08:00:00.000Z", lines: [line("r1", "2026-11-24T11:00:00.000Z", "you", "what is my name?")] },
      ],
    })
  })
  afterEach(() => setConvoTitler(null))

  it("lists a fresh New chat on top, then chats by last message", () => {
    render(<ConvoList onDone={() => {}} />)
    const titles = [...document.querySelectorAll(".bim-convo-title")].map((n) => n.textContent)
    expect(titles).toEqual(["New chat", "My name", "Store run"])
  })

  it("rename keeps your name; Esc leaves it", () => {
    render(<ConvoList onDone={() => {}} />)
    fireEvent.click(screen.getByRole("button", { name: 'Rename "Store run"' }))
    const box = screen.getByLabelText("Chat name")
    fireEvent.change(box, { target: { value: "Groceries" } })
    fireEvent.keyDown(box, { key: "Enter" })
    expect(useBimChatStore.getState().past.find((c) => c.id === "old")).toMatchObject({ title: "Groceries", titleBy: "you" })
    expect(screen.getByText("Groceries")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: 'Rename "Groceries"' }))
    fireEvent.change(screen.getByLabelText("Chat name"), { target: { value: "nope" } })
    fireEvent.keyDown(screen.getByLabelText("Chat name"), { key: "Escape" })
    expect(useBimChatStore.getState().past.find((c) => c.id === "old")!.title).toBe("Groceries")
  })

  it("chats key counts every chat with lines and is never disabled", () => {
    render(<ConvoKeys showing={false} setShowing={() => {}} />)
    const key = screen.getByRole("button", { name: /chats/ }) as HTMLButtonElement
    expect(key.textContent).toBe("chats 2")
    expect(key.disabled).toBe(false)
  })

  it("asks before a chat goes: cancel keeps it, archive stays in search, delete removes it", () => {
    render(<ConvoList onDone={() => {}} />)
    fireEvent.click(screen.getByRole("button", { name: 'Delete "Store run"' }))
    expect(screen.getByRole("group", { name: "Are you sure?" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    expect(useBimChatStore.getState().past.find((c) => c.id === "old")).toBeTruthy()
    expect(screen.queryByRole("group", { name: "Are you sure?" })).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: 'Delete "Store run"' }))
    fireEvent.click(screen.getByRole("button", { name: "Archive this chat" }))
    expect(screen.queryByText("Store run")).toBeNull()
    expect(useBimChatStore.getState().past.find((c) => c.id === "old")?.archived).toBe(true)
    fireEvent.change(screen.getByRole("searchbox", { name: "Search chats" }), { target: { value: "store" } })
    expect(screen.getByText("Store run")).toBeTruthy()
    expect(screen.getByText(/· archived/)).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: 'Delete "Store run"' }))
    fireEvent.click(screen.getByRole("button", { name: "Delete this chat" }))
    fireEvent.change(screen.getByRole("searchbox", { name: "Search chats" }), { target: { value: "store" } })
    expect(screen.queryByText("Store run")).toBeNull()
    expect(useBimChatStore.getState().past.find((c) => c.id === "old")).toBeUndefined()
  })

  it("archived chats sit under their own shelf; restore brings one back without opening it", () => {
    useBimChatStore.getState().archiveConvo("old")
    render(<ConvoList onDone={() => {}} />)
    expect(screen.queryByText("Store run")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "archived 1" }))
    expect(screen.getByText("Store run")).toBeTruthy()
    expect(screen.queryByText("My name")).toBeNull()
    // An archived chat is only asked about delete.
    fireEvent.click(screen.getByRole("button", { name: 'Delete "Store run"' }))
    expect(screen.queryByRole("button", { name: "Archive this chat" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    fireEvent.click(screen.getByRole("button", { name: 'Restore "Store run"' }))
    expect(useBimChatStore.getState().past.find((c) => c.id === "old")?.archived).toBeUndefined()
    expect(useBimChatStore.getState().openId).toBe("open")
    // The shelf is empty, so the list is back with the chat in it.
    expect(screen.queryByRole("button", { name: /^archived/ })).toBeNull()
    expect(screen.getByText("Store run")).toBeTruthy()
  })

  it("⌘N / Ctrl+N starts a new chat like ＋ new; Shift, Option and a held key do not", () => {
    useBimChatStore.setState({ lines: [line("n1", "2026-11-25T09:00:00.000Z", "you", "hello")] })
    let shown = true
    let focused = 0
    render(<ConvoKeys showing setShowing={(on) => (shown = on)} onNew={() => focused++} />)
    const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
    const mod = mac ? { metaKey: true } : { ctrlKey: true }
    fireEvent.keyDown(window, { key: "n", shiftKey: true, ...mod })
    fireEvent.keyDown(window, { key: "n", repeat: true, ...mod })
    fireEvent.keyDown(window, { key: "n" })
    expect(useBimChatStore.getState().lines).toHaveLength(1)
    const ev = new KeyboardEvent("keydown", { key: "n", bubbles: true, cancelable: true, ...mod })
    act(() => {
      window.dispatchEvent(ev)
    })
    expect(ev.defaultPrevented).toBe(true)
    expect(useBimChatStore.getState().lines).toHaveLength(0)
    expect(useBimChatStore.getState().past.some((c) => c.lines.some((l) => l.id === "n1"))).toBe(true)
    expect(shown).toBe(false)
    expect(focused).toBe(1)
    expect(isNewChatKey({ key: "N", metaKey: false, ctrlKey: false, shiftKey: false, altKey: true, repeat: false, ...mod })).toBe(false)
  })
})
