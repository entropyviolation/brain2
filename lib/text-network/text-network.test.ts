import { describe, expect, it } from "vitest"
import {
  analyzeTextNetwork,
  adjacency,
  betweennessOf,
  buildTextNetwork,
  compareAnalyses,
  diversityState,
  entropyBits,
  giantShare,
  gapPrompt,
  lemma,
  louvain,
  modularityOf,
  neighborsOf,
  networkToCsv,
  networkToGexf,
  normalizedEntropy,
  paragraphsFromHtml,
  paragraphsFromText,
  statementsWith,
  tokenize,
  vocabularyOf,
} from "@/lib/text-network"

describe("tokens", () => {
  it("folds plurals and tenses to a light lemma", () => {
    expect(lemma("laboratories")).toBe("laboratory")
    expect(lemma("walked")).toBe("walk")
    expect(lemma("running")).toBe("run")
    expect(lemma("gardens")).toBe("garden")
    expect(lemma("analysis")).toBe("analysis")
    expect(lemma("process")).toBe("process")
    expect(lemma("children")).toBe("child")
    expect(lemma("continued")).toBe("continue")
    expect(lemma("charged")).toBe("charge")
    expect(lemma("cataloged")).toBe("catalog")
  })

  it("prefers a base form the text really uses", () => {
    const vocab = vocabularyOf(["The focus moved.", "Notes were focused, not idle."])
    expect(lemma("focused", vocab)).toBe("focus")
    expect(lemma("notes", vocab)).toBe("note")
    expect(vocab.has("not")).toBe(false)
  })

  it("drops stopwords and keeps wiki titles and tags whole", () => {
    const ids = tokenize("The garden and [[Carl Jung|Jung]] were in #dream-notes today at 3pm, e11").map((t) => t.id)
    expect(ids).toEqual(["garden", "[[carl jung]]", "#dream-notes"])
  })

  it("folds a CamelCase tag and lets -word keep a stopword", () => {
    expect(tokenize("#MultiWord and #multi_word").map((t) => t.id)).toEqual(["#multi_word", "#multi_word"])
    expect(tokenize("not now, not ever", new Set(["-not"])).map((t) => t.id)).toEqual(["not", "not"])
  })

  it("honors the exclude list", () => {
    expect(tokenize("garden walk garden", new Set(["garden"])).map((t) => t.id)).toEqual(["walk"])
  })
})

describe("buildTextNetwork", () => {
  it("weights by gap inside a 4-word window: 3, 2, 1", () => {
    const net = buildTextNetwork([{ sourceId: "a", paragraphs: ["alpha beta gamma delta epsilon"] }])
    const w = (a: string, b: string) => net.edges.find((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a))?.weight ?? 0
    expect(w("alpha", "beta")).toBe(3)
    expect(w("alpha", "gamma")).toBe(2)
    expect(w("alpha", "delta")).toBe(1)
    expect(w("alpha", "epsilon")).toBe(0)
  })

  it("joins a [[link]] or @mention to every word in its paragraph", () => {
    const net = buildTextNetwork([{ sourceId: "a", paragraphs: ["@ada wrote alpha beta gamma delta epsilon [[Engine]]"] }])
    const w = (a: string, b: string) => net.edges.find((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a))?.weight ?? 0
    expect(w("@ada", "epsilon")).toBe(3)
    expect(w("[[engine]]", "alpha")).toBe(1)
    expect(w("[[engine]]", "epsilon")).toBe(4)
    expect(w("@ada", "[[engine]]")).toBe(3)
    expect(net.nodes.find((n) => n.id === "@ada")?.label).toBe("@ada")
  })

  it("does not link across paragraphs, and adds up repeats", () => {
    const net = buildTextNetwork([{ sourceId: "a", paragraphs: ["alpha beta", "gamma delta", "alpha beta"] }])
    expect(net.edges.find((e) => [e.a, e.b].includes("beta") && [e.a, e.b].includes("gamma"))).toBeUndefined()
    expect(net.edges.find((e) => [e.a, e.b].sort().join() === "alpha,beta")?.weight).toBe(6)
    expect(net.nodes.find((n) => n.id === "alpha")?.count).toBe(2)
  })

  it("reads paragraphs and saved topic links from Docs HTML", () => {
    const html = '<h1>Garden</h1><p>Roses need <a data-topic="Soil Notes">soil</a>.</p><ul><li>water</li></ul>'
    expect(paragraphsFromHtml(html)).toEqual(["Garden", "Roses need [[Soil Notes]] .", "water"])
  })

  it("splits plain text on blank lines", () => {
    expect(paragraphsFromText("one two\nthree\n\nfour")).toEqual(["one two three", "four"])
    expect(paragraphsFromText("one\ntwo")).toEqual(["one", "two"])
  })
})

describe("metrics", () => {
  // Two triangles joined by one bridge edge c–d.
  const nodes = ["a", "b", "c", "d", "e", "f"].map((id) => ({ id, label: id, count: 1 }))
  const edges = [
    { a: "a", b: "b", weight: 3 },
    { a: "b", b: "c", weight: 3 },
    { a: "a", b: "c", weight: 3 },
    { a: "d", b: "e", weight: 3 },
    { a: "e", b: "f", weight: 3 },
    { a: "d", b: "f", weight: 3 },
    { a: "c", b: "d", weight: 1 },
  ]

  it("puts the bridge ends highest in betweenness", () => {
    const adj = adjacency(nodes, edges)
    const bc = betweennessOf(adj)
    const top = adj.ids.map((id, i) => [id, bc[i]!] as const).sort((x, y) => y[1] - x[1])
    expect(top.slice(0, 2).map(([id]) => id).sort()).toEqual(["c", "d"])
    expect(bc[adj.index.get("a")!]).toBe(0)
  })

  it("finds the two triangles with Louvain and positive modularity", () => {
    const adj = adjacency(nodes, edges)
    const { community, modularity } = louvain(adj)
    const of = (id: string) => community[adj.index.get(id)!]
    expect(of("a")).toBe(of("b"))
    expect(of("a")).toBe(of("c"))
    expect(of("d")).toBe(of("f"))
    expect(of("a")).not.toBe(of("d"))
    expect(modularity).toBeGreaterThan(0.4)
    expect(modularityOf(adj, adj.ids.map(() => 0))).toBeCloseTo(0)
  })

  it("measures the giant component", () => {
    const adj = adjacency([...nodes, { id: "z", label: "z", count: 1 }], edges)
    expect(giantShare(adj)).toBeCloseTo(6 / 7)
  })

  it("normalizes entropy over the bins", () => {
    expect(normalizedEntropy([5, 5])).toBeCloseTo(1)
    expect(normalizedEntropy([10, 0])).toBe(0)
  })
})

describe("analyzeTextNetwork", () => {
  const sources = [
    {
      sourceId: "garden",
      sourceTitle: "Garden",
      paragraphs: [
        "Roses need soil and water and sun in the garden.",
        "Garden soil holds water for roses and tomatoes.",
        "Tomatoes like sun, water, and rich garden soil.",
      ],
    },
    {
      sourceId: "dreams",
      sourceTitle: "Dreams",
      paragraphs: [
        "Dreams carry symbols from the unconscious mind.",
        "The unconscious speaks in symbols and archetypes in dreams.",
        "Archetypes shape dreams and the mind.",
      ],
    },
  ]

  it("names two topics, a gap between them, and a state", () => {
    const net = buildTextNetwork(sources)
    const res = analyzeTextNetwork(net)
    expect(res.topics.length).toBeGreaterThanOrEqual(2)
    const tops = res.topics.map((t) => t.nodeIds)
    const gardenTopic = tops.findIndex((ids) => ids.includes("soil"))
    const dreamTopic = tops.findIndex((ids) => ids.includes("dream"))
    expect(gardenTopic).not.toBe(dreamTopic)
    expect(res.gaps.length).toBeGreaterThan(0)
    expect(res.gaps[0]!.questions[0]).toMatch(/^How does .+ relate to .+\?$/)
    const prompt = gapPrompt(res.gaps[0]!)
    expect(prompt).toMatch(/\[topic \d+\]: /)
    expect(prompt).toContain("\n\nand\n\n")
    expect(res.gaps[0]!.aLine.split("; ").length).toBeGreaterThanOrEqual(2)
    expect(["biased", "focused", "diversified", "dispersed"]).toContain(res.diversity.state)
    expect(res.diversity.sentence).toMatch(/Modularity \d+ %/)
  })

  it("finds the statements that hold a concept and its neighbors", () => {
    const net = buildTextNetwork(sources)
    expect(statementsWith(net, ["soil", "roses"].map((w) => w.replace(/s$/, ""))).length).toBe(2)
    expect(neighborsOf(net, "soil")[0]?.id).toBeTruthy()
  })

  it("hiding the main concepts surfaces the next layer", () => {
    const net = buildTextNetwork(sources)
    const first = analyzeTextNetwork(net)
    const hidden = first.main.slice(0, 2).map((c) => c.id)
    const latent = analyzeTextNetwork(buildTextNetwork(sources, { exclude: hidden }))
    expect(latent.concepts.some((c) => hidden.includes(c.id))).toBe(false)
    expect(latent.main.length).toBeGreaterThan(0)
  })

  it("compares two texts", () => {
    const a = analyzeTextNetwork(buildTextNetwork([sources[0]!]))
    const b = analyzeTextNetwork(buildTextNetwork([sources[1]!]))
    const res = compareAnalyses(a, b)
    expect(res.onlyA).toContain("soil")
    expect(res.onlyB).toContain("dream")
    expect(res.shared).toEqual([])
  })

  it("exports GEXF and CSV", () => {
    const net = buildTextNetwork(sources)
    const res = analyzeTextNetwork(net)
    const gexf = networkToGexf(net, res, "Garden & Dreams")
    expect(gexf).toContain('<gexf xmlns="http://gexf.net/1.3"')
    expect(gexf).toContain("Garden &amp; Dreams")
    expect(networkToCsv(net).split("\n")[0]).toBe("source,target,weight")
  })
})

describe("diversityState", () => {
  const st = (modularity: number, topPercent: number, entropy: number, giantPercent = 100) =>
    diversityState({ modularity, topPercent, entropy, giantPercent })
  it("follows the open-code rule", () => {
    expect(st(0.7, 30, 2)).toBe("dispersed")
    expect(st(0.5, 30, 1.5)).toBe("diversified")
    expect(st(0.5, 30, 0, 30)).toBe("diversified")
    expect(st(0.5, 60, 1)).toBe("focused")
    expect(st(0.3, 60, 0.5)).toBe("focused")
    expect(st(0.3, 60, 0)).toBe("biased")
    expect(st(0.1, 20, 2)).toBe("biased")
    expect(st(0.5, 60, 0.5)).toBe("focused")
    expect(st(0.5, 30, 0.5)).toBe("biased")
    expect(diversityState({ modularity: 0.5, topPercent: 30, entropy: 0, giantPercent: 90, topBc: 0 })).toBe("diversified")
  })

  it("counts entropy in bits over the top words", () => {
    expect(entropyBits([1, 1, 1, 1])).toBe(0)
    expect(entropyBits([1, 2, 3, 4])).toBeCloseTo(2)
    expect(entropyBits([1, 1, 2, 2])).toBeCloseTo(1)
  })
})

describe("pageTopics", () => {
  it("names a few topics for a page with enough words, none for a short one", async () => {
    const { pageTopics } = await import("./page-topics")
    expect(pageTopics("<p>Too short.</p>")).toEqual([])
    const html = [
      "<p>The kiln fires the glaze at cone six and the glaze melts on the pot.</p>",
      "<p>The kiln needs a new element; the element burns out after many firings of the kiln.</p>",
      "<p>Ada Lovelace wrote notes on the engine and the engine program for numbers.</p>",
      "<p>The engine program computes numbers; Lovelace saw the engine could compose music.</p>",
      "<p>Glaze recipes need silica and the pot needs a clean foot before the kiln.</p>",
    ].join("")
    const topics = pageTopics(html)
    expect(topics.length).toBeGreaterThan(0)
    expect(topics[0].label).toMatch(/·|\w/)
  })
})
