# `components/Lab/BimTests/` — Test runs

_Last mapped: 2026-12-05_

The **Test runs** page at `/lab/bim-tests` (`app/lab/bim-tests/page.tsx`). The Agents desk links to it. It shows every
BIM chat scorecard that `npm run bim:scorecard` saved, line by line and neuron by neuron. It runs nothing. Four views,
keyed at the top right: **Runs**, **Resends**, **Coverage** and **Test contents**. Only Resends writes: a kept case.

A neuron is one step of a turn's Trace: a lane tried (`hello`, `rename`, `ladder` …), the switchboard's crew, router,
Ask or chat, each model call, the executor's write, the follow-through read, the cues. Each step has its status
(ok, pass, skip, error), its time and its data (prompt, output, rows), cut to 4000 characters.

## What it shows

- **Runs** (rail 01): every card in `data/bim-scorecards/`, newest first, with its line set, variant, line count
  and lane score. The lamp is lit for LLM on.
- **Compare with** (02): a second run. The lines are matched by case id, and each line is marked gained or lost on
  the lane check.
- **Filter** (03): words, expected lane, misses only, right only, changed only. You can also filter to the lines where
  one neuron fired.
- **Line sets** (04): the labelled line files in `data/bim-test-sets/`, each readable as a table: the line, the lane,
  the chat lane, the expected action (with the set's note, such as what BIM did), and the store change.
  `drafts/` is not listed. The main `real-lines.labelled.jsonl` is not either; read it through a run of it.
- **Plate**: lane, action and clean percentages, model calls per turn, p50 and p95 turn time.
- **By expected lane**: n, lane meter, action, clean, and where the misses went.
- **Stage times**: p50, p95 and max per stage, and model calls by stage.
- **Neuron map**: per actor, over the run: fired, took (top-level `ok`), pass, skip, errors, model calls, total,
  average and max time, and the share of its firings on lines whose lane was wrong.
- **Lines**: three lamps per line (lane, action, clean), the line and the start of the reply, expected → observed,
  route, time.
- **Line sheet** (click a line): the whole line, the reply, the writes, a card's proposed changes, and the neuron
  timeline as a tree in time order, with a bar per step. Click a step to read its data.

## Resends

_Last mapped: 2026-12-04_

The lines the person corrected, found by `lib/verdict-replay/` in the BIM chat transcripts and the stored verdicts: a
line sent again within 30 minutes, "skip all" or "skip:", undo, a rejected card, a corrected route. Rail: count per
act, words, kept only, the files read. Each row shows the line, what BIM did, and what the next act says it should
have been. **Keep** adds the case to `data/verdict-replay/kept.jsonl` (gitignored); press it again to take it out.
Click a row for its sheet: a resend lists every send and its reply. **Make it a test line** on the sheet asks the lane
(a corrected route fills it in), the chat lane, what BIM should have done and the store change, and saves the line to
`data/bim-test-sets/regressions.jsonl`, which every scorecard run adds. A saved case shows a `test` chip; the sheet can
take it out again. The page reads the hub's synced chats first, then the old exports. The Save and Kept keys carry
`data-no95`: the win95 keycap skin repaints every button's background image and washed out the frame's dark
`is-go` fill. **Store as a test run** sends the whole
`verdict-replay` run to the archive that `/lab/tests` reads.

## Coverage

_Last mapped: 2026-12-01_

Every lane of `lib/ingest/bim-lanes.ts` in order, computed by `lib/lane-coverage/`: real labelled lines, lines via a
shared kind, unit tests, vote cases, the newest scorecard's lane pass, a lab page. A lane with no real line is red (the
wine of `.lf-error`, the board's one fault color). Click a lane for its unit files. "red only" narrows the table.

## Test contents

_Last mapped: 2026-12-05_

Every BIM chat test line in one table. Why: the person wanted to read every line and what counts as good, including
the drafts pulled today, without opening a run first. The hub (`/api/bim-test-runs?contents=1`, `bimTestContents` in
`scripts/persist-api.mjs`) sends `real-lines.labelled.jsonl`, every file in `data/bim-test-sets/` (the regressions,
loop and line-check files named as such), `drafts/` and `convos/`. It also sends each line text's newest scorecard row,
with no neurons, and how many runs held the line and got the lane right. That map is kept until a scorecard file
changes. The page adds the committed fixtures (`fixture.ts`, `fixture-s1.ts`, `fixture-convos.ts`).
`lib/bim-scorecard/contents.ts` makes one row per line or conversation turn.

- **Sources** (rail 01): each file, its kind, its count and how many lines are new today. Click one to see only it.
- **Filter** (02): words (in the line, action, notes and replies), expected lane, chat lane, and all / today /
  unlabelled / missed last run / never run. "Today" means the file is dated today or the line was said today.
- **Plate**: lines, labelled, waiting for a label, new today, ran in a scorecard; and how many name a chat lane, a store
  change or fields.
- **Lines**: four lamps for the last run (lane, action, chat lane, store change; dim when not checked), the line, the
  expected lane and chat lane chips, the action, the store change and fields, and the last reply with its runs-right
  count. The first 300 lines show; a link shows more.
- **Line sheet** (click a line): the source and time, everything it expects (conversation turns add route, reply
  must / must not hold, status and the judge's rubric; line checks add their parts), the reply saved with the line,
  the last run (observed lane, chat lane, route, store diff and checks, writes, proposals, fields caught, silent
  drop, the judge), its full reply, and the row as stored. **‹ ›** in its header (or the left and right arrow keys,
  when no box has focus) step to the line before or after it in the shown list; Escape closes it.
- **Comments** (under As stored): the person's notes on the line, oldest first. Each says what it is about: general,
  the line, expected, the reply, or as stored. Add one (cmd+enter), delete one. A comment hangs on the line's text, so
  it follows a draft into a set. A row with comments says how many. Why: the person wanted to mark what is wrong with an
  example or its expected output while reading, without editing the set. `lib/bim-scorecard/comments.ts` makes them;
  `/api/bim-test-comments` (`handleBimTestComments` in `scripts/bim-tests-replay-api.mjs`, owner only) keeps them in
  `data/bim-test-comments/comments.jsonl` (gitignored). A hub started before the route existed answers with a page;
  the sheet then says to restart `npm run dev`.

## Files

| File | Role |
|---|---|
| `BimTestsLab.tsx` | The page and its four views. Runs reads `/api/bim-test-runs` |
| `TestContents.tsx` | Test contents. Reads `/api/bim-test-runs?contents=1`, adds the committed fixtures, renders `testContents`; reads and writes `/api/bim-test-comments` for a line's comments |
| `ResendFinder.tsx` | Resends. Reads and writes `/api/bim-test-replay`; `correctionsOf` turns the payload (synced chats first) into corrections; `TestLineForm` confirms a case into the regressions set |
| `CoverageBoard.tsx` | Coverage. Reads `/api/bim-lane-coverage` and renders `laneCoverage` |
| `bim-tests.css` | What `../lab-frame.css` does not already give |
| `BimTestsLab.test.tsx` | Renders a stubbed run: the plate, the neuron map, a line's timeline and one step's data. Switches to Resends (a resend found, Keep posts the case), Coverage, and Test contents (a line, its store change, its last reply, a comment added, ‹ › and the arrow keys) |

The data side is `lib/bim-scorecard/` (`card.ts` keeps the neurons per row, `neurons.ts` adds them up). The route is
`handleBimTestRuns` in `scripts/persist-api.mjs`, read only and owner only; Resends, Coverage and the
comments use `scripts/bim-tests-replay-api.mjs`, owner only, which hands over raw inputs so the counting stays in the tested libs. Cards made before 2026-12-01 have no
neurons. The map says so.

**Planned:** a run key on the page (it needs a hub job that runs the scorecard); charts over time per lane; labels
edited on the page and saved back to a line set; a model swap per neuron, to see what one change does.
