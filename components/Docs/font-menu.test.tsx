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

  it("select all, then a font, changes the page font and clears inline families", () => {
    const onFont = vi.fn()
    render(
      <DocumentEditor
        docId="d1"
        value='<p><span style="font-family: Nunito, sans-serif">Hello</span></p><p>there</p>'
        onChange={vi.fn()}
        documentFont="Nunito"
        onDocumentFontChange={onFont}
      />,
    )
    const surface = screen.getByRole("textbox", { name: "Document" })
    select(surface, (r) => r.selectNodeContents(surface))
    fireEvent.click(screen.getByRole("button", { name: "Font Nunito" }))
    expect(screen.queryByRole("radio", { name: "Whole page" })).toBeNull()
    fireEvent.click(screen.getByRole("option", { name: "Lora" }))
    expect(onFont).toHaveBeenCalledWith("Lora")
    expect(surface.innerHTML).not.toMatch(/font-family/i)
  })

  it("a font at the caret styles the next letters, not the page", () => {
    const onFont = vi.fn()
    const onChange = vi.fn()
    render(
      <DocumentEditor docId="d1" value="<p>Hello</p>" onChange={onChange} documentFont="Nunito" onDocumentFontChange={onFont} />,
    )
    const surface = screen.getByRole("textbox", { name: "Document" })
    const text = surface.querySelector("p")!.firstChild!
    select(surface, (r) => {
      r.setStart(text, 5)
      r.collapse(true)
    })
    fireEvent.click(screen.getByRole("button", { name: "Font Nunito" }))
    fireEvent.click(screen.getByRole("option", { name: "Lora" }))
    expect(onFont).not.toHaveBeenCalled()
    const span = surface.querySelector("span")!
    expect(span.style.fontFamily).toMatch(/Lora/)
    expect(window.getSelection()!.getRangeAt(0).startContainer.parentElement).toBe(span)
    // Saved html never keeps the empty caret holder.
    const saved = onChange.mock.calls.at(-1)?.[0] as string
    expect(saved).not.toMatch(/\u200b/)
  })

  it("a typed size applies to the highlight", () => {
    render(<DocumentEditor docId="d1" value="<p>Hello there</p>" onChange={vi.fn()} documentFont="Nunito" />)
    const surface = screen.getByRole("textbox", { name: "Document" })
    const text = surface.querySelector("p")!.firstChild!
    select(surface, (r) => {
      r.setStart(text, 0)
      r.setEnd(text, 5)
    })
    const box = screen.getByRole("textbox", { name: "Font size" })
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: "22" } })
    fireEvent.keyDown(box, { key: "Enter" })
    const span = surface.querySelector("span")!
    expect(span.style.fontSize).toBe("22px")
    expect(span.textContent).toBe("Hello")
  })

  it("Larger steps the highlight each press, and the box follows", () => {
    render(<DocumentEditor docId="d1" value="<p>Hello there</p>" onChange={vi.fn()} documentFont="Nunito" />)
    const surface = screen.getByRole("textbox", { name: "Document" })
    const text = surface.querySelector("p")!.firstChild!
    select(surface, (r) => {
      r.setStart(text, 0)
      r.setEnd(text, 5)
    })
    const larger = screen.getByRole("button", { name: "Larger" })
    fireEvent.click(larger)
    act(() => {
      document.dispatchEvent(new Event("selectionchange"))
    })
    fireEvent.click(larger)
    expect(surface.querySelector("span")!.style.fontSize).toBe("20px")
    expect((screen.getByRole("textbox", { name: "Font size" }) as HTMLInputElement).value).toBe("20")
  })
})

function select(surface: HTMLElement, set: (r: Range) => void) {
  const range = document.createRange()
  set(range)
  const sel = window.getSelection()!
  sel.removeAllRanges()
  sel.addRange(range)
  act(() => {
    document.dispatchEvent(new Event("selectionchange"))
  })
  void surface
}
