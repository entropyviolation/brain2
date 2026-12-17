/**
 * lib/thought-see/topics.ts — Words that set one set of lines apart
 *
 * No model. Content words (stopwords dropped, a light lemma) that show up in the
 * lines you are looking at more than in the lines around them. The lab draws these
 * on a cluster and on the open sheet. They are not stored and they are not features.
 */

import { tokenize, vocabularyOf } from "@/lib/text-network/tokens"

export type TopicWord = { word: string; lines: number }

function docs(texts: readonly string[], vocab: ReadonlySet<string>): Set<string>[] {
  return texts.map((text) => new Set(tokenize(text, new Set(), 3, vocab).map((tok) => tok.id)))
}

/**
 * Distinctive words in `focus`, measured against `rest`. A word has to land in at
 * least two focus lines when the set is large. When nothing clears that bar, the
 * most common content words in the focus stand in, so a cluster still has a name
 * you can read.
 */
export function topicWords(focus: readonly string[], rest: readonly string[] = [], limit = 6): TopicWord[] {
  const kept = focus.map((t) => t.trim()).filter(Boolean)
  if (!kept.length || limit < 1) return []
  const others = rest.map((t) => t.trim()).filter(Boolean)
  const vocab = vocabularyOf([...kept, ...others])
  const focusDocs = docs(kept, vocab)
  const restDocs = docs(others, vocab)
  const tally = (sets: Set<string>[]) => {
    const counts = new Map<string, number>()
    for (const set of sets) for (const word of set) counts.set(word, (counts.get(word) ?? 0) + 1)
    return counts
  }
  const inFocus = tally(focusDocs)
  const inRest = tally(restDocs)
  const focusN = Math.max(1, focusDocs.length)
  const restN = Math.max(1, restDocs.length)
  const minLines = focusDocs.length >= 8 ? 2 : 1
  const ranked: { word: string; lines: number; score: number }[] = []
  for (const [word, lines] of inFocus) {
    if (lines < minLines) continue
    const inside = lines / focusN
    const outside = ((inRest.get(word) ?? 0) + 0.35) / restN
    ranked.push({ word, lines, score: inside / outside })
  }
  const lifted = others.length ? ranked.filter((row) => row.score >= 1.2) : ranked
  const pool = lifted.length ? lifted : ranked
  pool.sort((a, b) => b.score - a.score || b.lines - a.lines || a.word.localeCompare(b.word))
  return pool.slice(0, limit).map(({ word, lines }) => ({ word, lines }))
}
