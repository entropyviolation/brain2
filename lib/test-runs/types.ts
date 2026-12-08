/**
 * lib/test-runs/types.ts — One shape for every test that runs in Brain2
 *
 * A **TestRun** is one sitting of one test set: the Agent bench on the Lists lines, a swarm vote on one line, the
 * Critic gold bench, a BIM scorecard, a vitest file. A **TestCase** is one input in that run, kept by its exact
 * wording, with what was expected, what came back, the verdict, the time and the models. A **TestNeuron** is one
 * step inside a case, in order: a Trace event, a ballot, a flow node, a stage. The neuron shape is the BIM
 * scorecard's (`lib/bim-scorecard/card.ts`), so every source reads the same on the Tests page.
 *
 * Pure types. Kept on disk through `lib/bim-flow/archive.ts` (kind `test-run`) and read back by
 * `scripts/test-runs-api.mjs`, which also maps the older records (scorecards, flow bench results, Traces) into
 * this shape.
 */

export type TestSource =
  | "bim-scorecard"
  | "agent-bench"
  | "swarm-vote"
  | "swarm-bench"
  | "swarm-lab"
  | "critic-gold"
  | "flow-bench"
  | "idea-swarm"
  | "vitest"
  | "live-test"
  | "model-eval"
  | "trace"
  | "flow-run"
  | "model-call"
  | "verdict"
  // Lines the person corrected by a resend, skip, undo or reject (`lib/verdict-replay/`).
  | "verdict-replay"

export const SOURCE_LABEL: Record<TestSource, string> = {
  "bim-scorecard": "BIM scorecard",
  "agent-bench": "Agent bench",
  "swarm-vote": "Swarm vote",
  "swarm-bench": "Swarm bench",
  "swarm-lab": "Swarm lab",
  "critic-gold": "Critic gold",
  "flow-bench": "BIM flow bench",
  "idea-swarm": "Idea swarm",
  vitest: "Code tests",
  "live-test": "Live model tests",
  "model-eval": "Model evals",
  trace: "Live Traces",
  "flow-run": "BIM flow runs",
  "model-call": "Model calls",
  verdict: "Person verdicts",
  "verdict-replay": "Verdict replay",
}

/** `review` has no right answer to check against; `decline` gave no answer; `skip` never ran. */
export type CaseStatus = "pass" | "fail" | "review" | "decline" | "error" | "skip"

export interface TestNeuron {
  id: string
  /** The neuron this one ran inside. */
  parent?: string
  /** `decision`, `model-reply`, `ballot`, `node`, `stage`, `check`, `assert` … */
  kind: string
  /** The lane, node, voter or stage that did it. */
  actor: string
  agent?: string
  /** Milliseconds from the case's start. */
  t0: number
  t1: number
  status: string
  note?: string
  model?: string
  /** Prompt, output, ranking, rows: text, cut to `NEURON_DATA`. */
  data?: string
}

export interface TestCase {
  /** Stable across runs of the same set, so two runs line up. */
  id: string
  /** The exact wording given. */
  input: string
  expected?: string
  got?: string
  status: CaseStatus
  ms?: number
  models?: string[]
  tags?: string[]
  /** One short line: the error, the reason, the confidence. */
  note?: string
  neurons: TestNeuron[]
}

export interface TestRun {
  v: 1
  id: string
  source: TestSource
  /** Stable key for runs that can be compared: same set, same question. */
  set: string
  /** The set's name as a person reads it. */
  title: string
  /** The Blueprint id, when the test is of one agent (`lib/agents/registry.ts`). */
  agent?: string
  /** One short line about this run: the variant, the voter count, the rule. */
  variant?: string
  /** ISO. */
  at: string
  ms?: number
  models: string[]
  tags: string[]
  /** Where it ran: the lab page, the command line, vitest. */
  origin: "lab" | "cli" | "vitest" | "app"
  /** The lab page that made it. */
  link?: string
  /** A few numbers the source counts its own way (lane %, borda, false alarms). */
  summary?: Record<string, number | string>
  cases: TestCase[]
}

/** A run without its cases: what the list shows. */
export type TestRunHead = Omit<TestRun, "cases"> & {
  n: number
  pass: number
  fail: number
  /** Review, decline, error, skip. */
  other: number
  /** Total neurons over every case. */
  neurons: number
}

export const NEURON_DATA = 4000
