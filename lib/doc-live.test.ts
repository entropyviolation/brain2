import { describe, expect, it } from "vitest"
import { applyLiveFormats } from "@/lib/doc-live"

function page(html: string, offset?: number): HTMLDivElement {
  const root = document.createElement("div")
  document.body.appendChild(root)
  root.innerHTML = html
  const text = root.querySelector("p")?.firstChild
  if (text && offset != null) {
    const range = document.createRange()
    range.setStart(text, offset)
    range.collapse(true)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)
  }
  return root
}

describe("live doc formats", () => {
  it("turns a finished wiki token into a link, even when the page does not exist", () => {
    const root = page("<p>See [[Compost]]</p>", "See [[Compost]]".length)
    applyLiveFormats(root, { titles: [] })
    const link = root.querySelector("a.docs-topic")
    expect(link?.getAttribute("data-topic")).toBe("Compost")
    expect(link?.textContent).toBe("Compost")
    root.remove()
  })

  it("makes a heading, a task, a tag, and a highlight from the marks just typed", () => {
    const heading = page("<p># Soil</p>", "# Soil".length)
    applyLiveFormats(heading)
    expect(heading.querySelector("h1")?.textContent).toBe("Soil")
    heading.remove()

    const task = page("<p>- [ ] Water</p>", "- [ ] Water".length)
    applyLiveFormats(task)
    expect(task.querySelector(".docs-tick")?.getAttribute("data-checked")).toBe("0")
    expect(task.querySelector("li")?.textContent).toContain("Water")
    task.remove()

    const tag = page("<p>In #soil </p>", "In #soil ".length)
    applyLiveFormats(tag)
    expect(tag.querySelector("a.docs-tag")?.getAttribute("data-tag")).toBe("soil")
    tag.remove()

    const mark = page("<p>The ==sun==</p>", "The ==sun==".length)
    applyLiveFormats(mark)
    expect(mark.querySelector("mark")?.textContent).toBe("sun")
    mark.remove()
  })

  it("links a known title when the word is finished, and not the page's own title", () => {
    const root = page("<p>Read Ada Lovelace </p>", "Read Ada Lovelace ".length)
    applyLiveFormats(root, { titles: ["Ada Lovelace", "Notes"], selfTitle: "Notes" })
    expect(root.querySelector("a.docs-topic")?.getAttribute("data-topic")).toBe("Ada Lovelace")
    root.remove()

    const self = page("<p>These Notes </p>", "These Notes ".length)
    applyLiveFormats(self, { titles: ["Notes"], selfTitle: "Notes" })
    expect(self.querySelector("a.docs-topic")).toBeNull()
    self.remove()
  })
})
