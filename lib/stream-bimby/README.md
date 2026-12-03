# Stream BIMBY

_Last mapped: 2026-12-01_

Brain2's direction: a continuous stream of thought, minute by minute, on plans and exact actions, with BIM easing the job of getting it down. One BIM chat message that runs through a day ("8:17 hit water bottle", "8:17 - 9:15 doing dishes", "coffee at around 9:15 add to drinks tracking", "add to inbox: …", a pasted link, "gonna eat …", a feeling) becomes a **plan card** of filings. Each filing is one line the BIM executor already runs, so an accepted line lands in the same store as if typed. **Nothing is filed until Accept.**

## Model stage (LLM on)

_2026-11-10:_ with LLM on (the default), `llm.ts` asks the crew's extract ladder (`lib/bim-flow/chat-models.ts`, `crew.ts`) to list the filings: route, payload, 24-hour time, end (activity only), `est`, the source sentence, and a reason. The model never writes the grammar line; `lineFor` builds it, so there is one place for the executor's forms. Each answer is checked against the text:

- a route not on the list, an empty payload, or a `source` that is not in the text is dropped;
- a time that is not HH:MM is taken from the piece the source falls in;
- a link needs a web address in its payload; an activity takes its end from its window in the text, else it becomes a note; a leading count is dropped from a food or drink;
- every piece the model did not cover is filed by the rules (`withCoverage`), so nothing typed is dropped.

_2026-12-01:_ repeats are dropped (`dedupeFiled`). Two filings of the same piece with the same route and text (case, spaces and punctuation aside) are one. When the copies match the piece's comma items one to one, the model meant one per item, so the piece is split on its commas (`commaItems`; a comma inside brackets stays). This came from qwen2.5:14b giving "add to grocery list: miso, eggs, garlic (bulbs), meat to slow cook" back as four copies of the whole line. A piece left with several filings shows each item in its card title (`Filing.item`), not the whole piece. The trace says what was dropped or split.

No model reachable, or none gives a usable answer in 300 s, means the rules read the stream, and the trace says so. The chat line and the card's route chip name the model used.

## Follow-through

_2026-11-09:_ the same read also fills the follow-through ledger (`lib/follow-through/README.md`): plans split into steps, actions, and feelings on their scales. `tryStream` starts that model read beside the filings read (`startFollowRead`) and, once the filings are known, calls `finishFollow`. Proposed plan-to-outcome links (LINK) and read feelings (FEEL) are added at the end of the card, and the chat reply may end with one question as tap choices. _Last mapped: 2026-12-01_ The card is a filing, so that question is only its own plan's pull or push, never an earlier gap ("what pulled you away?"), and none on an urgent line. _Why:_ an ASAP to-do line ended in "What pulled you away from …?" (`docs/AGENT_LAB_TEST_PROPOSAL.md` F3). A message with no plan, action or feeling of its own (a grocery list) gets no links and no question (`isEmptyReading`). If that step fails, the filings card is unchanged and the trace says why.

## Flow

_2026-11-11:_ while a day plan is live, a long update about it goes to the day lane first and is read against the plan (`lib/plan-bimby/README.md`, "Updates to the day"), not here.

`sendToBim` (`lib/ingest/bim-chat.ts`) calls `tryStream` after the handoff, ask-back, and flight lanes (so a pasted booking is still a flight) and before the tell, fact, and report lanes. `looksLikeStream` is true for an "add to …" directive or three or more lines with two clocks. `tryStream` (`run.ts`) builds the plan, keeps it in `useReportStore` (`bimchat-reports`), and returns a chat line with `reportId`. The console and phone draw `components/Bim/report-card.tsx` under it, as for the Report BIMBY.

Accept on a `line` effect (`lib/report-bimby/apply.ts` → `apply.ts` here) sends the field `line` to `ingestIncomingAsync`. A line that would open a question is not left in chat: the question is dropped and the filing fails with the reason.

## Files

| File | Role |
|------|------|
| `parse.ts` | Pure, rules only. `segments` (lines, then sentences), `readClock` (24-hour; "1:57 pm" is 13:57; "7pm" is 19:00; with the send time, a clock with no am/pm is the latest reading not after it, so "7:36" sent at 20:12 is 19:36; with no send time a bare 1–6 is afternoon; a window's end is never before its start; "since 817" only after since/at/around/from), `classify` (one piece → one filing), `buildStreamPlan` (the whole stream → `ReportPlan`). Tests: `parse.test.ts` |
| `apply.ts` | Accept for one `line` effect, through the executor |
| `llm.ts` | Model stage: `STREAM_SYSTEM`, `STREAM_SCHEMA`, `filingsFromModel` (the checks), `dedupeFiled` and `commaItems` (repeats), `withCoverage` (rules backfill), `readWithModel` (crew ladder). Tests: `llm.test.ts`, `repeats.test.ts` |
| `run.ts` | `tryStream` (async, takes `{ llm }`), the chat door. Writes only the plan to the store |
| `catches.ts` | _2026-12-01._ `catchPlan`: the chat lane's catches (a note, an idea, a to-do from a chat line) as this card, plan id `catch_…`. `note: … at HH:MM`, `inbox: idea - …`, `to do today: …`; a colon in the text becomes a dash. Called from `chatLine` in `lib/ingest/bim-chat.ts`. Tests: `catches.test.ts` |
| `link-back.ts` | _2026-12-01._ `tryLinkBack`: a link sent after a Stream card (lane `link-back`, right after `song`). Tests: `link-back.test.ts` |
| `repeats.test.ts` | The 2026-12-01 grocery line: repeats dropped or split, no links or question from follow-through, the "No plan predicted" list deduped |

## A link sent after the card

_Last mapped: 2026-12-01_

"really love the ylang ylang reed thing i got from target …" became a card. Hours later the Target link with "this is the product" became a separate row on Inbox → Links, so the notes never named the product. Now the chat lane `link-back` (`link-back.ts`) puts a link onto the newest Stream card from the last 12 hours:

- The link's words are the page title (`peekLink`, this Mac only), the words in its path, and the shop's name (`target`). Without a peek the path stands in.
- Each **waiting** filing that shares one of those words gets ` — <title> <url>` before its ` at HH:MM`. The note then says "Jasmine and Ylang Ylang", not only "the ylang ylang reed thing". The reason and evidence say which words matched.
- Accepted and rejected filings are left alone. If no waiting filing matches but the note points back ("this is the product", "that's the one", or no note), the link becomes one new note on the card.
- A link that shares nothing and has a note of its own ("good for research") still goes to Links. A Spotify link stays a song.

Nothing is filed until Accept. **Planned:** putting the link on items already filed from the card (the effect does not keep the item id it made).

## Filing rules, in order

| Piece says | Filed as | Route label |
|------------|----------|-------------|
| `add to inbox: …` (or `add to shopping list: …`, `add to to do list - …`, `add to links - <url>`) | `inbox:` / `shopping:` / `to do today:` / the URL | Inbox, Shopping list, To Do today, Links |
| trailing `add to food / drinks / counts tracking` | `intake food:` / `intake drink:` / `log:` at the piece's time | Tracking food, drinks, counts |
| a link | the URL | Links |
| two clocks, `8:17 - 9:15 doing …` | `track: <activity> 08:17-09:15` | Tracking activity |
| `hit` / `once` / `again` with a named counter | `log: water bottle at 08:17` | Tracking counts |
| past `ate` / `drank` / `had` / `made` with a food or drink word | `intake food:` / `intake drink:` | Tracking food / drinks |
| all capitals, or starts "call / remind / buy …" | `to do today: …` | To Do today |
| future words (gonna, going to, maybe, then, will, need to …) | `note: planned: … at …`, kept with its time | Notes plan |
| a feeling word (proud, positive, happy, feel …) | `note: mood: … at …` | Notes mood |
| an activity with no end time | `note: …` (not guessed into a block) | Notes |
| nothing matched | `note: …` | Notes |

A piece with no time takes the time of the piece above it (`current`), or the send time when none is said yet. The card says which. A window's end becomes the time for the pieces after it. Identical lines are proposed once.

## Limits

Times are the ones the text states. A line with no clock inherits the one above it, which can be wrong when the stream is out of order; the card shows the reason, and the line is editable. The model's reasons are its own and can be wrong; each line is still a checked proposal. Cards are not undoable as one step: each accepted line is its own write.

_Live check (2026-11-10):_ `qwen2.5:14b-instruct` read the sample day in 180 s: 13 filings kept, none dropped, one piece backfilled. Its activities lost their end times and the samosa carried a count; both are fixed in the checks (tests cover them), but not re-run live. `qwen3:30b-a3b` has not been run.

**Planned:** one undo step for a whole accepted card; drug intake and phone-screen lines from a stream.

Test: `npx vitest run lib/stream-bimby` (the model call itself is not in tests; `llm.test.ts` covers the checks on its answers)
