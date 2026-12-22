/**
 * lib/agents/bimby-contract.ts — The one shape every BIMBY promises
 *
 * A BIMBY (a small, single-job sub-agent) says, in data, what it takes, what its Trace shows, when it asks
 * instead of guessing, what it does when the model is off, what it may spend, and which turns prove it works.
 * A new BIMBY is one row here plus its golden turns; `bimby-contract.test.ts` checks the row against the lane
 * table (`lib/ingest/bim-lanes.ts`) and replays every golden turn through the real chat with the model off.
 *
 * Additive and pure: nothing reads this at run time except the Trace popup's budget row. No lane, Blueprint or
 * store changes shape because a contract exists.
 */

import { CHAT_LANES } from "@/lib/ingest/bim-lanes"
import { timeSplit, type TimeSplit } from "./cost-rollup"
import { takenBy, type Trace } from "./trace"

/**
 * What a BIMBY does when it cannot run its model (off, down, over budget).
 * - `code-only`: it never needs one; the same answer either way.
 * - `ask-person`: it asks one question with answers to tap rather than guess.
 * - `pass-on`: it leaves the line to the next lane, and nothing is lost.
 */
export type BimbyFallback = "code-only" | "ask-person" | "pass-on"

/** What one BIMBY may spend on one turn. A code lane has `maxModelCalls: 0`. */
export interface BimbyBudget {
  maxModelCalls: number
  /** The whole turn, in milliseconds, with the model off or on. */
  maxMs: number
  /** Tokens read and written across the turn's model calls; leave out for a code lane. */
  maxTokens?: number
}

/** One line said to BIM chat, and what must be true of the turn. Run with the model off, so no network. */
export interface GoldenTurn {
  say: string
  /** The lane that must take the line (the Trace's last `ok` decision). */
  takenBy: string
  /** Text the reply must contain (a plain substring, case-insensitive). */
  says?: string
  /** Names a fixture the test seeds first (`SEEDS` in `bimby-contract.test.ts`); leave out for an empty vault. */
  seed?: string
  /** Fixed clock, `[year, monthIndex, day, hour, minute]`. Defaults to the contract file's own. */
  at?: [number, number, number, number, number]
}

export interface BimbyContract {
  /** The directory name, `timer-bimby`. */
  id: string
  name: string
  /** Chat lanes it owns, by id in `CHAT_LANES`. Empty for a BIMBY that runs after a turn or on its own page. */
  lanes: string[]
  /** The Blueprint it is registered as (`lib/agents/registry.ts`), when it has one. */
  blueprint?: string
  /** What it takes in, in one sentence. A class of line, never one person's sentence. */
  input: string
  /** What its Trace shows: the events and the evidence a person can open. */
  evidence: string
  /** When it asks instead of guessing, in one sentence. */
  asksWhen: string
  fallback: BimbyFallback
  budget: BimbyBudget
  /** Turns run through the real chat with the model off. A lane BIMBY needs at least one. */
  golden: GoldenTurn[]
  /** Test files that pin it where a chat turn cannot (a post-turn step, a page). Paths from the repo root. */
  suites: string[]
}

/** The shared defaults of a code-only BIMBY, so its row says only what is different. */
export const CODE_BUDGET: BimbyBudget = { maxModelCalls: 0, maxMs: 1500 }

export const BIMBY_CONTRACTS: BimbyContract[] = [
  {
    id: "timer-bimby",
    name: "Timer BIMBY",
    lanes: ["timer"],
    input: "A line that says timer, stopwatch, countdown or time me: start, ask, pause, resume, stop, cancel.",
    evidence: "A `timer` decision on the Trace; the reply carries the timer card and its end clock.",
    asksWhen: "“Start a countdown” with no length or end asks “How long, or until when?” and starts nothing.",
    fallback: "code-only",
    budget: CODE_BUDGET,
    golden: [
      { say: "set a timer for 20 minutes", takenBy: "timer", says: "Countdown set: 20 min" },
      { say: "start a stopwatch", takenBy: "timer", says: "Stopwatch" },
      { say: "start a countdown", takenBy: "timer", says: "How long" },
    ],
    suites: ["lib/timer-bimby/run.test.ts", "lib/timer-bimby/parse.test.ts"],
  },
  {
    id: "filing-bimby",
    name: "Filing BIMBY",
    lanes: ["filing"],
    input: "One chat line that touches several places: to-dos, lists, tracking, operations, plans, inbox.",
    evidence: "A `filing` decision; the card's evidence fold shows the words each filing came from.",
    asksWhen: "A line it cannot place cleanly gets a question with tap answers; nothing is filed until the card is accepted.",
    fallback: "code-only",
    budget: CODE_BUDGET,
    golden: [{ say: "To do: call Ada, buy milk, email Carl", takenBy: "filing", says: "3 to-dos" }],
    suites: ["lib/filing-bimby/filing-bimby.test.ts", "lib/filing-bimby/steps.test.ts", "lib/filing-bimby/blocks.test.ts"],
  },
  {
    id: "ops-bimby",
    name: "Operations BIMBY (and its ask)",
    lanes: ["ops", "ops-ask", "ops-setup"],
    input: "A create or update line for an operation, a question about an operation's time or status, or a dump to flesh a hub out from.",
    evidence: "An `ops`, `ops-ask`, or `ops-setup` decision. A setup card shows before → after and writes nothing until it is accepted.",
    asksWhen: "A name that matches no operation is not guessed. Two packs, or a question that changes a panel, is asked with tap keys. At most three questions, then a card.",
    fallback: "pass-on",
    budget: CODE_BUDGET,
    golden: [
      { say: "how much time have i spent on the Lighthouse Film?", takenBy: "ops-ask", says: "Lighthouse Film", seed: "operation" },
      { say: "Flesh out an operation for gifts for Ada Lovelace. Waiting on her sizes. To do: wrap the book.", takenBy: "ops-setup", says: "nothing is saved" },
    ],
    suites: ["lib/ops-bimby/ops-bimby.test.ts", "lib/ops-bimby/ask.test.ts", "lib/ops-bimby/status.test.ts", "lib/operation-setup/operation-setup.test.ts"],
  },
  {
    id: "passing-bimby",
    name: "Passing BIMBY",
    lanes: [],
    input: "Tracking facts said in passing (an activity and its length, an event's clock, a place, company, mood).",
    evidence: "A paragraph on that day's Tracking notes; the chat line stays where it was.",
    asksWhen: "Never. A plan (“going to”, “need to”) is not read as something done, and nothing becomes a block.",
    fallback: "code-only",
    budget: CODE_BUDGET,
    golden: [],
    suites: ["lib/passing-bimby/parse.test.ts", "lib/passing-bimby/run.test.ts"],
  },
  {
    id: "tracking-helper",
    name: "Tracking BIMBY",
    lanes: [],
    blueprint: "tracking-helper",
    input: "An account of a day, turned into proposed Activity and Location blocks; gap questions; gap readings.",
    evidence: "A Trace per run (`traceOfHelperRun`) with the proposal and the prompt; the model call is the only paid step.",
    asksWhen: "A gap in the day it cannot fill from the day's own record becomes a gap question.",
    fallback: "ask-person",
    budget: { maxModelCalls: 1, maxMs: 120_000 },
    golden: [],
    suites: ["lib/tracking-helper/tracking-helper.test.ts", "lib/tracking-helper/gaps.test.ts", "lib/tracking-helper/fill-day.test.ts"],
  },
  {
    id: "lists-helper",
    name: "Lists BIMBY",
    lanes: [],
    blueprint: "lists-helper",
    input: "A request to build, move, merge or de-duplicate lists and their items, in its own chat.",
    evidence: "Its Trace (`lib/lists-helper/trace.ts`) and the tool calls it made.",
    asksWhen: "A plan past its edit limit (`guard.ts`) is refused with “narrow it and ask again”; nothing is written until the plan is accepted.",
    fallback: "ask-person",
    budget: { maxModelCalls: 4, maxMs: 120_000 },
    golden: [],
    suites: ["lib/lists-helper/lists-helper.test.ts", "lib/lists-helper/history.test.ts", "lib/lists-helper/soft-parse.test.ts"],
  },
  {
    id: "critic-bimby",
    name: "Critic BIMBY",
    lanes: [],
    blueprint: "critic-bimby",
    input: "The person's own words and a finished plan; it says what does not match. Never edits, never writes.",
    evidence: "A verdict (pass, warn, fail) with a key per fixable finding, kept in the ledger.",
    asksWhen: "It only names a mismatch and the person decides. The model layer is off until a model has passed the bench; the free code checks always run.",
    fallback: "code-only",
    budget: { maxModelCalls: 1, maxMs: 20_000 },
    golden: [],
    suites: ["lib/critic-bimby/critic-bimby.test.ts", "lib/critic-bimby/run.test.ts", "lib/critic-bimby/bench.test.ts"],
  },
]

export const contractById = (id: string): BimbyContract | undefined => BIMBY_CONTRACTS.find((c) => c.id === id)

/** The contract that owns a chat lane, if any. */
export const contractForLane = (lane: string): BimbyContract | undefined => BIMBY_CONTRACTS.find((c) => c.lanes.includes(lane))

/** Plain problems with one contract, empty when sound. A new BIMBY row is checked with this. */
export function validateContract(c: BimbyContract): string[] {
  const out: string[] = []
  if (!c.id.trim() || !c.name.trim()) out.push("id or name is empty")
  for (const k of ["input", "evidence", "asksWhen"] as const) if (!c[k].trim()) out.push(`${k} is empty`)
  if (!(c.budget.maxMs > 0)) out.push("budget.maxMs must be above zero")
  if (!(c.budget.maxModelCalls >= 0)) out.push("budget.maxModelCalls cannot be negative")
  if (c.budget.maxTokens !== undefined && !(c.budget.maxTokens > 0)) out.push("budget.maxTokens must be above zero")
  for (const id of c.lanes) {
    const lane = CHAT_LANES.find((l) => l.id === id)
    if (!lane) {
      out.push(`lane "${id}" is not in CHAT_LANES`)
      continue
    }
    if (lane.cost === "code" && c.budget.maxModelCalls !== 0) out.push(`lane "${id}" is code-only, so its budget must be 0 model calls`)
  }
  if (c.lanes.length && !c.golden.length) out.push("a lane BIMBY needs at least one golden turn")
  if (!c.golden.length && !c.suites.length) out.push("no golden turns and no suites: nothing proves it")
  for (const g of c.golden) {
    if (!c.lanes.includes(g.takenBy)) out.push(`golden “${g.say}” is taken by "${g.takenBy}", which is not one of its lanes`)
    if (!g.say.trim()) out.push("a golden turn has no line")
  }
  return out
}

/** Plain problems across the whole table: a bad row, a repeated id, a lane two BIMBIES claim. */
export function validateContracts(all: BimbyContract[] = BIMBY_CONTRACTS): string[] {
  const out: string[] = []
  const ids = new Set<string>()
  const lanes = new Map<string, string>()
  for (const c of all) {
    if (ids.has(c.id)) out.push(`contract id "${c.id}" is used twice`)
    ids.add(c.id)
    for (const p of validateContract(c)) out.push(`${c.id}: ${p}`)
    for (const l of c.lanes) {
      const other = lanes.get(l)
      if (other) out.push(`lane "${l}" is claimed by ${other} and ${c.id}`)
      lanes.set(l, c.id)
    }
  }
  return out
}

export interface BudgetReading {
  contract: BimbyContract
  calls: number
  ms: number
  tokens: number
  /** What went over, in words. Empty when the turn stayed inside its budget. */
  over: string[]
  /** Reload, prompt and generation, when any call reported them. Absent on an old trace. */
  times?: TimeSplit
}

/** The turn's spend against the budget of the BIMBY that took it. Null when no contract owns the lane. */
export function readBudget(trace: Trace): BudgetReading | null {
  const lane = takenBy(trace)
  const contract = lane ? contractForLane(lane) : undefined
  if (!contract) return null
  const calls = trace.cost.calls
  const ms = Math.max(0, new Date(trace.run.end).getTime() - new Date(trace.run.start).getTime())
  const tokens = (trace.cost.tokens?.in ?? 0) + (trace.cost.tokens?.out ?? 0)
  const b = contract.budget
  const over: string[] = []
  if (calls > b.maxModelCalls) over.push(`${calls} model ${calls === 1 ? "call" : "calls"}, budget ${b.maxModelCalls}`)
  // A climb may take a second hop. A third in one turn is over, even when the contract allowed the calls.
  if (calls >= 3) over.push("a third hop is over")
  if (ms > b.maxMs) over.push(`${ms}ms, budget ${b.maxMs}ms`)
  if (b.maxTokens !== undefined && tokens > b.maxTokens) over.push(`${tokens} tokens, budget ${b.maxTokens}`)
  const times = timeSplit(trace.events) ?? undefined
  return { contract, calls, ms, tokens, over, ...(times ? { times } : {}) }
}
