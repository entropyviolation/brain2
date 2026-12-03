# Learn BIMBY

_Last mapped: 2026-12-01_

You look something up, then paste what you learned into BIM chat. BIM keeps it as items, links and facts, so the ideas can be found, walked in the graph, and asked about later.

## How you reach it

- **The Google key on your own line.** Hover a line you sent in the desktop console: a redo icon and a search icon sit beside its stamp. Long-press or right-click a line on the phone: **Search Google**. Google opens in the browser on your exact words. The Electron shell sends any http link to the system browser.
- The key also arms a lookup (`useLookup`, kept on this device for 6 hours). The well shows "↳ looked up …" with ✕, and the box asks for the paste.
- The next line you send that is long enough (60 characters, or more than one line) goes to this BIMBY. A short line leaves the lookup armed. Your line shows "↳ learned from Google: …".
- With no key, a line that starts "learned:" or "learned about <topic>:" does the same.

Only the query leaves the device, and only when you press the key. `\secret` spans are cut from it first.

## What it keeps

One undo step (`runAsAction`, and the facts store has undo hooks):

| What | Where |
|------|-------|
| Topic item, named for what you searched ("what is a heat pump?" → "Heat pump") | The **Learned** list. Notes: the summary, your paste whole, and the search with its Google link. The same name on that list gets the new notes |
| One item per concept, with its gist as a note ("From Heat pump: …") | The Learned list. A concept already in the vault by exact name, on any list, is reused and gets the note |
| A `mentioned` link from the topic to each concept | The topic's `links`. The Links tab and BIM's GRAPH walk from one to the other |
| One told fact per concept, and one for the topic summary | `useBimFactsStore` (`bimchat-facts`). "what is X?" is then answered from it (`bim-facts.ts`) |

## How it reads

`read.ts` is code and runs every time. It cuts page chrome ("AI Overview", "Show more", "[1]", "AI responses may include mistakes"). Concepts come from "**Term**: …", "Term: …" or "Term — …" lines, a short heading line followed by its text, and "Term is a …" sentences. Section words (Overview, Benefits, Examples, Key parts) and pronoun leads are not concepts. Facts are whole declarative sentences. At most 12 concepts and 16 facts.

With LLM on, the main local model reads the paste too (`LEARN_PROMPT`, one schema-bound call, 60 s limit). Its concepts come first, the code's extra ones follow (`mergeLearned`). No model, or no answer in time, leaves the code read. The route says which: `LEARN · 5 concepts · 4 new · model + code`.

## Files

| File | Role |
|------|------|
| `lookup.ts` | `startLookup` (open Google, arm), `useLookup`, `liveLookup`, `isLearnPaste`, `googleUrl` |
| `read.ts` | `readLearned`, `mergeLearned`, `topicOf`, `cleanPaste`, `parseLearnedLine`. Pure |
| `run.ts` | `learnFrom` (read, then file), `fileLearned`, `factsOf`, `LEARN_PROMPT` |
| `read.test.ts` | Reader, merge, typed line, and filing with fake stores |

Wired in `lib/ingest/bim-chat.ts` (`sendToBim` opts `learned`, ahead of card and line replies; `rememberLearned`, `learnModelRead`) and `components/Bim/use-bim-chat.ts` (`lookup`, `clearLookup`).

**Planned:** read the Google results page itself through the Mac hub (`/api/web-search`) so no paste is needed; propose typed relations between concepts (`part-of`, `causes`) through the graph inbox instead of only `mentioned`.

Not checked in the running app yet.
