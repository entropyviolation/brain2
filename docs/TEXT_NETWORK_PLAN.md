# Text networks and vault habits: InfraNodus and Obsidian in Brain2

status: source

_Last mapped: 2026-12-02_

**Status: Planned.** Nothing here is built unless a line says **Landed**.
`lib/text-network/` and the Docs **Network** view (`components/Docs/TextNetwork.tsx`)
**Landed** on 2026-12-02, uncommitted. Rows below say which parts.

This file reads the real source of both tools, says what each piece does,
and gives the Brain2 form of it.

---

## 0. What was read, and what may be reused

| Source | What it is | License | Reuse |
|---|---|---|---|
| `noduslabs/infranodus` (head `aa79512`, Sep 2025) | The 2020 open version: Node, Neo4j, Sigma. The text scan, stopwords, lemmas, Louvain, the diversity score | Sustainable Personal Use License: personal, non-commercial, **no hosting it for others over a network** | Ideas and numbers only. No code copied |
| `noduslabs/infranodus-obsidian-plugin` | The newer tool's Obsidian graph view. Calls the hosted InfraNodus API for the graph and for AI | AGPL-3.0 | Ideas only. No code copied (Brain2 is public and not AGPL) |
| `obsidianmd/obsidian-api` | Type definitions for the closed Obsidian app: link cache, metadata cache | MIT | Shapes may be followed freely |
| `obsidianmd/obsidian-help` | The user manual: graph view, backlinks, links, bases, canvas | Docs | Behaviors described in our words |
| `obsidianmd/jsoncanvas` | The open canvas file format, spec 1.0 | MIT | The format may be adopted as is |

The Obsidian app itself is closed source. The open InfraNodus repo is the
old version. The hosted InfraNodus adds AI and newer algorithms that are not
in any public repo; what it does is read from the plugin, which calls it.

---

## 1. The one difference that matters

Brain2 already has four graphs. All four are **graphs of things**:

| Graph | Nodes | Edges | Where |
|---|---|---|---|
| BIM GRAPH tab | items, people, lists, dates, chat turns, lanes | links, membership, "turn named it" | `lib/memory-graph/build.ts`, `components/Bim/graph/memory-graph.tsx` |
| Links tab plate and Atlas | items | typed `ItemLink`s (23 relations), backlinks, derived edges | `lib/link-graph.ts`, `lib/link-constellation-layout.ts`, `lib/graph/insights.ts` |
| List Gravity | the items in one list | links, deps, parent, shared tags, shared lists | `components/Lists/lib/list-icon-gravity.ts` |
| Docs graph | doc pages and `[[names]]` | written links; "near" from shared rare words | `lib/doc-topics.ts`, `components/Docs/DocGraph.tsx` |

InfraNodus is a **graph of words**. A node is a concept. An edge means two
concepts sit near each other in a sentence. Nobody draws those edges.

The plugin README puts the difference with Obsidian plainly: Obsidian joins a
page only to the pages it links. InfraNodus also joins two `[[links]]` to
each other when they sit in the **same paragraph**, and joins every word in
that paragraph too. So the graph shows what you think *together*, not only
what you filed together.

That is the gap in Brain2. The graph math is already here
(`lib/graph/insights.ts`: Brandes betweenness, PageRank, bridges, label
propagation communities). It runs over items, not words.

---

## 2. InfraNodus, from its code

### 2.1 Words in (`lib/middleware/validate.js`, `extractConcepts`)

- A tokenizer splits each statement. Plain words shorter than 3 letters drop.
- Stopwords drop. Per-language lists, plus a user list where a leading `-`
  **removes** a word from the stoplist (`-not` keeps "not").
- Each word folds to a lemma (dictionary lemmatizers for English, Russian,
  German, French; Porter stemmers for the rest).
- `#hashtags` and `@mentions` are kept whole and are not lemmatized.
  `#MultiWord` is camelized and stored as `multi_word`.
- Emoji are kept as concepts.
- A mode switch: words and hashtags, hashtags only, or words only when the
  statement has no hashtags.

### 2.2 Edges (`lib/db/neo4j.js`, the scan)

- **Narrative scan.** Each concept links to the one before it, weight 3.
- **Gap scan** (on by default in settings, `scanGap = 4`). Each concept also
  links back to the words 2 and 3 places before it, with weight
  `3 + 1 − distance`: 2 and 1. So inside a 4-word window the weights are
  **3, 2, 1**.
- The scan never crosses a statement. A word never links to itself, unless a
  statement holds one concept only (then a self-loop keeps it on the graph).
- `@mentions` are a **hyperedge**: every concept in the statement links to
  every mention in it. A setting can link mentions only to each other.
- Every edge carries the statement id, the context (a named graph), the user,
  and a timestamp. A statement is a node too, so any word leads back to the
  sentences that hold it.
- A statement can belong to several contexts at once.

### 2.3 Reading the graph (`views/components/entries/Analytics/`)

- **Size** is betweenness centrality. The top 4 by betweenness are the
  "most influential" words and the default search.
- **Topics** are Louvain communities, nodes sorted by betweenness inside each.
  Modularity is computed on the result.
- **Diversity** (`PolysingularityLogic.ejs`). Four inputs:
  1. modularity `M`
  2. `top` = percent of nodes in the largest community
  3. `E` = Shannon entropy of which communities the top 4 betweenness words
     fall in (0 when all four share one topic; 2 when each is in a different
     topic)
  4. `giant` = percent of nodes in the largest connected component

  The rule, in order:

  | State | When | Caption |
  |---|---|---|
  | **Dispersed** | `M > 0.65` and `top < 50` and (`E ≥ 1.5`, or `E = 0` with a giant component under 40%) | restructuring |
  | **Diversified** | `M > 0.4` and `top < 50` and the same `E` test | equalizing |
  | **Focused** | `0.2 < M < 0.4` and `E ≥ 0.5`; or `M > 0.4` and `E > 0.5` | developing |
  | **Biased** | everything else | forming |

  The cutoffs are in the open code. Use these, not house guesses.
- **Influence dispersal** = `E / 2` as a percent.
- Other stats it shows: density, average degree, communities count, percent
  in the top topic, percent in the giant component.
- **Compare two contexts**: nodes in both, and nodes only in the added one.
- **Topic modeling** by LDA also exists (`Entry.getLDA`), as a second view.

### 2.4 The newer tool, from the Obsidian plugin

- **What goes in.** One page, picked pages, a folder, search results, pages
  from search results, a bookmark folder. Optionally the **backlink snippets**
  and **unlinked mention snippets** of the page.
- **How links count.** Settings: `[[links]]` and concepts together (default),
  `[[links]]` only, or concepts only. And: link mentions to each other when in
  the same paragraph (default), or to the parent page only ("Obsidian style").
  A `[[link]]` is treated as one whole concept, like a hashtag.
- **The graph sent to the AI is text.** For each topic: its top words as
  short relation lines (word – word), plus the one top statement of that
  topic, as `[cluster N]: name; relations; statement`. Gaps are sent as the
  two clusters' lines joined by "and".
- **AI modes**: question (bridge a gap), develop, transcend (go past the
  text), summary, graph summary (one per topic), and a chat. Each can run on
  the whole graph, chosen topics, chosen words, chosen statements, or a gap.
- **Topic names** come from the AI ("aiName"); without it, top words.
- **Navigation.** Back / next / gap walks the source statements of what is
  selected, and jumps to the line in the page.
- **Words to links.** Pick concepts and the plugin wraps them as `[[ ]]` in the
  source text. A discovered idea becomes a real link.
- **Metrics listed**: betweenness, relative influence, modularity,
  relevance (betweenness plus degree), main bigrams.

---

## 3. Obsidian, from its API and manual

### 3.1 The link cache (`obsidian.d.ts`)

- `metadataCache.resolvedLinks`: source path → { target path → **count** }.
  `unresolvedLinks`: the same for links to pages that do not exist. A link
  is counted, not only present.
- `CachedMetadata` per file: `links`, `embeds`, `tags`, `headings`,
  `sections`, `listItems`, `frontmatter`, `frontmatterLinks`, `blocks`
  (`^id` anchors), footnotes. Each with a position in the file.
- `getFirstLinkpathDest` resolves a short link name to the nearest file.
  `fileToLinktext` writes the shortest unique name.

### 3.2 Graph view (manual)

- Node size grows with how many notes link to it.
- **Filters**: search, tags on/off, attachments on/off, existing files only,
  orphans on/off.
- **Groups**: a search query plus a color. First match wins.
- **Display**: arrows, text fade threshold, node size, link thickness.
- **Forces**: center, repel, link force, link distance. Four sliders.
- **Time-lapse**: notes appear in order of creation.
- **Local graph**: the same settings plus **depth**.

### 3.3 Backlinks (manual)

- Two folds: **Linked mentions** and **Unlinked mentions** (the page's name
  appearing as plain text with no link). An unlinked mention has a **Link**
  button that turns it into a link.
- Options: collapse, show more context (the full paragraph), sort order,
  filter by search.
- Outgoing links shows the same two folds in the other direction.

### 3.4 Bases and Canvas

- **Bases**: a saved view over all notes. Filters with `and` / `or` / `not`
  and functions like `hasTag`, `hasLink`, `inFolder`; formulas; per-view
  `groupBy`, sort, summaries. Views are table, cards, list, and map.
- **JSON Canvas 1.0**: `nodes` (text, file, link, group; x, y, width, height,
  color) and `edges` (fromNode, toNode, sides, ends, label, color). An open
  format, MIT.

---

## 4. Where each piece lands in Brain2

| Piece | Brain2 today | Plan |
|---|---|---|
| 4-word scan, 3/2/1 | **Landed**, `lib/text-network/build.ts` (`WINDOW = 4`). A statement is a Docs paragraph | Scan per sentence if paragraphs prove too long (TN-W1) |
| Stopwords, lemmas | **Landed**, `lib/text-network/tokens.ts`. Lemmas prefer a base form the text uses. `-word` in the hide list keeps a stopword (TN-W2 **Landed**) | — |
| `#tags`, `[[links]]` as whole concepts | **Landed**. `#MultiWord` folds to `#multi_word` | Item titles and people's names as whole concepts too (TN-W3) |
| `@mention` hyperedge | **Landed** for `@mention` and `[[link]]`: each joins every concept in its paragraph, weight 3 for `@mention` (InfraNodus `narrativeScanWeight`), 1 for `[[link]]` | A person or item named in plain words does the same (TN-W4, rest) |
| Statement nodes, contexts | **Landed** in part: statements keep source doc id, title, and paragraph index; the view lists and opens them | Each concept keeps its statements and the item, doc, day or chat line they came from (TN-W5) |
| Betweenness, Louvain, modularity | **Landed**, `lib/text-network/metrics.ts`. Its own copy, because words need weighted Louvain and `insights.ts` uses label propagation over a `KnowledgeGraph` | Fold into one copy when items get weighted edges (TN-W6) |
| Diversity state | **Landed** with the open code's rule in §2.3, including the top-betweenness-zero case (TN-W7) | — |
| Compare two contexts | **Landed**: `compareAnalyses`, page against page in the view | "This month vs last month" for Day Logs (TN-W8) |
| Graph as text for the model | **Landed** in part: `topicLine` and `gapPrompt` (`[topic N]: words; relations; top paragraph`, two sides joined by `and`). **Ask BIM** fills the compose well; the person sends. **Landed** 2026-12-03 in Docs: the Topic BIMBY (`lib/topic-ask-bimby/`, **Ask** in the Network face) talks about a topic, a gap, picked words or the whole network, cites paragraphs, gives ideas and a name, and saves topics and notes as `topic` items | §6 Cloud BIMBY: the BIM GRAPH IDEAS lens, the quote-or-drop check, and the plan card are still **Planned** |
| Words to links | **Landed** in part: **Page** on a picked word opens or makes that page; its Mentions row links the plain uses | Wrap the word as `[[ ]]` across scope in one step (§7) |
| `resolvedLinks` with counts | **Landed** in Docs (TN-O4): `TopicLink.count` counts every `[[link]]`; a page grows with the links pointing at it, a repeated link draws thicker | `ItemLink.weight` for items |
| Unresolved links | **Landed** in Docs (hollow ring) | — |
| Block anchors `^id` | Docs has `[[Title#Heading]]` only | Planned later; not needed for clouds |
| Graph filters and groups | **Landed** in Docs (TN-O3): search (`#tag`, `title:`), tags as nodes, names with no page, orphans, near lines; groups of a query and an ink, first match wins. Groups **Landed** on BIM GRAPH and the Atlas too, one shared list (`lib/graph/graph-groups-store.ts`, `is:person` and friends) | Filters on BIM GRAPH |
| Four force sliders | List Gravity has G and per-source gains | Add repel and link distance to Gravity settings (TN-G2) |
| Time-lapse | **Landed** in Docs (TN-O5): **Animate** shows pages by creation time, each name or tag after the first page that reaches it | Atlas |
| Local graph depth | **Landed** in Docs (TN-O6): **Local** and depth 1–3 on the page graph. Links plate ring 2, BIM walk | A depth key on BIM GRAPH |
| Unlinked mentions + **Link** | **Landed** in Docs (a **Link** key per page) and for items (TN-O1): BIM GRAPH draws "mentions it" and **Link it ✓** writes a `mentioned` link, one undo step | — |
| Backlink context | **Landed** in Docs (TN-O7): **Context** on From and Unlinked shows each paragraph and how many places | Filter by search |
| Bases | Smart lists, list rules, Spreadsheet view | Already the house form. No new format |
| JSON Canvas | **Landed** 2026-12-02: Export / Import Canvas on a list's Desktop (`lib/json-canvas.ts`, `components/Lists/lib/list-desktop-canvas.ts`) | Import matches Obsidian file and text nodes by title, so a vault canvas lays out items (TN-O8) |

---

## 5. The Idea Cloud

One named idea: a text network over one chosen scope, drawn and read the
InfraNodus way.

**Scopes** (the plugin's "what goes in", in Brain2 terms):

- one item: title, notes, note log, children's titles
- one list or a smart list
- one doc; a doc plus its backlink paragraphs and unlinked mentions (TN-O7)
- a Docs search result
- a date range of Day Logs
- a date range of BIM chat (your lines only)
- the stored prose: why-not-done, gratitude, plans

Built on read, in memory. No new store. Real chat text never leaves the
device and never lands in the repo.

**View.** The BIM GRAPH radar already draws nodes on CRT glass. An **IDEAS**
lens draws a cloud there: size by betweenness, ink by topic, the diversity
state and its caption in one line with `n` statements and the date range.
Click a word: its statements, word for word, back / next through them, and a
key to open where each came from. Hide a word, and the cloud is rebuilt
without it.

---

## 6. The Cloud BIMBY (talking to a cloud)

BIM GRAPH lists "a chat scoped to one node" as **Planned**. The Cloud BIMBY
is that, for a cloud.

- **Prompt shape**, from the plugin: per topic, `[topic N]: top words; word –
  word relations; its one top statement`. A gap is the two topics' lines with
  "and" between. Only the selection goes in.
- **Modes**, from the plugin: **question** (bridge a gap), **develop** (take a
  topic further), **transcend** (what this text leaves out), **summary** (one
  line per topic), and free chat.
- **Topic names.** The model may name a topic. The name is shown beside the
  top words, never instead of them.
- **Check.** Every claim names a word from the cloud, or it is dropped (the
  quote-or-drop check in `lib/graph-bimby/llm.ts`).
- **Extract and sort.** A plan card (`components/Bim/report-card.tsx`): a list
  per topic, an item per idea, each linked `about` the items its statements
  came from. Ghost nodes until Accept (`lib/graph-bimby/ghosts.ts`).
- **Trace.** Evidence fold and thought stay. The evidence rows are the
  statements the prompt used.

The cloud is counted in code. The model only talks and proposes. Knowledge
graph law 3 holds: an accepted card writes a **recorded** link.

---

## 7. Linking

The cloud never writes a link by itself.

- **Words to links** (the plugin's feature). Pick a concept and choose
  **make it an item**: a new item (or the matching one) is proposed, and each
  source statement gets a `mentions` link to it. In Docs, the word in the text
  becomes `[[Word]]`.
- **Same idea, no link.** Two items in one topic with no link go to the
  graph inbox as a `co-idea` suggestion, beside `lib/graph/densify/`
  `co-member` and `co-time`.
- **Unlinked mention** (Obsidian). TN-O1.
- **Gap bridge.** An accepted gap question can be kept as a `formulation`
  item linked to both topics' items.

Accept writes through `commitItemEdit`. One undo each.

---

## 8. Gravity

List Gravity pulls orbs by links, deps, parent, shared tags and shared lists,
each with a gain (`GravitySettingsDialog`).

- **TN-G1 Ideas gain.** Two items attract by the summed weight of the
  concepts their texts share in the list's cloud. Default 0.
- **TN-G2 Obsidian's forces.** Gravity settings gain **repel** and **link
  distance** beside G and the gains, so the four Obsidian sliders all exist.
- With ideas on: one basin per topic; a bridging item sits between basins;
  an empty band between basins is a gap, with a key that asks the Cloud
  BIMBY about it; orb glow takes the topic ink.
- Later: mass from the item's betweenness in the cloud.

---

## 9. Build order

1. `lib/text-network/` (**Landed** 2026-12-02, with W2, W4 in part, W5 in
   part, W7).
2. IDEAS lens on BIM GRAPH.
3. Cloud BIMBY: prompt shape, modes, plan card.
4. Words to links; `co-idea`. (TN-O1 for items, TN-O7, and the Docs Link key **Landed** 2026-12-02.)
5. TN-G1, TN-G2.
6. TN-O8 canvas. (TN-O3, O4, O5, O6 **Landed** in Docs 2026-12-02; TN-O3 groups
   also on Atlas and BIM GRAPH. Time-lapse and depth there still to do.)

## 10. Refused

- Copying code from either InfraNodus repo. One license forbids hosting, the
  other is AGPL. The method is public (Paranyushkin 2011, 2019); write it fresh.
- Sending vault text to the hosted InfraNodus API. Brain2 stays local.
- A model that draws the network. The network is counted.
- Embeddings deciding links at runtime (knowledge graph law 3).
- A stored copy of any cloud. It is rebuilt on read.
