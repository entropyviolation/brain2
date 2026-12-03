import { describe, expect, it } from "vitest"
import { documentToMarkdown, documentsToMarkdown, htmlToMarkdown, markdownFileName } from "@/lib/doc-markdown"
import { buildPrintableDocumentsHtml } from "@/lib/doc-export"

describe("doc markdown export", () => {
  it("writes wiki links, tasks, callouts, tags, and tables", () => {
    const md = htmlToMarkdown(
      [
        "<h2>Beds</h2>",
        '<p>See <a class="docs-topic" data-topic="Garden" href="#topic:Garden">the beds</a> and <a class="docs-tag" data-tag="soil">#soil</a>.</p>',
        '<ul class="docs-checks"><li class="docs-check"><span class="docs-tick" data-checked="1"></span>Water</li></ul>',
        '<blockquote class="docs-callout" data-callout="note"><p><strong>Remember</strong></p><p>The gate.</p></blockquote>',
        '<aside class="docs-embed" data-topic="Soil"><span class="docs-embed-title">Soil</span></aside>',
        "<table><tr><td>A</td><td>B</td></tr><tr><td>1</td><td>2</td></tr></table>",
        "<p><mark>sun</mark></p>",
      ].join(""),
    )
    expect(md).toContain("## Beds")
    expect(md).toContain("[[Garden|the beds]]")
    expect(md).toContain("#soil")
    expect(md).toContain("- [x] Water")
    expect(md).toContain("> [!note] Remember")
    expect(md).toContain("> The gate.")
    expect(md).toContain("![[Soil]]")
    expect(md).toContain("| A | B |")
    expect(md).toContain("==sun==")
  })

  it("names a file from the title and bundles several pages", () => {
    expect(markdownFileName("Q3 / plan")).toBe("Q3 plan.md")
    const one = documentToMarkdown("Garden", "<p>Soil</p>")
    expect(one.startsWith("# Garden\n\nSoil")).toBe(true)
    const many = documentsToMarkdown([
      { title: "Garden", html: "<p>Soil</p>", folder: "Home" },
      { title: "Notes", html: "<p>Hello</p>" },
    ])
    expect(many).toContain("# Garden")
    expect(many).toContain("Folder: Home")
    expect(many).toContain("# Notes")
    expect(many).toContain("---")
  })

  it("prints several documents with a page break", () => {
    const html = buildPrintableDocumentsHtml([
      { title: "Garden", html: "<p>Soil</p>" },
      { title: "Notes", html: "<p>Hello</p>" },
    ])
    expect(html).toContain("Garden")
    expect(html).toContain("Notes")
    expect(html).toContain("page-break-before")
  })
})
