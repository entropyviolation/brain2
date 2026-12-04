# `lib/text-network/` — Text network analysis (InfraNodus-style)

_Last mapped: 2026-12-02._

A graph of **words**, not things. A node is a concept. An edge means two
concepts sit near each other in a paragraph. Nobody draws the edges; they are
counted. The method is InfraNodus (Paranyushkin 2011, 2019). It is written
fresh here. No code is copied from either InfraNodus repo (see the license
table in [`docs/TEXT_NETWORK_PLAN.md`](../../docs/TEXT_NETWORK_PLAN.md) §0).

Pure functions. No store, no model. Built on read, in memory. The view is
`components/Docs/TextNetwork.tsx` (the **Network** key on the Docs menubar).

## Files

| File | Purpose |
|------|---------|
| `tokens.ts` | `STOPWORDS`, `lemmaCandidates` / `lemma` (plural, past, -ing only; with a vocabulary, the base form the text really uses wins), `vocabularyOf`, `tokenize`. `[[Title]]`, `#tag`, and `@mention` stay whole; `#MultiWord` folds to `#multi_word`. A `-word` entry in the hide list takes that word off the stoplist. A word with a digit is dropped. |
| `build.ts` | `buildTextNetwork(sources, { exclude, maxNodes, window })`. A 4-word window per paragraph: weight 3 next door, 2 one word apart, 1 two apart. The scan stops at a paragraph end. An `@mention` also joins every concept in its paragraph with weight 3, as the open InfraNodus code does; a `[[link]]` does the same with weight 1. Keeps the statements, so a word leads back to its paragraphs. `paragraphsFromHtml` (a saved topic link reads as `[[title]]`), `paragraphsFromText`. |
| `metrics.ts` | `adjacency`, `betweennessOf` (Brandes on hops, normalized 0..1), `weightedDegreeOf`, `louvain` (weighted, fixed order, communities numbered by size), `modularityOf`, `giantShare`, `normalizedEntropy`. |
| `analyze.ts` | `analyzeTextNetwork`: main concepts (top 10 by betweenness), topics (Louvain clusters of 2+ words, named by their top words, with share and influence), gaps, gateways, diversity state. Also `statementsWith`, `neighborsOf`, `compareAnalyses`, `gapQuestions`, `topicLine` (`[topic N]: words; relations; top paragraph`), `gapPrompt` (two topic lines joined by `and`), `entropyBits`, `diversityState`. |
| `page-topics.ts` | _Last mapped: 2026-12-03._ `pageTopics(html)`: the topics one page makes, top 6 by influence, named by their top 3 words. Under 40 words gives none. Used by the Topics row of the Docs Connections rail. |
| `export.ts` | `networkToGexf` (Gephi 1.3, with count, betweenness, and topic per node) and `networkToCsv` (edge list). |
| `index.ts` | Re-exports. |
| `text-network.test.ts` | Lemmas, window weights, hyperedges, paragraph walls, betweenness on two triangles, Louvain split, diversity rule, compare, export. |

## Readings

- **Size** is betweenness: how much meaning passes through a word.
- **Topics** are Louvain communities. Influence is a topic's share of all
  betweenness.
- **Gaps.** Pairs among the six most influential topics. Score is the
  geometric mean of the two influences over (1 + the edge weight between them,
  scaled by mean edge weight and topic size). Top three. Each gap names up to
  three **bridges** (words already touching both sides, other than the gap's
  own names) and template questions. **Ask BIM** puts `gapPrompt` in the BIM
  chat compose well; the person sends it.
- **Gateways.** Words seen at least twice, outside the main set, ranked by
  betweenness per use. InfraNodus calls these entrance points.
- **Diversity state.** The open InfraNodus rule (`docs/TEXT_NETWORK_PLAN.md`
  §2.3), in order: `M` modularity, `top` percent of words in the biggest
  topic, `E` entropy in bits of the topics of the top 4 words, `giant`
  percent in the largest connected piece. Spread holds when `E ≥ 1.5`, or
  `E = 0` with no word between others (top betweenness 0), or `E = 0` with
  `giant < 40`. **Dispersed** (restructuring): `M > 0.65`,
  `top < 50`, spread. **Diversified** (equalizing): `M > 0.4`, `top < 50`,
  spread. **Focused** (developing): `0.2 < M < 0.4` with `E ≥ 0.5`, or
  `M > 0.4`, `top ≥ 50`, `E ≥ 0.5`, or `M > 0.4`, `top < 50`, `E > 0.5`. **Biased** (forming): the rest. Influence
  dispersal is `E / 2`.
- **Latent layer.** Rebuild with the top N main concepts excluded, to see
  what sits under them.
- **Ask.** _Last mapped: 2026-12-03._ The Topic BIMBY (`lib/topic-ask-bimby/`)
  sends a model the focus as `topicLine`s, then the paragraphs that carry the
  most of it, numbered `S1…`. Topics can be saved as `topic` items
  (`lib/topic-types.ts`). The graph is still counted in code; the model only
  talks.
- **Compare.** The top 20 words of two texts: in both, only in one, only in
  the other.

## Choices

- A statement is a **paragraph**, not a sentence. Docs paragraphs are short
  and a day log line is one paragraph.
- Betweenness counts hops. Edge weight does not shorten a path.
- Lemmas are rules, not a dictionary. A wrong merge joins two ideas; a
  missed merge leaves near-twins, which is the lesser harm.
- At most 400 concepts (the most frequent) per network, so betweenness stays
  fast on a whole vault.

**Planned** (from `docs/TEXT_NETWORK_PLAN.md`): an IDEAS lens on BIM GRAPH,
the Cloud BIMBY (model-named topics and gap questions with a quote-or-drop
check), Day Log and chat scopes, `co-idea` link suggestions, and an Ideas gain
in List Gravity.
