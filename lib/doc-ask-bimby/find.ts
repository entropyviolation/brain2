/**
 * lib/doc-ask-bimby/find.ts — Finding the paragraphs a question is about
 *
 * Pure. A long page does not fit the model, so the BIMBY picks what to show.
 * Words are cut to a rough stem ("hierarchical", "hierarchy" and "hierarchies"
 * all become "hierarch") and each paragraph is scored with BM25: a word that
 * is rare in this page counts for more than one that is everywhere, and a long
 * paragraph does not win only by being long. The index is built once per
 * `facts` array and kept in a WeakMap.
 *
 * `askKind` tells three kinds of turn apart: a sum-up (read the whole page
 * thin), a follow-up like "explain further" (read around what the last answer
 * used), and a question (search).
 */

import type { DocAskLine, DocFact } from "./ask"

export type AskKind = "sum" | "more" | "ask"

/** Words that carry no topic, in a page or in a question. */
const STOP = new Set(
  (
    "a about above after again against all also am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers him his how i if in into is it its itself just me more most my no nor not now of off on once only or other our out over own same she should so some such than that the their them then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your yours " +
    // question filler: says what to do, not what it is about
    "doc document page text book chapter writing explain elaborate expand detail details tell say says said mean means meant talk talks discuss discusses describe describes please give show let go deeper continue sum summarize summarise summary up line lines point points main thing things like really get got make made one ok okay yes yeah well many much way section sections part parts"
  ).split(" "),
)

const SUFFIXES = ["ational", "ization", "ically", "ations", "ation", "ities", "ings", "ical", "ness", "ment", "ions", "ies", "ied", "ing", "ion", "ity", "ous", "ive", "ize", "ise", "ed", "ly", "al", "es", "s", "y", "e"]

/** A rough stem: enough to make "structure", "structures" and "structural" one word. */
export function stem(word: string): string {
  for (const s of SUFFIXES) {
    if (word.length - s.length >= 4 && word.endsWith(s)) return word.slice(0, -s.length)
  }
  return word
}

/** Topic words of a text, stemmed, in order (repeats kept). */
export function terms(text: string): string[] {
  const out: string[] = []
  for (const w of text.toLowerCase().match(/[a-z0-9][a-z0-9'’]*/g) ?? []) {
    const bare = w.replace(/['’](s|t|re|ll|ve|d)?$/, "")
    if (bare.length < 2 || STOP.has(bare)) continue
    out.push(stem(bare))
  }
  return out
}

// ---------------------------------------------------------------- kind of turn

const SUM_RE =
  /\b(sum(mari[sz]e|mary)?\b.{0,12}\bup|sum (it|this|that)|summari[sz]e|summary|tl;?dr|gist|overview|outline|recap|main (points?|ideas?|argument|themes?)|most important (point|idea|thing)|each (section|part|chapter)|key (points?|ideas?|takeaways?)|what('s| is) (this|it|the (doc|document|book|page)) about)\b/i
const MORE_RE =
  /^(explain|say more|tell me more|more\b|go on|go deeper|deeper|dig|elaborate|expand|continue|keep going|unpack|why\b|how so|how\b|what do you mean|in what way|example|give (me )?(an? )?example|such as|like what|and\b|so\b|really|clarify)/i

/** Sum-up, follow-up, or a question. A follow-up needs an answer before it. */
export function askKind(said: string, thread: readonly DocAskLine[]): AskKind {
  const s = said.trim()
  if (SUM_RE.test(s)) return "sum"
  const hadAnswer = thread.some((l) => l.who === "bimby")
  if (!hadAnswer) return "ask"
  const n = terms(s).length
  if (n === 0) return "more"
  if (MORE_RE.test(s) && n <= 2) return "more"
  return "ask"
}

/** The last real question before this turn (skips follow-ups like "why?"). */
export function lastTopic(thread: readonly DocAskLine[]): string {
  for (let i = thread.length - 1; i >= 0; i--) {
    const l = thread[i]
    if (l.who !== "you") continue
    if (terms(l.text).length === 0) continue
    return l.text
  }
  return ""
}

/** Paragraph ids the last answer used. */
export function lastCites(thread: readonly DocAskLine[]): string[] {
  for (let i = thread.length - 1; i >= 0; i--) {
    const l = thread[i]
    if (l.who === "bimby") return l.cites ?? []
  }
  return []
}

// ---------------------------------------------------------------- index + BM25

interface DocIndex {
  tf: Map<string, number>[]
  len: number[]
  avg: number
  df: Map<string, number>
  /** Words in each paragraph's heading, for a small bonus. */
  head: Set<string>[]
  /** Index of the heading each block sits under (-1 before the first). */
  under: number[]
}

const indexes = new WeakMap<readonly DocFact[], DocIndex>()

export function docIndex(facts: readonly DocFact[]): DocIndex {
  const hit = indexes.get(facts)
  if (hit) return hit
  const tf: Map<string, number>[] = []
  const len: number[] = []
  const df = new Map<string, number>()
  const head: Set<string>[] = []
  const under: number[] = []
  const headTerms = new Map<string, Set<string>>()
  let lastHead = -1
  let total = 0
  for (const f of facts) {
    const t = terms(f.text)
    const m = new Map<string, number>()
    for (const w of t) m.set(w, (m.get(w) ?? 0) + 1)
    for (const w of m.keys()) df.set(w, (df.get(w) ?? 0) + 1)
    tf.push(m)
    len.push(t.length)
    total += t.length
    under.push(f.isHeading ? f.index : lastHead)
    if (f.isHeading) lastHead = f.index
    let h = headTerms.get(f.heading)
    if (!h) headTerms.set(f.heading, (h = new Set(terms(f.heading))))
    head.push(h)
  }
  const index = { tf, len, avg: facts.length ? Math.max(1, total / facts.length) : 1, df, head, under }
  indexes.set(facts, index)
  return index
}

/** Query words with weights: the question at full weight, extra context lighter. */
export function queryWeights(said: string, extra = "", extraWeight = 0.5): Map<string, number> {
  const q = new Map<string, number>()
  for (const w of terms(extra)) q.set(w, Math.max(q.get(w) ?? 0, extraWeight))
  for (const w of terms(said)) q.set(w, 1)
  return q
}

/** BM25 scores for every block (0 for no match), with a bonus for covering more of the question. */
export function scoreBlocks(facts: readonly DocFact[], query: Map<string, number>): number[] {
  const ix = docIndex(facts)
  const n = facts.length
  const k1 = 1.2
  const b = 0.75
  const idf = new Map<string, number>()
  for (const w of query.keys()) {
    const d = ix.df.get(w) ?? 0
    idf.set(w, Math.log(1 + (n - d + 0.5) / (d + 0.5)))
  }
  const qn = query.size || 1
  return facts.map((_, i) => {
    let s = 0
    let covered = 0
    for (const [w, weight] of query) {
      const f = ix.tf[i].get(w) ?? 0
      const inHead = ix.head[i].has(w)
      if (!f && !inHead) continue
      covered += weight
      const g = idf.get(w) ?? 0
      if (f) s += weight * g * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * ix.len[i]) / ix.avg)))
      if (inHead) s += weight * g * 0.3
    }
    return s ? s * (1 + covered / qn) : 0
  })
}
