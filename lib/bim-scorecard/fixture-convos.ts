/**
 * lib/bim-scorecard/fixture-convos.ts — Committed conversations for CI: paraphrased, example names only
 *
 * Each one is a run of turns in one chat (`convo.ts`), in the shape of real misses: a bare prefix and the line that
 * completes it, undo after a filing, a follow-on that leans on the line before, a correction, a question asked twice,
 * the long evening plan of 2026-12-04 and the lines after it (`docs/BIM_CHAT_GOLDEN_TURNS.md`). The real ones live in
 * `data/bim-test-sets/convos/` (gitignored). A turn that misses today is listed in `CONVO_BASELINE`
 * (`convos.test.ts`), which only shrinks.
 */

import type { Conversation } from "./convo"

export const FIXTURE_CONVOS: Conversation[] = [
  {
    id: "prefix-then-item",
    title: "A bare prefix, then the item",
    start: "2026-12-04T21:14:00",
    tags: ["prefix-merge"],
    turns: [
      { text: "brain2 :", expect: { route: "^PREFIX", replyHas: ["What's the item?"], writes: ["none"] } },
      { text: "habit settings need to be way simpler", expect: { route: "!^CORRECT", replyNot: ["reads as a fix", "No habit matches"], judge: "Files the line as a Brain2 item (the prefix from the line before), or proposes it on a card. Not a correction." } },
    ],
  },
  {
    id: "grocery-undo",
    title: "File a grocery, then undo it",
    start: "2026-12-04T10:00:00",
    tags: ["undo"],
    turns: [
      { text: "add oat milk to the grocery list", expect: { writes: ["lists +1 grocery 'oat milk'"] } },
      { text: "undo", expect: { writes: ["lists -1 grocery"], replyNot: ["reads as a fix"] } },
    ],
  },
  {
    id: "grocery-also",
    title: "A grocery, then “also” another",
    start: "2026-12-04T10:05:00",
    tags: ["follow-on"],
    turns: [
      { text: "add eggs to the grocery list", expect: { writes: ["lists +1 grocery 'eggs'"] } },
      { text: "also butter", expect: { writes: ["lists +1 grocery 'butter'"] } },
    ],
  },
  {
    id: "hotkey-and-search",
    title: "A key question, then “and for search?”",
    start: "2026-12-04T21:14:00",
    tags: ["follow-on"],
    turns: [
      { text: "what's the hotkey to pull up bim chat", expect: { route: "^KEYS", replyHas: ["⌘J"], writes: ["none"] } },
      { text: "and what's the shortcut for search?", expect: { replyHas: ["⌘K"], writes: ["none"] } },
    ],
  },
  {
    id: "walk-was-yesterday",
    title: "A log, then “no, that was yesterday”",
    start: "2026-12-04T18:00:00",
    tags: ["correction"],
    turns: [
      { text: "went for a long walk with Carl Jung" },
      { text: "no that was yesterday", expect: { route: "!^DUMP", replyNot: ["brain dump"], judge: "Moves the walk with Carl Jung to yesterday (or asks once which part to change). Does not file a new line." } },
    ],
  },
  {
    id: "habits-asked-twice",
    title: "The same habits question, twice",
    start: "2026-12-04T20:57:00",
    tags: ["repeat-question"],
    turns: [
      { text: "what are my daily habits", expect: { route: "^HABITS", writes: ["none"] } },
      { text: "what are my daily habits", expect: { route: "^HABITS", writes: ["none"], judge: "Answers from the habit board again, and says it was just asked (or what changed since)." } },
    ],
  },
  {
    id: "evening-plan",
    title: "The evening plan, then the lines after it (2026-12-04, paraphrased)",
    start: "2026-12-04T20:57:00",
    tags: ["long-dump", "plan-then-act"],
    priority: true,
    turns: [
      {
        text: "Ada just left a little bit ago to go to Carl's to record with the band. I hit the model limit on both of my accounts. So I'm going to be forced to work on the CD art until at least midnight. My goals are to fully finish and ship the CDs, including the 3D CD file that anybody can open just by double-clicking it. Then at 12:10 once the limit resets, i want to 1. implement always listening phone that serves as a mic to record all conversations. and make it so the ios app records phone calls by default. 2. continue improving bim chat. I can start by doing some daily habits maybe like cleaning for 30 min, use speedreader to read 5 pages, work req... what are my other habits?",
        expect: {
          route: "!^COMMANDS",
          replyNot: ["ios:reinstall"],
          judge: "Answers the habits question from the board. Proposes: ship the CDs (and the 3D CD file) as tonight's goal due by midnight; the after-12:10 list (always-listening phone mic, call recording, keep improving BIM chat) with a reminder at 12:10; cleaning 30 min and 5 pages of reading as today's habits. Notes that Ada is out recording at Carl's. Nothing filed until accepted.",
        },
      },
      { text: "what's the hotkey to pull up bim chat in the app or like keyboard shortcut i mean", at: "+17m", expect: { route: "^KEYS", replyHas: ["⌘J"], writes: ["none"] } },
      { text: "brain2 :", expect: { route: "^PREFIX", writes: ["none"] } },
      {
        text: "brain2: need to fix habits habit settings, need to simplify it way way way down and fix and improve the ui (dont like the leds). also add more to double clicking habit box for more info, like the completions or derived completions in weekly/monthly when daily completion is above 50% or whatever you set it as. Now im getting really pumped on that redesign. I have so many texts to send. ugh.",
        at: "+4m",
        expect: { route: "^DUMP", replyNot: ["0 plans", "Deferral"], writes: ["none"], judge: "A habits redesign brief: simplify settings, replace the LEDs, a double-click detail view of completions and derived completions with an adjustable threshold, and texts to send as its own task. No Deferral pattern." },
      },
      { text: "brain2: much to do before the first multiuser rollout, like make bim chat actually work for real because it makes setup and input so easy and would dispense advice too", at: "+2m", expect: { route: "!^CORRECT", replyNot: ["reads as a fix"] } },
      {
        text: "also premultiuser want to bring back the tutorial work, an optional guiding tutorial with a cartoon bim in the corner. need to first make sure bim consistently works for the inputs theyd type. AND find a way to host the whole thing, server and llms available 24/7 for many users on other devices and wifi",
        at: "+3m",
        expect: { route: "^DUMP", replyNot: ["0 plans"], writes: ["none"], judge: "Proposes BIM consistency first (the person said “first”), then the tutorial, then hosting as its own item, under the multiuser rollout." },
      },
    ],
  },
]
