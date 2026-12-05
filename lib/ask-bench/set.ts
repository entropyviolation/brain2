/**
 * lib/ask-bench/set.ts — The S4 Ask set: questions with the rows that answer them (pure data)
 *
 * `docs/AGENT_LAB_TEST_PROPOSAL.md` §5.1 S4: 17 Ask lines in the Dec 1 set had a lane but no answer. Each case here
 * is one question, the store rows seeded before it, and the fact the answer must hold. `code: true` marks a case the
 * code path must answer with LLM off (clock math, list show, flights, text-back); the rest need the local model.
 * Example people are Marilyn Monroe (the repo is public). The person's own lines, with real names, are kept in a
 * gitignored JSONL (`real.ts`).
 */

import type { Fact } from "@/lib/ingest/bim-facts"

/** What is put in the stores before the question. Times are local, as `new Date(y, m, d, h, min)` reads them. */
export interface AskSeed {
  /** Told facts (`useBimFactsStore`), as `parseInstantStatement` / `parseNoteStatement` keep them. */
  facts?: Omit<Fact, "id">[]
  /** Lists by name, each with its item titles. */
  lists?: { name: string; items: string[] }[]
  /** Open To Dos, with the day they are scheduled (`YYYY-MM-DD`) when any. */
  todos?: { title: string; day?: string }[]
  /** Calendar events. */
  events?: { title: string; date: string; startTime?: string; isAllDay?: boolean }[]
  /** Lines sent to BIM (LLM off) before the question, each at its own time: the real path files them. */
  lines?: { text: string; at: string }[]
  /** The flight confirmation fixture (`lib/flight-bimby/fixture.ts`), pasted at this time. */
  flightPaste?: string
}

export interface AskCase {
  /** Stable across runs. */
  id: string
  text: string
  /** Local ISO time the question is asked at (no zone). */
  now: string
  seed: AskSeed
  /** Every one of these must appear in the answer (text, evidence, or a shown list's items), case-insensitive. */
  expect: string[]
  /** What the expected fact is, for a person reading the run. */
  fact: string
  /** The code path answers this with LLM off; a model is never needed. */
  code: boolean
}

const NOW = "2026-12-01T11:00:00"

/** "2026-11-10T09:00:00" → ms, local. */
export const localMs = (iso: string) => new Date(iso).getTime()

export const S4_CASES: AskCase[] = [
  {
    id: "clock-327",
    text: "how many minutes until 3:27?",
    now: NOW,
    seed: {},
    expect: ["267 minutes"],
    fact: "arithmetic, no vault, no refusal",
    code: true,
  },
  {
    id: "days-left-year",
    text: "how many days are left in 2026",
    now: NOW,
    seed: {},
    expect: ["31 days left in 2026"],
    fact: "the days from today through Dec 31, in code",
    code: true,
  },
  {
    id: "sunday-8am",
    text: "how many hours until sunday 8am",
    now: NOW,
    seed: {},
    expect: ["117 hours until Sunday 8:00 am"],
    fact: "the next Sunday at 8, in code",
    code: true,
  },
  {
    id: "clock-327-countdown",
    text: "how many minutes until 3:27? create a countdown clock and pin it",
    now: NOW,
    seed: {},
    expect: ["267 minutes"],
    fact: "arithmetic on the first question",
    code: true,
  },
  {
    id: "marilyn-back",
    text: "how many minutes until Marilyn gets back?",
    now: NOW,
    seed: {
      facts: [{ kind: "instant", label: "Marilyn will get home", tokens: ["marilyn", "home"], at: localMs("2026-12-01T14:00:00"), toldAt: localMs("2026-12-01T08:16:00") }],
    },
    expect: ["180 minutes"],
    fact: "minutes from the kept \"home at 2 PM\" fact",
    code: true,
  },
  {
    id: "marilyn-home-how-long",
    text: "how long do I have until Marilyn gets home?",
    now: NOW,
    seed: {
      facts: [{ kind: "instant", label: "Marilyn will get home", tokens: ["marilyn", "home"], at: localMs("2026-12-01T14:00:00"), toldAt: localMs("2026-12-01T08:16:00") }],
    },
    expect: ["In 3 hours"],
    fact: "the span to the kept \"home at 2 PM\" fact",
    code: true,
  },
  {
    id: "marilyn-tour",
    text: "how many days ago did Marilyn leave for tour?",
    now: NOW,
    seed: {
      facts: [
        {
          kind: "note",
          label: "Marilyn left for tour on November 10",
          tokens: ["marilyn", "left", "tour", "november", "10"],
          text: "Marilyn left for tour on November 10",
          toldAt: localMs("2026-11-10T09:00:00"),
        },
      ],
    },
    expect: ["21 days"],
    fact: "days from the kept date",
    code: true,
  },
  {
    id: "todo-today",
    text: "what is on my to do list for today?",
    now: NOW,
    seed: { todos: [{ title: "Call the dentist", day: "2026-12-01" }, { title: "Water the plants", day: "2026-12-01" }, { title: "Renew passport", day: "2026-12-09" }] },
    expect: ["Call the dentist", "Water the plants"],
    fact: "today's To Do titles",
    code: true,
  },
  {
    id: "books",
    text: "what books do i own?",
    now: NOW,
    seed: { lists: [{ name: "Books I Own", items: ["Dune", "Piranesi", "My Story"] }] },
    expect: ["Dune", "Piranesi"],
    fact: "the list, never a secrets refusal",
    code: true,
  },
  {
    id: "text-back",
    text: "who do I need to text back?",
    now: NOW,
    seed: { todos: [{ title: "text Marilyn back" }] },
    expect: ["Marilyn"],
    fact: "the waiting-on list",
    code: true,
  },
  {
    id: "flight-when",
    text: "when am I flying to new york?",
    now: "2026-11-11T12:00:00",
    seed: { flightPaste: "2026-11-07T12:00:00" },
    expect: ["11:48"],
    fact: "the filed flight",
    code: true,
  },
  {
    id: "flight-tomorrow",
    text: "what time is my flight tomorrow?",
    now: "2026-11-11T12:00:00",
    seed: { flightPaste: "2026-11-07T12:00:00" },
    expect: ["11:48"],
    fact: "the filed flight",
    code: false,
  },
  {
    id: "soup-recipe",
    text: "what was the recipe to the soup i recently ate?",
    now: NOW,
    seed: {
      lines: [
        {
          text: "log: made corn soup: 1 can of corn, 3 yukon gold potatoes, a splash of heavy cream, half a box of chicken broth, 4 strips of bacon, some water",
          at: "2026-11-29T19:00:00",
        },
      ],
    },
    expect: ["corn", "potato"],
    fact: "the logged soup line",
    code: false,
  },
]
