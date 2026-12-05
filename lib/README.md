## Agent card — item write door

_Last mapped: 2026-10-27_

Purpose: one Item graph. Stay on this door so a room does not invent a second writer.

Invariants: `task-store.ts` is the item vault. It writes items, lists, and folders. Other rooms read through `useTaskStore`. Persist key `brain2-task-storage` (`cogs-task-storage`; `cogs-*` is the legacy alias). Version `TASK_STORE_PERSIST_VERSION`.

Write door: `task-store` persists Items. A cross-store finish snapshots first with `action-history.rememberWorld`. `applyLinkedEffects` (`commit-item-edit.ts`) names the habit, night, or session ripple. Ingest calls that door, not raw `syncTrackedHabits` / `syncSleepNight` / `stopWorkingOnOperation`. A rename does not call it. An existing item is `commitItemEdit` (ItemDetail save included). Ingest and UI create stay on `useTaskStore`.

Readers: other rooms and Data stay on `useTaskStore`. Services and sync stay on `taskRepository`. Workflows stay on `dispatchItemMutation` from that same `updateTask` write. `item-activity` records it.

Test: `npx vitest run lib/commit-item-edit.test.ts`

Plan: [`docs/PLAN_OF_ACTION.md`](../docs/PLAN_OF_ACTION.md) (one write door).

Do not touch: a second item writer or Item persist key. Leave MongoDB Atlas, `@brain2/core`, Expo, and unwired `DataSource` files alone.

# `lib/` — Data model, state stores, and pure helpers

This folder is the **nervous system** of a living perfect second brain: one
Item graph (capture once; use in as many rooms as possible), one persist path,
one vocabulary that every future installed room inherits. **Data** reads
this mass; it does not invent a second ontology.
Everything that is **not** React UI: the TypeScript data model, Zustand stores
(persisted to localStorage — the offline-first source of truth). The
sync that exists is the manual phone hub (`lib/mobile-sync.ts`). MongoDB
Atlas, `@brain2/core`, and Expo are speculation, not the storage plan
(`docs/SPEC_MAPPING.md` §3). Also in this folder: pure
calculation, date, and sync utilities.

> **Speculation, not a plan.** A shared `@brain2/core` package and an Expo /
> React Native app are not scheduled. `DataSource` files are unwired
> scaffolding. The sync that exists is the manual phone hub
> ([`docs/SPEC_MAPPING.md`](../docs/SPEC_MAPPING.md) §3).

> **Why `types.ts` is load-bearing.** The long-term goal is that any small app can
> be **installed** into Brain2 and have its records become ordinary Items
> ([`docs/MODULE_PLATFORM.md`](../docs/MODULE_PLATFORM.md)). Every installed
> module inherits this folder's vocabulary. The old `category` / `categories`
> pair is already two fields: `Task.stage` (lifecycle bucket) and `Task.lists`
> (list membership). The remaining naming question is `title` versus
> `description` ([`docs/CANONICAL_FIELDS.md`](../docs/CANONICAL_FIELDS.md)).
> Keep building screens. UI waves do not wait on the write-path cleanup
> ([`docs/PLAN_OF_ACTION.md`](../docs/PLAN_OF_ACTION.md)).

Public door: the item write door is the agent card at the top of this file.

## Sections

_Split 2026-12-02 to save agent tokens._ This README is an index. The rest lives in `readme/` beside it, one part per line below. Open only the part you need, or grep `readme/` for a file name. After a code change, edit the part that covers it and keep this index short.

- [`readme/accept-grade.md`](readme/accept-grade.md) (1 KB): Accept grade · Screen fonts
- [`readme/zustand-stores.md`](readme/zustand-stores.md) (31 KB): Zustand stores
- [`readme/module-outputs-and-habit-feeds.md`](readme/module-outputs-and-habit-feeds.md) (2 KB): Module outputs and habit feeds (2026-11-07)
- [`readme/pure-helpers-rows-close-names-ts-habit-point.md`](readme/pure-helpers-rows-close-names-ts-habit-point.md) (31 KB): Pure helpers (no store) — rows `close-names.ts` … `habit-points.ts`
- [`readme/pure-helpers-rows-habit-accomplishment-ts-ha.md`](readme/pure-helpers-rows-habit-accomplishment-ts-ha.md) (32 KB): Pure helpers (no store) — rows `habit-accomplishment.ts` … `habit-keyword-source.ts`
- [`readme/pure-helpers-rows-habit-logged-span-ts-graph.md`](readme/pure-helpers-rows-habit-logged-span-ts-graph.md) (32 KB): Pure helpers (no store) — rows `habit-logged-span.ts` … `graph/relation-schematic-layout.ts`
- [`readme/pure-helpers-rows-graph-proposal-schema-ts-s.md`](readme/pure-helpers-rows-graph-proposal-schema-ts-s.md) (31 KB): Pure helpers (no store) — rows `graph/proposal-schema.ts` … `spotify-accounts.ts`
- [`readme/pure-helpers-rows-instagram-lists-ts-command.md`](readme/pure-helpers-rows-instagram-lists-ts-command.md) (34 KB): Pure helpers (no store) — rows `instagram-lists.ts` … `commands-bimby/`
- [`readme/pure-helpers-rows-coach-bimby-mic-blow-ts.md`](readme/pure-helpers-rows-coach-bimby-mic-blow-ts.md) (32 KB): Pure helpers (no store) — rows `coach-bimby/` … `mic-blow.ts`
- [`readme/pure-helpers-second-brain-helpers.md`](readme/pure-helpers-second-brain-helpers.md) (6 KB): Pure helpers (no store) — Second-brain helpers
- [`readme/pure-helpers-operations-helpers.md`](readme/pure-helpers-operations-helpers.md) (17 KB): Pure helpers (no store) — Operations helpers
- [`readme/pure-helpers-planning-objectives-analytics-h.md`](readme/pure-helpers-planning-objectives-analytics-h.md) (14 KB): Pure helpers (no store) — Planning, objectives & analytics helpers (Brain2)
- [`readme/widgets.md`](readme/widgets.md) (3 KB): Widgets (`lib/widgets/`)
- [`readme/data-access-layer-domain-services-rows-data.md`](readme/data-access-layer-domain-services-rows-data.md) (32 KB): Data-access layer & domain services — rows `data/schemas.ts` … `phone-storage.ts`
- [`readme/data-access-layer-domain-services-rows-phone.md`](readme/data-access-layer-domain-services-rows-phone.md) (26 KB): Data-access layer & domain services — rows `phone-window.ts` … `utils.ts`
- [`readme/persistence-outside-stores.md`](readme/persistence-outside-stores.md) (11 KB): Persistence outside stores · Autogenerated values are always flagged · Notes · `idea-swarm/` and `keyphrase/` (2026-11-03) · `e2e/` (2026-12-01)
