import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { DocumentEditor } from "@/components/Docs/DocumentEditor"

const realMatchMedia = window.matchMedia

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: false,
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

describe("Docs font menu", () => {
  it("paints each family by its own name and applies it to the kept selection", () => {
    render(
      <DocumentEditor
        docId="d1"
        value="<p>Hello there</p>"
        onChange={vi.fn()}
        documentFont="Nunito"
        onDocumentFontChange={vi.fn()}
      />,
    )
    const surface = screen.getByRole("textbox", { name: "Document" })
    const text = surface.querySelector("p")!.firstChild!
    const range = document.createRange()
    range.setStart(text, 0)
    range.setEnd(text, 5)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)
    act(() => {
      document.dispatchEvent(new Event("selectionchange"))
    })
    fireEvent.click(screen.getByRole("button", { name: "Font Nunito" }))
    const roboto = screen.getByRole("option", { name: "Roboto" })
    const lora = screen.getByRole("option", { name: "Lora" })
    expect(roboto.textContent).toBe("Roboto")
    expect(lora.textContent).toBe("Lora")
    fireEvent.click(roboto)
    expect(surface.innerHTML).toMatch(/Roboto/)
    expect(surface.textContent).toContain("Hello")
  })

  it("whole page clears inline families", () => {
    const onFont = vi.fn()
    render(
      <DocumentEditor
        docId="d1"
        value='<p><span style="font-family: Nunito, sans-serif">Hello</span></p>'
        onChange={vi.fn()}
        documentFont="Nunito"
        onDocumentFontChange={onFont}
      />,
    )
    fireEvent.click(screen.getByRole("button", { name: "Font Nunito" }))
    fireEvent.click(screen.getByRole("radio", { name: "Whole page" }))
    fireEvent.click(screen.getByRole("option", { name: "Lora" }))
    expect(onFont).toHaveBeenCalledWith("Lora")
    expect(screen.getByRole("textbox", { name: "Document" }).innerHTML).not.toMatch(/font-family/i)
  })
})
