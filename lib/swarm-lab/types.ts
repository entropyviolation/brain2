/**
 * lib/swarm-lab/types.ts — Shapes for swarm experiments: a plan, one sample per voter per line, a stored dataset
 *
 * A **sample** is one model asked one labelled line once. Swarms are never stored: the lab draws N samples of
 * a line from the recorded pool and tallies them, so one pool of 50 samples per line answers 5, 10, 25 and 50
 * voters without a new call. See `README.md`.
 */

/** One group of voters: N copies of one model at one setting. */
export interface VoterGroup {
  model: string
  copies: number
  temperature: number
  /** Spread the copies over temperature ± this, evenly, so a crowd is not all at one setting. 0 or missing: all at `temperature`. */
  tempSpread?: number
  maxTokens: number
  /** Prompt variant: 0 is the point's own prompt; 1 and 2 are rewordings (`plan.ts`). */
  variant: number
}

export interface SwarmPlan {
  /** Vote point ids (`lib/swarm-vote/points.ts`). */
  points: string[]
  groups: VoterGroup[]
  /** Ollama context size. A new value reloads the model. */
  numCtx: number
  /** Calls in flight at once. */
  concurrency: number
  /** Only these line indexes per point; empty or missing means every line. */
  lines?: Record<string, number[]>
}

export interface SwarmSample {
  model: string
  point: string
  line: string
  expected: string
  /** Other right answers at a point where several lanes can have a part of a line. */
  also?: string[]
  temperature: number
  maxTokens: number
  variant: string
  /** Which copy of the group this was, so a copy count can be read back. */
  copy?: number
  ranking: string[]
  ms: number
  tokensOut?: number
  /** Ollama's `done_reason`: `length` means the token cap cut the answer. */
  done?: string
  error?: string
  /** The model's reply as it came, cut to 800 characters. Datasets before 2026-12-07 have none. */
  raw?: string
}

export interface SwarmDataset {
  id: string
  title: string
  at: string
  /** `lab` ran in the browser; `script` ran from `scripts/swarm-lab-run.mts`; `import` came from a file. */
  origin: "lab" | "script" | "import"
  /** Where the models ran, in words (no address): "this Mac", "rented GPU". */
  where?: string
  plan?: SwarmPlan
  note?: string
  samples: SwarmSample[]
}

export type SwarmDatasetHead = Omit<SwarmDataset, "samples"> & { n: number; models: string[]; points: string[] }
