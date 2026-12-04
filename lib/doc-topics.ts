/**
 * lib/doc-topics.ts — Topic names inside Docs
 *
 * A topic is a document title. `[[Title]]`, `[[Title|alias]]`,
 * `[[Title#Heading]]`, and `[[relation::Title]]` in the body, and a saved
 * `<a data-topic>`, are the same link. A name with no document is still a
 * node: opening it creates the page. Nearness is a local term index (shared
 * rare words, title counted three times). The Ollama chunk index in
 * `lib/doc-retrieval/` stays the question ranker; this one is always on,
 * with no model.
 */
import { htmlToPlainText } from "@/lib/doc-html"
import { parseWikiInner } from "@/lib/doc-wiki"
import { normalizeTitle } from "@/lib/graph/extract/relation-phrases"

export { parseWikiInner } from "@/lib/doc-wiki"

export interface DocText {
  id: string
  title: string
  html: string
  /** Creation time in ms. Used only by the graph time-lapse. */
  created?: number
  /** Secret page while chat secrets are off: no model may read it. */
  secret?: boolean
}

export interface TopicNode {
  id: string
  title: string
  /** `doc` is a page. `name` is a `[[title]]` that no page owns yet. `tag` is a `#tag` (graph filter only). */
  kind: "doc" | "name" | "tag"
}

export interface TopicLink {
  from: string
  to: string
  /** How many times the page names the target, as Obsidian's `resolvedLinks` counts. */
  count: number
}

export interface TopicNear {
  a: string
  b: string
  score: number
}

export interface TopicGraph {
  nodes: TopicNode[]
  /** Hand-written `[[links]]`, doc id → doc id or `name:` id. */
  links: TopicLink[]
  /** Strongest term-index neighbors, at most two per page. */
  near: TopicNear[]
}

const STOP = new Set(
  `a an the of and or to in on for with from by at as is are was were be been being it its this that these those not no nor but if then so than too very just into over out up down about after before between under again further once here there when where why how all any both each few more most other some such only own same can will just don should now your you yours our we they them their what which who whom i me my mine he she his her`.split(
    /\s+/,
  ),
)

function decodeAttr(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
}

/** Every topic name written in a document body, in order, duplicates kept. */
export function topicRefsInHtml(html: string): { title: string }[] {
  const out: { title: string }[] = []
  const attr = /data-topic="([^"]*)"/gi
  let m: RegExpExecArray | null
  while ((m = attr.exec(html))) {
    const title = decodeAttr(m[1]).trim()
    if (title) out.push({ title })
  }
  const wiki = /\[\[([^[\]\n]+?)\]\]/g
  while ((m = wiki.exec(html))) {
    const parsed = parseWikiInner(m[1])
    if (parsed?.title) out.push({ title: parsed.title })
  }
  return out
}

export function nameNodeId(title: string): string {
  return `name:${normalizeTitle(title)}`
}

function termsOf(text: string): Map<string, number> {
  const counts = new Map<string, number>()
  const words = text.toLowerCase().match(/[a-z0-9][a-z0-9'-]{2,}/g) ?? []
  for (const raw of words) {
    const word = raw.replace(/^'+|'+$/g, "")
    if (word.length < 3 || STOP.has(word)) continue
    counts.set(word, (counts.get(word) ?? 0) + 1)
  }
  return counts
}

function cosine(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0
  let na = 0
  let nb = 0
  for (const v of a.values()) na += v * v
  for (const v of b.values()) nb += v * v
  if (na === 0 || nb === 0) return 0
  const [small, large] = a.size < b.size ? [a, b] : [b, a]
  for (const [term, v] of small) {
    const w = large.get(term)
    if (w) dot += v * w
  }
  return dot / Math.sqrt(na * nb)
}

/**
 * Pages, unresolved names, explicit links, and the strongest near edges.
 * A shared title links to every page that owns it. A page never links to itself.
 */
export function buildTopicGraph(docs: readonly DocText[]): TopicGraph {
  const nodes: TopicNode[] = docs.map((d) => ({ id: d.id, title: d.title.trim() || "Untitled document", kind: "doc" }))
  const byTitle = new Map<string, string[]>()
  for (const d of docs) {
    const key = normalizeTitle(d.title)
    if (!key) continue
    const list = byTitle.get(key)
    if (list) list.push(d.id)
    else byTitle.set(key, [d.id])
  }

  const links: TopicLink[] = []
  const linkAt = new Map<string, TopicLink>()
  const nameTitles = new Map<string, string>()
  const addLink = (from: string, to: string) => {
    const sig = `${from}>${to}`
    const hit = linkAt.get(sig)
    if (hit) {
      hit.count += 1
      return
    }
    const link = { from, to, count: 1 }
    linkAt.set(sig, link)
    links.push(link)
  }
  for (const doc of docs) {
    for (const ref of topicRefsInHtml(doc.html)) {
      const key = normalizeTitle(ref.title)
      if (!key) continue
      const owners = (byTitle.get(key) ?? []).filter((id) => id !== doc.id)
      if (owners.length === 0) {
        // A page naming its own title is not a link.
        if ((byTitle.get(key) ?? []).includes(doc.id)) continue
        const id = nameNodeId(ref.title)
        if (!nameTitles.has(id)) nameTitles.set(id, ref.title.trim())
        addLink(doc.id, id)
        continue
      }
      for (const to of owners) addLink(doc.id, to)
    }
  }
  for (const [id, title] of nameTitles) nodes.push({ id, title, kind: "name" })

  const weighted = docs.map((d) => {
    const text = `${d.title} ${d.title} ${d.title} ${htmlToPlainText(d.html)} ${topicRefsInHtml(d.html)
      .map((r) => r.title)
      .join(" ")}`
    return termsOf(text)
  })
  const df = new Map<string, number>()
  for (const tf of weighted) {
    for (const term of tf.keys()) df.set(term, (df.get(term) ?? 0) + 1)
  }
  const N = docs.length || 1
  // A word that lives in only one page cannot mean "near". Leaving it in the
  // vector lets the title drown the words two pages actually share.
  const vecs = weighted.map((tf) => {
    const v = new Map<string, number>()
    for (const [term, count] of tf) {
      if ((df.get(term) ?? 0) < 2) continue
      const idf = Math.log((N + 1) / ((df.get(term) ?? 0) + 0.5))
      v.set(term, (1 + Math.log(count)) * idf)
    }
    return v
  })

  const pairs: TopicNear[] = []
  for (let i = 0; i < docs.length; i++) {
    for (let j = i + 1; j < docs.length; j++) {
      const score = cosine(vecs[i]!, vecs[j]!)
      if (score >= 0.18) pairs.push({ a: docs[i]!.id, b: docs[j]!.id, score })
    }
  }
  pairs.sort((x, y) => y.score - x.score || (x.a < y.a ? -1 : 1))
  const degree = new Map<string, number>()
  const near: TopicNear[] = []
  for (const pair of pairs) {
    if ((degree.get(pair.a) ?? 0) >= 2 || (degree.get(pair.b) ?? 0) >= 2) continue
    degree.set(pair.a, (degree.get(pair.a) ?? 0) + 1)
    degree.set(pair.b, (degree.get(pair.b) ?? 0) + 1)
    near.push(pair)
    if (near.length >= 80) break
  }

  return { nodes, links, near }
}

/** Pages that name `docId` (by id, or by its title when the link is still `[[title]]`). */
export function linkedFrom(docs: readonly DocText[], docId: string): { id: string; title: string }[] {
  const self = docs.find((d) => d.id === docId)
  if (!self) return []
  const key = normalizeTitle(self.title)
  const out: { id: string; title: string }[] = []
  for (const doc of docs) {
    if (doc.id === docId) continue
    const names = topicRefsInHtml(doc.html).some((r) => normalizeTitle(r.title) === key)
    if (names) out.push({ id: doc.id, title: doc.title.trim() || "Untitled document" })
  }
  return out
}

/** Where this page's topic links go: a page id, or a title still waiting for one. */
export function linksOut(docs: readonly DocText[], docId: string): { id: string | null; title: string }[] {
  const self = docs.find((d) => d.id === docId)
  if (!self) return []
  const byTitle = new Map<string, { id: string; title: string }[]>()
  for (const d of docs) {
    const k = normalizeTitle(d.title)
    if (!k) continue
    const list = byTitle.get(k) ?? []
    list.push({ id: d.id, title: d.title })
    byTitle.set(k, list)
  }
  const out: { id: string | null; title: string }[] = []
  const seen = new Set<string>()
  for (const ref of topicRefsInHtml(self.html)) {
    const key = normalizeTitle(ref.title)
    if (!key || seen.has(key)) continue
    seen.add(key)
    const owners = (byTitle.get(key) ?? []).filter((d) => d.id !== docId)
    if (owners.length === 0) out.push({ id: null, title: ref.title.trim() })
    else for (const owner of owners) out.push({ id: owner.id, title: owner.title.trim() || ref.title.trim() })
  }
  return out
}

// ---------------------------------------------------------------------------
// Obsidian-style reading of the topic graph (docs/TEXT_NETWORK_PLAN.md §3).
// Pure. Nothing here writes a page.

const BLOCK_END = /<\/(?:p|li|h[1-6]|blockquote|pre|div|tr|aside)>|<br\s*\/?>/gi

/** The page cut into blocks (paragraphs, list rows, headings), as HTML. Empty blocks drop. */
export function blocksOfHtml(html: string): string[] {
  return html
    .split(BLOCK_END)
    .map((chunk) => chunk.trim())
    .filter((chunk) => htmlToPlainText(chunk).length > 0)
}

function blockText(chunk: string): string {
  // Raw `[[Title|alias]]` reads as its alias, the way the page shows it.
  const shown = chunk.replace(/!?\[\[([^[\]\n]+?)\]\]/g, (_m, inner: string) => parseWikiInner(inner)?.alias || inner)
  return htmlToPlainText(shown)
}

function isWordEdge(text: string, at: number): boolean {
  const ch = text.charAt(at)
  return !ch || !/[\p{L}\p{N}]/u.test(ch)
}

function findTitle(text: string, title: string): number {
  const lower = text.toLowerCase()
  const needle = title.toLowerCase()
  let from = 0
  while (needle && from <= lower.length - needle.length) {
    const at = lower.indexOf(needle, from)
    if (at < 0) return -1
    if (isWordEdge(text, at - 1) && isWordEdge(text, at + needle.length)) return at
    from = at + 1
  }
  return -1
}

/** A block cut to about `max` characters around `at`, with an ellipsis on each cut side. */
export function snippetAround(text: string, at: number, max = 220): string {
  if (text.length <= max) return text
  const start = Math.max(0, Math.min(at - Math.floor(max / 3), text.length - max))
  const end = Math.min(text.length, start + max)
  return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`
}

export interface MentionContext {
  /** The page the mention is in. */
  id: string
  title: string
  /** How many blocks hold it. */
  count: number
  /** Up to `max` blocks, plain text, cut around the mention. */
  snippets: string[]
}

function namesTitle(chunk: string, key: string): boolean {
  return topicRefsInHtml(chunk).some((r) => normalizeTitle(r.title) === key)
}

/**
 * Linked mentions with context: every other page that links here, and the
 * blocks that hold the link (Obsidian's "Show more context").
 */
export function backlinkContexts(docs: readonly DocText[], docId: string, max = 3): MentionContext[] {
  const self = docs.find((d) => d.id === docId)
  const key = self ? normalizeTitle(self.title) : ""
  if (!self || !key) return []
  const out: MentionContext[] = []
  for (const doc of docs) {
    if (doc.id === docId) continue
    const blocks = blocksOfHtml(doc.html).filter((chunk) => namesTitle(chunk, key))
    if (blocks.length === 0) continue
    const snippets = blocks.slice(0, max).map((chunk) => {
      const text = blockText(chunk)
      const at = findTitle(text, self.title.trim())
      return snippetAround(text, at < 0 ? 0 : at)
    })
    out.push({ id: doc.id, title: doc.title.trim() || "Untitled document", count: blocks.length, snippets })
  }
  return out.sort((a, b) => b.count - a.count || a.title.localeCompare(b.title))
}

/**
 * Unlinked mentions with context: blocks in other pages that say this page's
 * title as plain words and do not link it. Titles under three letters never
 * count, so "Up" does not light up every page.
 */
export function unlinkedContexts(docs: readonly DocText[], docId: string, max = 3): MentionContext[] {
  const self = docs.find((d) => d.id === docId)
  const title = self?.title.trim() ?? ""
  const key = normalizeTitle(title)
  if (!self || title.length < 3 || !key || STOP.has(key)) return []
  const out: MentionContext[] = []
  for (const doc of docs) {
    if (doc.id === docId) continue
    const hits: string[] = []
    for (const chunk of blocksOfHtml(doc.html)) {
      if (namesTitle(chunk, key)) continue
      // Text inside a link to some other page is that link's words, not a mention.
      const bare = chunk.replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, " ").replace(/!?\[\[[^[\]\n]+?\]\]/g, " ")
      const text = htmlToPlainText(bare)
      const at = findTitle(text, title)
      if (at < 0) continue
      hits.push(snippetAround(text, at))
    }
    if (hits.length === 0) continue
    out.push({ id: doc.id, title: doc.title.trim() || "Untitled document", count: hits.length, snippets: hits.slice(0, max) })
  }
  return out.sort((a, b) => b.count - a.count || a.title.localeCompare(b.title))
}

/** How many links point at each node (Obsidian sizes a node by this). */
export function inboundCounts(graph: TopicGraph): Map<string, number> {
  const out = new Map<string, number>()
  for (const link of graph.links) out.set(link.to, (out.get(link.to) ?? 0) + link.count)
  return out
}

/**
 * The local graph: `centerId` and every node within `depth` link steps, in
 * either direction. Near edges stay only between nodes that are kept.
 */
export function localTopicGraph(graph: TopicGraph, centerId: string, depth = 1): TopicGraph {
  if (!graph.nodes.some((n) => n.id === centerId)) return { nodes: [], links: [], near: [] }
  const keep = new Set([centerId])
  let ring = [centerId]
  for (let step = 0; step < Math.max(1, Math.floor(depth)); step++) {
    const next: string[] = []
    for (const link of graph.links) {
      for (const [a, b] of [[link.from, link.to], [link.to, link.from]] as const) {
        if (ring.includes(a) && !keep.has(b)) {
          keep.add(b)
          next.push(b)
        }
      }
    }
    if (next.length === 0) break
    ring = next
  }
  return {
    nodes: graph.nodes.filter((n) => keep.has(n.id)),
    links: graph.links.filter((l) => keep.has(l.from) && keep.has(l.to)),
    near: graph.near.filter((n) => keep.has(n.a) && keep.has(n.b)),
  }
}

export function tagNodeId(tag: string): string {
  return `tag:${tag.toLowerCase()}`
}

/** Saved `#tags` in a page (`data-tag` anchors) and raw `#tag` words not yet saved. */
export function docTags(html: string): string[] {
  const seen = new Map<string, string>()
  const saved = /data-tag="([^"]+)"/gi
  let m: RegExpExecArray | null
  while ((m = saved.exec(html))) {
    const tag = decodeAttr(m[1]).trim()
    if (tag && !seen.has(tag.toLowerCase())) seen.set(tag.toLowerCase(), tag)
  }
  const raw = /(?:^|[\s>(])#([\p{L}][\p{L}\p{N}_/-]*)/gu
  const text = html.replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, " ").replace(/<[^>]+>/g, " ")
  while ((m = raw.exec(text))) {
    const tag = m[1]!
    if (!seen.has(tag.toLowerCase())) seen.set(tag.toLowerCase(), tag)
  }
  return [...seen.values()]
}

/**
 * True when every word of `query` is in the page's title or text. A word that
 * starts with `#` must be one of its tags. `title:` limits a word to the title.
 * An empty query matches everything.
 */
export function matchesTopicQuery(query: string, doc: { title: string; text: string; tags: readonly string[] }): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const title = doc.title.toLowerCase()
  const hay = `${title} ${doc.text.toLowerCase()}`
  const tags = new Set(doc.tags.map((t) => t.toLowerCase()))
  return words.every((word) => {
    if (word.startsWith("#")) return tags.has(word.slice(1))
    if (word.startsWith("title:")) return title.includes(word.slice(6))
    return hay.includes(word)
  })
}

export interface TopicGraphFilter {
  /** Only pages that match (see `matchesTopicQuery`). Names and tags they reach stay. */
  search?: string
  /** Show `#tags` as nodes. */
  tags?: boolean
  /** Show `[[names]]` that have no page yet. Off is Obsidian's "Existing files only". */
  names?: boolean
  /** Show pages with no link in or out. */
  orphans?: boolean
  /** Show the dashed "near in words" edges. */
  near?: boolean
}

/** Obsidian's graph filters over the topic graph. */
export function filterTopicGraph(graph: TopicGraph, docs: readonly DocText[], filter: TopicGraphFilter = {}): TopicGraph {
  const { search = "", tags = false, names = true, orphans = true, near = true } = filter
  const byId = new Map(docs.map((d) => [d.id, d]))
  const tagsOf = new Map(docs.map((d) => [d.id, docTags(d.html)]))
  const keepDoc = new Set(
    docs
      .filter((d) => matchesTopicQuery(search, { title: d.title, text: htmlToPlainText(d.html), tags: tagsOf.get(d.id) ?? [] }))
      .map((d) => d.id),
  )
  let nodes = graph.nodes.filter((n) => (n.kind === "doc" ? keepDoc.has(n.id) : names))
  let ids = new Set(nodes.map((n) => n.id))
  let links = graph.links.filter((l) => ids.has(l.from) && ids.has(l.to))
  if (tags) {
    const tagNodes = new Map<string, TopicNode>()
    for (const id of keepDoc) {
      if (!byId.has(id)) continue
      for (const tag of tagsOf.get(id) ?? []) {
        const tid = tagNodeId(tag)
        if (!tagNodes.has(tid)) tagNodes.set(tid, { id: tid, title: `#${tag}`, kind: "tag" })
        links.push({ from: id, to: tid, count: 1 })
      }
    }
    nodes = [...nodes, ...tagNodes.values()]
    ids = new Set(nodes.map((n) => n.id))
  }
  // A name with no page is only on the graph while a kept page links to it.
  const touched = new Set(links.flatMap((l) => [l.from, l.to]))
  nodes = nodes.filter((n) => n.kind === "doc" || touched.has(n.id))
  if (!orphans) nodes = nodes.filter((n) => n.kind !== "doc" || touched.has(n.id))
  ids = new Set(nodes.map((n) => n.id))
  links = links.filter((l) => ids.has(l.from) && ids.has(l.to))
  return {
    nodes,
    links,
    near: near ? graph.near.filter((n) => ids.has(n.a) && ids.has(n.b)) : [],
  }
}

export interface TopicGroup {
  query: string
  ink: string
}

/** The inks a group may take: house plastics and neutral ink only. */
export const TOPIC_GROUP_INKS = ["#4a6298", "#4a6b62", "#6b5b95", "#55595d"] as const

/** Obsidian's color groups: the first group whose query matches a page gives its ink. */
export function groupInks(graph: TopicGraph, docs: readonly DocText[], groups: readonly TopicGroup[]): Map<string, string> {
  const out = new Map<string, string>()
  const live = groups.filter((g) => g.query.trim())
  if (live.length === 0) return out
  const byId = new Map(docs.map((d) => [d.id, d]))
  for (const node of graph.nodes) {
    const doc = byId.get(node.id)
    const subject = doc
      ? { title: doc.title, text: htmlToPlainText(doc.html), tags: docTags(doc.html) }
      : { title: node.title, text: "", tags: node.kind === "tag" ? [node.title.slice(1)] : [] }
    const hit = live.find((g) => matchesTopicQuery(g.query, subject))
    if (hit) out.set(node.id, hit.ink)
  }
  return out
}

/**
 * Time-lapse order: pages by creation time (oldest first, then title), each
 * name or tag right after the first page that reaches it.
 */
export function timelapseOrder(graph: TopicGraph, docs: readonly DocText[]): string[] {
  const created = new Map(docs.map((d) => [d.id, d.created ?? 0]))
  const pages = graph.nodes
    .filter((n) => n.kind === "doc")
    .sort((a, b) => (created.get(a.id) ?? 0) - (created.get(b.id) ?? 0) || a.title.localeCompare(b.title))
  const order: string[] = []
  const placed = new Set<string>()
  for (const page of pages) {
    order.push(page.id)
    placed.add(page.id)
    for (const link of graph.links) {
      if (link.from !== page.id || placed.has(link.to)) continue
      const target = graph.nodes.find((n) => n.id === link.to)
      if (target && target.kind !== "doc") {
        order.push(target.id)
        placed.add(target.id)
      }
    }
  }
  for (const n of graph.nodes) if (!placed.has(n.id)) order.push(n.id)
  return order
}
