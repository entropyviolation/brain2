# `lib/bim-scorecard/` — BIM chat scored on real lines

_Last mapped: 2026-12-01_

Replays labelled lines through the real BIM chat turn and scores each one. It is the bench of
`lib/agents/bench.ts` (`runSuite`, `scorecardOf`, `compareCards`) pointed at `sendToBim`, not a new
framework. Why: `docs/BIM_CHAT_USAGE.md` (the usage map) and its step 3 fixes 1, 5 and 6.

## What a line is scored on

- **Lane right.** BIM took the line the way the person meant. The observed lane comes from the route chip,
  the cards and the writes (`observedLane` in `score.ts`). Near lanes count (`ACCEPTS`): a dream filed as a
  log, a Brain2 idea put on To Do.
- **Action right.** It also did the thing: a To Do sharing words with the line, an answer that is not "I
  don't know", a log that was written. For other lanes it equals lane right.
- **No invented write.** Nothing went to a room the line did not ask for. A plain log or an unsorted Inbox
  capture is a fallback, not an invention. A mood set from "grocery list: …" is one.
- **Chat lane right.** When the line names `expectedChatLane` (one of the 45 lanes in `lib/ingest/bim-lanes.ts`),
  the lane that took it on the Trace (`observedChatLane`: the top-level lane decision with status `ok`) must be that
  one. Finer than the coarse lane: it tells `kitchen` from grammar's shopping shape, `before` from `dump`.
- **Store diff right.** When the line names `expectWrites`, the stores are read before and after the turn
  (`store-diff.ts`) and the diff must match. The short form is `"lists +1 grocery 'miso'"`, `"lists +4 grocery"`,
  `"timers +0-1"`, `"chats ~1 'grocery and cooking'"`, `"todo +1 'tix'"`, `"lists =1-9 cooking 'scallops'"` (on that
  list after the line, new or already there) or `"none"` (nothing changed anywhere). `=` is for the real sets: the
  person's vault is newer than the lines, so a cooking idea filed later that day is already on the list and the
  kitchen lane rightly adds nothing. A removal from the ingest log is not counted: the log keeps a fixed number of
  events, so every turn pushes an old one out.
  When present it is the line's action check, so a filing is graded on what was written, not on the reply chip.
- **Time per stage**, from the turn's Trace (`stagesOf`): the code lanes, the crew check, the router, the
  Ask or chat lane, the executor's write, the follow-through read, the cues, every model call with
  Ollama's own load time. Stages nest, so they do not add up to the turn.

Each line starts from the same stores (`reset`), so it is scored alone. `resetLaneMemory` also clears what lanes
hold outside the stores: the commands lane waiting for a paste, a running timer, the money lane's question, the
last room or To Do shown. Before it, "get soda water…" after "what is the cmd for…" was kept as that command. Lines that lean on the line
before (a bare "2", "skip") are scored without it. Photo lines are left out; a text replay has no photo.

## Files

| File | Role |
|---|---|
| `score.ts` | `observedLane`, `observedChatLane`, `ACCEPTS`, `scoreLine`, `stagesOf`. Pure |
| `replay.ts` | `replayLine` (one line through `sendToBim`, origin `eval`, the store diff around it), `replayLines` (all of them as bench scorecards: lane, action, clean, and chat lane and store diff over the lines that name them), `resetLaneMemory`. Runs in vitest (jsdom) |
| `store-diff.ts` | `readStores`: every store a lane writes to as flat records (`lists`, `todo`, `list-defs`, `log`, `tracking`, `habits`, `kitchen`, `timers`, `events`, `chats`) |
| `snapshot.ts` | `diffSnapshots`, `parseWriteExpect`, `gradeDiff`, `summarizeDiff`, `diffNeurons` (one `kind: "check"` neuron per changed or expected store, `actor: "store · lists"`, `ok` or `fail`). Pure |
| `card.ts` | `summarize` (the saved record), `chatLaneTable` (per chat lane: n, right, store diff, where the misses went), `diffRuns` (gained / lost per check, by `compareCards`), `formatCard` (the printout, with the chat lane table and the store diff misses). Each row keeps the whole reply, the writes, the cards, a card's proposed changes and its **neurons** (`neuronsOf`: every Trace step, data cut to 4000 chars). Pure |
| `neurons.ts` | `neuronMap` (per actor over a run: fired, took, pass, skip, errors, model calls, time, firings on misses), `lineChanges` (gained / lost by case id), `neuronTree` (a line's steps nested in time order). Pure. Read by the Test runs page |
| `fixture.ts` | 40 paraphrased lines in the shape of the real ones, for CI. No names, places or private details |
| `fixture-s1.ts` | S1, 23 paraphrased copies of the Nov 22 – Dec 1 misses, each with `expectedChatLane` and most with `expectWrites` |
| `s1-regression.test.ts` | CI: S1, code only, on a small seeded vault (a Books list, a cooking list), against `S1_FLOOR` |
| `snapshot.test.ts` | The diff, the short form, the grade and the store neurons |
| `real-lines.test.ts` | CI: the fixture, code only, against `FLOOR`. A drop fails the build. Raise the floor when a fix lands |
| `real-lines.live.test.ts` | Opt-in (`BIM_SCORECARD=1`): the real labelled lines, the person's vault copy, code only and optionally LLM on; saves and compares |

## Running it

```bash
npm run bim:scorecard
```

That is code only, on `data/bim-log-export/real-lines.labelled.jsonl` (gitignored), with the hub's vault
copy `data/shared-persist.json` loaded into the stores. Nothing is written back; the web, the texts hub and
the flow archive are cut off during the run. Options (`scripts/bim-scorecard.mjs`):

- `--llm` adds the live run on this Mac's Ollama with the chat crew. Each crew model is loaded once first;
  that load time is printed apart from the run.
- `--llm-only` runs the live variant alone.
- `--cold` skips the warm-up, so a cold load shows inside the turns.
- `--limit N`, `--lanes track,todo`, `--no-vault`, `--file path`.

The card is saved as `data/bim-scorecards/<date>-<variant>.json` and printed with what was gained and lost
since the last card of the same variant and the same lines. The full code-only run takes about 10 minutes:
each line resets a 35 MB vault.

## Baseline (2026-11-21)

See `docs/BIM_CHAT_USAGE.md` §9 for the numbers per lane and the stage breakdown.

_2026-12-01:_ `observedLane` reads the newer chips: `HELLO` is chat; `KITCHEN` is shopping (grocery, store,
online), list (cooking) or ask (recall, recipes). They write to their own stores, so they had scored as "answer".
Cards from before this change undercount those lanes.

## Line sets and the Test runs page

_2026-12-01:_ Line sets live in `data/bim-test-sets/*.jsonl` (gitignored), one labelled line per row, in the same
shape as the labelled file. Run one with `npm run bim:scorecard -- --llm --file data/bim-test-sets/NAME.jsonl`. The
card records the file it ran (`file`). `/lab/bim-tests` (`components/Lab/BimTests/`) shows every card: the lane
table, stage times, the neuron map, each line and its neuron timeline, and a comparison with any other run. Why:
the person wants every test kept and readable per neuron, not just a printout.

## S1 regression set and write verification

_2026-12-01:_ `docs/AGENT_LAB_TEST_PROPOSAL.md` §7 items 1 and 2. The real set is
`data/bim-test-sets/2026-12-01-s1-regression.jsonl` (gitignored): 61 distinct lines from the Dec 1 transcript whose
reply was a plain log (45), a timeout (7), a "secrets are off" refusal (6) or a lost turn (3) (`missedAs`), each with
its coarse lane, the chat lane that now owns it (38 lines; the rest have no single owner yet), the expected action
and, for 40, the expected store diff. Left out: `\secret` lines, a pasted reply, and two follow-on lines that only
make sense after the line before (S7). Run it with
`npm run bim:scorecard -- --file data/bim-test-sets/2026-12-01-s1-regression.jsonl`.

Code only on the fixture: chat lane 16 of 23, store diff 19 of 23. The misses are real: "shoppinglist" as one word,
"hi whats up", the before questions with no time told, Screen Time with no blocks, "to clean kitchen must …".

Every saved row now carries `expectedChatLane`, `chatLane`, `chatLaneRight`, `writeRight`, `writeChecks`, `diff`
(one line per changed store) and its store neurons, so `/lab/bim-tests` shows the write beside the lane.

**Planned:** stores not read yet: People / GRAPH, facts, Plan events, Finance, Day Logs, Tidy rooms (they live in
modules). A CI floor per chat lane.

**Planned:** replaying a day in order so context lines are scored with
the line before; a CI floor per lane; the iPhone transcript once it is exported.
