/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { DocumentEditor } from "@/components/Docs/DocumentEditor"
import { findRanges } from "./doc-find-bar"

function page(html: string) {
  const el = document.createElement("div")
  el.innerHTML = html
  document.body.appendChild(el)
  return el
}

describe("findRanges", () => {
  it("finds every match, ignoring case", () => {
    const el = page("<p>Marilyn met marilyn</p><p>MARILYN</p>")
    expect(findRanges(el, "marilyn").map((r) => r.toString())).toEqual(["Marilyn", "marilyn", "MARILYN"])
  })

  it("matches across inline marks inside one paragraph", () => {
    const el = page("<p>red <b>ap</b>ple</p>")
    const [r] = findRanges(el, "apple")
    expect(r.toString()).toBe("apple")
  })

  it("does not match across two paragraphs", () => {
    const el = page("<p>ap</p><p>ple</p>")
    expect(findRanges(el, "apple")).toHaveLength(0)
  })

  it("returns nothing for an empty query", () => {
    expect(findRanges(page("<p>x</p>"), "")).toHaveLength(0)
  })
})

describe("Cmd+F in the editor", () => {
  const realRects = Element.prototype.getClientRects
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
    })) as unknown as typeof window.matchMedia
    // jsdom lays nothing out; treat the editor as on screen.
    Element.prototype.getClientRects = () => [{}] as unknown as DOMRectList
  })
  afterEach(() => {
    cleanup()
    Element.prototype.getClientRects = realRects
  })

  it("opens the find bar, counts, steps and closes on Escape", async () => {
    render(<DocumentEditor docId="d1" value="<p>cat hat cat</p><p>Cat</p>" onChange={vi.fn()} />)
    const ev = fireEvent.keyDown(window, { key: "f", metaKey: true })
    expect(ev).toBe(false) // default prevented: the browser's own find stays shut
    const box = await screen.findByRole("textbox", { name: "Find in document" })
    expect(document.activeElement).toBe(box)
    fireEvent.change(box, { target: { value: "cat" } })
    expect(await screen.findByText("1 of 3")).toBeTruthy()
    fireEvent.keyDown(box, { key: "Enter" })
    expect(await screen.findByText("2 of 3")).toBeTruthy()
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true })
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true })
    expect(await screen.findByText("3 of 3")).toBeTruthy()
    fireEvent.change(box, { target: { value: "dog" } })
    expect(await screen.findByText("0 of 0")).toBeTruthy()
    await act(async () => {
      fireEvent.keyDown(box, { key: "Escape" })
    })
    expect(screen.queryByRole("search")).toBeNull()
  })
})

describe("findRanges match case", () => {
  it("only finds the same case when asked", () => {
    const el = document.createElement("div")
    el.innerHTML = "<p>Ada and ada</p>"
    document.body.appendChild(el)
    expect(findRanges(el, "Ada", { matchCase: true }).map((r) => r.toString())).toEqual(["Ada"])
    expect(findRanges(el, "Ada")).toHaveLength(2)
  })
})
