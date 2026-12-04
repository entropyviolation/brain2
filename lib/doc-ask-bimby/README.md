# `lib/doc-ask-bimby/` — Doc Ask BIMBY

_Last mapped: 2026-12-03_

A **BIMBY** that has read one document. The **Ask** key in the Docs title row opens a chat beside the page (`components/Docs/doc-ask-panel.tsx`). You ask about the document; it answers from the document's own paragraphs and says which ones it used. It only reads. It never writes to the page.

## How it answers

1. **Facts** (`ask.ts`, pure). `docBlocks` walks the page's leaf blocks in order (paragraph, heading, list item, quote, table row with text and no block inside). Each becomes `P1`, `P2`, … with the heading it sits under. The same walk runs on the live page, so the panel's `P7` key scrolls to the same block.
2. **Sheet** (`docSheet`). The model reads 4,096 tokens in all, so the page gets about 8,600 characters less the thread and question. A page that fits goes whole. A longer page keeps every heading, the opening, then the paragraphs that share the most words with the question, shown in page order, with a last line that says how many were left out. Each paragraph is cut at 600 characters.
3. **Model** (`run.ts`). The main BIM chat model (`chatCrew`, `ollamaCall`), temperature 0.3, 900 tokens, one JSON shape: `thought`, `answer`, `cites`. Unknown cite ids are dropped. General knowledge must start "Not in this document:". No model, an error, or a bad reply gives the **code answer**: the four paragraphs that share the most words, or the section headings. The reason goes in the Trace.

A secret document gets only the code answer while chat secrets are off. The last 6 turns go with each question.

On 2026-12-03 "Sum this up in a few lines." on a Day Log (54 paragraphs) came back from qwen2.5 14B in 19 s, citing five paragraphs.

## Threads

Per document on this device, localStorage `brain2-doc-ask-threads`, the last 40 lines. **Clear** empties it.

## Files

- `ask.ts`: `docBlocks`, `docFacts`, `docSheet`, `docAskPrompt`, `DOC_ASK_SCHEMA`, `checkReply`, `scriptAnswer`, `starterQuestions`, `DocAskLine`.
- `run.ts`: `askDoc`, `loadDocThread`, `saveDocThread`.
- `doc-ask.test.ts`: fiction page (Ada Lovelace, Carl Jung): blocks, sheet cut, cite check, code answer, secret guard, model fallback, threads.

Test: `npx vitest run --exclude '.claude/**' lib/doc-ask-bimby`

## Limits

- One document at a time. It does not read linked pages or the rest of Docs.
- A long page does not fit whole; the question decides which part the model sees.
- No streaming: a turn waits for the whole answer.

**Planned:** threads synced to the hub like the Item Expert's, so the iPhone shows the same thread; asking across a folder or the linked pages; proposing edits as a card the person applies.
