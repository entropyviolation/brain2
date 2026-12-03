/**
 * components/Mobile/keyboard/mobile-keyboard.test.tsx — The deck types into the field.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { useState } from "react"
import { describe, expect, it, vi } from "vitest"
import { DECK_CLOSE_LOG_KEY, MobileKeyboard } from "./mobile-keyboard"

function Note() {
  const [value, setValue] = useState("")
  return (
    <>
      <label>
        Note
        <input aria-label="Note" autoCapitalize="none" value={value} onChange={(event) => setValue(event.target.value)} />
      </label>
      <MobileKeyboard />
    </>
  )
}

function press(name: string) {
  fireEvent.pointerDown(screen.getByRole("button", { name }))
}

/** A chat box whose parent can draw it again (a new element, same label), and a Send key beside it. */
function Chat({ round, gone }: { round: number; gone?: boolean }) {
  const [value, setValue] = useState("")
  return (
    <div role="dialog" aria-label="BIM Chat">
      {gone ? null : <textarea key={round} aria-label="Message BIM" value={value} onChange={(event) => setValue(event.target.value)} />}
      <button type="button" onClick={() => setValue("")}>
        Send
      </button>
      <MobileKeyboard />
    </div>
  )
}

/** A chat with a conversation list whose row is gone once picked, as BIM Chat's drawer does. */
function Picker() {
  const [picked, setPicked] = useState(false)
  return (
    <div role="dialog" aria-label="BIM Chat">
      <textarea aria-label="Message BIM" />
      {picked ? null : (
        <button type="button" onPointerDown={() => setPicked(true)}>
          Sprouts Location
        </button>
      )}
      <MobileKeyboard />
    </div>
  )
}

describe("MobileKeyboard", () => {
  it("types a capital, deletes it, and hides the system keyboard", () => {
    render(<Note />)
    const note = screen.getByLabelText("Note")
    act(() => note.focus())
    expect(screen.getByRole("group", { name: "Keyboard" })).toBeInTheDocument()
    expect(note).toHaveAttribute("inputmode", "none")
    press("n")
    expect(note).toHaveValue("n")
    press("shift")
    press("n")
    expect(note).toHaveValue("nN")
    press("delete")
    expect(note).toHaveValue("n")
    press("numbers")
    press("1")
    expect(note).toHaveValue("n1")
  })

  it("hides when the field blurs", async () => {
    render(<Note />)
    const note = screen.getByLabelText("Note")
    act(() => note.focus())
    press("hide keyboard")
    await waitFor(() => {
      expect(screen.queryByRole("group", { name: "Keyboard" })).toBeNull()
    })
    expect(note).not.toHaveAttribute("inputmode")
  })

  it("gives a tap between caps to a key instead of dropping it", () => {
    render(<Note />)
    const note = screen.getByLabelText("Note")
    act(() => note.focus())
    const row = screen.getByRole("button", { name: "q" }).parentElement as HTMLElement
    fireEvent.pointerDown(row)
    expect(note).toHaveValue("q")
  })

  it("keeps the deck up through a blur nobody asked for, and a key brings the field back", async () => {
    render(<Note />)
    const note = screen.getByLabelText("Note")
    act(() => note.focus())
    act(() => note.blur())
    await act(() => new Promise((done) => setTimeout(done, 20)))
    expect(screen.getByRole("group", { name: "Keyboard" })).toBeInTheDocument()
    press("n")
    expect(note).toHaveFocus()
    expect(note).toHaveValue("n")
  })

  it("keeps deck taps away from document listeners, so a popup does not read them as outside taps", () => {
    render(<Note />)
    act(() => screen.getByLabelText("Note").focus())
    const heard = vi.fn()
    document.addEventListener("pointerdown", heard)
    fireEvent.pointerDown(screen.getByRole("button", { name: "q" }))
    document.removeEventListener("pointerdown", heard)
    expect(heard).not.toHaveBeenCalled()
  })

  it("closes after the grace moment when the user taps away from the field", async () => {
    render(<Note />)
    const note = screen.getByLabelText("Note")
    act(() => note.focus())
    fireEvent.pointerDown(document.body)
    act(() => note.blur())
    await waitFor(() => {
      expect(screen.queryByRole("group", { name: "Keyboard" })).toBeNull()
    })
  })

  it("types on in the copy a re-render draws in the field's place, and keeps the deck up", async () => {
    const view = render(<Chat round={1} />)
    act(() => screen.getByLabelText("Message BIM").focus())
    press("h")
    view.rerender(<Chat round={2} />)
    await act(() => new Promise((done) => setTimeout(done, 20)))
    press("i")
    const box = screen.getByLabelText("Message BIM")
    expect(screen.getByRole("group", { name: "Keyboard" })).toBeInTheDocument()
    expect(box).toHaveFocus()
    expect(box).toHaveValue("Hi")
  })

  it("keeps the deck when a tap on Send beside the field takes focus", async () => {
    render(<Chat round={1} />)
    const box = screen.getByLabelText("Message BIM")
    act(() => box.focus())
    press("h")
    fireEvent.pointerUp(screen.getByRole("group", { name: "Keyboard" }))
    await act(() => new Promise((done) => setTimeout(done, 120)))
    const send = screen.getByRole("button", { name: "Send" })
    fireEvent.pointerDown(send)
    act(() => send.focus())
    await act(() => new Promise((done) => setTimeout(done, 400)))
    expect(screen.getByRole("group", { name: "Keyboard" })).toBeInTheDocument()
    expect(box).toHaveFocus()
  })

  it("closes once the field is gone for good, and notes why", async () => {
    localStorage.removeItem(DECK_CLOSE_LOG_KEY)
    const view = render(<Chat round={1} />)
    const box = screen.getByLabelText("Message BIM")
    act(() => box.focus())
    view.rerender(<Chat round={1} gone />)
    press("h")
    await waitFor(() => {
      expect(screen.queryByRole("group", { name: "Keyboard" })).toBeNull()
    })
    expect(localStorage.getItem(DECK_CLOSE_LOG_KEY)).toContain("field removed")
  })

  it("keeps the deck when a picked row in the same pop-up is gone by the blur", async () => {
    render(<Picker />)
    const box = screen.getByLabelText("Message BIM")
    act(() => box.focus())
    const row = screen.getByRole("button", { name: "Sprouts Location" })
    fireEvent.pointerDown(row)
    act(() => box.blur())
    await act(() => new Promise((done) => setTimeout(done, 500)))
    expect(screen.getByRole("group", { name: "Keyboard" })).toBeInTheDocument()
  })
})
