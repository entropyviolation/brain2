# `lib/list-view-features/` — Prebuilt features for a list's Default view

_Last mapped: 2026-12-01_

A **view feature** is a feature built once, in code, that any list can wear on its Default display. A list holds a feature as a few filled slots on `List.defaultView.features` (`ListViewFeature` in `lib/types.ts`). The Lists BIMBY adds one by picking a kind and filling its slots (tool `view-feature`, `lib/lists-helper/view-feature.ts`). A model would fill the same slots. All the behaviour lives here, so the BIMBY never writes code or UI.

## Kinds

| Kind | Slots | What it does |
|------|-------|--------------|
| `semantic-search` | label, attribute | A labelled search bar at the top of Default view. Typing ranks the rows by how closely the attribute's terms mean the words. While it has words, that attribute sits right after the name, and each term shows how hard it was hit. |

Example: on **Books I Own**, "i want to add a search labeled "Semantic Subject Search" that semantically searches books in this list by "Dewey subjects" attribute" stores `{ id: "semantic-subject-search", kind: "semantic-search", label: "Semantic Subject Search", attributeId: "attr_dewey_subjects" }`.

## How semantic search ranks

- **Terms.** A multi-text value is its entries. A text value is split on `;`, `|`, new lines and commas (not the comma in "1,000"). Each distinct term on the list is scored once per query.
- **By meaning.** `embedScores` (`lib/bim-flow/ollama.ts`, local `nomic-embed-text`) gives each term's cosine to the query. It caches vectors for the page's life, so only the query is new on each keystroke after the first.
- **A hit.** Raw cosine is not a hit by itself: nomic puts unrelated short phrases near 0.45. A term hits when it clears `max(0.58, the query's 90th-percentile term score + 0.06)`. Its strength (0–1) blends how far past that bar it is against a ceiling of 0.85 and against the best term for the query (`strengthsFromCosines`). The bar was calibrated on the 302 Dewey terms of Books I Own (Dec 1 2026).
- **By words, always.** `wordStrength` adds literal hits ("math" → "Mathematics"; a shared root of five letters or more that covers all but the last two letters of the shorter word, so "psychedelics" is not "psychology"). A term keeps the larger of its meaning and word strengths.
- **A row's match.** Its hits combine as a noisy-or, `1 − Π(1 − s)` (`combineHits`). Two middling hits beat one, and every extra hit adds. Rows sort by match, then by hit count. Rows with no hit keep their order below and are dimmed.
- **Model off.** The bar ranks by words at once while it waits, and it stays that way when the model does not answer. The bar says `by words` or `by meaning`.

## Files

| File | Role |
|------|------|
| `catalog.ts` | `VIEW_FEATURES` (each kind's title, sentence, slots, default label), `sanitizeViewFeatures` (used by `sanitizeListDefaultView`), `viewFeatureId`, `withViewFeature` (same label replaces), `withoutViewFeature`. Pure. |
| `semantic-search.ts` | `termsOf`, `distinctTerms`, `wordStrength`, `strengthsFromCosines`, `combineHits`, `rankRows`, and the one async step `scoreTermsByMeaning`. |
| `semantic-search.test.ts` | Terms, calibration, noisy-or, ranking order, model on and off, and the catalog sanitizer. |

The UI is `components/Lists/list-content/ViewFeatureBars.tsx`: `DefaultWithFeatures` wraps the Default rows in `ListContentPanel.tsx`, and `ListContentDefault.tsx` draws the lead cell. See `components/Lists/DEFAULT_VIEW.md#view-features`.

## Planned

- More kinds that fill the same seam: a word filter over one attribute, a facet strip of an attribute's terms, a "similar to this item" key.
- Showing and removing features from List Settings → Default view mode settings. Today only the Lists BIMBY adds or removes them.
- A small model that fills the slots from a free-form line when the code grammar misses. It would emit the same `view-feature` call.
- Bars on Details and Spreadsheet. Today they show in Default view only.
- Embedding the phone's terms through the hub. `embedScores` asks the Mac's own daemon, so on the iPhone the bar ranks by words.
