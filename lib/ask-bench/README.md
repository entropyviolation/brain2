# Ask bench

_Last mapped: 2026-12-01_

The S4 Ask set from `docs/AGENT_LAB_TEST_PROPOSAL.md` §5.1: Ask lines scored on the answer, not the lane. Each case is
a question, the store rows seeded before it, and the fact the answer must hold. It also holds the latency budget
(§5.3, F7): every line is timed, a line past the hard cap is a named miss (`timeout`), and the run keeps p50 and p95.

## How a case is scored

Each line goes through `sendToBim` (`lib/ingest/bim-chat.ts`), the turn the console and the phone run. It passes when:

- every expected fact is in the answer (the reply, its evidence, or the items of a list it shows), case-insensitive;
- it is not the "Secrets are off" refusal (F6);
- it came back inside the line budget, 10 s by default (Patch 7: what code found at 10 s, not a timeout at 45 s).

Past the 45 s cap it is `error` with note `timeout`. A real line with no expected fact written down is `review`, and
the pass rate leaves `review` out.

## Two runs

| Test | What | Run |
|------|------|-----|
| `ask-bench.test.ts` | Code path, LLM off. Every case marked `code` (clock math, list show, To Do today, text-back, flights) must pass with no model. Also checks clock math answers with LLM on before any model lane | `npx vitest run lib/ask-bench` (in CI) |
| `ask-bench.live.test.ts` | LLM on, this Mac's local model. Every public case on empty stores plus its seed, then the person's own Ask lines against the hub's vault copy | `ASK_BENCH=1 npx vitest run lib/ask-bench/ask-bench.live.test.ts` |

Live options: `ASK_BENCH_DATA` (default `data`; from a worktree pass the main checkout's `data/`), `ASK_BENCH_FILE`
(default `<data>/ask-bench/2026-12-01-real-ask.jsonl`, gitignored: the 17 Ask lines of the Dec 1 set, real names),
`ASK_BENCH_BUDGET_MS`, `ASK_BENCH_CAP_MS`. The live run is a `TestRun` (`lib/test-runs/types.ts`, source `live-test`, set `ask-bench:s4`) appended
to `<data>/bim-flow-runs/<date>.jsonl` as kind `test-run`, which the Tests page reads, and printed with pass rate and
p95. Only the model daemon on `localhost:11434` is reachable; the web and the texts hub answer "down". A timed-out turn
keeps running after the bench moves on.

## Files

| File | Role |
|------|------|
| `set.ts` | `S4_CASES`: the public set (Marilyn Monroe as the example person) with seeds, expected facts and `code` flags |
| `run.ts` | `seedStores`, `askCase` (one line through the real turn, scored, never throws), `answerOf`, `percentile`, `summarize`, `toTestRun` |
| `ask-bench.test.ts` | Code-path test |
| `ask-bench.live.test.ts` | Live opt-in test |

**Planned:** expected facts for more of the person's own lines (most are `review` today), and Reflection (10.1) and
the search gate (10.3) scored on the same set.
