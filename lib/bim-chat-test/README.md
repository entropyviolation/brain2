# `lib/bim-chat-test/` — BIM chat test: pairs, sealed reruns, export

_Last mapped: 2026-12-04_

The logic behind the BIM chat test page (`components/BimChatTest/README.md`). Nothing here writes the vault.

| File | Role |
|---|---|
| `types.ts` | `TestPair` (your line and the replies then), `TestRerun`, `TestNote`, `TestPayload` (with `hidden`), and `TestStep` (a rerun's Trace event: id, parent, times, depth, data). |
| `pairs.mjs` | `chatPairs(hub, exportRows)`: every line you sent with the BIM lines that answered it. Reads the hub chats file (`convos` and deleted `kept`) and the older `data/bim-log-export/bim-chat.jsonl` (rows the hub already has are skipped). Replies match by `replyTo`, else the BIM lines right after yours. Keeps BIM's previous line as `lastBim`, and names a card a reply drew (`cardKindOf`). Plain JS so the hub route can import it. |
| `view.ts` | `filterPairs` (words and All / Rerun / Changed / Optimal / No reply), `rerunChanged`, `rangeIds` (shift-click), `casesOf` (selected ids to export cases, oldest first), `visiblePairs` (the lines not deleted from the page), and `rerunTrace` (a rerun's saved steps back as a `Trace`, so the Thought sheet draws it like a live turn). |
| `export.ts` | `exportMarkdown` and `exportJson`: the selected cases with a preamble an LLM can read cold. Fences grow when the text holds backticks. |
| `rerun-worker.live.test.ts` | The sealed worker. Not a test: it runs under vitest for the stores' browser shim, as the scorecard does. Started by `scripts/bim-chat-test-api.mjs` with `BIM_CHAT_TEST_WORKER=1`; serves `POST /rerun` on 127.0.0.1. Loads the vault JSON (`BIM_CHAT_TEST_VAULT`) into its own `localStorage`, puts every store back before each line, and lets `fetch` reach only Ollama on port 11434. Answers the reply, fan-out parts, the card as data (`cardOf`), what it would have written, and the Trace as steps (`stepsOf`: each keeps the event's id, parent and times, so the Thought sheet can nest and time them). Stops on `/quit` or when the hub process (`BIM_CHAT_TEST_PARENT`) is gone. Skipped in a normal test run. |
| `bim-chat-test.test.ts` | Pairs, export and view. Made-up lines only. |

The route and its own file are in `scripts/bim-chat-test-api.mjs` (tested by `scripts/bim-chat-test-api.test.ts`): `GET` the payload, `POST { rerun }`, `{ note }`, `{ drop }`, `{ tag }`, `{ add }`, `{ remove }`, `{ delete: { ids } }` (a typed line goes for good; a chat line is added to `hidden`), `{ restore: { ids } }`, and `{ worker: "stop" }`. The worker starts on the first rerun (about 15 s) and stops 30 minutes after the last one.

**Planned:** show the original reply's card. The hub keeps only the card's id; the card's own store may still hold it.
