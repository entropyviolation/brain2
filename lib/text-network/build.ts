/**
 * lib/text-network/build.ts — Text into a weighted word graph
 *
 * The InfraNodus scan: a 4-word window slides over each paragraph. Two
 * concepts side by side add 3 to their edge, one word apart add 2, two words
 * apart add 1. The scan stops at a paragraph end, so two paragraphs only meet
 * through a word they share. An `@mention` also joins every concept in its
 * paragraph with weight 3 (`narrativeScanWeight` in InfraNodus
 * `lib/db/neo4j.js`); a `[[link]]` does the same with weight 1. The graph is
 * undirected.
 */
import { tokenize, vocabularyOf, type Token } from "@/lib/text-network/tokens"

export const WINDOW = 4
/** Weight by gap: index 1 is next-door, 3 is two words between. */
const GAP_WEIGHT = [0, 3, 2, 1] as const
/** An `@mention` to each concept in its paragraph (InfraNodus `narrativeScanWeight`). */
const MENTION_WEIGHT = 3
/** A `[[link]]` to each concept in its paragraph. */
const LINK_WEIGHT = 1

export interface TextSource {
  /** Where the text came from: a doc id, a chat line id. Kept on statements. */
  sourceId: string
  sourceTitle?: string
  /** Paragraphs, in order. */
  paragraphs: readonly string[]
}

export interface NetNode {
  id: string
  /** Most common written form. */
  label: string
  /** Times the concept appears. */
  count: number
}

export interface NetEdge {
  a: string
  b: string
  weight: number
}

export interface Statement {
  sourceId: string
  sourceTitle?: string
  /** Paragraph index inside its source. */
  index: number
  text: string
  concepts: string[]
}

export interface TextNetwork {
  nodes: NetNode[]
  edges: NetEdge[]
  statements: Statement[]
  /** Written word (lowercase) → concept id, for marking words in a paragraph. */
  conceptOf: Map<string, string>
}

export interface BuildOptions {
  /** Concept ids or words to leave out (the "hide" list). */
  exclude?: Iterable<string>
  /** Shortest word kept. Default 3. */
  minLength?: number
  /** Keep only the `maxNodes` most frequent concepts. Default 400. */
  maxNodes?: number
  window?: number
}

function edgeKey(a: string, b: string): string {
  return a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`
}

export function buildTextNetwork(sources: readonly TextSource[], opts: BuildOptions = {}): TextNetwork {
  const exclude = new Set([...(opts.exclude ?? [])].map((s) => s.toLowerCase()))
  const window = Math.max(2, Math.min(opts.window ?? WINDOW, GAP_WEIGHT.length))
  const counts = new Map<string, number>()
  const surfaces = new Map<string, Map<string, number>>()
  const statements: Statement[] = []
  const tokenRows: Token[][] = []
  const vocab = vocabularyOf(sources.flatMap((s) => s.paragraphs))
  const conceptOf = new Map<string, string>()

  for (const source of sources) {
    source.paragraphs.forEach((text, index) => {
      const tokens = tokenize(text, exclude, opts.minLength ?? 3, vocab)
      if (tokens.length === 0) return
      tokenRows.push(tokens)
      statements.push({
        sourceId: source.sourceId,
        sourceTitle: source.sourceTitle,
        index,
        text,
        concepts: [...new Set(tokens.map((t) => t.id))],
      })
      for (const t of tokens) {
        conceptOf.set(t.surface.toLowerCase(), t.id)
        counts.set(t.id, (counts.get(t.id) ?? 0) + 1)
        let forms = surfaces.get(t.id)
        if (!forms) surfaces.set(t.id, (forms = new Map()))
        forms.set(t.surface, (forms.get(t.surface) ?? 0) + 1)
      }
    })
  }

  const maxNodes = opts.maxNodes ?? 400
  const kept = new Set(
    [...counts.entries()]
      .sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))
      .slice(0, maxNodes)
      .map(([id]) => id),
  )

  const weights = new Map<string, number>()
  for (const row of tokenRows) {
    const ids = row.map((t) => t.id).filter((id) => kept.has(id))
    // A `[[link]]` or `@mention` is about the whole paragraph: it joins every
    // other concept there, on top of the window. An `@mention` adds 3, as the
    // open InfraNodus mention hyperedge does; a `[[link]]` adds 1, since the
    // Obsidian plugin's link weight is not in readable code.
    const unique = [...new Set(ids)]
    for (const h of unique) {
      if (!h.startsWith("[[") && !h.startsWith("@")) continue
      for (const c of unique) {
        if (c === h || ((c.startsWith("[[") || c.startsWith("@")) && c < h)) continue
        const key = edgeKey(h, c)
        const hyper = h.startsWith("@") || c.startsWith("@") ? MENTION_WEIGHT : LINK_WEIGHT
        weights.set(key, (weights.get(key) ?? 0) + hyper)
      }
    }
    for (let i = 0; i < ids.length; i++) {
      for (let gap = 1; gap < window && i + gap < ids.length; gap++) {
        const a = ids[i]!
        const b = ids[i + gap]!
        if (a === b) continue
        const key = edgeKey(a, b)
        weights.set(key, (weights.get(key) ?? 0) + GAP_WEIGHT[gap]!)
      }
    }
  }

  const nodes: NetNode[] = [...kept].map((id) => {
    const forms = [...(surfaces.get(id) ?? new Map<string, number>()).entries()].sort((x, y) => y[1] - x[1])
    // A page title or tag keeps its written case; a word shows as its lemma.
    const label = /^(\[\[|#|@)/.test(id) ? (forms[0]?.[0] ?? id) : id
    return { id, label, count: counts.get(id) ?? 0 }
  })
  nodes.sort((x, y) => y.count - x.count || (x.id < y.id ? -1 : 1))

  const edges: NetEdge[] = [...weights.entries()].map(([key, weight]) => {
    const [a, b] = key.split("\u0000") as [string, string]
    return { a, b, weight }
  })
  edges.sort((x, y) => y.weight - x.weight)

  return {
    nodes,
    edges,
    statements: statements.map((s) => ({ ...s, concepts: s.concepts.filter((c) => kept.has(c)) })),
    conceptOf,
  }
}

/** Paragraph text from Docs HTML. Block tags end a paragraph; `<br>` does too. */
export function paragraphsFromHtml(html: string): string[] {
  if (!html) return []
  if (typeof DOMParser === "undefined") {
    return html
      .replace(/<(br|\/p|\/h[1-6]|\/li|\/div|\/tr|\/blockquote)[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .split(/\n+/)
      .map((s) => s.replace(/\s+/g, " ").trim())
      .filter(Boolean)
  }
  const doc = new DOMParser().parseFromString(html, "text/html")
  // A saved topic link reads as its `[[title]]`, so it stays one concept.
  for (const a of doc.body.querySelectorAll("a[data-topic]")) {
    const title = a.getAttribute("data-topic") || a.textContent || ""
    a.replaceWith(doc.createTextNode(` [[${title}]] `))
  }
  for (const br of doc.body.querySelectorAll("br")) br.replaceWith(doc.createTextNode("\n"))
  for (const el of doc.body.querySelectorAll("p,h1,h2,h3,h4,h5,h6,li,div,tr,blockquote,pre")) {
    el.append(doc.createTextNode("\n"))
  }
  return (doc.body.textContent ?? "")
    .split(/\n+/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean)
}

/** Plain text split on blank lines (or single lines when there are none). */
export function paragraphsFromText(text: string): string[] {
  const blocks = text.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean)
  if (blocks.length > 1) return blocks.map((b) => b.replace(/\s+/g, " "))
  return text.split(/\n/).map((s) => s.trim()).filter(Boolean)
}
