import { describe, expect, it } from "vitest"
import { buildTopicGraph, linksOut, linkedFrom, parseWikiInner, topicRefsInHtml } from "@/lib/doc-topics"

describe("doc topics", () => {
  it("reads a wiki title, an alias, and a typed link", () => {
    expect(parseWikiInner("Garden")).toEqual({ title: "Garden", alias: "Garden", heading: "" })
    expect(parseWikiInner("Garden|the beds")).toEqual({ title: "Garden", alias: "the beds", heading: "" })
    expect(parseWikiInner("part of::Garden|beds")).toEqual({ title: "Garden", alias: "beds", heading: "" })
    expect(parseWikiInner("Garden#Soil|beds")).toEqual({ title: "Garden", alias: "beds", heading: "Soil" })
    expect(parseWikiInner("#Soil")).toEqual({ title: "", alias: "Soil", heading: "Soil" })
    expect(parseWikiInner("  ")).toBeNull()
  })

  it("finds raw brackets and saved topic anchors", () => {
    const html = `<p>See [[Garden|beds]] and <a data-topic="Soil &amp; beds" href="#topic:Soil%20%26%20beds">soil</a>.</p>`
    expect(topicRefsInHtml(html).map((r) => r.title)).toEqual(["Soil & beds", "Garden"])
  })

  it("links a page to a name that has no page, and to every page that shares a title", () => {
    const graph = buildTopicGraph([
      { id: "a", title: "Notes", html: "<p>[[Garden]] and [[Soil]]</p>" },
      { id: "b", title: "Garden", html: "<p>beds</p>" },
      { id: "c", title: "Garden", html: "<p>also</p>" },
    ])
    const fromA = graph.links.filter((l) => l.from === "a").map((l) => l.to).sort()
    expect(fromA).toEqual(["b", "c", "name:soil"])
    expect(graph.nodes.find((n) => n.id === "name:soil")?.kind).toBe("name")
    expect(graph.links.some((l) => l.from === "a" && l.to === "a")).toBe(false)
  })

  it("puts the greenhouse nearer the garden than the kitchen", () => {
    const graph = buildTopicGraph([
      { id: "g", title: "Garden", html: "<p>soil plants compost beds soil plants</p>" },
      { id: "h", title: "Greenhouse", html: "<p>soil plants glass seedlings soil plants</p>" },
      { id: "k", title: "Kitchen", html: "<p>stove bread oven supper stove bread</p>" },
    ])
    const touch = (id: string) => graph.near.filter((n) => n.a === id || n.b === id).map((n) => (n.a === id ? n.b : n.a))
    expect(touch("g")).toContain("h")
    expect(touch("g")).not.toContain("k")
  })

  it("lists links out and pages that name this one", () => {
    const docs = [
      { id: "a", title: "Notes", html: "<p>[[Garden]]</p>" },
      { id: "b", title: "Garden", html: "<p>[[Notes|the notes]] and [[Compost]]</p>" },
    ]
    expect(linksOut(docs, "b")).toEqual([
      { id: "a", title: "Notes" },
      { id: null, title: "Compost" },
    ])
    expect(linkedFrom(docs, "b")).toEqual([{ id: "a", title: "Notes" }])
  })
})
