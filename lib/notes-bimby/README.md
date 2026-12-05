# Notes BIMBY

_Last mapped: 2026-12-04_

Remembers a page you paste into BIM chat and answers questions about it later. An answer copied from another chat, a how-to, a page of info: it is kept word for word, nothing is logged, and no tracking is read from it. BIM chat only (lanes `notes` and `notes-ask`).

| You say | BIM does |
|---------|----------|
| A pasted page alone (the Ollama question and its answer) | Keeps it as a doc in Docs → BIM NOTES, titled by the question it answers. Offers "Attach to Brain2" and any item the page names |
| "remember this:" / "save this for later" and a paste, in one message | The same |
| "remember this" alone | "Paste it as your next message". The next line is kept. "cancel" stops the wait; a question or a BIM command goes on to the other lanes |
| "remember this for brain2:" and a paste | Keeps it and attaches it to Brain2 at once |
| "what were the options for keeping my mac always on?" | Finds the note and answers from its paragraphs. The note and the paragraphs used are in the fold |
| "how do I undo option b?" right after | Answered from the same note (a follow-up within 10 minutes needs one topic word, or "and …", "why", "explain") |
| "attach that to Brain2", "put this on the Ollama item", "attach the ollama note to brain2" | Puts the note on the item's Notes log (the text, up to 4,000 characters) and links the doc to the item (`about`) |
| "what notes have I kept?" / "forget the note about ollama" | Lists them / stops answering from one. Forget keeps the doc in Docs |

## How a paste is told from your own words

`looksLikePaste` in `read.ts`: 400 characters or more on 5 or more lines, with a code block, a list or headings, and "you" said at least as often as "I". A brain dump is written by "I", so it goes on to the dump lane. A recipe (ingredients and steps) is left to the kitchen lane, and a flight booking to the flight lane. A run of timed lines ("9am …") is a day told, not a page. "remember this: my gate code is 4412" is too short to be a page and stays with the `fact` lane.

## How a question finds its note

`coverage` scores each kept note on the question's topic words: the Doc Ask stems (`terms`), a word in the title counted twice, and a few same-meaning words ("mac" finds "MacBook", "always" finds "24/7", "shut" finds "closed"). A cold question (`notes-ask`) needs two topic words and at least half of them, or one word when it says it is about a note ("that note I saved"). "What are my options for dinner tonight?" or "what time do I shower on average?" do not match the Ollama note.

## How it answers

The Doc Ask BIMBY (`lib/doc-ask-bimby/`) runs on the kept doc. With LLM on, the main chat model answers in plain sentences and cites paragraphs. With LLM off or no model, the best paragraphs come back in code; a paragraph that ends in ":" ("To undo it:") brings the block after it, so the command comes too. The reply ends with "From your note “…”, kept Dec 4." (`docs/BIMBY_RULES.md`, rule 6).

Measured 2026-12-04 on this Mac: qwen2.5 14B answered the options question in 18 s, naming clamshell mode, `sudo pmset -a disablesleep 1` and Amphetamine.

## Where it is kept

A kept note is a Docs doc (`type: "note"`, folder `BIM NOTES`, tag `bim-note`). Attribute `keptFrom` = `bim-chat` marks it as one BIM answers from; `keptText` holds the paste word for word (up to 16,000 characters), so the phone and the Mac read the same words even though a doc body is stored per device. The question it answers is the doc's `summary`. Every write is one undo step and is stamped "Notes BIMBY".

## Files

| File | Role |
|------|------|
| `read.ts` | Pure. `readNotesAsk` (keep, wait, attach, list, forget), `looksLikePaste`, `pasteMarkdown` (each line its own paragraph), `titleOf`, `questionOf`, `isQuestion`, `coverage`, `strongMatch` |
| `run.ts` | `tryNotes` (lane `notes`), `askNotes` (lane `notes-ask`), `keptNotes`, `itemsNamedIn`. The paste wait (15 min), the last note used and a short Doc Ask thread per note are in memory |
| `notes-bimby.test.ts` | The Ollama paste: reading, title, matching, keep, answer, follow-up, attach, wait, lanes left alone, list and forget. `NOTES_LIVE=1` runs the answer on the local model |

Lanes: `notes` in `CHAT_LANES` (`lib/ingest/bim-lanes.ts`) right after `commands`, so no shape lane reads a paste's lines as plans or logs; `notes-ask` right after `clock`, after every lane that answers from tracked data. Blueprint: `lib/agents/adapters/notes-bimby.ts`. Item lookup for attach: `findItemsNamed` in `lib/item-show-bimby/run.ts`.

## Limits

- Only kept notes are searched, not every doc in Docs.
- A doc edited by hand in Docs is answered from its new body on the device that edited it; the other device reads `keptText` until the doc body syncs.

**Planned:** answer from every doc in Docs, not only kept notes; a better title from the model; attach to several items in one line ("attach that to Brain2 and Ollama").
