import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { DocumentEditor } from "@/components/Docs/DocumentEditor"

const realMatchMedia = window.matchMedia

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("max-width: 767px"),
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia
  document.execCommand = vi.fn(() => true)
  document.queryCommandState = vi.fn(() => false)
})

afterEach(() => {
  cleanup()
  window.matchMedia = realMatchMedia
})

function mount(onFont = vi.fn(), onChange = vi.fn()) {
  render(
    <DocumentEditor
      docId="d1"
      value='<p>one <span style="font-family: &quot;Lora&quot;, sans-serif">two</span></p><h2 style="font-family: Lora">three</h2>'
      onChange={onChange}
      documentFont="Merriweather"
      onDocumentFontChange={onFont}
    />,
  )
  const surface = screen.getByRole("textbox", { name: "Document" })
  return { surface, onFont, onChange }
}

describe("Docs phone format bar", () => {
  it("hides the wrapped desktop toolbar and docks the bar on focus", () => {
    const { surface } = mount()
    expect(document.querySelector(".docs-editor-toolbar")).toBeNull()
    expect(document.querySelector(".docs-pbar")).toBeNull()
    fireEvent.focus(surface)
    expect(screen.getByRole("toolbar", { name: "Formatting" })).toBeTruthy()
  })

  it("Select all selects only the page", () => {
    const { surface } = mount()
    fireEvent.focus(surface)
    fireEvent.click(screen.getByRole("button", { name: "Select all" }))
    expect(window.getSelection()?.toString()).toBe(surface.textContent)
  })

  it("Whole doc font clears every inline family and sets the page font", () => {
    const { surface, onFont } = mount()
    fireEvent.focus(surface)
    fireEvent.click(screen.getByRole("button", { name: "Text style, font and size" }))
    fireEvent.click(screen.getByRole("radio", { name: "Whole doc" }))
    fireEvent.click(screen.getByRole("option", { name: "Roboto" }))
    expect(onFont).toHaveBeenCalledWith("Roboto")
    expect(surface.innerHTML).not.toMatch(/font-family/)
  })

  it("size applies to the kept selection after the page lost focus", () => {
    const { surface, onChange } = mount()
    fireEvent.focus(surface)
    const p = surface.querySelector("p")!
    const range = document.createRange()
    range.setStart(p.firstChild!, 0)
    range.setEnd(p.firstChild!, 3)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)
    act(() => {
      document.dispatchEvent(new Event("selectionchange"))
    })
    fireEvent.click(screen.getByRole("button", { name: "Text style, font and size" }))
    // The tap moved the selection out of the page, as iOS does.
    sel.removeAllRanges()
    fireEvent.click(screen.getByRole("button", { name: "Larger" }))
    expect(p.innerHTML).toMatch(/<span style="font-size: \d+px;">one<\/span>/)
    expect(onChange).toHaveBeenCalled()
  })

  it("stays up through a blur its own tap caused, and rides the keycap deck", () => {
    const { surface } = mount()
    fireEvent.focus(surface)
    const bar = document.querySelector(".docs-pbar")!
    expect(bar.hasAttribute("data-m-kb-companion")).toBe(true)
    fireEvent.pointerDown(screen.getByRole("button", { name: "Bold" }))
    fireEvent.blur(surface)
    expect(document.querySelector(".docs-pbar")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Hide keyboard" }).hasAttribute("data-m-kb-leave")).toBe(true)
    fireEvent.click(screen.getByRole("button", { name: "Hide keyboard" }))
    expect(document.querySelector(".docs-pbar")).toBeNull()
  })
})
