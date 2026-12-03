# `lib/test-runs/` — Every test, stored

_Last mapped: 2026-12-01_

One shape for every test that runs in Brain2, so all of them are kept and read on one page (`/lab/tests`,
`components/Lab/TestRuns/`). Why: the person wants every test kept as data, with its exact wording and every
step inside it, so failures can be studied and compared across runs.

## The shape

- A **TestRun** is one sitting of one test set: source, `set` (the key that makes two runs comparable), title,
  agent, variant, time, models, tags, origin, a link back to its lab, a few summary numbers, and its cases.
- A **TestCase** is one input, kept by its exact wording: `input`, `expected`, `got`, `status`
  (`pass`, `fail`, `error`, `decline`, `review`, `skip`), `ms`, models, tags, a note, and its neurons.
- A **TestNeuron** is one step inside a case, in order: a Trace event, a ballot, a flow node, a stage, a finding,
  an assert error. Same fields as the BIM scorecard's `Neuron` (`lib/bim-scorecard/card.ts`). `data` is cut to
  4000 characters.

`review` means there was no right answer to check against. A decline is never a pass. Pass rate counts
pass over pass + fail + error.

## Where it is stored

No new store. Runs go to the disk archive that already keeps every model call and Trace
(`lib/bim-flow/archive.ts` → `/api/bim-flow-archive` → `data/bim-flow-runs/YYYY-MM-DD.jsonl`), as kind
`test-run`. A run kept twice under one id reads back as the later one (a swarm line is kept again when its keys
land).

| Source | Who writes it | How |
|---|---|---|
| Agent bench | `components/Lab/Agents/AgentBench.tsx` | `fromAgentScorecard` per scorecard. Cards kept on the device before 2026-12-01 are sent once |
| Swarm vote, one line | `components/Lab/SwarmVote/SwarmVoteLab.tsx` | `fromSwarmLine`: every ballot (ranking, ms), the missed voters, the tally, the reword keys |
| Swarm bench | same | `fromSwarmBench`: ballots per labelled line, the full swarm's verdict, the sweep rows in `summary` |
| Critic gold | `components/Lab/CriticBimby/CriticBimbyLab.tsx` | `fromCriticBench`: each gold plan and injected fault, its findings, for the free bench and for qualifying a model |
| Idea swarm | `components/Lab/IdeaSwarm/IdeaSwarmLab.tsx` | `fromIdeaScore`: each scored output against the gold, once per run per gold edit. F ≥ 0.5 counts as a pass |
| vitest and live model tests | `tests/test-run-reporter.ts` (in `vitest.config.ts`) | One run per `vitest run` (live tests a second run). A failed test is kept whole, each error a neuron; passed and skipped ones are packed as `[file, name, state, ms]` and opened on read. A whole suite (50+ files) is the set `vitest:suite`; a narrower run is keyed by its files. Off with `BRAIN2_TEST_RECORD=0`, in CI, or with no `data/` folder |

Read in place, mapped on read by `scripts/test-runs-api.mjs` (nothing rewritten):

- BIM flow bench results (archive kind `test-result`, since 2026-10-30), and the older ones in
  `data/bim-log-export/flow-runs-summary.jsonl`.
- BIM flow runs (`flow-run`), a case per message, a neuron per node.
- BIM chat scorecards, `data/bim-scorecards/*.json`, with their neurons.
- Model calls (`model-call`), one run per model per day, the exact prompt and reply per case.
- Person verdicts (`critic-verdict`, `suggestion-verdict`, `route-verdict`): what the person kept or dismissed.
- Verdict replay (`verdict-replay`, since 2026-12-01): a case per line the person corrected by a resend, skip, undo
  or reject, `expected` from what they did next. Built by `lib/verdict-replay/` and kept as a `test-run` from the
  Resends view of `/lab/bim-tests`.
- Traces (`trace`), one run per agent per day, a neuron per event.
- Older model evals beside the archive and in `data/bim-log-export/` (`texts-bench`, `texts-mood-bench`, `real-eval-*`,
  which kept misses only).

## Files

| File | Role |
|---|---|
| `types.ts` | `TestRun`, `TestCase`, `TestNeuron`, `TestRunHead`, `SOURCE_LABEL`. Pure |
| `ops.ts` | `headOf`, `passRate`, `diffRuns` (gained, lost, changed, new, gone by case id or wording), `seriesOf` (pass rate over time per set), `neuronTree`, `filterHeads`, `cut`. Pure |
| `sources.ts` | One builder per browser source. Pure |
| `record.ts` | `recordTestRun`: sends one run to the archive. Fire and forget |
| `test-runs.test.ts` | Flips, series, filters, each builder, and the server's mappers for older records |

The route is `GET /api/test-runs` (`scripts/test-runs-api.mjs`, owner only): heads without cases; `?id=` one run
whole; `?q=` every stored case holding the words, `exact=1` the same wording. Files are parsed once and kept until
they change.

_2026-12-01, later:_ the reporter first wrote one run per test file. Other sessions' full suites then made 3,552 runs in a day (3.8 MB per suite) and buried every other source. The reader now folds those per-file runs into one run per `vitest run` (`foldVitest`), and new runs are packed, about 1 MB per suite.

**Planned:** a run key on the Tests page; the BIM scorecard writing `test-run` itself instead of being mapped;
annotations from live tests (each model prompt and reply as a neuron); pruning old vitest runs if the archive gets
large.
