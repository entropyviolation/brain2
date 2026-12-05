# `lib/bim-line-checks/` — S2, S3 and S5 through the real BIM chat turn

_Last mapped: 2026-12-04_

Three labelled line sets from `docs/AGENT_LAB_TEST_PROPOSAL.md` §5.1, each run through the real BIM chat turn
(`sendToBim`, via `replayLine` in `lib/bim-scorecard/replay.ts`), code only, no model. A check grades what the
turn wrote to the stores, not only the reply chip (§5.3, write verification).

- **S2 multi-part** (F2). A case is a line and its parts, each with a lane and a write: a room and the words a new
  record there must carry. Each part must be its own record. Two parts in one To Do count as one part found. A
  part proposed on a card (a Report card the person accepts) counts as found, marked `proposed`.
- **S3 ask or not** (F3, F17). A case says `ask: no`, `ask: yes, about X`, or a cap (`max 3`). Questions are
  counted per reply (`questionsIn`); a pick-one prompt counts as one. A question on a line labelled `no` fails, and
  the reason says "on a filing" when the line also wrote or carded something.
- **S5 names that collide** (F4, F14). "who is Marilyn?" with a "tell marilyn" list never reads the list.
  "grocery list: maple syrup" never opens the mood picker and does add the item. "giving Marilyn brain2 rn" never
  sets "Currently: Marilyn". "stop feeling sorry for yourself" is never the stop command.

A case can carry a `seed`: habits by name, lists with items, or a displaced today step in the follow-through
ledger. The seed puts the collision or the stray question in the house before the line runs, so the old failure
can happen again.

## Known misses

`known-misses.ts` lists the cases BIM fails today. The test expects each to fail and every other case to pass. A
fix that makes a known miss pass fails the test with "fixed: remove it from KNOWN_MISSES", so the list only
shrinks.

Measured 2026-12-01 on the committed sets: S2 2 of 10, S3 8 of 11, S5 4 of 5.

- S2: the Split BIMBY is not built (**Planned**). A line is filed whole, so the second part rides inside the first.
  The comma list after "add to grocery list:" already splits; "also" chains and "and" between To Dos do not.
- S3: the stream card's "how much do you want to?" on an ASAP filing; the location picker on "at the show,
  hungry"; and the mood picker on "feeling that…". "What pulled you away from …?" on a cooking line after a
  displaced step (`s3-cook-after-displaced`) left the list on 2026-12-01: the kitchen lane now keeps that line as
  a cooking idea and asks nothing. The question gate in `lib/ingest/bim-chat.ts` and
  `lib/follow-through/` is being patched on another branch; these should leave the list when that lands.
- S5: "stop feeling sorry for yourself" runs the stop command.

A plain timed log counts as a tracking write. So "now hitting the pen" passes as written even though the lane
the person meant was intake. The part check is "was it filed as its own thing", not "in the right lane".

## Silent drops and fields

_2026-12-04:_ every committed case's turn is also read by `lib/bim-scorecard/fields.ts`. `runTurn` returns
`fields` (what the turn wrote or proposed: `mood`, `company`, `place`, `link`, `intake`) and `silentDrop` (only a
plain Text log was kept). A case may carry `fields`, the facts it expects; the last test prints the catch rate per
field. Silent drops are held to `silent-drops.ts`, a ratchet like `known-misses.ts`: a new drop fails, and a listed
case that no longer drops fails with "remove it from SILENT_DROPS".

Measured 2026-12-04, code only: silent drops 3 of 26 (`s2-four-groceries`, `s3-show-hungry`,
`s5-hard-days-write`). Fields: company 0/1, place 0/1, intake 1/3.

## Real cases

`data/bim-test-sets/2026-12-01-line-checks.jsonl` (gitignored) holds 34 real cases from the Nov 22 – Dec 1
transcript, one JSON row each: `{ "set": "s2" | "s3" | "s5", "case": … }`, the case in the shapes of `sets.ts`
(an S5 `notReply` is a regex string). They print their pass rate and are not judged:

```bash
BIM_LINE_CHECKS_REAL=1 BIM_LINE_CHECKS_FILE=/path/to/data/bim-test-sets/2026-12-01-line-checks.jsonl npx vitest run lib/bim-line-checks
```

2026-12-01, on `main` at `e8a6771d`: S2 5 of 12, S3 14 of 14, S5 7 of 8. Three of the S3 cases seed a displaced step; none got the stray question there. `BIM_LINE_CHECKS_PRINT=1` prints every committed row.

## Vote points

`lib/swarm-vote/points.ts` builds three points from these sets:

- `split-or-whole`: `one-thing` / `several-things`. S2 lines, plus `WHOLE_LINES`.
- `ask-or-file`: `file-now` / `ask-first` / `reply-only`. S3 lines, plus two true asks.
- `same-person`: `same` / `different`. `PAIR_CASES`, from F4 and S5.

**Planned:** wire these checks into `lib/bim-scorecard/` once its store diff lands, and score the S2 leftovers with
a model.

## Files

| File | Role |
|---|---|
| `sets.ts` | The committed cases: `SPLIT_CASES`, `WHOLE_LINES`, `ASK_CASES`, `COLLISION_CASES`, `PAIR_CASES`. Paraphrased; every person is Marilyn |
| `store-diff.ts` | `snapshot`, `diffSnapshots`, `wroteTo`, `recordOf`, `recordsIn`: new `path = value` leaves per watched store, grouped into records |
| `turn.ts` | `runTurn`: one line through the real turn with the store diff, the questions, the fields caught and the silent drop. `questionsIn`, `isPicker` are pure |
| `checks.ts` | `scoreSplit`, `scoreAsk`, `scoreCollision`. Pure |
| `seed.ts` | `applySeed`, `resetLedger`: habits, lists and a displaced step before a line |
| `known-misses.ts` | The cases that fail today, with the reason |
| `silent-drops.ts` | `SILENT_DROPS`: the cases kept today as a plain Text log and nothing else. Only shrinks |
| `checks.test.ts` | The scorers and the diff, without BIM |
| `line-checks.test.ts` | Every case through the real turn, against the known misses; then the silent drops against `SILENT_DROPS` and the field rates; the real cases when asked |
