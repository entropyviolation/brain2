/**
 * lib/swarm-vote/points.ts — The places a swarm vote can be tried: a closed list, a prompt and labelled lines
 *
 * A **vote point** is one decision in the house that picks from a closed list: which Lists BIMBY tool a line
 * means, which BIM chat lane should take a line. The lab (`/lab/swarm-vote`) votes at any of them. A new point
 * is one row here. The swarm only ranks: nothing at a point is wired to vote in the real flow yet.
 */

import { LISTS_CASES } from "@/lib/agents/bench-cases"
import { ASK_CASES, COLLISION_CASES, PAIR_CASES, SPLIT_CASES, WHOLE_LINES } from "@/lib/bim-line-checks/sets"
import { CHAT_LANES } from "@/lib/ingest/bim-lanes"
import { TOOLS } from "@/lib/lists-helper/tools"
import type { Case } from "./bench"

export interface VoteAction {
  name: string
  does: string
}

export interface VotePoint {
  id: string
  name: string
  /** Where this decision is made today, in one line. */
  where: string
  /** The first lines of the voters' system prompt, above the list of actions. */
  intro: string
  actions: VoteAction[]
  cases: Case[]
}

/** The voters' prompt: the point's intro, then one line per action still on the list. */
export function pointSystem(intro: string, actions: readonly VoteAction[]): string {
  return `${intro}\n${actions.map((a) => `- ${a.name}: ${a.does}`).join("\n")}`
}

const RANK = "Rank the choices below, most fitting first, and leave out choices that do not fit."

/** Lines taken from the reasons beside each lane in `bim-lanes.ts`: each one once went to the wrong lane. */
const LANE_CASES: Case[] = [
  { line: "start a timer now and let's see how long it takes me", expected: "timer" },
  { line: "what books do I own?", expected: "list-show" },
  { line: "add to grocery list: miso, eggs, garlic (bulbs)", expected: "kitchen" },
  { line: "u can use screentime to determine exactly when i stopped photoshop", expected: "screen-time" },
  { line: "remind me at 5pm to call mom", expected: "remind" },
  { line: "had a whole container of ravioli and 2 Red Bulls yesterday", expected: "food" },
  { line: "who do I need to text back?", expected: "owed" },
  { line: "did skincare, stretched, drank water", expected: "habit-auto" },
  { line: "I can't start the dishes", expected: "resistance" },
  { line: "can you answer questions that need a web search?", expected: "self" },
  { line: "don't forget to cancel Instacart", expected: "keep" },
  { line: "when am I flying to New York?", expected: "flight-ask" },
  { line: "make yesterday's masterlog", expected: "day-log" },
  { line: "what time does the hardware store near my house close?", expected: "web" },
  { line: "spent $40 on takeout and regret it", expected: "money" },
  { line: "what I need to do before Marilyn Monroe gets back: clean the house, shower (45 minutes)", expected: "before" },
  { line: "to do to clean the kitchen: put dishes away, clean oven, wipe counters", expected: "room" },
  { line: "rename this conversation \"grocery and cooking\"", expected: "rename" },
]

/** S2 lines are several things; the single lines (a comma or an "and" inside one thing) are one. */
const SPLIT_VOTE_CASES: Case[] = [
  ...SPLIT_CASES.map((c) => ({ line: c.line, expected: "several-things" })),
  ...WHOLE_LINES.map((line) => ({ line, expected: "one-thing" })),
]

/** S3: a filing with no question is `file-now`; a question to answer is `reply-only`; plus two true asks. */
const ASK_VOTE_CASES: Case[] = [
  ...ASK_CASES.map((c) => ({ line: c.line, expected: c.reply ? "reply-only" : c.expect.ask === "yes" ? "ask-first" : "file-now" })),
  ...COLLISION_CASES.filter((c) => c.id === "s5-stop-feeling").map((c) => ({ line: c.line, expected: "file-now" })),
  { line: "what was Marilyn texting me about today (two people are named Marilyn)", expected: "ask-first" },
  { line: "move it to tomorrow (nothing is open)", expected: "ask-first" },
]

const PAIR_VOTE_CASES: Case[] = PAIR_CASES.map((c) => ({ line: `${c.line} · A: ${c.a} · B: ${c.b}`, expected: c.same ? "same" : "different" }))

export const VOTE_POINTS: VotePoint[] = [
  {
    id: "lists-tool",
    name: "Lists BIMBY tool",
    where: "The Lists BIMBY picks a tool for a line (`lib/lists-helper/`). Picked in code today.",
    intro: `You choose which tools could do what the person asks. ${RANK}`,
    actions: TOOLS.map((t) => ({ name: t.name, does: t.does })),
    cases: LISTS_CASES.map((c) => ({ line: c.input, expected: c.expect })),
  },
  {
    id: "bim-lane",
    name: "BIM chat lane",
    where: "BIM chat offers a line to each lane in order; the first that answers takes it (`lib/ingest/bim-lanes.ts`).",
    intro: `You choose which lane of a personal assistant chat should take the person's line. ${RANK}`,
    actions: CHAT_LANES.map((l) => ({ name: l.id, does: l.does })),
    cases: LANE_CASES,
  },
  {
    id: "split-or-whole",
    name: "One thing or several",
    where: "BIM chat files a line whole; the Split BIMBY is Planned. Cases: S2 (`lib/bim-line-checks/sets.ts`).",
    intro: `You decide whether the person's line is one thing to file or several things that each need their own filing. ${RANK}`,
    actions: [
      { name: "one-thing", does: "one thing, even with a comma or an \"and\" inside it (a grocery item, one To Do, one activity)" },
      { name: "several-things", does: "two or more things for different filings, or several To Dos or items in one line" },
    ],
    cases: SPLIT_VOTE_CASES,
  },
  {
    id: "ask-or-file",
    name: "Ask or file",
    where: "Each lane and the follow-through read decide on their own whether to ask. Cases: S3 (`lib/bim-line-checks/sets.ts`).",
    intro: `You decide what a personal assistant chat should do with the person's line. Never ask on a line with a clear verb, a list name or ASAP. ${RANK}`,
    actions: [
      { name: "file-now", does: "file it as said, with no question back" },
      { name: "ask-first", does: "ask one question first: the line cannot be filed without it" },
      { name: "reply-only", does: "it is a question or a talk line: answer it, file nothing" },
    ],
    cases: ASK_VOTE_CASES,
  },
  {
    id: "same-person",
    name: "Same person",
    where: "Name lookups (`lib/ingest/name-resolve.ts`) match by words; a list, a mood or a twin node can win. Cases: F4 and S5.",
    intro: `The person's line names someone. A and B are two things in the house with that name. Decide whether they are the same person. ${RANK}`,
    actions: [
      { name: "same", does: "A and B are the same person" },
      { name: "different", does: "A and B are different people, or one of them is not a person at all" },
    ],
    cases: PAIR_VOTE_CASES,
  },
]

/** Pure: read a hand-written point. Actions are `name: what it does`, cases are `line => expected`, one per line. */
export function parseCustom(actionsText: string, casesText: string): { actions: VoteAction[]; cases: Case[] } {
  const actions: VoteAction[] = []
  const seen = new Set<string>()
  for (const raw of actionsText.split("\n")) {
    const m = raw.match(/^\s*([^:]+?)\s*:\s*(.*)$/)
    const name = (m ? m[1] : raw).trim()
    if (!name || seen.has(name)) continue
    seen.add(name)
    actions.push({ name, does: (m?.[2] ?? "").trim() || name })
  }
  const cases: Case[] = []
  for (const raw of casesText.split("\n")) {
    const [line, expected] = raw.split("=>").map((s) => s.trim())
    if (line && expected && seen.has(expected)) cases.push({ line, expected })
  }
  return { actions, cases }
}
