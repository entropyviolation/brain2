/**
 * lib/agents/bench-config.ts — What a bench run is made of: use cases, prompt styles, settings (pure)
 *
 * A **use case** is a family of tools a line can mean (find, change, merge, add). Every case belongs to one through
 * its right answer, so a run can leave a family out and save the time. A **prompt style** is one way to word the
 * system prompt every model voter reads; the bench runs each picked style as its own variant so two wordings can be
 * compared on the same lines. **Settings** are the knobs under a run: temperature, its spread across a swarm, the
 * token cap, the wait per line, how many lines to take from each use case. No model is called here, and no name or
 * line from one person's life is in this file.
 */

import type { BenchCase } from "./bench"
import type { ClosedList } from "./bench-variants"

/** The most voters a swarm may hold, summed over every model. */
export const MAX_VOTERS = 50

export interface UseCase {
  id: string
  label: string
  /** One line for the rail. */
  about: string
  /** Tool names in this family. A line belongs to the family of its right answer. */
  tools: readonly string[]
  /** What tells these tools apart from the others, for the `hints` prompt. */
  hint: string
}

export const USE_CASES: readonly UseCase[] = [
  {
    id: "find",
    label: "Find and look up",
    about: "Questions and searches. Nothing is changed.",
    tools: ["find-items", "find-duplicates", "lookup-id", "which-of", "lasts"],
    hint: "A question or a search that only reads. Asking for an id is lookup-id; asking whether something was saved twice is find-duplicates; asking which of a pasted set fits a list best is which-of; asking how long something usually lasts is lasts; everything else that counts or lists is find-items.",
  },
  {
    id: "change",
    label: "Change items",
    about: "Retype, copy fields, make a type primary, hook on a view feature.",
    tools: ["retype-items", "exclusive-type", "copy-attributes", "view-feature", "list-setup", "doc-update", "log-event"],
    hint: "Edits to existing items. A new type for items is retype-items; stopping an item from being two types is exclusive-type (watch for a no or a stop); sharing one item's fields is copy-attributes; a search bar or a hide button on a list's view is view-feature; changing a list's own settings, attributes, defaults or checking rules is list-setup; a pasted document or status table to bring a list up to date is doc-update; saying a thing ran out is log-event.",
  },
  {
    id: "merge",
    label: "Merge",
    about: "Fold items or whole lists together.",
    tools: ["merge-items", "merge-lists"],
    hint: "Folding things into one. Named lists to combine is merge-lists; items that are the same thing is merge-items.",
  },
  {
    id: "add",
    label: "Add and collect",
    about: "Put items on a list: typed, pasted, gathered or shopping.",
    tools: ["add-items", "paste-items", "add-books", "collect-items", "shopping-list", "list-link"],
    hint: "Putting items on a list. A few named things is add-items; a pasted block with headers is paste-items; a pasted text of Name, Title lines, with their details, into a named list is add-books; items picked by a rule such as a type or a date is collect-items; everything on one named list also going on another is list-link; things to buy from every list is shopping-list.",
  },
]

/** The use case a tool (a case's right answer) belongs to. A tool in no family is `other`. */
export function whichUseCase(expect: string): string {
  return USE_CASES.find((u) => u.tools.includes(expect))?.id ?? "other"
}

/** One example line per tool for the `examples` prompt. Made up here; none is a bench case. */
const EXAMPLES: Record<string, string> = {
  "find-items": "list my tasks that have no due date",
  "find-duplicates": "do I have two copies of anything?",
  "merge-items": "these two entries are one thing, join them",
  "exclusive-type": "my Songs should not also count as Notes",
  "copy-attributes": "fill in every Game like the one called Chess",
  lasts: "how long does a tube of toothpaste last me?",
  "log-event": "the dish soap ran out yesterday",
  "list-link": "put everything on Camping on my Packing list too",
  "retype-items": "turn all the Tasks on Errands into Notes",
  "add-items": "add apples and rice to Pantry",
  "paste-items": "here is a block with headers and bullets, file it on Trips",
  "list-setup": "give every item on Reading a Found toggle, default off",
  "add-books": "add any new things and their details from the following text into my list: Name, Title. Why.",
  "merge-lists": "join Gym and Fitness into one list",
  "lookup-id": "which id does the Garden list have?",
  "which-of": "going by my Films list, which of these would I like most: Name, Title. Why.",
  "shopping-list": "make me one list of everything I still need to buy",
  "view-feature": "add a search bar to my Recipes view",
  "collect-items": "put every task due this week on a list called This week",
}

export interface PromptStyle {
  id: string
  label: string
  about: string
  build: (list: ClosedList) => string
}

const lines = (list: ClosedList) => list.actions.map((a, i) => `- ${a}: ${list.does[i] ?? ""}`).join("\n")
const ASK = "You choose which tools could do what the person asks. Rank the tools below, most fitting first, and leave out tools that do not fit."

export const PROMPTS: readonly PromptStyle[] = [
  { id: "plain", label: "Plain", about: "The tool list with one sentence each. What the app sends today.", build: (l) => `${ASK}\n${lines(l)}` },
  {
    id: "hints",
    label: "Use-case hints",
    about: "Plain, plus one note per use case on how to tell its tools from the rest.",
    build: (l) => `${ASK}\n${lines(l)}\nHow to tell them apart:\n${USE_CASES.map((u) => `- ${u.label}: ${u.hint}`).join("\n")}`,
  },
  {
    id: "grouped",
    label: "Grouped",
    about: "The tools under a heading per use case, so a model picks the family first.",
    build: (l) =>
      `${ASK}\nThe tools come in families.\n${USE_CASES.map((u) => `${u.label}:\n${u.tools.filter((t) => l.actions.includes(t)).map((t) => `- ${t}: ${l.does[l.actions.indexOf(t)] ?? ""}`).join("\n")}`).join("\n")}`,
  },
  {
    id: "examples",
    label: "Examples",
    about: "Plain, plus a made-up example line for each tool.",
    build: (l) => `${ASK}\n${lines(l)}\nExamples of what people say:\n${l.actions.filter((a) => EXAMPLES[a]).map((a) => `- "${EXAMPLES[a]}" -> ${a}`).join("\n")}`,
  },
  {
    id: "terse",
    label: "Terse",
    about: "Tool names only, no sentences. The cheapest prompt.",
    build: (l) => `Rank these tool names for the person's line, best first; leave out what does not fit: ${l.actions.join(", ")}.`,
  },
]

export const promptOf = (id: string): PromptStyle => PROMPTS.find((p) => p.id === id) ?? PROMPTS[0]!

/** Extra sentences that make voters of one model think a little differently. Voter 1 gets none. */
const PHRASINGS = [
  "Think about what the person wants changed before you rank.",
  "Decide whether the person is asking a question or asking for a change, then rank.",
  "Look for the verb in the line, then rank the tools that do that verb.",
  "Picture the result the person expects to see, then rank.",
]
export const phrasing = (i: number): string => (i === 0 ? "" : PHRASINGS[(i - 1) % PHRASINGS.length]!)

export interface BenchSettings {
  /** Starting temperature of a voter. 0 gives the same answer from every copy of a model. */
  temperature: number
  /** Copies of one model are spread evenly over temperature ± spread (clamped to 0 or more). */
  tempSpread: number
  /** Token cap per ballot. */
  maxTokens: number
  /** Seconds a swarm waits for its slowest voter, per line. */
  timeoutSec: number
  /** Stop waiting once the remaining voters cannot change the winner. */
  stopEarly: boolean
  /** Lines to take from each use case. 0 means all of them. */
  perUseCase: number
  /** Give each copy of a model a differently worded prompt (`phrasing`). */
  rephrase: boolean
}

export const DEFAULT_SETTINGS: BenchSettings = { temperature: 0, tempSpread: 0, maxTokens: 400, timeoutSec: 30, stopEarly: false, perUseCase: 0, rephrase: true }

/** Settings read back from storage: anything missing or out of range falls back, so an old save never breaks a run. */
export function cleanSettings(raw: Partial<BenchSettings> | null | undefined): BenchSettings {
  const d = DEFAULT_SETTINGS
  const num = (v: unknown, lo: number, hi: number, fb: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb)
  return {
    temperature: num(raw?.temperature, 0, 2, d.temperature),
    tempSpread: num(raw?.tempSpread, 0, 2, d.tempSpread),
    maxTokens: Math.round(num(raw?.maxTokens, 20, 4000, d.maxTokens)),
    timeoutSec: Math.round(num(raw?.timeoutSec, 2, 300, d.timeoutSec)),
    stopEarly: typeof raw?.stopEarly === "boolean" ? raw.stopEarly : d.stopEarly,
    perUseCase: Math.round(num(raw?.perUseCase, 0, 500, d.perUseCase)),
    rephrase: typeof raw?.rephrase === "boolean" ? raw.rephrase : d.rephrase,
  }
}

/** Temperature of copy `i` of `n`, spread evenly over base ± spread. One copy, or no spread, runs at the base. */
export function tempFor(base: number, spread: number, i: number, n: number): number {
  if (n <= 1 || spread <= 0) return base
  const t = base - spread + (2 * spread * i) / (n - 1)
  return Math.round(Math.max(0, t) * 100) / 100
}

/** How many more voters of `model` fit under the cap of `MAX_VOTERS`, counting what is already picked. */
export function roomFor(picked: Record<string, number>, model: string, max = MAX_VOTERS): number {
  const others = Object.entries(picked).reduce((s, [m, n]) => (m === model ? s : s + n), 0)
  return Math.max(0, max - others)
}

/** Set a model's copies, whole and within 0 to what the cap leaves. */
export function setCopies(picked: Record<string, number>, model: string, want: number, max = MAX_VOTERS): Record<string, number> {
  const n = Math.min(roomFor(picked, model, max), Math.max(0, Math.round(Number.isFinite(want) ? want : 0)))
  return { ...picked, [model]: n }
}

export interface CaseFilter {
  /** Use-case ids switched off. */
  offUseCases: Record<string, boolean>
  /** Case ids switched off one by one. */
  offCases: Record<string, boolean>
  /** Lines to keep per use case; 0 keeps all. The first lines of each use case in the order given. */
  perUseCase: number
}

/** The cases a run will use. Order is kept. */
export function selectCases(all: BenchCase[], f: CaseFilter): BenchCase[] {
  const taken: Record<string, number> = {}
  return all.filter((c) => {
    const u = c.group ?? whichUseCase(c.expect)
    if (f.offUseCases[u] || f.offCases[c.id]) return false
    taken[u] = (taken[u] ?? 0) + 1
    return !f.perUseCase || taken[u]! <= f.perUseCase
  })
}

/** Lines per use case, for the rail. */
export function countByUseCase(all: BenchCase[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const c of all) out[c.group ?? whichUseCase(c.expect)] = (out[c.group ?? whichUseCase(c.expect)] ?? 0) + 1
  return out
}

/**
 * Model calls a run will make, so the person can see its cost before starting. A swarm makes one per voter
 * per line. One-then-climb counts its cap (`climbCalls`, default 2): the second call happens only on a thin margin.
 */
export function callsOf(o: { lines: number; voters: number; singles: number; prompts: number; swarm: boolean; clear: boolean; climb?: boolean; climbCalls?: number }): number {
  const per = o.singles + (o.swarm ? o.voters : 0) + (o.clear ? o.voters : 0) + (o.climb ? (o.climbCalls ?? 2) : 0)
  return o.lines * per * Math.max(1, o.prompts)
}
