# `lib/doc-ask-bimby/` — Doc Ask BIMBY

_Last mapped: 2026-12-04_

A **BIMBY** that has read one document. The **Ask** key in the Docs title row opens a chat beside the page (`components/Docs/doc-ask-panel.tsx`). You ask about the document; it answers from the document's own paragraphs and says which ones it used. It only reads. It never writes to the page.

## How it answers

1. **Facts** (`ask.ts`, pure). `docBlocks` walks the page's leaf blocks in order (paragraph, heading, list item, quote, table row with text and no block inside). Each becomes `P1`, `P2`, … with the heading it sits under. The same walk runs on the live page, so the panel's `P7` key scrolls to the same block.
2. **Kind of turn** (`askKind` in `find.ts`). A **sum-up** ("sum this up", "overview", "main points", "each section"), a **follow-up** ("explain further", "why?", "go on": no topic words of its own, and an answer before it), or a **question**. A bare topic ("the hierarchical structure of meaning") is a question: the model explains what the page says about it.
3. **Sheet** (`buildSheet`). The model reads 4,096 tokens in all, so the page gets about 8,400 characters less the thread and question. A page that fits goes whole. A longer page is cut by kind:
   - **Sum-up:** the page's **digest** once it is built (see below): the most detailed level of notes that fits, each under the id of its part's first paragraph. Until then, a skim of the whole page. The opening, the headings (the top levels that fit in 40% of the room, or an even spread of them), and the first lines under each chosen section. With no headings, evenly spaced paragraphs.
   - **Question:** BM25 over the page's paragraphs (`find.ts`). Words are cut to a rough stem, so "hierarchical", "hierarchy" and "hierarchies" match. A word rare in this page counts for more; a long paragraph does not win by length. The six best keep their neighbors; each run shows its heading; the top three are marked `(best match)`. A short question ("and Escher?") also searches the last real question, lighter.
   - **Follow-up:** the paragraphs around what the last answer cited (out to three either side, about half the room), then a search on this turn and the last real question.
   Paragraphs are shown in page order, `…` where a run was skipped, each cut at 600 characters, with a last line that says how many were left out. Before 2026-12-04 the cut used raw word overlap, so "explain further" searched for "explain" and "further" and a book's sum-up saw one corner.
4. **Model** (`run.ts`). The main BIM chat model (`chatCrew`, `ollamaCall`), temperature 0.3, 900 tokens, one JSON shape: `thought`, `answer`, `cites`. Unknown cite ids are dropped, and `(P12)` written into the answer is taken out. The prompt asks for the ideas themselves, never "The document discusses", and gives each kind its own task line. General knowledge must start "Not in this document:". No model, an error, or a bad reply gives the **code answer**: the four paragraphs that share the most words, or the section headings. A paragraph that ends in ":" ("To undo it:") brings the block after it (2026-12-04), so a command under it is not cut off. The reason goes in the Trace.

## Digest

_Last mapped: 2026-12-04._ A long page (one that does not fit a call, `fitsWhole`) can be **digested**: every paragraph read once, summed, and kept, so a sum-up is drawn from all of it and not a skim.

- **Shape** (`digest.ts`, pure). `digestTree` cuts the page into parts of about 7,000 characters, starting a new part at a heading once a part is 40% full (paragraphs cut at 1,500). Part notes are then merged a few at a time into group notes, level by level, until 12 or fewer are left. The shape comes from the parts alone, so the panel knows the call count before any call. A 2,500-paragraph page is about 45 calls; a 28,000-paragraph book about 260.
- **Notes.** One call per part (`partPrompt`, 2–4 sentences of what it actually says), then one per group (`mergePrompt`, 3–5 sentences). `DIGEST_SCHEMA` is one string, 700 characters at most; temperature 0.2, 260 tokens.
- **Kept by content.** Each note sits under a hash of what it read: a part's text, or a group's child keys. After an edit only the changed parts and the groups above them are summed again; notes no longer in the tree are dropped on the next run.
- **Run** (`digest-run.ts`). `runDigest` writes the missing notes, parts first, as `background` model calls: they wait while BIM chat or a Doc Ask question runs, one at a time across windows. Each note is saved when written. Three failures in a row stop the run with the reason; the notes stay.
- **Panel.** **Digest** in the Ask header (long pages, not secret ones) starts it and shows `Digest 34/260`; its tooltip gives the time left from the run's own pace. Click again to pause. Closing the panel or switching page stops the run and it picks up when the panel next opens (`DIGEST_RESUME`). When every note is in, the key reads **Digest ready** and sum-ups read the digest. A sum-up before then skims, and the Trace says how far along the digest is.
- **Kept** per document on this device, localStorage `brain2-doc-ask-digests`, the 12 most recently touched documents.

A secret document gets only the code answer while chat secrets are off. The last 6 turns go with each question, each answer with the ids it used. The Trace shows what was read (`read`: whole page, skim, search words and best ids, or the follow-up anchors).

On 2026-12-03 "Sum this up in a few lines." on a Day Log (54 paragraphs) came back from qwen2.5 14B in 19 s, citing five paragraphs. On 2026-12-04, on a 2,522-paragraph fiction page, the sum-up named all four people across 60 parts (37 s), the topic question built on the best match (26 s), and "explain further" added new detail from around the cited paragraphs (42 s).

## Used elsewhere

The Notes BIMBY (`lib/notes-bimby/`) runs `askDoc` on a note kept from BIM chat, so a question in BIM chat is answered the same way.

## Threads

Per document on this device, localStorage `brain2-doc-ask-threads`, the last 40 lines. **Clear** empties it.

## Files

- `ask.ts`: `docBlocks`, `docFacts`, `fitsWhole`, `buildSheet`, `docSheet`, `docAskPrompt`, `DOC_ASK_SCHEMA`, `checkReply`, `scriptAnswer`, `starterQuestions`, `DocAskLine`.
- `find.ts`: `askKind`, `lastTopic`, `lastCites`, `stem`, `terms`, `docIndex` (BM25 index, kept per `facts` array), `queryWeights`, `scoreBlocks`.
- `run.ts`: `askDoc` (takes the digest notes), `loadDocThread`, `saveDocThread`.
- `digest.ts`: `digestTree`, `digestProgress`, `partPrompt`, `mergePrompt`, `checkNote`, `digestSheet`, `hashText`, `DIGEST_SCHEMA`.
- `digest-run.ts`: `runDigest`, `loadDigest`, `saveDigest`, `DIGEST_RESUME`.
- `digest.test.ts`: tree shape, notes kept across an edit, sum-up reads the digest only when ready, a full run, pause and resume, giving up after three failures.
- `doc-ask.test.ts`: fiction page (Ada Lovelace, Carl Jung): blocks, sheet cut, stems, kind of turn, a rare passage over repetitive ones, follow-up reads around the last cites, whole-page skim, cite check, code answer, secret guard, model fallback, threads.

Test: `npx vitest run --exclude '.claude/**' lib/doc-ask-bimby`

## Limits

- One document at a time. It does not read linked pages or the rest of Docs.
- A long page does not fit whole; the kind of turn and the question decide which part the model sees. A sum-up of a book is a skim of section openings until its digest is built. A digest of a book takes the better part of an hour of local model time.
- No streaming: a turn waits for the whole answer.

**Planned:** questions that use the digest too (pick the parts whose notes fit, then search inside them); digests synced to the hub so a book is digested once for every device; threads synced to the hub like the Item Expert's, so the iPhone shows the same thread; asking across a folder or the linked pages; proposing edits as a card the person applies.
