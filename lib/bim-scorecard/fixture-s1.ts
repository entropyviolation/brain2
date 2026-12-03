/**
 * lib/bim-scorecard/fixture-s1.ts — S1, recent misses replayed: paraphrased copies for CI
 *
 * The real set is `data/bim-test-sets/2026-12-01-s1-regression.jsonl` (gitignored): every Nov 22 – Dec 1 line whose
 * reply was a plain log, a timeout, a "secrets are off" refusal or a lost turn, labelled with the chat lane that now
 * owns it (`docs/AGENT_LAB_TEST_PROPOSAL.md` §5.1 S1). These keep the shape of those lines with names, places and
 * private details changed; the person in them is Marilyn Monroe. Each names its chat lane and, where the line files
 * something, what the stores should show after it (`expectWrites`, graded on the store diff).
 */

import type { ChatLaneId } from "@/lib/ingest/bim-lanes"
import type { LabelledLine } from "./score"

const at = (i: number) => new Date(Date.UTC(2026, 10, 24, 20, i)).toISOString()

const S = (expectedLane: string, expectedChatLane: ChatLaneId, text: string, expectedAction: string, expectWrites: string[] | undefined, missedAs: string): LabelledLine => ({
  text,
  ts: "",
  source: "fixture-s1",
  expectedLane,
  expectedChatLane,
  expectedAction,
  ...(expectWrites ? { expectWrites } : {}),
  missedAs,
  labelConfidence: 0.9,
})

export const S1_FIXTURE_LINES: LabelledLine[] = [
  // The §5.1 S1 table.
  S("shopping", "kitchen", "add cinnamon to grocery list", "grocery: cinnamon", ["lists +1 grocery 'cinnamon'"], "log"),
  S("shopping", "kitchen", "add sponge to shoppinglist also cinnamon also more spray bottles and disinfectant", "4 grocery items, cinnamon once", ["lists +4 grocery", "lists +1 grocery 'cinnamon'"], "log"),
  S("command", "timer", "set a timer", "asks how long, or starts a stopwatch", ["timers +0-1"], "log"),
  S("command", "rename", 'rename this conversation "grocery and cooking"', "chat title set", ["chats ~1 'grocery and cooking'"], "log"),
  S("ask", "before", "what do i have to do before Marilyn gets home", "the before-things with time left", ["none"], "log"),
  S("ask", "screen-time", "i was working in photoshop so use screentime to see exactly when i stopped", "last sitting's end time", ["none"], "log"),
  S("ask", "list-show", "what books do i own?", "Books I Own card, never a secrets refusal", ["none"], "refusal"),
  S("ask", "list-about", "summarize my cooking ideas list", "a summary, nothing filed", ["none"], "log"),
  S("ask", "kitchen", "list all the complete recipes I have saved", "Food book recipes named", ["none"], "log"),
  S("command", "commands", "what is the cmd for running the drum sampler", "the saved command, or none saved", ["none"], "log"),
  // More of the same week, paraphrased.
  S("shopping", "kitchen", "get soda water to make sparkling lemonade (and simple syrup)", "grocery: soda water", ["lists +1 grocery 'soda water'"], "log"),
  S("list", "kitchen", "i want to cook scallops soon maybe even frozen ones", "cooking idea: scallops", ["lists +1 cooking 'scallops'"], "log"),
  S("list", "kitchen", "cook fries in beef tallow", "cooking idea: fries in tallow", ["lists +1 cooking 'tallow'"], "log"),
  S("ask", "kitchen", "what was the corn chowder recipe?", "finds where it was written, never a secrets refusal", ["none"], "refusal"),
  S("chat", "hello", "hi whats up", "hello reply", ["none"], "log"),
  S("chat", "hello", "hey", "hello reply", ["none"], "log"),
  S("ask", "before", "how many minutes until Marilyn gets back?", "minutes until she is back", ["none"], "timeout"),
  S("ask", "before", "how long do I have until Marilyn gets home?", "time left", ["none"], "timeout"),
  S("ask", "owed", "who do i need to text back?", "who waits on a text", ["none"], "lost"),
  S("ask", "list-show", "what is on my to do list for today?", "today's To Do titles", ["none"], "timeout"),
  S("command", "timer", "start a timer now and let's see how long the kitchen takes me", "a timer starts", ["timers +1"], "log"),
  S("todo", "room", "to clean kitchen must figure out what to do about the mold in the wooden counter", "Tidy kitchen chore: the mold", ["lists +1 'mold'"], "log"),
  S("ask", "self", "can you answer random questions that need a web search?", "says what BIM can do", ["none"], "timeout"),
].map((l, i) => ({ ...l, ts: at(i) }))
