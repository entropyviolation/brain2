/**
 * lib/doc-topics.ts — Topic names inside Docs
 *
 * A topic is a document title. `[[Title]]`, `[[Title|alias]]`, and
 * `[[relation::Title]]` in the body, and a saved `<a data-topic>`, are the
 * same link. A name with no document is still a node: opening it creates the
 * page. Nearness is a local term index (shared rare words, title counted
 * three times). The Ollama chunk index in `lib/doc-retrieval/` stays the
 * question ranker; this one is always on, with no model.
 */
import { htmlToPlainText } from "@/lib/doc-html"
import { normalizeTitle } from "@/lib/graph/extract/relation-phrases"

export interface DocText {
  id: string
  title: string
  html: string
}

export interface TopicNode {
  id: string
  title: string
  /** `doc` is a page. `name` is a `[[title]]` that no page owns yet. */
  kind: "doc" | "name"
}

export interface TopicLink {
  from: string
  to: string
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

/** `[[relation::Title|alias]]` → the title and the visible alias. */
export function parseWikiInner(inner: string): { title: string; alias: string } | null {
  let rest = inner.trim()
  if (!rest) return null
  const cut = rest.indexOf("::")
  if (cut >= 0) rest = rest.slice(cut + 2).trim()
  const bar = rest.indexOf("|")
  const title = (bar >= 0 ? rest.slice(0, bar) : rest).trim()
  const alias = (bar >= 0 ? rest.slice(bar + 1) : title).trim()
  if (!title || title.length > 180) return null
  return { title, alias: alias || title }
}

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
    if (parsed) out.push({ title: parsed.title })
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
  const seenLink = new Set<string>()
  const nameTitles = new Map<string, string>()
  for (const doc of docs) {
    const seenTitle = new Set<string>()
    for (const ref of topicRefsInHtml(doc.html)) {
      const key = normalizeTitle(ref.title)
      if (!key || seenTitle.has(key)) continue
      seenTitle.add(key)
      const owners = (byTitle.get(key) ?? []).filter((id) => id !== doc.id)
      if (owners.length === 0) {
        const id = nameNodeId(ref.title)
        nameTitles.set(id, ref.title.trim())
        const sig = `${doc.id}>${id}`
        if (!seenLink.has(sig)) {
          seenLink.add(sig)
          links.push({ from: doc.id, to: id })
        }
        continue
      }
      for (const to of owners) {
        const sig = `${doc.id}>${to}`
        if (seenLink.has(sig)) continue
        seenLink.add(sig)
        links.push({ from: doc.id, to })
      }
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
