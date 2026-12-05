# `components/Bim/` — BIM Chat

_Last mapped: 2026-11-24_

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

## Sections

_Split 2026-12-02 to save agent tokens._ This README is an index. The rest lives in `readme/` beside it, one part per line below. Open only the part you need, or grep `readme/` for a file name. After a code change, edit the part that covers it and keep this index short.

- [`readme/telling-bim-things-and-asking.md`](readme/telling-bim-things-and-asking.md) (28 KB): Telling BIM things, and asking
- [`readme/iphone-bim-chat-pass.md`](readme/iphone-bim-chat-pass.md) (24 KB): iPhone BIM chat pass (2026-12-02), dark case, card demo · Setup, tours and minimize (2026-11-30) · Console redesign: trays, sound, glow, evidence (2026-11-24) · Replying to a line · Conversations · Shared chats: Mac and iPhone
- [`readme/llm-mode.md`](readme/llm-mode.md) (17 KB): LLM mode (switchboard, first slice) · Texts: what someone said · Thread: follow-ups · Chat lane: talking, grounded or plainly general · Shopping and cooking (the Kitchen BIMBY) · Questions about BIM itself (the Self BIMBY)
- [`readme/food-eaten.md`](readme/food-eaten.md) (17 KB): Food eaten (the Food BIMBY) · Web questions (the Web BIMBY) · Corrections · Secrets in answers · BIM asks you · iOS desk sheet and the keycap deck
- [`readme/fan-out.md`](readme/fan-out.md) (13 KB): Fan-out: one line, several readers, everything gathered (2026-12-03) · Direction from the 2026-12-04 review · Observe: every line, every reader (2026-12-04)
- [`readme/freezes.md`](readme/freezes.md) (13 KB): Freezes (fixed 2026-11-11) · Turn timing · Sending while BIM works · Wire card · Report card · Neutral accept · Day card
