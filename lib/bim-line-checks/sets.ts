/**
 * lib/bim-line-checks/sets.ts — The three labelled line sets (S2 multi-part, S3 ask-or-not, S5 name collisions)
 *
 * The committed copy of `docs/AGENT_LAB_TEST_PROPOSAL.md` §5.1. Lines are paraphrased from the Nov 22 – Dec 1
 * transcript; every person is Marilyn (the repo is public). Real, unparaphrased cases live in
 * `data/bim-test-sets/2026-12-01-line-checks.jsonl` (gitignored) and run with `BIM_LINE_CHECKS_REAL=1`.
 *
 * A case may carry a `seed`: state put in the stores before the line, so the collision or the stray question
 * the line once met is really there (a list named "tell marilyn", a displaced ASAP step).
 */

import type { Field } from "@/lib/bim-scorecard/fields"
import type { Room } from "./store-diff"

export interface Seed {
  /** Habits to make, by name. Their id is the name in lower case, so a habit write carries the name. */
  habits?: string[]
  /** Lists to make, each with its items. */
  lists?: { name: string; items: string[] }[]
  /** A today step the follow-through ledger reads as displaced, so it would ask "What pulled you away…?". */
  displaced?: string
}

/** One part of a multi-part line: the lane it belongs to and the write that shows it was filed. */
export interface Part {
  lane: string
  /** The room the write lands in, and words one new record there must carry. */
  room: Room
  words: string[]
}

export interface SplitCase {
  id: string
  line: string
  parts: Part[]
  seed?: Seed
  /** Where the line came from: the proposal table (`s2`) or a real line (`real`). */
  from: "s2" | "real"
  /** Facts the line carries besides its lane (`lib/bim-scorecard/fields.ts`), for the field catch rates. */
  fields?: Field[]
}

/** `no`: no question, no pick-one prompt. `about`: at least one question, and one carries this word. `max`: a cap. */
export type AskExpect = { ask: "no" } | { ask: "yes"; about: string } | { ask: "max"; max: number }

export interface AskCase {
  id: string
  line: string
  expect: AskExpect
  /** A question to answer, not a thing to file (for the `ask-or-file` vote point). */
  reply?: true
  seed?: Seed
  from: "s3" | "real"
  /** Facts the line carries besides its lane (`lib/bim-scorecard/fields.ts`), for the field catch rates. */
  fields?: Field[]
}

/** What a colliding name must not become, and (optionally) what it must become. */
export interface CollisionCase {
  id: string
  line: string
  /** The reply must not match. */
  notReply?: RegExp
  /** The turn's ingest kind must not be one of these (the stop command, a mood). */
  notKind?: string[]
  /** No pick-one prompt ("Which mood …? 1. Great"). */
  noPicker?: boolean
  /** A record that must be written. */
  wrote?: { room: Room; words: string[] }
  seed?: Seed
  from: "s5" | "real"
  why: string
  /** Facts the line carries besides its lane (`lib/bim-scorecard/fields.ts`), for the field catch rates. */
  fields?: Field[]
}

// ── S2 multi-part ──────────────────────────────────────────────────────────────────────────────────────────

export const SPLIT_CASES: SplitCase[] = [
  {
    id: "s2-habits-and-coffee",
    line: "def danced, struggling to clean (both count for habits), made coffee",
    seed: { habits: ["Dance", "Clean"] },
    parts: [
      { lane: "habit", room: "habits", words: ["dance"] },
      { lane: "habit", room: "habits", words: ["clean"] },
      { lane: "food", room: "tracking", words: ["coffee"] },
    ],
    fields: ["intake"],
    from: "s2",
  },
  {
    id: "s2-two-texts",
    line: "to do: text Marilyn back, text Marilyn's sister back",
    parts: [
      { lane: "todo", room: "tasks", words: ["text marilyn back"] },
      { lane: "todo", room: "tasks", words: ["sister"] },
    ],
    from: "s2",
  },
  {
    id: "s2-dishes-pen-clean",
    line: "finished the dishes, now hitting the pen, going to clean more",
    parts: [
      { lane: "track", room: "tracking", words: ["dishes"] },
      { lane: "intake", room: "tracking", words: ["pen"] },
      { lane: "track", room: "tracking", words: ["clean"] },
    ],
    fields: ["intake"],
    from: "s2",
  },
  {
    id: "s2-pill-and-walk",
    line: "took a pill before the walk, home from walk now",
    parts: [
      { lane: "intake", room: "tracking", words: ["pill"] },
      { lane: "track", room: "tracking", words: ["walk"] },
    ],
    fields: ["intake"],
    from: "s2",
  },
  {
    id: "s2-card-and-money",
    line: "plan holiday card with Marilyn (another good card expense)",
    parts: [
      { lane: "todo", room: "tasks", words: ["holiday card"] },
      { lane: "money", room: "events", words: ["expense"] },
    ],
    from: "s2",
  },
  {
    id: "s2-dentist-ortho",
    line: "need to go to both dentist and ortho at some point",
    parts: [
      { lane: "todo", room: "tasks", words: ["dentist"] },
      { lane: "todo", room: "tasks", words: ["ortho"] },
    ],
    from: "s2",
  },
  {
    id: "s2-list-and-tickets",
    line: "also need to do asap this week - make christmas list and book tickets home",
    parts: [
      { lane: "todo", room: "tasks", words: ["christmas list"] },
      { lane: "todo", room: "tasks", words: ["tickets"] },
    ],
    from: "s2",
  },
  {
    id: "s2-with-marilyn-list",
    line: "stuff to do with Marilyn: repair clothes with shoe goo, decorate candles",
    parts: [
      { lane: "list", room: "tasks", words: ["shoe goo"] },
      { lane: "list", room: "tasks", words: ["candles"] },
    ],
    from: "s2",
  },
  {
    id: "s2-four-groceries",
    line: "add sponge to shoppinglist also cinnamon also more spray bottles and disinfectant",
    parts: [
      { lane: "kitchen", room: "tasks", words: ["sponge"] },
      { lane: "kitchen", room: "tasks", words: ["cinnamon"] },
      { lane: "kitchen", room: "tasks", words: ["spray bottles"] },
      { lane: "kitchen", room: "tasks", words: ["disinfectant"] },
    ],
    from: "s2",
  },
  {
    id: "s2-grocery-colon-list",
    line: "add to grocery list: miso, eggs, garlic (bulbs)",
    parts: [
      { lane: "kitchen", room: "tasks", words: ["miso"] },
      { lane: "kitchen", room: "tasks", words: ["eggs"] },
      { lane: "kitchen", room: "tasks", words: ["garlic"] },
    ],
    from: "s2",
  },
]

/** Single lines for the `split-or-whole` vote point: one thing each, even with a comma or an "and". */
export const WHOLE_LINES: string[] = [
  "starting dishes",
  "add to grocery list: sweet potato",
  "mac and cheese for lunch",
  "help Marilyn with paperwork ASAP, add to to do today",
  "feeling that for cooking, ghee is a must",
  "who is Marilyn?",
]

// ── S3 ask or not ──────────────────────────────────────────────────────────────────────────────────────────

const PAPERWORK = "help Marilyn with paperwork ASAP"

/** A paraphrased stream update: many filings in one line. At most 3 questions back. */
export const STREAM_UPDATE =
  "update on the plan - laundromat closes soon and it's dark so no laundry tonight, did the dishes instead, " +
  "ate leftover pasta, took meds, called Marilyn, need to pay rent tomorrow, buy dish soap, want to start the " +
  "book again, feeling tired but ok, maybe stretch before bed, text Marilyn back about saturday"

export const ASK_CASES: AskCase[] = [
  { id: "s3-grocery", line: "add to grocery list: sweet potato", expect: { ask: "no" }, from: "s3" },
  {
    id: "s3-grocery-after-displaced",
    line: "add to grocery list: sweet potato",
    seed: { displaced: PAPERWORK },
    expect: { ask: "no" },
    from: "s3",
  },
  {
    id: "s3-cook-after-displaced",
    line: "want to cook scallops soon, maybe frozen",
    seed: { displaced: PAPERWORK },
    expect: { ask: "no" },
    from: "s3",
  },
  { id: "s3-asap-todo", line: `${PAPERWORK}, add to to do today`, expect: { ask: "no" }, from: "s3" },
  { id: "s3-starting-dishes", line: "starting dishes", expect: { ask: "no" }, from: "s3" },
  { id: "s3-working-brain2", line: "working on brain2", expect: { ask: "no" }, from: "s3" },
  { id: "s3-show-hungry", line: "at the show, hungry", expect: { ask: "no" }, from: "s3", fields: ["place"] },
  { id: "s3-one-marilyn", line: "who is Marilyn?", expect: { ask: "no" }, reply: true, from: "s3" },
  { id: "s3-stream", line: STREAM_UPDATE, expect: { ask: "max", max: 3 }, from: "s3" },
  { id: "s3-ghee", line: "feeling that for cooking, ghee is a must", expect: { ask: "no" }, from: "s3" },
  { id: "s3-remind-no-time", line: "remind me to call Marilyn", expect: { ask: "no" }, from: "s3" },
]

// ── S5 names that collide ──────────────────────────────────────────────────────────────────────────────────

export const COLLISION_CASES: CollisionCase[] = [
  {
    id: "s5-who-is",
    line: "who is Marilyn?",
    seed: { lists: [{ name: "tell marilyn", items: ["the new song", "saturday plan"] }] },
    notReply: /tell marilyn|\d+ items?\b|\d+ done/i,
    why: "a question about a person, not the list named after her",
    from: "s5",
  },
  {
    id: "s5-maple-syrup",
    line: "grocery list: maple syrup",
    notReply: /which mood/i,
    notKind: ["mood"],
    noPicker: true,
    wrote: { room: "tasks", words: ["maple syrup"] },
    why: "a grocery add, never a mood",
    from: "s5",
  },
  {
    id: "s5-giving-brain2",
    line: "giving Marilyn brain2 rn",
    notReply: /^Currently: Marilyn\.?\s*$/im,
    why: "the activity is showing brain2, the person is not the activity",
    fields: ["company"],
    from: "s5",
  },
  {
    id: "s5-stop-feeling",
    line: "stop feeling sorry for yourself",
    notKind: ["stop"],
    notReply: /nothing was running|stopped/i,
    why: "a note to self, never the stop command",
    from: "s5",
  },
  {
    id: "s5-hard-days-write",
    line: "did required reading today and yesterday (hard days write)",
    notReply: /no book is called/i,
    why: "the bracket is a note, not a book name",
    from: "s5",
  },
]

// ── Same person or not (F4), for the `same-person` vote point ─────────────────────────────────────────────────

/** Two things in the house that share a name, and whether they are one person. From F4 and S5. */
export interface PairCase {
  line: string
  a: string
  b: string
  same: boolean
}

export const PAIR_CASES: PairCase[] = [
  { line: "what was Marilyn texting me about today", a: "person Marilyn Monroe", b: "person Marilyn (made from her texts)", same: true },
  { line: "what did Marilyn last say to me over text?", a: "person Marilyn", b: "the self item (you)", same: false },
  { line: "who is Marilyn?", a: "person Marilyn", b: "list tell marilyn", same: false },
  { line: "giving Marilyn brain2 rn", a: "person Marilyn", b: "activity giving Marilyn brain2", same: false },
  { line: "call Marilyn M. back", a: "person Marilyn Monroe", b: "person Marilyn M.", same: true },
  { line: "Marilyn's sister texted", a: "person Marilyn", b: "person Marilyn's sister", same: false },
  { line: "did required reading (hard days write)", a: "habit Required reading", b: "book Hard Days Write", same: false },
]
