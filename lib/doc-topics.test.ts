import { describe, expect, it } from "vitest"
import {
  backlinkContexts,
  blocksOfHtml,
  buildTopicGraph,
  docTags,
  filterTopicGraph,
  groupInks,
  inboundCounts,
  linksOut,
  linkedFrom,
  localTopicGraph,
  matchesTopicQuery,
  parseWikiInner,
  snippetAround,
  timelapseOrder,
  topicRefsInHtml,
  unlinkedContexts,
} from "@/lib/doc-topics"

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

  it("counts a repeated link, like Obsidian's resolvedLinks", () => {
    const graph = buildTopicGraph([
      { id: "a", title: "Notes", html: "<p>[[Garden]] then [[Garden|beds]]</p><p>[[Garden]]</p>" },
      { id: "b", title: "Garden", html: "<p>[[Garden]] names itself</p>" },
    ])
    expect(graph.links).toEqual([{ from: "a", to: "b", count: 3 }])
    expect(inboundCounts(graph).get("b")).toBe(3)
  })

  it("cuts a page into blocks and a long block around the mention", () => {
    expect(blocksOfHtml("<p>one</p><p> </p><li>two</li><h2>three</h2>")).toHaveLength(3)
    const long = `${"x ".repeat(200)}Garden ${"y ".repeat(200)}`
    const cut = snippetAround(long, long.indexOf("Garden"), 60)
    expect(cut).toContain("Garden")
    expect(cut.startsWith("…")).toBe(true)
    expect(cut.endsWith("…")).toBe(true)
  })

  it("gives the paragraph that holds each backlink", () => {
    const docs = [
      { id: "g", title: "Garden", html: "<p>beds</p>" },
      { id: "a", title: "Ada Lovelace", html: "<p>Nothing here.</p><p>She dug the [[Garden|beds]] in May.</p>" },
      { id: "c", title: "Carl Jung", html: "<p>The [[Garden]] again.</p><p>And the [[Garden]].</p>" },
    ]
    const ctx = backlinkContexts(docs, "g")
    expect(ctx.map((c) => [c.id, c.count])).toEqual([["c", 2], ["a", 1]])
    expect(ctx[1]!.snippets).toEqual(["She dug the beds in May."])
  })

  it("finds unlinked mentions, not linked ones or words inside other links", () => {
    const docs = [
      { id: "g", title: "Garden", html: "<p>beds</p>" },
      { id: "a", title: "Ada Lovelace", html: "<p>The garden was wet.</p><p>A [[Garden]] link.</p><p>gardening</p>" },
      { id: "c", title: "Carl Jung", html: '<p><a data-topic="Kitchen garden">Kitchen garden</a> only.</p>' },
    ]
    const ctx = unlinkedContexts(docs, "g")
    expect(ctx).toEqual([{ id: "a", title: "Ada Lovelace", count: 1, snippets: ["The garden was wet."] }])
    expect(unlinkedContexts([{ id: "u", title: "Up", html: "" }, { id: "b", title: "B", html: "<p>up</p>" }], "u")).toEqual([])
  })

  it("keeps the local graph within the depth asked", () => {
    const graph = buildTopicGraph([
      { id: "a", title: "A page", html: "<p>[[B page]]</p>" },
      { id: "b", title: "B page", html: "<p>[[C page]]</p>" },
      { id: "c", title: "C page", html: "<p>[[D page]]</p>" },
      { id: "d", title: "D page", html: "<p>end</p>" },
    ])
    expect(localTopicGraph(graph, "b", 1).nodes.map((n) => n.id).sort()).toEqual(["a", "b", "c"])
    expect(localTopicGraph(graph, "b", 2).nodes.map((n) => n.id).sort()).toEqual(["a", "b", "c", "d"])
    expect(localTopicGraph(graph, "zzz", 2).nodes).toEqual([])
  })

  it("reads saved and raw tags, and matches a query with #tags and title:", () => {
    expect(docTags('<p><a class="docs-tag" data-tag="plants">#plants</a> and #soil, not a#b</p>')).toEqual(["plants", "soil"])
    const doc = { title: "Garden", text: "compost and beds", tags: ["plants"] }
    expect(matchesTopicQuery("compost #plants", doc)).toBe(true)
    expect(matchesTopicQuery("#soil", doc)).toBe(false)
    expect(matchesTopicQuery("title:gard", doc)).toBe(true)
    expect(matchesTopicQuery("title:compost", doc)).toBe(false)
    expect(matchesTopicQuery("  ", doc)).toBe(true)
  })

  it("filters like Obsidian: search, names, orphans, tags, near", () => {
    const docs = [
      { id: "a", title: "Notes", html: "<p>[[Garden]] and [[Compost]] #plants</p>" },
      { id: "g", title: "Garden", html: "<p>soil plants</p>" },
      { id: "o", title: "Alone", html: "<p>nothing links</p>" },
    ]
    const graph = buildTopicGraph(docs)
    const ids = (f: Parameters<typeof filterTopicGraph>[2]) => filterTopicGraph(graph, docs, f).nodes.map((n) => n.id).sort()
    expect(ids({})).toEqual(["a", "g", "name:compost", "o"])
    expect(ids({ names: false })).toEqual(["a", "g", "o"])
    expect(ids({ orphans: false })).toEqual(["a", "g", "name:compost"])
    expect(ids({ tags: true })).toContain("tag:plants")
    expect(ids({ search: "soil" })).toEqual(["g"])
    expect(filterTopicGraph(graph, docs, { near: false }).near).toEqual([])
  })

  it("colors by the first group that matches, and orders a time-lapse by creation", () => {
    const docs = [
      { id: "a", title: "Notes", html: "<p>[[Compost]] #plants</p>", created: 30 },
      { id: "g", title: "Garden", html: "<p>soil</p>", created: 10 },
    ]
    const graph = buildTopicGraph(docs)
    const inks = groupInks(graph, docs, [
      { query: "#plants", ink: "#4a6298" },
      { query: "notes", ink: "#4a6b62" },
      { query: "", ink: "#55595d" },
    ])
    expect(inks.get("a")).toBe("#4a6298")
    expect(inks.has("g")).toBe(false)
    expect(timelapseOrder(graph, docs)).toEqual(["g", "a", "name:compost"])
  })
})
