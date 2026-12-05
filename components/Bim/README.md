# `components/Bim/` — BIM Chat

_Last mapped: 2026-12-04_

BIM in the app. A line typed here goes through the Telegram bot's executor
(`lib/ingest/bim-chat.ts` → `ingestIncomingAsync`), so every BIM command works
and writes the same stores. It runs on the `simulate` channel with chat id
`bim-chat`. That channel skips pairing and dedupe. The bot, its allowlist, its
poll offset, and the Telegram feed are untouched. Rituals, clarify questions,
and `undo` have their own thread under `bim-chat`. Each device keeps the
transcript in `localStorage` `bimchat-transcript` (outside the vault), and the
hub shares it between the Mac and the iPhone ("Shared chats" below). It holds
several conversations ("Conversations" below).

## Keep this: you can see how BIM thought, and what it read

_Last mapped: 2026-12-02._ The user's favourite part of BIM. Every change to the console or the phone must keep it, and new BIMBIES should offer it too.

- **The route chip is a key.** Under each reply, ▸ opens the THOUGHT strip: each stage as a lamp, the model calls, what was written. **open full thought ⇱** opens the whole turn: every Trace event with its timing, and each model call's system prompt, input and output (`thought-popup.tsx`).
- **Evidence from your own stuff.** A grounded reply carries an evidence fold: the rows it read from your vault. A row that names an item opens it on GRAPH (◎) (`graph/memory-graph.tsx`).
- **Honest about where it came from.** A reply with no rows behind it says "general, not from your data" (`BimLine.general`). Web answers list their sources. Suggestions have **Show what it read**.
- **Planned:** the same trace and evidence on every BIMBY card (Tracking, Habits, Report), so no filing is a black box.

## A turn, end to end

_Last mapped: 2026-12-05._ Read with `lib/ingest/bim-chat.ts` open. This is the code's order, not the plan's.

1. **Send shows at once.** `useBimChatStore.send` appends your line and a waiting reply slot, then awaits one serial queue shared by every chat (`bimTurns`, `lib/ingest/chat-queue.ts`). `status`, `info`, `groc`, `today`, greetings and a bare `skip` skip that queue (`bim-fast-command.ts`). The input never waits.
2. **Secrets are cut first.** Unless the line explicitly includes them, every reader gets the line with `\secret` spans removed; only the executor's write keeps your words.
3. **Prep stages, ahead of the table:** a learned paste, a card reply, a reply to an earlier line, a to-do amendment, Setup, a correction, then the thread's follow-up read.
4. **One lane takes it.** `runLanes` offers `CHAT_LANES` (`lib/ingest/bim-lanes.ts`, 69 rows) in order. The first body that returns a line wins; the guards `tell-open`, `question-open` and `verb` are read as each row comes up. Every try is one `decision` event on the turn's Trace. A lane that returns null is a pass; a lane that **throws ends the whole turn** instead of falling through.
5. **The ladder always answers.** With LLM off it is the bot's executor. With LLM on it is code rules → the 3B router → the 14B → Ask or chat (both 90 s), then the executor. The 30B is kept out of every chat ladder (`residentCrew`) because loading it evicts the smaller models. The router may also ask `correct`/`unclear` lines which reading they meant; a bare link never reaches it (`routable`).
6. **After the reply:** the follow-through ledger may add one question, the Passing BIMBY may add today's notes, cues may fire. Then the Trace closes, and Observe and quiet learning start off the turn (`finally`), so they never delay it.
7. **The reply finds its own chat by slot id,** even if you switched. The store is the open chat plus `past` (200 chats), 400 lines a chat, in `localStorage` `bimchat-transcript`; the hub adds `rev`s (`lib/bim-chat-sync/`). Per-conversation memory is one module-level `mem` swapped at turn start (`bim-chat-memory.ts`); the executor's pending clarify is keyed `bim-chat` for every conversation.

**Weak seams to know before changing it:**

- **The 180 s timeout does not cancel the turn.** `TURN_LIMIT_MS` races `sendToBim` with a timer (`bim-chat.ts` ~443), so a timed-out turn keeps running and can still write after the next line has started. Since `mem` is shared, it can also read or write the next chat's memory. Treat this as a correctness bug, not only a UX cap.
- **One throwing lane loses the line.** `runLanes` rethrows (`bim-lanes.ts` ~247), so a bad regex or a lane model failure becomes `Error: …` instead of the next lane answering.
- **Fast commands swap the same `mem`.** `queueTurn` calls `useMemoryOf` before it decides `fast`, so a fast turn beside a slow one can swap the shared memory under it.
- **A turn that throws keeps no Trace.** `sendToBim` is `try`/`finally` with no `catch`, and only `close()` calls `rec.finish` and `saveTrace`. When a turn throws, `queueTurn` shows `Error: …` with no `traceId`, so the thought strip is missing on exactly the turns that need it. Found 2026-12-05.
- **A timed-out turn leaks into the next turn's record.** Model calls go to every `watchModelCalls` watcher, so a late turn's calls land in the next turn's Trace. `noteTurn` takes the newest write since the turn began (`writesSince(...)[0]`), so a late write can become the next turn's `mem.last.filed`, and "no, yesterday" then moves the wrong row. Both follow from the uncancelled timeout. Found 2026-12-05.
- **Failures are traced as passes.** Prep stages use `.catch(() => null)` and then record `status: "pass"` (learn, card-reply, line-reply, correct). A crash reads the same as "not mine". Found 2026-12-05.
- **Deleting the open chat while idle keeps its memory.** `dropConvo` calls `forgetConvo(id, true)` always and does not call `useMemoryOf` on the new chat, so its open question stays in `mem` for the fresh chat's screens until the next turn swaps. Found 2026-12-05.
- **69 lanes in a fixed first-come order** is the routing design's main limit. The default full code-only run (2026-12-04, 509 lines from the Nov 21 set) is 47% right lane, 98% no invented write, 180 silent drops, and mood 0/26. The newer 192-line set (Nov 22 – Dec 5, fine chat-lane labels) is **34% lane / 33% chat lane / 79% store diff**, and it is the only set that scores the lanes added since Nov 21. So 47% is the older, coarser set; the recent lines are worse. The plan's 44%/32% is the Nov 21 baseline. The Dec 4 direction is lanes that bid with confidence and a merge that picks, instead of first-come (`readme/fan-out.md`).
- **Observe rows are written but not read.** `bim-observations-v1` keeps 500 rows per device; nothing consults them yet and they do not sync (`readme/fan-out.md`, "Observe").
- **The store is a `globalThis` singleton** for hot reload (`bim-chat.ts` ~659). Any second store or test must respect that seam.
- **The scorecard needed per-line isolation, and now has most of it.** `replayLine` gives every line its own `chatId`; before that, the Setup BIMBY owned 137 of the 192 lines in the Dec 4 set, because the replay passed no chat id. `resetLaneMemory` now closes the open recap and clears Notes, Reframe and report plans. The eight vault stores and the chat store are restored per line, but not every `localStorage` key, so a leaked key can still cross lines. Re-run before trusting a one-line delta.

**Planned:** bid-and-merge lanes, observation readers, and a model reader (`readme/fan-out.md`); wider scenarios and new BIMBIES (`docs/BIM_CHAT_IMPROVEMENT_PLAN.md` steps 4–5); chat-scoped executor state so chats run side by side; the phone hub serving `/api/bim-chats`; the console's ACTIONS and RULES tabs.

## Sections

_Split 2026-12-02 to save agent tokens._ This README is an index. The rest lives in `readme/` beside it, one part per line below. Open only the part you need, or grep `readme/` for a file name. After a code change, edit the part that covers it and keep this index short.

- [`readme/telling-bim-things-and-asking.md`](readme/telling-bim-things-and-asking.md) (28 KB): Telling BIM things, and asking
- [`readme/iphone-bim-chat-pass.md`](readme/iphone-bim-chat-pass.md) (24 KB): iPhone BIM chat pass (2026-12-02), dark case, card demo · Setup, tours and minimize (2026-11-30) · Console redesign: trays, sound, glow, evidence (2026-11-24) · Replying to a line · Conversations · Shared chats: Mac and iPhone
- [`readme/llm-mode.md`](readme/llm-mode.md) (17 KB): LLM mode (switchboard, first slice) · Texts: what someone said · Thread: follow-ups · Chat lane: talking, grounded or plainly general · Shopping and cooking (the Kitchen BIMBY) · Questions about BIM itself (the Self BIMBY)
- [`readme/food-eaten.md`](readme/food-eaten.md) (17 KB): Food eaten (the Food BIMBY) · Web questions (the Web BIMBY) · Corrections · Secrets in answers · BIM asks you · iOS desk sheet and the keycap deck
- [`readme/fan-out.md`](readme/fan-out.md) (13 KB): Fan-out: one line, several readers, everything gathered (2026-12-03) · Direction from the 2026-12-04 review · Observe: every line, every reader (2026-12-04)
- [`readme/freezes.md`](readme/freezes.md) (14 KB): Freezes (fixed 2026-11-11) · Typing while a card files · Turn timing · Sending while BIM works · Wire card · Report card · Neutral accept · Day card
