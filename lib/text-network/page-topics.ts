/**
 * lib/text-network/page-topics.ts — The topics one page's own words make
 *
 * Pure. The same reading as the Network face (`analyzeTextNetwork`), cut to a
 * single page and the few topics with the most influence, for the Docs topic
 * rail. A topic is a Louvain cluster of 2+ words, named by its top words.
 */
import { analyzeTextNetwork, type Topic } from "./analyze"
import { buildTextNetwork, paragraphsFromHtml } from "./build"

export interface PageTopic {
  id: number
  /** "kiln · glaze · firing" */
  label: string
  /** Top words, most between first. */
  words: string[]
  /** Share of all betweenness, 0..1. */
  influence: number
}

/** Fewer words than this and a page has no topics worth naming. */
export const PAGE_TOPIC_MIN_WORDS = 40

export function pageTopics(html: string, opts: { exclude?: Iterable<string>; limit?: number } = {}): PageTopic[] {
  const paragraphs = paragraphsFromHtml(html)
  const words = paragraphs.reduce((n, p) => n + p.split(/\s+/).length, 0)
  if (words < PAGE_TOPIC_MIN_WORDS) return []
  const net = buildTextNetwork([{ sourceId: "page", paragraphs }], { exclude: opts.exclude, maxNodes: 160 })
  if (net.nodes.length < 4) return []
  const { topics } = analyzeTextNetwork(net, { maxGaps: 0 })
  return [...topics]
    .sort((a: Topic, b: Topic) => b.influence - a.influence)
    .slice(0, opts.limit ?? 6)
    .map((t) => ({ id: t.id, label: t.top.slice(0, 3).join(" · "), words: t.top.slice(0, 3), influence: t.influence }))
    .filter((t) => t.words.length > 0)
}
