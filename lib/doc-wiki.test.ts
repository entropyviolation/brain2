import { describe, expect, it } from "vitest"
import {
  expandWikiSyntax,
  headingsInHtml,
  linkTitlesInHtml,
  plainTitleMentions,
  renameTopicInHtml,
  tagsInHtml,
  unlinkedMentions,
} from "@/lib/doc-wiki"

describe("doc wiki", () => {
  it("makes a link for a title that has no page, and an embed", () => {
    const html = expandWikiSyntax("<p>See [[Compost]] and ![[Garden#Beds|plot]] tomorrow.</p>")
    expect(html).toContain('data-topic="Compost"')
    expect(html).toContain("Compost")
    expect(html).toContain('class="docs-embed"')
    expect(html).toContain('data-topic="Garden"')
    expect(html).not.toContain("[[Compost]]")
  })

  it("leaves brackets inside code alone", () => {
    const html = expandWikiSyntax("<p><code>[[Garden]]</code> and [[Soil]]</p>")
    expect(html).toContain("<code>[[Garden]]</code>")
    expect(html).toContain('data-topic="Soil"')
  })

  it("rewrites a renamed title and keeps a hand-written alias", () => {
    const html = renameTopicInHtml(
      '<p><a class="docs-topic" data-topic="Garden" href="#topic:Garden">Garden</a> [[Garden|beds]]</p>',
      "Garden",
      "Greenhouse",
    )
    expect(html).toContain('data-topic="Greenhouse"')
    expect(html).toContain(">Greenhouse<")
    expect(html).toContain("[[Greenhouse|beds]]")
  })

  it("wraps a plain title and reports unlinked mentions", () => {
    const linked = linkTitlesInHtml("<p>Ada Lovelace wrote the note.</p>", ["Ada Lovelace"])
    expect(linked).toContain('data-topic="Ada Lovelace"')
    expect(linked).toContain("Ada Lovelace")
    expect(plainTitleMentions("<p>See the Greenhouse today.</p>", ["Greenhouse"])).toEqual(["Greenhouse"])
    expect(plainTitleMentions('<p><a class="docs-topic" data-topic="Greenhouse">Greenhouse</a></p>', ["Greenhouse"])).toEqual([])
    const mentions = unlinkedMentions(
      [
        { id: "g", title: "Greenhouse", html: "<p>glass</p>" },
        { id: "n", title: "Notes", html: "<p>The greenhouse needs water.</p>" },
      ],
      "g",
    )
    expect(mentions).toEqual([{ id: "n", title: "Notes" }])
  })

  it("reads headings and tags", () => {
    expect(headingsInHtml("<h1>Soil</h1><p>x</p><h2>Beds</h2>")).toEqual([
      { level: 1, text: "Soil" },
      { level: 2, text: "Beds" },
    ])
    expect(tagsInHtml('<p><a class="docs-tag" data-tag="soil">#soil</a> <a data-tag="soil">#soil</a></p>')).toEqual(["soil"])
  })
})
