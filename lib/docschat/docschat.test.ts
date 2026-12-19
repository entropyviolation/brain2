import { describe, expect, it } from "vitest"
import { markdownToPages } from "@/lib/docschat/ingest"
import { buildAnswerRequest, parseAnswer } from "@/lib/docschat/prompts"
import { chunkOrdinal, indexPages } from "@/lib/docschat/rag"
import { retrieveChunks } from "@/lib/doc-retrieval/retrieve"
import type { DocPage } from "@/lib/doc-retrieval/types"

describe("docschat ingest", () => {
  it("turns markdown text into one page and drops empty input", () => {
    expect(markdownToPages("# Title\n\nBody text")).toEqual([{ page: 1, text: "# Title\n\nBody text" }])
    expect(markdownToPages("  \n\t ")).toEqual([])
  })
})

describe("docschat index", () => {
  it("keeps a short document as one chunk", () => {
    const index = indexPages("doc", [{ page: 1, text: "A single short paragraph." }])
    expect(index.chunks).toHaveLength(1)
    expect(index.chunks[0]!.id).toBe("doc#0")
    expect(index.chunks[0]!.page).toBe(1)
  })

  it("splits a long document at headings and keeps page numbers", () => {
    const sentence = "The procedure is described in careful detail so the next reader can follow it without help. "
    const body = (n: number) => `${sentence}`.repeat(n)
    const pages: DocPage[] = [
      { page: 1, text: `# Intro\n\n${body(120)}` },
      { page: 2, text: `# Method\n\n${body(120)}` },
    ]
    const index = indexPages("doc", pages)
    expect(index.chunks.length).toBeGreaterThanOrEqual(2)
    expect(index.chunks.some((c) => c.heading === "Intro")).toBe(true)
    expect(index.chunks.some((c) => c.heading === "Method")).toBe(true)
    expect(index.chunks.some((c) => c.page === 2)).toBe(true)
  })

  it("reads the chunk ordinal from a chunk id", () => {
    expect(chunkOrdinal("doc#0")).toBe(0)
    expect(chunkOrdinal("doc#7")).toBe(7)
    expect(chunkOrdinal("doc")).toBe(0)
  })
})

describe("docschat retrieval", () => {
  it("ranks the passage holding a rare term first", async () => {
    const index = indexPages("doc", [
      { page: 1, text: "The espresso machine has a descaling cycle. Rinse the portafilter." },
      { page: 2, text: "The warranty covers the pump for two years. Keep the receipt." },
    ])
    const hits = await retrieveChunks("How do I descale the machine?", index.chunks, { mode: "keyword", k: 2 })
    expect(hits[0]!.chunk.text).toContain("descaling")
  })
})

describe("docschat prompts", () => {
  it("formats passages with number, page and heading", () => {
    const request = buildAnswerRequest(
      "What is the warranty?",
      [{ role: "user", text: "Hi" }],
      [{ index: 1, chunkId: "doc#1", page: 2, heading: "Warranty", text: "Two years on the pump." }],
    )
    expect(request.user).toContain("[1] p.2 — Warranty")
    expect(request.user).toContain("Two years on the pump.")
    expect(request.schema).toMatchObject({ type: "object" })
    expect((request.schema as { required: string[] }).required).toContain("citations")
  })

  it("reads a valid answer and its citations", () => {
    const parsed = parseAnswer({ answer: "The pump is covered for two years [1].", citations: [1, 2, 1] })
    expect(parsed).toEqual({ answer: "The pump is covered for two years [1].", citations: [1, 2] })
  })

  it("drops a reply that is not the asked shape", () => {
    expect(parseAnswer(null)).toBeNull()
    expect(parseAnswer({ answer: "" })).toBeNull()
    expect(parseAnswer("text")).toBeNull()
    expect(parseAnswer({ answer: "ok", citations: ["one"] })).toEqual({ answer: "ok", citations: [] })
  })
})
