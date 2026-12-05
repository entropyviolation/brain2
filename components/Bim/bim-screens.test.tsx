import { describe, it, expect, beforeEach, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { resetAllStores } from "@/tests/test-utils"
import { useBimChatStore } from "@/lib/ingest/bim-chat"
import { useBimLlmMode } from "@/lib/ingest/bim-switchboard"
import { BIM_PING } from "@/lib/ingest/bim"
import { BimPhoneScreen } from "@/components/Bim/phone/bim-phone"
import { BimConsole, clock } from "@/components/Bim/console/bim-console"
import { BimKey, BIM_CHAT_OPEN_KEY } from "@/components/Bim/bim-key"
import { useLookup } from "@/lib/learn-bimby/lookup"

describe("BIM Chat screens", () => {
  beforeEach(() => {
    resetAllStores()
    // Grammar only: a model on this machine would make each turn wait on it, and turns run one after another.
    useBimLlmMode.setState({ on: false })
    useBimChatStore.setState({ lines: [], busy: false, queued: 0 })
  })

  it("phone terminal sends a line and shows BIM's reply", async () => {
    render(<BimPhoneScreen />)
    fireEvent.change(screen.getByLabelText("Message BIM"), { target: { value: "ping" } })
    fireEvent.click(screen.getByRole("button", { name: "Send" }))
    await waitFor(() => expect(screen.getByText(BIM_PING)).toBeTruthy())
    expect(screen.getByText("ping")).toBeTruthy()
  })

  it("answer keys sit in the chat, and a digit stays typed", async () => {
    useBimChatStore.setState({
      lines: [{ id: "q", at: new Date().toISOString(), who: "bim", text: "Which?", choices: [{ label: "Milk", text: "1" }, { label: "Eggs", text: "2" }] }],
      busy: false,
    })
    render(<BimConsole open onOpenChange={() => {}} />)
    expect(screen.queryByRole("button", { name: "CLR" })).toBeNull()
    const log = screen.getByRole("log")
    const box = screen.getByLabelText("Message BIM")
    expect(within(log).getByRole("button", { name: /Eggs/ })).toBeTruthy()
    expect(within(box.parentElement!).queryByRole("button", { name: /Eggs/ })).toBeNull()
    fireEvent.keyDown(box, { key: "2" })
    fireEvent.change(box, { target: { value: "2 just sitting" } })
    expect((box as HTMLTextAreaElement).value).toBe("2 just sitting")
    fireEvent.click(within(log).getByRole("button", { name: /Eggs/ }))
    await waitFor(() => expect(screen.getAllByText("2").length).toBeGreaterThan(0))
    fireEvent.click(screen.getByRole("button", { name: /^actions/ }))
    expect(screen.getByText(/PLANNED — NOT CONNECTED YET/)).toBeTruthy()
    // GRAPH is live: BIM's memory, with the search to graph any item.
    fireEvent.click(screen.getByRole("button", { name: /^graph/ }))
    expect(screen.getByLabelText("Find any item to graph")).toBeTruthy()
  })

  it("console stamp is the time today and adds the date on another day", () => {
    const now = new Date(2026, 10, 10, 15, 0)
    const today = clock(new Date(2026, 10, 10, 9, 5).toISOString(), now)
    expect(today).not.toContain("·")
    expect(clock(new Date(2026, 10, 9, 9, 5).toISOString(), now)).toBe(`${new Date(2026, 10, 9).toLocaleDateString([], { month: "short", day: "numeric" })} · ${today}`)
    expect(clock(new Date(2025, 10, 9, 9, 5).toISOString(), now)).toContain("2025")
  })

  it("console quick row has no gm key, and minimize sits with close", () => {
    render(<BimConsole open onOpenChange={() => {}} onMinimize={() => {}} />)
    const quick = screen.getByLabelText("Quick commands")
    expect(within(quick).queryByRole("button", { name: /^gm$/i })).toBeNull()
    expect(within(quick).getByRole("button", { name: /^undo$/i })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Minimize BIM Chat" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Close BIM Chat" })).toBeTruthy()
  })

  it("your line has plain redo and Google icons; Google opens a search and the next paste is learned", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null)
    useLookup.setState({ target: null })
    useBimChatStore.setState({ lines: [{ id: "y", at: new Date().toISOString(), who: "you", text: "what is a heat pump?" }], busy: false })
    render(<BimConsole open onOpenChange={() => {}} />)
    const log = screen.getByRole("log")
    const redo = within(log).getByRole("button", { name: "Send this again" })
    expect(redo.className).toBe("bim-line-icon")
    fireEvent.click(within(log).getByRole("button", { name: "Search Google for this line" }))
    expect(open).toHaveBeenCalledWith("https://www.google.com/search?q=what%20is%20a%20heat%20pump%3F", "_blank", "noopener,noreferrer")
    expect(useLookup.getState().target?.query).toBe("what is a heat pump?")
    expect(await screen.findByText(/paste what you learned/)).toBeTruthy()
    const box = screen.getByLabelText("Message BIM")
    fireEvent.change(box, { target: { value: "A heat pump is a device that moves heat from one place to another.\n- Compressor: raises the pressure of the refrigerant." } })
    fireEvent.keyDown(box, { key: "Enter" })
    await waitFor(() => expect(screen.getByText(/^Learned: Heat pump\./)).toBeTruthy(), { timeout: 8000 })
    expect(screen.getByText(/learned from Google: what is a heat pump\?/)).toBeTruthy()
    expect(useLookup.getState().target).toBeNull()
    open.mockRestore()
  })

  it("console Enter sends", async () => {
    render(<BimConsole open onOpenChange={() => {}} />)
    const box = screen.getByLabelText("Message BIM")
    fireEvent.change(box, { target: { value: "ping" } })
    fireEvent.keyDown(box, { key: "Enter" })
    await waitFor(() => expect(screen.getByText(BIM_PING)).toBeTruthy())
  })

  it("Cmd/Ctrl-J opens BIM Chat and closes it again; Shift, Alt and key repeat stay free", async () => {
    render(<BimKey />)
    fireEvent.keyDown(window, { key: "j", metaKey: true, repeat: true })
    fireEvent.keyDown(window, { key: "j", metaKey: true, shiftKey: true })
    fireEvent.keyDown(window, { key: "j", ctrlKey: true, altKey: true })
    expect(screen.queryByLabelText("Message BIM")).toBeNull()

    fireEvent.keyDown(window, { key: "j", metaKey: true })
    await waitFor(() => expect(screen.getByLabelText("Message BIM")).toBeTruthy())

    fireEvent.keyDown(window, { key: "J", ctrlKey: true })
    await waitFor(() => expect(screen.queryByLabelText("Message BIM")).toBeNull())
  })

  it("phone bar key comes back open after a relaunch, until it is closed", async () => {
    localStorage.removeItem(BIM_CHAT_OPEN_KEY)
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }))
    try {
      const first = render(<BimKey phoneBar="k" />)
      fireEvent.click(screen.getByRole("button", { name: "BIM Chat" }))
      await waitFor(() => expect(screen.getByLabelText("Message BIM")).toBeTruthy())
      expect(localStorage.getItem(BIM_CHAT_OPEN_KEY)).toBe("1")
      first.unmount()

      render(<BimKey phoneBar="k" />)
      await waitFor(() => expect(screen.getByLabelText("Message BIM")).toBeTruthy())
      fireEvent.click(screen.getByRole("button", { name: "Close BIM Chat" }))
      expect(localStorage.getItem(BIM_CHAT_OPEN_KEY)).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
