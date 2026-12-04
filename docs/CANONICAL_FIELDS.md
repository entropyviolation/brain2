# Canonical Data Fields — Analysis Snapshot

> **Status: the field-level authority, and now partly actioned.** This is the
> catalog of the Brain2 data model — what exists, what is canonical, what is
> legacy/duplicate, what is derived. It began as a read-only analysis; step 1 of
> [`archive/ARCHITECTURE_MODULARITY.md`](archive/ARCHITECTURE_MODULARITY.md) has since started
> acting on the `title` / `description` row, and the tables below say so where it
> has. Everything still marked a **cleanup candidate** remains un-actioned and
> needs the per-field confirmation noted in that section: the data is
> user-owned and persisted in `localStorage` (offline-first). MongoDB Atlas,
> `@brain2/core`, and Expo are speculation, not a scheduled sync. The sync that
> exists is the manual phone hub. Persist
> keys are **`brain2-*`**. Historical **`cogs-*`** keys are a lossless alias
> (`lib/storage-keys.ts`). A careless removal loses something a
> person typed.

> **Why this moved up the queue.** The end goal for Modules is that any small app
> can be **installed** and have its records become ordinary Items
> ([`MODULE_PLATFORM.md`](MODULE_PLATFORM.md)). Every module the platform ever
> installs inherits the vocabulary catalogued here, so a port wizard mapping onto
> two names for "what this thing is called" multiplies the ambiguity by the number
> of modules. Title-as-field-of-record (persist v11–v12) already shipped; persist
> **v18** makes `description` a pure title mirror and parks note prose in `body`.
> Screen waves in [`PLAN_OF_ACTION.md`](PLAN_OF_ACTION.md) do **not** wait on
> finishing this file. Careful, migration-safe, per-field — Wave 10 of that plan.

**Orders of abstraction (planned, not a column yet).** GS-1 in
[`ScienceandSanityBrain2.md`](ScienceandSanityBrain2.md) gives every shown value
an order: observed, recorded, derived, inferred, stored on the existing
`FieldEstimate` rather than a new provenance type. Until that lands,
`FieldEstimate` on time fields is the only stored order of abstraction. Do not add a
parallel `order` field in a drive-by. How a record was captured is
`Task.captureOrigin`, set once at that door. That is not an order, and it is not
`createdAt`. GS-5 adds one item type, `formulation`,
with a role. Do not add `concept`.

**Temporal polarity (KEEP — not a column).** Prospective inputs are written
*before* or *toward* a period (plan text, events, planned actions, live
`scheduled*`, `estimatedDuration` as belief about the future). Retrospective
inputs are written *as* or *after* the period (painted `TimeEntry`, `timeLogs`,
`actualDuration` when observed, day-summary prose, Done sets). Bridge surfaces
confirm or compare (confirm-planned, **est.** settle, Plan vs Reality, Plan and
lived) — not a third polarity. This is **not** a fifth order of abstraction, not
`captureOrigin`, and not Source/Belief trust. Do not add a `polarity` field.
Catalog, glossary, and builder laws:
[`TEMPORAL_POLARITY.md`](TEMPORAL_POLARITY.md). Helpers:
[`lib/temporal-polarity.ts`](../lib/temporal-polarity.ts).

Primary sources read: `lib/types.ts`, `lib/data/schemas.ts`, `lib/task-store.ts`
(`migrate`, `DATE_KEYS`), `lib/migrations.ts`, `lib/item-utils.ts`, `lib/links.ts`,
plus grep of field usages across `components/**` and `lib/**`.

Legend for the **class** column:
- **canonical** — the intended long-term field.
- **legacy** — kept for back-compat / superseded but still read or written.
- **derived** — computed from other fields or set as a side effect (not user-authored).
- **placeholder** — declared in types for a roadmap feature, not yet read/written anywhere.

"Persisted?" = survives a `brain2-task-storage` round-trip (everything on `Task`
persists via Zustand `persist`; the column flags Date handling / defaulting
nuances). "Zod?" = explicitly listed in a schema in `lib/data/schemas.ts`
(note: `taskSchema` is `.passthrough()`, so unlisted fields still pass through
unvalidated).

---

## Base `Item` interface (`lib/types.ts`)

Every domain entity is an `Item` (spec §5). **Ontology:** Item is the only
noun. **Runtime:** the persisted document is still typed as `Task`; prefer
`ItemRecord` (`export type ItemRecord = Task`) on new signatures. `Task` remains
exported. Persist key `brain2-task-storage` (persist **v18**; historical alias
`cogs-task-storage`) and JSON array `tasks` are the runtime record. Catalog:
[`lib/README.md`](../lib/README.md). Built-in subtypes (e.g. Task-the-kind) extend `Item`. The
base fields are optional during the v1→v2 migration; the store migration
(`migrateTasksToItems`, version 7) backfills `title`/`tags`/`links` and does
not invent `type`. Persist v12 fills a missing `type` only.

| field | type | class | persisted? | Zod? | notes |
|---|---|---|---|---|---|
| `id` | `string` | canonical | yes | yes (`taskSchema`) | Primary key. An `id` → `_id` note in `lib/data/mongo/collections.ts` is speculation, not the storage plan. |
| `type` | `ItemType` | canonical | yes | yes (optional) | Discriminator. Persist **v12** fills a **missing** type only: Next Actions membership or inbox lifecycle → `"task"`, else `"item"`. Explicit `"operation"` / `"note"` / catalog / already-written `"task"` are never overwritten. **New list items** use `"item"`. Next Actions / To-Do create `"task"`. |
| `title` | `string?` | canonical | yes | yes (optional) | **The field of record for "what is this called."** `Task.description` is a pure mirror (persist v18). Read through `itemTitle()` / `itemTitleOrUntitled()` (`lib/item-utils.ts`) rather than either field — before that seam existed, call sites disagreed about which one wins (`item-merge` / `calibration` / `ingest/apply-tracking` preferred `description`; `search` / `affirmations` / `implied-actions` / `NeedsAttention` preferred `title`). |
| `createdAt` | `Date` | canonical | yes (Date-revived) | yes | In `DATE_KEYS`; rehydrated to `Date`. **When the record was added, set once.** An inbox idea (revisit or Monkey brain — Quick Add, bulk add, `qa:` / `inbox:` / `idea:` / message ingest) stamps this at arrival: Telegram `message.date` when the capture carries a send time, otherwise the click. Clarify, file, a later edit, and Transfer to log do not move it forward (`keptCreatedAt` in `updateTask`). A missing or invalid clock is not filled in with the clarify time. Merge keeps the earliest instant. Bulk edit copies that instant onto the rewritten line (same order as the selection). An item that never entered the inbox is stamped when it was actually created, and a later edit does not move that forward either. Due dates, `scheduledTime` chips (`15:00`), and durations (`60m`) are different fields. How it arrived is `captureOrigin`, not this clock. |
| `tags` | `string[]?` | canonical | yes | yes (optional) | Free-form strings, normalized via `normalizeTag` (`lib/links.ts`). Backfilled to `[]`. **Not** `TrackTag` ids. Habit Done-count (`taggedTaskTag`) matches these names; minute Auto-fill does not read this field. A Tracking catalog rename can rewrite a string that used the old normalized name (`lib/catalog-tag.ts`). `removeTag` → `scrubDeletedCatalogTag` leaves this list alone. |
| `links` | `ItemLink[]?` | canonical | yes | yes (optional) | Typed relations; see `ItemLink` table. Backfilled to `[]`. |
| `attributes` | `Record<string, AttributeValue>?` | canonical | yes | yes (optional) | Flexible schema-driven values keyed by `AttributeDefinition.id`. Instagram rows use `ig-username`, `ig-follower-count`, `ig-follows-me-back` (Follows me back), and `ig-i-follow-back` (I follow them back). A missing boolean means that side of the download was never loaded. Follower count stays absent until a number is present. |

---

## `Task` (fields added on top of `Item`) (`lib/types.ts`)

`Task` is two things at once: (1) the **v1 persisted document** of an Item
record (`ItemRecord` is the alias — same type), and (2) the **built-in kind**
(`type: "task"`, Next Actions membership, `isTaskItem()`). Do not flatten
task-kind fields onto `Item`; they stay type capabilities. `Task` redeclares
`id`, `createdAt`, and `attributes` (identical to `Item`); those are omitted
below. Everything on `Task` persists to `brain2-task-storage`.

### Intentional distinctions — **KEEP (do NOT treat as cleanup candidates)**

These look like duplicates but are deliberate per the project owner (see the
header comment in `lib/types.ts` and `docs/SPEC_MAPPING.md` §5). Flagged here so a
future cleanup does not collapse them.

| field | type | class | notes |
|---|---|---|---|
| `entropy` | `number?` (0–1) | canonical — **keep** | Display-only uncertainty/messiness signal. **NOT** a duplicate of `cognitiveLoad`. |
| `cognitiveLoad` | `number?` (1–3) | canonical — **keep** | Feeds the priority formula (`lib/priority.ts`). Distinct purpose from `entropy`. |
| `stage` | `"inbox" \| "clarified" \| "scheduled" \| "completed" \| "list"` | canonical — **keep** | Built-in **task lifecycle bucket** (single value). Intentionally NOT a generalized `status`. Was named `category`; renamed so it cannot be mistaken for list membership. |
| `lists` | `string[]` | canonical — **keep** | **List membership** — which lists the task belongs to; drives attribute inheritance + scheduling. Different axis from `stage`. Was named `categories`. |

> **These two are settled, not pending.** The old `category` / `categories`
> collision was a naming problem, not a modelling one — two real axes wearing
> near-identical names. Renaming them to `stage` / `lists` (and `TaskCategory` /
> `CategoryFolder` to `List` / `Folder`) resolved it. Nothing further is owed
> here, and `archive/ARCHITECTURE_MODULARITY.md` step 1 is scoped to `title` /
> `description` alone.

### Core / lifecycle

| field | type | class | persisted? | Zod? | notes |
|---|---|---|---|---|---|
| `description` | `string` | canonical (**pure title mirror**) | yes | yes | The v1 name for the task's text. `title` is the field of record; persisted vaults and backups still carry `description`, so it is not removable yet. **Do not read it directly** — every display read goes through `itemTitle()` / `itemTitleOrUntitled()` in `lib/item-utils.ts`, and `lib/item-title-reads.test.ts` fails the build on a new one. Name *editors* (ItemDetail, the spreadsheet name column, the itinerary place row) read and write title/description in lockstep; `syncTitleFromDescription` keeps them identical on write. Persist **v18** moved parked Apple Note prose into `body` and set `description := title`. Detailed prose that is not the name is `taskDescription` or `body`. |
| `completed` | `boolean` | canonical | yes | yes | Completion gate; triggers points award in `updateTask`. Invariant: `status === "done"` ⇔ `completed === true`. |
| `status` | `CompletionStatus?` (`active` / `partial` / `deferred` / `cancelled` / `missed` / `done`) | canonical | yes | yes | Feature 9 richer completion. `"missed"` is too late — leaves To Do / Next Actions like done, files on Missed Opportunities instead of Completed. Helpers: `lib/completion-status.ts`. Persist **v13** drops leftover lifecycle words (`inbox` / `clarified` / `scheduled` / `list`) that used to live on this field, and rewrites the word `completed` to `"done"`. `stage` stays the lifecycle bucket. |
| `missedAt` | `Date?` | canonical | yes (Date-revived) | yes | Stamped when `status` becomes `"missed"`; cleared on reopen. |
| `missReason` | `StoredBlockedReason?` | canonical | yes | no (passthrough) | Why a missed opportunity was not done. Optional preset token, or `{ reason, note }`. Written by `markMissedOpportunity` only when the prompt returns one. Cleared when the task leaves missed. Not `Task.why`. |
| `loggedAction` | `boolean?` | canonical | yes | no | Implied-action Done log (`type: "action"`); included in Done-today even when not a Task. |
| `icon` | `string?` | canonical | yes | no (passthrough) | Orb path or data URL for Lists "File Manager". Desktop icon x/y are not Task fields — they live in `lists-ui-store` `iconPositions`. |
| `notes` | `string?` | canonical | yes | no | Free text; indexed by `lib/search.ts`. |
| `taskDescription` | `string?` | canonical | yes | no | "Detailed description" distinct from `description`; edited in ItemDetail, read by search/LinkPicker. Naming is confusing but in active use. |
| `captureOrigin` | `{ kind, detail? }` | canonical | yes | no (passthrough) | How this record was captured. Set once at that door. Clarify, file, a later edit, bulk edit, and Transfer to log do not replace it (`keptCaptureOrigin` in `updateTask`). Absent on older rows — the walk sheet then says nothing, rather than guessing. Not `createdAt`. Kinds that exist: `telegram` (BIM; detail is `@name` or `chat id`, `message id`, and the raw line when Telegram sent them), `quick-add` (the Quick Add line, including Bulk inside that dialog), `bulk-add` (the Bulk Add dialog line), `notes` (Mac From Notes; detail is the note title and folder), `iphone-notes` (Phone Notes), `reminder` (a due reminder copied into Inbox; the walk sheet says Scheduled). A note parked before this field still shows From notes or Phone Notes from `attributes.source` plus folder/account. A reminder copy from before this field still shows Scheduled from its `notes` line. Helpers: `lib/capture-origin.ts`. |

> **Resolved (Wave 10 / persist v18).** `lib/search.ts` indexes `body`.
> `noteToParkedItem` writes the note's full text to `body` and keeps
> `description` as a title mirror. Persist v18 migrates older parked notes
> (and any drifted ordinary pair) the same way — prose preserved into `body`,
> never deleted. `itemBody()` is the one-release read shim when `body` is still
> empty and `description` differs from `title`. `syncTitleFromDescription()`
> now keeps the two name fields identical on every write.

### Priority / effort inputs

| field | type | class | persisted? | Zod? | notes |
|---|---|---|---|---|---|
| `urgency` | `number?` (1–5) | canonical | yes | yes | Priority numerator. |
| `importance` | `number?` (1–5) | canonical | yes | yes | Priority numerator. |
| `estimatedDuration` | `number?` (min) | canonical | yes | yes | **Prospective** length belief. The minutes typed on this task, not the sum of its parts. Priority denominator; PERT coexists. |
| `estimateLog` | `{ at: string; minutes: number }[]?` | canonical | yes | yes | Every value `estimatedDuration` has had, oldest first. `updateTask` appends a row when the minutes change (`noteTaskEstimate`). The same minutes again add no row. Step edits stay on the step. |
| `actualDuration` | `number?` (min) | derived | yes | yes | **Retrospective** when observed/confirmed. Set on completion / from `timeLogs` (`actual-day-view.tsx`). Feeds calibration + beat-the-clock. `taskSchema` lists it. |
| `timeRough` | `boolean?` | canonical | yes | no | Person marked the completion's duration, start, or finish as a rough estimate. Distinct from autogenerated `estimates`. |
| `rewardValue` | `number?` | canonical | yes | yes | Older item-value fallback. Item detail's Reward Value does not write this. Default 50 in v2 migration. |
| `pointsOverride` | `number?` | canonical | yes | yes | Points on done. Set, it wins over the list rule. Empty clears it so the rule returns. Item detail's Reward Value and the task card's On done dial both write this. Each-step points stay `stepPoints`. |
| `context` | `string?` (e.g. `@work`) | canonical | yes | no | GTD context. Active (inbox defaults, sidebar, search). NOT yet merged into `tags` (spec §5 future). |

### Scheduling

| field | type | class | persisted? | Zod? | notes |
|---|---|---|---|---|---|
| `scheduledDate` | `Date?` | canonical | yes (Date-revived) | yes | **Prospective** day assignment. In `DATE_KEYS`. Finest granularity. |
| `scheduledTime` | `string?` (`"14:30"`) | canonical | yes (string) | yes | Deliberately excluded from `DATE_KEYS` so it stays a string. |
| `reminder` | `{ repeat: "once" \| "daily" \| "weekdays" \| "weekly" \| "monthly" \| "yearly" \| "new-moon" \| "full-moon"; deliveredKey?; dismissedKey?; telegramNote?; textMe?; persistent? }?` | canonical | yes | no (passthrough) | Timed reminder on the built-in Reminders list (`lib/reminders.ts`). The fire instant is this row's `scheduledDate` (local day) plus `scheduledTime`. `weekdays` skips Sat/Sun. `monthly` / `yearly` keep the calendar day (clamped at month end). `new-moon` / `full-moon` advance to the next 18:00 local on that phase's local calendar day (`lib/lunar.ts`, Meeus). Seeded rows are **new moon tonight** and **full moon tonight**: the header bell nags from local midnight of that day; Inbox and Telegram wait for 18:00. `deliveredKey` is the local occurrence already sent (`YYYY-MM-DDTHH:mm`). `dismissedKey` is the occurrence dismissed from the header bell; a recurring reminder only hides that one. `telegramNote` is why that send's text was skipped or failed; absent when the text went out. `textMe` and `persistent` omit to yes, so a reminder saved before the switches still texts and still sits in the bell until the person turns one off. This is not `repeatSettings`. |
| `scheduledWeek` | `string?` (`"YYYY-..._..."`) | canonical | yes (string) | yes | Coarse schedule level. |
| `scheduledMonth` | `string?` (`"YYYY-MM"`) | canonical | yes (string) | yes | Coarse schedule level. |
| `scheduledYear` | `string?` (`"YYYY"`) | canonical | yes (string) | yes | Coarse schedule level. |
| `autoPush` | `boolean?` | canonical | yes | yes | Item detail **Auto-push**. Only `true` pushes an unfinished day/week/month onto the next one when the period ends and records the ended period as Undone. Omitted and `false` roll up to the coarser To Do list instead. Not the Scheduler (`scheduleable`). |
| `deadline` | `Date?` | canonical | yes (Date-revived) | yes | In `DATE_KEYS`. |
| `schedulePlacements` | `{ period, value, resolved?, missReason? }[]?` | canonical | yes | yes (array rides on passthrough) | Every period the task was on and did not finish. `missReason` is an optional `StoredBlockedReason` on a placement Push left behind. Dismiss and Unschedule do not write it. Auto-push and roll-up do not ask. Periods are independent (Monday and Tuesday can both be Undone). A past Scheduler cell shows unfinished work still sitting on that past period. A task already placed on a current or future day, week, or month stays in the record and stays off that default queue. A past card can show it again with **Show moved forward**. Push, Dismiss, or Unschedule on a week settles a coarser open placement inside that card too. `resolved: "pushed"` (an explicit push or auto-push), `resolved: "clarified"` (Dismiss or Unschedule on a past card), and `resolved: "missed"` (Missed on a past card; the task status stays unchanged) drop that period from the Scheduler queue and leave it on the Undone list. `resolved: "discarded"` (To Do Discard) drops it from the Undone list too and does not delete the row. Mark done on a past card stamps `completedDate` inside that period, which is what takes the row off Undone. Roll-up and Assimilate leave `resolved` unset. Roll-up does not increment push counters; a push and auto-push do. Persist v16 appends an unresolved placement for a live assignment whose period has ended and does not clear the schedule fields. `priorityDateOf` (`lib/scheduling.ts`) is the earlier of the live scheduled day and the earliest non-discarded start, and To Do overdue counts measure from it (or an earlier deadline). |
| `scheduleable` | `boolean?` | canonical | yes | no | **Send to Scheduler.** Per-item override; resolved by `isTaskScheduleable`. `true` forces the item into the Scheduler; `false` hides it; omitted inherits from lists. Dates, a deadline, a trip itinerary, and auto-push do not set this. The item-type capability of the same name is scheduling fields, not this switch. |
| `dependencies` | `string[]?` (task ids) | canonical | yes | yes | Critical-path / Gantt / project network. |
| `schedulingConstraints` | object | canonical | yes (`mustBeDoneAfter/Before` Date-revived) | no | Nested constraints; only the two `mustBeDone*` keys are in `DATE_KEYS`. §7.6 auto-scheduling deferred but fields retained. |

### To-Do push / visibility (derived counters)

| field | type | class | persisted? | Zod? | notes |
|---|---|---|---|---|---|
| `daysPushed` | `number?` | derived | yes | no | Incremented by a day push (`pushTaskOnePeriod`, Undone Push, Auto-push). Roll-up does not. |
| `weeksPushed` | `number?` | derived | yes | no | Incremented by a week push. Roll-up does not. |
| `monthsPushed` | `number?` | derived | yes | no | Incremented by a month push; verified by review-carryover integration test. Roll-up does not. |
| `hiddenFromTodo` | `boolean?` | canonical | yes | no | Hide from To-Do without completing. |
| `todoMarks` | `{ period, periodKey, required?, prioritized? }[]?` | canonical | yes | yes | Extra commitment on a task already assigned to a To Do period. `required` moves it to the Required list. `prioritized` stays on Assigned and is tagged. Period key matches the To Do / ritual key. Both flags off drops the mark. |

### Partial completion / time logging

| field | type | class | persisted? | Zod? | notes |
|---|---|---|---|---|---|
| `allowPartialCompletion` | `boolean?` | canonical | yes | no | Set in many creators (default `false`); read/edited in ItemDetail. Defaulted in v2 migration. |
| `minimumChunkSize` | `number?` (min) | canonical | yes | no | Min minutes for partial completion; read/edited in ItemDetail. |
| `completedChunks` | `{ date: Date; duration: number; notes? }[]?` | canonical | yes (chunk `date` Date-revived) | no | **Retrospective** chunks. Used by `plan-vs-reality.ts`, `calibration.ts`. `date` joined `DATE_KEYS` in persist v11; `timeLogs[].date` stays a string because it carries no time component. |
| `timeLogs` | `TimeLogEntry[]?` | canonical | yes (`date` is a `YYYY-MM-DD` string) | no | **Retrospective** day-log actual time (`actual-day-view.tsx`, `agenda-grid.tsx`); feeds plan-vs-reality (task layer). An end-of-session reflection can set `sessionReview` on the log it just wrote. It does not complete the task. |
| `TimeLogEntry.sessionReview` | `{ satisfaction?, energy?, blocker?, handoff? }?` | canonical | yes | no | Written by the reflection after an open work session (Working on now) stops (`lib/session-debrief.ts`). Not the review of a planned work session (To Do → Session), and not the completion reflection. Saving it does not set `completed`. `satisfaction` is 1–5 for that sitting, not the completion review's 1–10. `energy` is `low` / `steady` / `high`. Omitted when the sheet is skipped. The same answers also live in `brain2-session-debrief` (`reviews`); the newest one for that task shows as **Last session** the next time it is on the clock. A handoff note for the next start lives there as `handoffs` (one per task or pen; a newer note replaces the older). No persist bump on the task vault. |
| `TimeLogEntry.pauseSpans` | `WorkPauseSpan[]?` | canonical | yes | no | **Reasons for pausing work session.** One row per Pause on that sitting (`lib/work-pause.ts`): `pausedAt` (ISO), `reason` (what the gap is for), `resumedAt` when work started again, `stoppedAt` when Stop closed a gap that never resumed. The same array sits on the live session (`PenColorSession` / `WorkSession`) and on the painted `TimeEntry`. The log `notes` keep the earlier sitting sentence and add a timeline under it (`Work session {start}–{end}`, `Paused at {time} for {reason}`, `Restarted at {time}`, `Stopped session at {time}`), one event per line, house clock `h:mm a`. Pause time is not worked time. Omitted when the sitting was not paused. No persist bump. |
| `estimates` | `FieldEstimate[]?` | canonical | yes | no | **Bridge / certainty** for autogenerated clocks (`completedDate`, `startedAt`, `actualDuration`). `kind: "tracked"` means read off paint — not the temporal-polarity name. Confirm via `confirmedAt`. See [`TEMPORAL_POLARITY.md`](TEMPORAL_POLARITY.md). |

### Subtasks / decomposition

| field | type | class | persisted? | Zod? | notes |
|---|---|---|---|---|---|
| `subtasks` | `Subtask[]?` | canonical | yes | yes (partial — see drift) | See `Subtask` table. |
| `parentTaskId` | `string?` | canonical | yes | no | Parent link for subtask-as-task; read in ItemDetailPage. |

### Motivation / review text

| field | type | class | persisted? | Zod? | notes |
|---|---|---|---|---|---|
| `why` | `string?` | canonical | yes | no | "Why this needs doing"; edited in ItemDetail, indexed by search. |
| `consequences` | `string?` | canonical | yes | no | "What happens if not done"; edited in ItemDetail. |
| `completedCertainty` | `"exact" \| "estimated" \| "unknown"?` | canonical | yes | no | How firmly `completedDate` is known. Set from the completion reflection's **Done at** (any local day and time). `estimated` also sets `timeRough`. `unknown` keeps the mark-done stamp and does not treat that clock as the real finish. Omitted when the person has not marked the finish. |
| `completionReview` | `TaskCompletionReview?` | canonical | yes (`completedAt` Date-revived) | no | Post-mortem; written by the completion reflection and `completion-service.ts`, read by Analytics/calibration. The reviver matches key names at any depth, so the nested `completedAt` was always a `Date`. `completedCertainty` on the review mirrors the task, including `unknown`. |

### Recurrence

| field | type | class | persisted? | Zod? | notes |
|---|---|---|---|---|---|
| `isRepeated` | `boolean?` | canonical | yes | no | Recurrence toggle. |
| `repeatSettings` | object | canonical | yes | no | count/frequency recurrence config. |

### PERT / Gantt / Brain2 additions

| field | type | class | persisted? | Zod? | notes |
|---|---|---|---|---|---|
| `pertEstimate` | `{ optimistic; likely; pessimistic }?` | canonical | yes | no | Used by `critical-path.ts`, `project-network.ts`. Coexists with `estimatedDuration` by design. |
| `isSummary` | `boolean?` | **placeholder** | yes | no | Gantt rollup task. **No reads/writes found** outside `lib/types.ts`. Cleanup candidate. |
| `parallelGroup` | `string?` | **placeholder** | yes | no | Concurrency grouping. **No reads/writes found.** Cleanup candidate. |
| `riskFlag` | `boolean?` | **placeholder** | yes | no | "Tricky step" flag. **No reads/writes found.** Cleanup candidate. |
| `definitionOfDone` | `string?` | **placeholder** | yes | no | Perfectionism guardrail. **No reads/writes found**. Cleanup candidate. |

### People I Know

| field | type | class | persisted? | Zod? | notes |
|---|---|---|---|---|---|
| `personProfile` | `PersonProfile?` (`lib/person-profile.ts`) | canonical | yes | no (passthrough) | Biography on a person: full name, nicknames, optional relation (free text; empty stays absent), date met and whether that day is estimated, Instagram handle, address text plus precision (mailing, neighborhood, state, or country), dated notes, interactions (a row may be marked saw), gift notes (`giftIdeas`), and Close (`close`, only `true` is stored). Birthday and standing notes stay on `attributes` (`birthday`, `notes`). How long known, time since last seen, and days until the next birthday are derived when the person is open. Relation, Close, and the rest of this object live on the task because a catalog Person type already saved keeps the attributes it was seeded with. Close creates the Gift ideas list (`lib/gift-ideas.ts`). Turning Close off does not delete that list and does not clear `giftIdeas`. |
| `personPipelines` | `PersonPipeline[]?` | canonical | yes | no (passthrough) | Visible joins from this person. `company-pen` is the association: Company time is every Company block painted with that pen, even without a per-block row. `company-timeblock` is still read so an older row is not erased; it does not decide which blocks count. A later kind keeps `id` and `kind`. Attach a person on the pen. A block shows the people on its pen. See `lib/people-i-know.ts`. |

---

## `ItemLink` (`lib/types.ts`) — typed relations

The **graph** is Items as nodes and `ItemLink` as edges, stored on `Item.links`
and catalogued in `lib/links.ts` (`RELATIONS`, inverses, `recordLinks`).
Backlinks are derived (`getBacklinks`). Prefer `taskRepository.addLink` /
`lib/links.ts` helpers over hand-rolled `links: [...]`.

**Not the same graph:** `Task.dependencies: string[]` and `parentTaskId` are
task-kind schedule edges (Gantt / critical-path / ItemDetail parent). Slice 1
does not merge them into `Item.links`. A later slice may project `dependencies`
as `blocks` / `blocked-by` without deleting the arrays until every reader
moves.

| field | type | class | persisted? | Zod? | notes |
|---|---|---|---|---|---|
| `id` | `string` | canonical | yes | yes (`itemLinkSchema`) | |
| `relation` | `string` | canonical | yes | yes | From `RELATIONS` catalog (`lib/links.ts`), but free-form allowed. |
| `targetId` | `string` | canonical | yes | yes | |
| `stance` | `LinkStance?` | canonical | yes | **no** | Five-level support↔refute; powers belief graph (`belief-strength.ts`). **Missing from `itemLinkSchema`** — drift. |
| `weight` | `number?` (0–1) | canonical | yes | **no** | Relation certainty. **Missing from `itemLinkSchema`** — drift. |

## `Subtask` (`lib/types.ts`)

| field | type | class | persisted? | Zod? | notes |
|---|---|---|---|---|---|
| `id` | `string` | canonical | yes | yes (`subtaskSchema`) | |
| `description` | `string` | canonical | yes | yes | |
| `completed` | `boolean` | canonical | yes | yes | |
| `isMolecular` | `boolean?` | canonical | yes | yes | Atomic-step flag (`molecular.ts`, JustStartMode). |
| `context` | `string?` | canonical | yes | yes | Self-contained background. |
| `estimatedDuration` | `number?` (min) | canonical | yes | yes | Minutes typed on this step. The time that counts is the greater of this and the sum of `subtasks`. |
| `estimateLog` | `{ at: string; minutes: number }[]?` | canonical | yes | yes | Every value this step's own estimate has had, oldest first. `setEstimate` appends a row. The same minutes again add no row. |
| `subtasks` | `Subtask[]?` | canonical | yes | yes | Steps inside this step. Independent; no required order. |

## `AttributeValue` / `AttributeDefinition` (`lib/types.ts`)

`AttributeValue` (`string | number | boolean | string[] | GoalValue | FileValue |
FileValue[] | null | undefined`) is mirrored by `attributeValueSchema` (which now
includes `fileValueSchema` and `fileValueSchema[]`). `AttributeType` adds
`"file"` and `"multifile"` alongside the existing members. `AttributeDefinition`
(the schema editor's shape — `id`, `name`, `type`, `options`, `unit`, `labels`,
`refListId`, `booleanDisplay`, `allowFloat`, `allowMultiple`, `optionSource`,
`optionListId`, `datetimeMode`) has **no Zod schema**; it round-trips inside
`TaskCategory.itemAttributes` via `.passthrough()`.

**Design only, not shipped:** a list attribute type whose values are `TrackTag`
ids (the same catalog as Tracking pens, habit Tags / Auto-fill, and tag
settings). Closest today is `multistring` (free strings) or the built-in
`Item.tags` column — neither stores catalog ids, so renaming or deleting a
`TrackTag` does not move those cells the way minute links do.

### `FileValue` (`lib/types.ts`) — attached-file attribute value

| field | type | class | persisted? | Zod? | notes |
|---|---|---|---|---|---|
| `id` | `string` | canonical | yes | yes (`fileValueSchema`) | |
| `name` | `string` | canonical | yes | yes | Display file name. |
| `mime` | `string` | canonical | yes | yes | MIME type. |
| `uri` | `string` | canonical | yes | yes | **`idb:<id>` blob ref** (IndexedDB) or a legacy data URL. Same field reused for a future Electron file-store path. |
| `size` | `number?` | canonical | yes | yes | Bytes (optional). |
| `extractedText` | `string?` | canonical | yes | yes | Optional searchable/indexed text. |

## `List` (formerly `TaskCategory`) (`lib/types.ts`)

| field | type | class | persisted? | Zod? | notes |
|---|---|---|---|---|---|
| `id`, `name`, `color` | string | canonical | yes | yes (`taskCategorySchema`) | |
| `createdAt` | `Date` | canonical | yes (Date-revived) | yes | In `DATE_KEYS`. |
| `description` | `string?` | canonical | yes | yes | |
| `order` | `number?` | canonical | yes | yes | Custom ordering; backfilled in v2 migration. |
| `scheduleable` | `boolean?` | canonical | yes | yes | **Send to Scheduler.** Only `true` sends the list's items to the Scheduler. New lists omit or set `false`. A list created by `list: item` (Quick Add, Bulk Add, Telegram) is `false` even inside a folder that is sent. A dated list (a trip itinerary) is scheduled on its own and is not sent unless this is on. v4 stamped `true` on lists that had no flag so existing membership stayed; v14 does not clear those; v15 turns it off when `createdByModuleId` is set. |
| `icon` | `string?` | canonical | yes | yes | |
| `itemAttributes` | `AttributeDefinition[]?` | canonical | yes | no (passthrough) | Per-list attribute schema. |
| `defaultAttributeValues` | `Record<string, AttributeValue>?` | canonical | yes | no | Seeded onto new items (`withCategoryDefaults`). |
| `displayedAttributes` | `string[]?` | canonical | yes | no | Shown-attributes default; Details uses this only when `detailsColumns` is unset. |
| `detailsColumns` | `string[]?` | canonical | yes | no | Ordered Details-table column ids. Independent of `sheetConfig.columnIds`. `[]` = Name only. |
| `sheetConfig` | `SheetViewConfig?` | canonical | yes | no | Spreadsheet layout including `columnIds`. Independent of Details. |
| `itemLabel` | `string?` | canonical | yes | no | Singular item label. |
| `reminderList` | `boolean?` | canonical | yes | no | Built-in Reminders list. Set when that list is created or adopted by name. Rename keeps the flag. `deleteList` refuses it. |
| `peopleList` | `boolean?` | canonical | yes | no (passthrough) | Built-in People I Know list. Set when that list is created or adopted by name. Rename keeps the flag. `deleteList` refuses it. A duplicate does not copy the flag. |
| `instagramFollowingList` | `boolean?` | canonical | yes | no (passthrough) | Built-in People I follow on Instagram. Set when that list is created or adopted by name. Rename keeps the flag. `deleteList` refuses it. A duplicate does not copy the flag. |
| `instagramFollowersList` | `boolean?` | canonical | yes | no (passthrough) | Built-in People who follow me on Instagram. Same protection. One username is one item and may sit on both Instagram lists. |
| `giftIdeasPersonId` | `string?` | canonical | yes | no (passthrough) | Gift ideas list for one person. Set when Close creates the list (`lib/gift-ideas.ts`). Identity is this id, not the title, so a rename updates `name` and two people with the same title stay two lists. A duplicate does not copy it. Delete is allowed. Turning Close off does not delete the list. |
| `itemTypeId` | `string?` | canonical | yes | no | Default type for new rows (`withListMembership`). Kept on the allowlist by List Settings (`lib/list-item-types.ts`). |
| `itemTypeIds` | `string[]?` | canonical | yes | no | Allowlist of item types assigned to the list. Schema unions those types’ attributes. Undefined with a lone `itemTypeId` means just that type. |
| `detailPanels` | `ItemDetailPanel[]?` | canonical | yes | no | Extra tabs unioned onto the type's panels. |
| `hiddenDetailPanels` | `ItemDetailPanel[]?` | canonical | yes | no | Hide tabs even if the type would show them. |
| `rules` | `ItemTypeRule[]?` | canonical | yes | no | List-scoped rules including implied actions. |

## `Folder` (formerly `CategoryFolder`) (`lib/types.ts`)

Fully covered by `categoryFolderSchema` for the strict fields (`id`, `name`,
`createdAt`, `categoryIds`, `parentFolderId`, `color`, `description`,
`scheduleable`, `icon`); `.passthrough()` allows the rest. `scheduleable`
is **Send to Scheduler** for lists created in the folder: v4 turned it on, v14 turns
folder defaults off so new lists are not sent. Dates on a list do not turn it on.
`categoryIds` deduped in v6. `giftIdeasFolder` marks the one Gift ideas folder
(created or adopted by the name Gift ideas). Rename keeps the flag. Delete is
allowed: it is an ordinary folder, not a protected singleton, so a folder the
person already named Gift ideas can still be removed. A person who is still
Close gets a missing list back the next time the vault hydrates.

## `PeriodReview` (`lib/types.ts`) — persisted by `reviews-store` (separate store)

| field | type | class | persisted? | Zod? | notes |
|---|---|---|---|---|---|
| `id` | `string` (`${period}:${periodKey}`) | canonical | yes (reviews-store) | **no schema** | Not in `lib/data/schemas.ts`. |
| `period` | `ReviewPeriod` | canonical | yes | no | day/week/month/quarter/year. |
| `periodKey` | `string` | canonical | yes | no | |
| `completedAt` | `Date` | canonical | yes | no | |
| `summary` | `string` | canonical | yes | no | |
| `gratitude` | `string[]` | canonical | yes | no | |
| `nextPlans` | `string` | canonical | yes | no | |
| `planReflection` | `string?` | canonical | yes | no | Shown alongside plan text in Rituals end dialog. |
| `wakeReminder` | `string?` | canonical | yes | no | Night → next morning. Empty shows nothing. |
| `tomorrowMatters` | `string?` | canonical | yes | no | "What matters most tomorrow?" Shown on the next morning after the reminder. |
| `timeReflection` | `string?` | canonical | yes | no | Night note on how the day's time went. |
| `tomorrowFocusGoalIds` | `string[]?` | canonical | yes | no | Goals to focus the day after this night. |
| `arc` | `PeriodArcReflection?` | canonical | yes | no | Week / month / season / year reflection. Text fields plus `inspiredPhotos` (`FileValue[]`, attachment `idb:` uris). Night does not ask these. Empty is omitted. |
| `blockedReasons` | `Record<string, StoredBlockedReason>?` | canonical | yes | no | Task id → preset token, or `{ reason, note }` when the person wrote words. Blank Other is the token `"other"`. Ritual carry-over only. Push, missed tasks, and habit cells store their own fields. |
| `reflections` | `Record<string, string>` | canonical | yes | no | question id → answer (went well / improve / learned). Separate from `arc`. |
| `resolvedTaskIds` | `string[]` | derived | yes | no | Snapshot of carry-over resolution. |
| `pushedTaskIds` | `string[]` | derived | yes | no | Snapshot of carry-over resolution. |
| `endCompleted` | `boolean?` | canonical | yes | no | End/night/review ritual done. |
| `morning` | object? | canonical | yes | no | Day start (sun) ritual slice. |
| `start` | `PeriodStartRitual?` | canonical | yes | no | Week–year start/planning slice. |

## `OperationReview` (`lib/reviews-store.ts`) — same store as period rituals

One row per operation (`id` defaults to `operation:${operationId}`). The after-action report writes `summary`, `whatWorked`, `whatFailed`, `lessons`, `ratings` (`execution` / `planning` / `morale`, integers 1–10), and `hoursLogged` (that operation’s total hours when the report was filed). Data → Operations reads those for the shared window.

| field | type | class | persisted? | notes |
|---|---|---|---|---|
| `blockedReasons` | `Record<string, StoredBlockedReason>?` | canonical | yes | Why the operation was missed or abandoned, keyed by operation id. Written by `OperationMissReasonDialog` when the stage becomes abandoned (no menubar button). The after-action report does not write it. A later after-action save merges so a miss note stays. _Last mapped: 2026-10-27_ |

## `ItemTypeDefinition` (`lib/types.ts`) — the type-extensibility seam

Declared in full (`id`, `name`, `pluralName`, `itemLabel`, `description`, `icon`,
`color`, `builtin`, `kind` (`system` \| `catalog`), `attributes`,
`defaultAttributeValues`, `displayedAttributes`, `detailPanels`, `detailLayout`
(hero image + featured attributes), `capabilities`, `rules`) with companion types
`ItemTypeCapabilities`, `ItemTypeRule`, `ItemRuleCondition`, `ItemRuleAction`
(including `logAction` / `incrementHabit`). Operators include `increased` /
`decreased` / `changed` (compare previous snapshot on update). **No Zod schema.**
The type-creation UI lives in `components/ItemTypes/`. Catalog types persist user
edits; system types are re-seeded from code.

## Module platform contract (`lib/types.ts`) — Phase 0 seam (additive, forward-looking)

The shared, serializable type contract for the flexible **Module platform**. All
additive; no persisted shape changed. The workflow engine, builder UI, and
example modules are later workstreams. Downstream agents should build on these
exact names:

- `FileValue` — attached-file value (see table above); backs `"file"` /
  `"multifile"` attribute types.
- `ModuleListBinding` — `{ role; categoryId; itemTypeId?; attributeExtensions? }`;
  binds a list (category) into a module under a named role, optionally extending
  its attribute schema.
- `ModuleDefinition` — `{ id; name; description?; icon?; lists; views;
  workflows; planSync?; enablePrint? }`. `views` reuses `ModuleView` and
  `planSync` reuses `ModulePlanSync` (= `NonNullable<ModuleInstance["planSync"]>`),
  both imported **type-only** from `lib/modules-store.ts` (no import cycle).
- `WorkflowTrigger` — union over `{ kind: "item"; event: ItemRuleTrigger }`,
  `{ kind: "attribute"; attrId; event: "change" }`, `{ kind: "manual"; buttonLabel? }`,
  `{ kind: "schedule"; intervalMinutes? }`.
- `WorkflowAction` — `ItemRuleAction` (existing variants stay usable) unioned with
  `createItem` / `link` / `setSchedule` / `syncPlan` / `runWorkflow` / `throw` /
  `pickRandom` variants.
- `WorkflowDefinition` — `{ id; name; moduleId?; scope?; trigger; conditions?
  (ItemRuleCondition[]); actions; enabled? }`.

**Mutation seam:** `lib/workflow-hooks.ts` exports `ItemMutationEvent`,
`registerItemMutationDispatcher`, `addItemMutationListener`, and
`dispatchItemMutation`. `lib/task-store.ts` fires `create` / `update` /
`complete` events (best-effort `changedAttrs` on update) from `addTask` /
`updateTask`. `initWorkflowEngine` (`lib/services/item-mutation-service.ts`) on
client mount wires module workflows **and** implied-action effects
(`logAction` / `incrementHabit`). A throwing dispatcher never breaks the
originating mutation. No Zod schema for the module/workflow types yet.

---

## Habits store (`WeeklyTask` / `TaskCompletion`) (`lib/types.ts` ~L546–620)

Persisted in `brain2-habits-store` (catalog and persist version in [`lib/README.md`](../lib/README.md)), not `brain2-task-storage`. Completions are keyed by local `YYYY-MM-DD` on `WeeklyData`.

| field | type | class | notes |
|---|---|---|---|
| `WeeklyTask.type` | `TaskType` | canonical | BOOLEAN, GOAL, TEXT, INCREMENTAL (climb). TIME/COUNT normalize to GOAL. |
| `WeeklyTask.frequency` | `"daily" \| "weekly" \| "monthly"` | canonical | Which Habits tab the habit appears on. Independent of climb cadence. |
| `WeeklyTask.trackingLink` | `HabitTrackingLink` | canonical | Auto-fill from Tracking tags for Goal / Yes-No habits (daily, weekly, or monthly). Weekly/monthly sum tagged minutes across the period. Ids into the one `TrackTag` catalog (shared chips with the habit **Tags** row; scoring stays split — minutes vs Done count). A rename keeps these ids. Folding the tag onto a name another tag already has moves the ids onto that tag and keeps its color. `removeTag` drops the id from `tagIds` via `scrubDeletedCatalogTag`. |
| `WeeklyTask.taggedTaskTag` | string? | canonical | One normalized name. Each matching Done task counts as 1. Not the minute link. A typed name that is not in the catalog still counts. A catalog rename follows this name (`lib/catalog-tag.ts`). Delete scrub leaves this name alone so Done-count by name still works. No persist bump. |
| `WeeklyTask.goal` / `unit` | number / string | canonical | Target for GOAL habits. `unit` also used on climb. When a goal is fed by a list (list length or this period’s set), each period shows sends inside that period over the list length (`listPeriodMeasure`). A finished period freezes that length at the size reconstructed from `createdAt` and `sentAt`. An open period follows the live list. Save and the list sync write the open period’s live length here. Grace stays a separate percent. |
| `WeeklyTask.listSentLink` | `{ listId, grace?, enabled?, mode?, measure?, target? } \| null` | canonical | Lists completion source. `listId` is the list. Measure is sent, completed, or added. Target is this period’s set, list length, or 1. Missing or `enabled: false` means off. |
| `WeeklyTask.listLink` | `{ listName, count } \| null` | canonical | Next actions on a named list. `null` is off. `undefined` may still mean a name preset. |
| List habit routes | — | derived | Not a field on `List`. `listHabitRoutes` (`lib/list-habit-routes.ts`) reads the two links above. List settings shows one row per habit (title and role). A Habits stats pipeline does not name a list, so it is not a row. Changing the habit source changes this list. No second copy is stored. |
| `WeeklyTask.incrementalData` | `IncrementalHabitPersisted` | canonical (`IncrementalHabitData`) | `cadence`, `startValue`, `increment`, `unit?`, `startedOn?`. Source of truth after v3. |
| `IncrementalHabitLegacy.currentValues` / `weeklyIncrement` | `Record<string, number>` | legacy | Pre-cadence multi-metric maps. Migrated in persist v3 via `lib/incremental-habits.ts`. |
| `WeeklyTask.timeEstimate` | `HabitTimeEstimate?` | canonical | Minutes per unit or per completion for Done-row duration. |
| `WeeklyTask.priorityPinned` | `boolean?` | canonical | User pin; lasts until removed. Adds +1 effective weight. Persist v7. |
| `WeeklyTask.priorityMuted` | `boolean?` | canonical | Drops missed-period auto-priority. Persist v7. |
| `WeeklyTask.priorityLog` | `string[]?` | canonical | Refresh lines, oldest first. Missing means none. Appended, never dropped. Display only. No persist bump. |
| `WeeklyTask.priorityEvents` | `HabitPriorityEvent[]?` | canonical | Structured presses, oldest first. Missing means none. Append-only. Not parsed from `priorityLog`. `kind` is `set`, `refreshed`, `ritual`, `permanent-on`, or `permanent-off`. `source` is `manual`, `ritual`, or `permanent`. Optional `reasoning` is free text on a manual press; blank is omitted. Ritual and permanent events have no reasoning. Optional snapshots: `weightBefore`, `weightAfter`, `starBefore`. Intention, not shipped: these why lines are meant later as a language corpus for natural-language processing and machine-learning experiments, and for knowledge-graph traversals that join prioritize events to habits and outcomes. No model or graph reading ships with this change. Grades and priority weight do not read the prose. No persist bump. |
| `WeeklyTask.priorityRefreshedOn` | `string?` (`YYYY-MM-DD`) | canonical | Local calendar day of the last star refresh. Missing means never. No persist bump. |
| `WeeklyTask.priorityPermanent` | `boolean?` | canonical | Star and green sheet highlight stay at 100% until turned off. No persist bump. |
| `WeeklyTask.createdAt` | `string?` (ISO) | canonical | Stamped when a habit is added. Sort by date created. Persist v10. |
| `HabitCompletionPipeline.keyword` | `{ use: "received" \| "after" \| "logged", count?, pattern? }` | canonical | BIM Keywords row. The whole message must be the phrase. `received` is done after one exact message in the period. `after` is done after `count` (N). `logged` parses `pattern` (`read {n} pages of {bookname}` or `cleaned for {x} minutes` writes the amount; `{n}`, `{x}`, and `{minutes}` are that number). A minutes or hours pattern also paints the prior tracking span (`lib/habit-logged-span.ts`). No clock is estimated. A trailing clock is the end. Phrases stay on `textTriggers`. A hit with no timestamp is not copied onto every period. No persist bump. |
| `WeeklyTask.keywordReceipts` | `{ text, at }[]?` | canonical | Dated exact messages kept after the ingest log rotates. No `at` means the hit is not stored. No persist bump. |
| `TaskCompletion.keywordUse` / `keywordAfter` / `keywordHitCount` / `keywordSlots` | mixed | canonical | Period reading for a saved keyword mode. `keywordHitCount` is dated hits in that period. `keywordSlots` holds names from a logged phrase (`bookname`). `keywordValue` holds `{n}` / `{x}` / `{minutes}`. Amount slots are not copied into `keywordSlots`. Absent `keywordUse` keeps the older `keywordLogged` reading. No persist bump. |
| `HabitCompletionPipeline.stats` | `{ set, points, comparePrevious?, mustBeHigher? }` | canonical | Habits stats row. `set` is `daily` / `weekly` / `monthly`. Each point is a kind plus an optional day key or habit id. No persist bump. |
| `HabitCompletionPipeline.statBinding` | `{ mode, pipelines, pipelineId? \| expression? }` | canonical | Optional. `mode: "simple"` reads `pipelineId`. `mode: "statement"` reads `expression`. Each pipeline is `id`, `name`, `outputName`, `sourceId`, `periodId`, `outputId`, and for a specific habit `habitId` + `valueId` (`weekPercent`, `completion`, or `loggedAmount`), and for one day `dayKey`. `loggedAmount` is the sum of that habit’s numeric cell logs in the period, read when the binding is evaluated. The Value menu calls it Page total when the unit is pages, Minute total for minutes, and Logged amount when there is no unit. Yes/no and text habits do not offer it. Week grade, month grade, and perfect output may also store `scale`: `"raw"` or `"curved"`. Absent means curved, which is the control panel tube (`grade` after `curveDayPercentage`, not `rawGrade`). The saved pipeline stores that choice, not a frozen number. `evaluateHabitStatBinding` reads it live. Unknown fields on the binding are kept. Absent when the row has no saved binding. `migrateHabitStatsSource` can build a simple binding from `stats` without writing it back. No persist bump. |
| `TaskCompletion.value` | `number?` | canonical | Numeric log for GOAL **and** climb (same cell shape: value vs target). |
| `TaskCompletion.incrementalValues` | `Record<string, number>?` | legacy | Old per-metric logs. Still **read** as fallback; new writes omit it. |
| `TaskCompletion.completed` / `text` / `goal` | mixed | canonical | Boolean / text / snapshot of goal. |
| `TaskCompletion.missedOpportunity` | `boolean?` | canonical | This period was definitely not done. Absence is not marked. Grades, percents, streaks, gems, and points do not read it. |
| `TaskCompletion.missReason` | `string?` | canonical | Optional words when the missed-opportunity wand turns on. The typed note, or the preset label when the note is blank. Grades ignore it. No persist bump. |
| `HabitsState.gradeTolerance` | `number` (1–100) | canonical | Raw day % that counts as 100 on the Week grade curve. Default 100 (no curve). |
| `HabitsState.outputGradeTolerance` | `number` (1–100) | canonical | Raw elapsed row % that counts as 100 on the Perfect output curve. Default 100. Independent of `gradeTolerance`. |
| `HabitsState.accomplishmentThreshold` | `number` (1–100) | canonical | Raw day % that counts as a Good day (“completion to feel accomplished”). Default 80. Independent of grade curves. Persist v6. |
| `HabitsState.accomplishmentBonus` | `number` (≥0) | canonical | Points awarded on a Good day. Default 50. Persist v6. |
| `HabitsState.dayGradeLiftBonus` | `number` (≥0) | canonical | Points paid once for Week grade and once for Perfect output when that grade is higher than yesterday. Default 25. 0 turns it off. Persist v21. |
| `HabitsState.weeklyGradeLiftBonus` | `number` (≥0) | canonical | Points paid once for this week’s weekly-habit grade and once for weekly output when that grade is higher than last week. Default 25. 0 turns it off. Persist v21. |
| `HabitsState.weeklyAverageBeatBonus` | `number` (≥0) | canonical | Points paid once when that day’s raw completion is above the prior 7-day average. Default 5. 0 turns it off. Persist v26. |
| `HabitsState.monthlyAverageBeatBonus` | `number` (≥0) | canonical | Points paid once when that day’s raw completion is above the prior 30-day average. Default 5. 0 turns it off. Independent of the weekly rule. Persist v26. |
| `HabitsState.defaultHabitPoints` | `{ daily, weekly, monthly, seasonal }` numbers (≥0) | canonical | Completion points a new habit of that period starts with. Default 10 each. Copied onto `WeeklyTask.rewardValue` once at add when that field is missing. Later changes do not rewrite a habit that already has its own number. A missing blob fills 10. No persist version bump. |
| `HabitsState.gradeUsePriority` / `outputUsePriority` / `goodDaysUsePriority` | `boolean` | canonical | Optional 50% floor blend of prioritized habits into grades / Good days. Persist v7. |
| `HabitsState.habitViewMode` | `"grid" \| "heatmap"` | canonical | Daily spreadsheet vs month-of-cells mosaic. Persist v7. |
| `HabitsState.habitSortMode` | `"default" \| "alphabetical" \| "created" \| "priority" \| "weeklyCompletion"` | canonical | Sidebar sort plate. Persist v10. |
| `HabitsState.sortHabitsByPriorityFlag` | `boolean` | canonical | Legacy; kept in sync with `habitSortMode === "priority"`. Persist v7 / migrated v10. |

---

## Tracking (`TimeEntry` / `TrackPen` / `TrackScope`) (`lib/time-entries.ts`, `lib/time-tracking-store.ts`)

Persisted in `brain2-timegrid-store` (Zustand persist **v15**), not `brain2-task-storage`. Time is stored as **minute-resolution intervals**, never slot arrays — `startMin` inclusive, `endMin` exclusive, both minutes past local midnight. Dates are local `YYYY-MM-DD`. Optional fields below need **no persist bump**: omitted means the previous single-pen, unnamed, no-Done-log behavior. v15 sets `enableCycleTracking` true only when upgrading a blob that omitted the key. A store created at v15 starts false and does not run that branch. v14 copies each `parentId` into `parentIds` and keeps `parentId` as the display parent (`parentIds[0]`). v13 links each detail to the pen it is (`PenVariant.penId`): adding a detail creates (or adopts) a child pen, and a child pen shows up as a detail of its parent. v12 appends **iPhone Screen Time** (`iphone-screentime`), **iPhone Calls** (`iphone-calls`), and **iPhone Texts** (`iphone-texts`) without switching `activeScopeId`. v11 appends the **Screen Time** view (id `screentime`, category roots only) without switching `activeScopeId`. v10 folds infinite day/week into `infiniteScroll`. v9 adds hidden pens, untracked-gap notes, and confirmed Day Log events. Screen Time prefs live on `brain2-screentime-prefs`, not this blob.

| field | type | class | notes |
|---|---|---|---|
| `TimeEntry.penId` | `string` | canonical | The **primary** pen — the color the grid draws. Always present. |
| `TimeEntry.secondaryPenIds` | `string[]?` | canonical | Extra pens over the same minutes, same view. Never contains `penId` (`normalizeSecondaryPenIds`). **Not cosmetic**: `entryTagIds` unions the tags of every assigned pen, so the block feeds every habit / tag / operation / goal any of them fulfils. Omitted = primary only, which is what every pre-existing block means — **no migration needed**. Read through `assignedPenIds(entry)`, never by hand. |
| `TimeEntry.title` | `string?` | canonical | Optional display name for one block ("walk to the beach"). Affects **labels only** — counting still uses pens and tags. Blank/omitted falls back to the pen name via `entryDisplayName`. |
| `TimeEntry.variantIds` | `string[]?` | canonical | `PenVariant` ids. Several true at once over the same minutes (overlapping labels *inside* one pen). |
| `TimeEntry.tagIds` | `string[]?` | canonical | Tags on **this block only**, on top of whatever its pens always carry. |
| `TimeEntry.precision` | `"estimated" \| "definite"?` | canonical | Omitted = certain. `"estimated"` is assumed / reconstructed; Data can drop it. Same vocabulary as `HabitTimeEstimate.precision`. Confirm clears this field. An intake or log line marked estimated also sets this so the existing hatch still draws. |
| `TimeEntry.eventKind` | `string?` | canonical | Stable slug for grouping counts. Free-form `log:` phrases use `eventKindSlug` (lowercase, trimmed, spaces collapsed, punctuation removed) — `left room` stays `left room`. Intake rows: `intake` when the class is unset, otherwise `intake.food` / `intake.drink` / `intake.drug`. A thought process (`tp:` / `thought process:` / `log: tp:`, or the Tracking log Thought process composer) stores `thought-process`. A Tracking log spend stores `spend`. A trailing `loc: home` on `log:` does not change this slug; it paints a separate Location-scope instant, reusing or creating that Location pen. Omitted on older rows. No persist bump. |
| `TimeEntry.intakeClass` | `"food" \| "drink" \| "drug"?` | canonical | Set by `intake food:` / `intake drink:` / `intake drug:`, and by the existing `ate` / `drank` / `took` triggers (those keep the Text log pen). Bare `intake:` leaves it unset. Food is a subset of intake. Omitted on older rows. |
| `TimeEntry.clockCertainty` | `"estimated" \| "unknown"?` | canonical | Tracking-log clock firmness. **Not** mood, sleep, or completion `ClockCertainty` — same three words, a separate field (`TrackingClockCertainty`). Omitted = exact; old rows are not migrated. `"estimated"` also stores `precision: "estimated"`. `"unknown"` still stores `startMin` so the grid can place the mark; that minute was not observed. The bot words are `est` / `estimated` / `~` and `unknown` on `log:`, `intake:`, `switch:`, `st:` / `switch task:`, `so:` / `switch objective:` / `switch goal:`, and `note:` / `n`. Log lines, switch lines, and those tracking-note clocks use `parseExpectedWhen`: a bare clock is military and is stored as `startMin` (`18:37` is 6:37pm, `6:37` is 06:37, `1:00` is 01:00). `1pm` and `1:00 p.m.` are 13:00. Ordinary inbox text is not parsed this way. |
| `TimeEntry.spanLock` | `"start" \| "end" \| "duration"?` | canonical | Which of the three the block editor holds still. Omitted reads as start, unless only the end is linked. The block editor writes the choice. No persist bump. Adjacent blocks that disagree do not merge. |
| `TimeEntry.durationEstimated` | `boolean?` | canonical | The length is a guess. Omitted means the length is as sure as the clocks. `true` also stores `precision: "estimated"`. The clocks' own certainty is left as set. No persist bump. |
| `TimeEntry.switchFrom` | `string?` | canonical | What a switch left. Set on new `switch:` / `st:` / `so:` rows. Omitted on older rows and on a bare destination (`switch: company Carl`). No persist bump. |
| `TimeEntry.switchTo` | `string?` | canonical | The destination. Same writers. Activity still paints the Switch pen (Objective for `so:` / `switch goal:`). Another view uses this text as that scope’s pen. No persist bump. |
| `TimeEntry.spendAmount` | `number?` | canonical | Money spent, in integer cents. Set with `spendOn` and `spendSource` by the Tracking log **Spent** composer (`lib/spend.ts`, `paintSpendInstant`). Empty, zero, negative, and non-numeric amounts are not stored. Omitted on every other row. No persist bump. |
| `TimeEntry.spendOn` | `string?` | canonical | What the money was spent on. Also copied to `title` so existing labels keep a name. Omitted when this instant is not a spend. |
| `TimeEntry.spendSource` | `string?` | canonical | Where the money came from: cash, card, account, person, or any short name. Free text. The composer suggests sources already used, then Cash, Card, and Account. Omitted when this instant is not a spend. |
| `TimeEntry.estimateOf` | `{ kind: "done" \| "import"; id: string }?` | canonical | Where an assumed block was proposed from. **Place as assumed** stamps `kind: "done"`. Confirm leaves the stamp so the same item is not proposed again. `kind: "import"` is in the type; no writer stamps it yet. |
| `TimeEntry.spanId` | `string?` | canonical | Links the calendar-day slices of one block that crossed midnight. One logical event, two rows. |
| `TimeEntry.generatedBy` | `{ kind: "sleep" \| "screentime" \| "text" \| "phone-sync"; id: string }?` | canonical | Set when a record produced the block rather than a brush stroke. `id` is the local calendar day for sleep, screen time, and a text log. Phone sync uses one source record. An NFC scan uses `nfc:{tagId}:{iso}`. Each generator replaces only its own kind+id. |
| `TimeEntry.logSource` | see below | canonical | Optional door that wrote the row: `tracking-composer`, `tracking-shelf-now`, `now-popup`, `bim`, `quick-add`, `inbox-transfer`, `telegram-feed`, `nfc`, `phone-sync`, `statement-import`. Omitted on older rows. The block editor infers NFC, phone sync, and a text-message stamp, and otherwise says Unknown source (`lib/log-entry-source.ts`). No persist bump. |
| `TimeEntry.project` / `notes` / `books` / `pages` | mixed | canonical | Detail fields. `project` also feeds the `{project}` action-format variable. Two blocks differing in any of these do not merge (`sameDetails`). A block painted by **Working on right now** gets `notes` `added from Working On Now, task: {name} subtasks completed: {list} objectives completed: {list}` (`workingOnNowNote`). Empty lists say `none`. The clock refreshes that sentence while it still starts with `added from Working On Now`. A note you rewrote is left alone. The same sentence is the task `timeLogs` note for that span. A pause appends the sitting timeline under that sentence, or under a note you rewrote. |
| `TimeEntry.pauseSpans` | `WorkPauseSpan[]?` | canonical | **Reasons for pausing work session.** Same rows as `TimeLogEntry.pauseSpans` (`pausedAt`, `reason`, `resumedAt?`, `stoppedAt?`). Copied from the live pen or Operations session onto every block that sitting paints. Differing lists do not merge. Omitted when that sitting was not paused. No persist bump. |
| `TimeEntry.nowObjectives` | `NowObjective[]?` | canonical | _Last mapped: 2026-10-27._ Objectives for right now nested in this exact activity block (`lib/now-objective.ts`: `id`, `text`, `addedAt`, optional `lane` `now` or `next` on an open row, optional `completedAt`, optional `startUnknown`, optional `workedMs` / `stintStartedAt`, optional `taskId`, optional `stepId`, optional `completes`). `addedAt` is when it joined the list. `stintStartedAt` is the open Now stint, and stays after complete as the last time it entered Now. `workedMs` is closed Now stints only. Time in Next does not count. Completed rows omit `lane`. An older open row with no lane is Now when `stintStartedAt` is set, otherwise Next. Live Operations and pen-color sessions mirror the same list onto their `trackingEntryIds`. A row saved for later leaves this block and waits in `unfinished-objectives-store` (`addedAt` kept; parked time is not work) and comes back in Next. Not Home Goals, not the Tracking Objective pen. Omitted when empty. Differing lists do not merge (`sameDetails`). No persist bump. |
| `TimeEntry.moodReading` | object? | canonical | Mood scope only. `word` (spelling on that stretch), `sensation`, `vibe`, `narrative`, `reframe`, `about`, `tone` (`pleasant` / `unpleasant` / `neutral`), and optional integer marks 1–10 (`energy`, `tension`, `loop`, `sociability`, `initiative`, `cast`, `enjoyment`, `grasping`, `knowing`). A blank or out-of-range mark is omitted, never stored as zero. The object is omitted when empty. Different readings do not merge. A split keeps the reading on both halves. The derived sentence is not written into `notes`. Helpers: `lib/mood-reading.ts`. |
| `TrackPen.parentId` | `string?` | canonical | Display parent. Always `parentIds[0]` when the list is set. **Show as** colors this chain. Rollup is computed at read time (`lib/pen-tree.ts`) and never rewrites paint. |
| `TrackPen.parentIds` | `string[]?` | canonical | Full counts-as list, display parent first. Persist v14 copies a lone `parentId` into this list. At a collapsed **Show as** depth each distinct ancestor gets a share of the block; those shares sum to the block. See [`docs/COUNTS_AS.md`](./COUNTS_AS.md#parallel-counts-as). |
| `TrackTag` | `{ id, name, color }` | canonical | One cross-scope catalog in `brain2-timegrid-store`. Habit **Tags** (Done-count name) and **Auto-fill** (minute ids) paint the same chips; scoring stays split. `addTag` dedupes with `normalizeTag` (space collapse, same rule as edit). `removeTag` strips the id from pens and entry `tagIds`, then `scrubDeletedCatalogTag` clears habit `trackingLink.tagIds` and operation `trackingTagIds`, and leaves `taggedTaskTag` and `Task.tags` alone. Tag settings (`openTagSettings` / `TagSettingsHost` / `tag-settings-dialog`) rename, recolor (`commitCatalogTagEdit`), or delete; create-from-name promotes an item-only string into this catalog. |
| `TrackPen.tags` | `string[]?` | canonical | `TrackTag` ids the pen **always** carries. Cross-scope; the join to Habits. Distinct from `parentId`, which is in-view rollup. |
| `TrackPen.actionFormats` | `PenActionFormat[]?` | canonical | `{ id, template }` — templates that name a Done-today row when a block is painted. Most specific template whose variables all resolve wins; **equal specificity ties on list order** (first listed). Empty/omitted = this pen does not log. Separate from habit tag links. See [`docs/PEN_ACTION_FORMATS.md`](./PEN_ACTION_FORMATS.md). |
| `PenActionFormat.id` / `template` | string | canonical | Placeholders `{minutes}` `{hours}` `{location}` `{project}` `{name}` etc. |
| `TrackPen.links` | `PenLink[]?` | canonical | One-way standing implications on this pen ("Driving always means Location · Transit"). The named pen does not point back unless it has its own link. Only ever fills minutes the other scope left blank. |
| `TrackPen.variantLabel` / `variants` | string / `PenVariant[]` | canonical | What the details answer ("Who?", "Which?") and the options. Each option is also a pen that counts as this one. |
| `PenVariant.penId` | `string?` | canonical | The pen this detail **is**. That pen's `parentId` is the pen that owns the list. Persist v13 fills it (`lib/pen-detail-sync.ts`). Omitted on a label whose same-name pen already counts as someone else — that chain is not stolen. |
| `TrackPen.lastUsedAt` | `number?` | canonical | Epoch ms of the last stroke. Drives **Recent** sort. Persist v7 backfills from existing paint. |
| `TrackScope.displayDepth` | `number \| null` | canonical | Which rung of the pen tree this view draws. `null` = Exact (the painted pen), the default. A rendering choice; never regroups stored time. |
| `TrackScope.depthLabels` | `string[]?` | canonical | Names for the **Show as** buttons (Country / Area / Place / Exact; Screen Time: Category / App / Exact; iPhone Calls / Texts: Who / Exact). Defaults per scope in `DEFAULT_DEPTH_LABELS`. |
| `TimeEntry.kind` | `"interval" \| "instant"?` | canonical | Omitted = interval (old vaults). `"instant"` is a discrete event at `startMin` with `endMin === startMin` (duration 0) — occupancy and untracked gaps ignore it. Sunrise, "woke up", "fell asleep". |
| `TimeEntry.startEventId` / `endEventId` | `string?` | canonical | An interval may name instants as its start or end ("woke up" starting a Morning block). |
| `TimeEntry.splitAfter` | `boolean?` | canonical | Scissors seam on the left half. Same-pen adjacent blocks merge unless this is set. Omitted = merge as before. |
| `TrackPen.image` | `string?` | canonical | Optional photograph/orb URL. Tiles across that pen's grid cells as a mosaic; color remains the fallback. |
| `hiddenPenIds` | `Record<scopeId, string[]>` | canonical | Per-view hidden pens. Not a delete — paint stays; they leave the well. Persist v9. |
| `infiniteScroll` | `boolean` | canonical | One continuous strip (day rows + week bands). Persist v10 migrates `infiniteDay` / `infiniteWeek`. |
| `untrackedNotes` | `Record<string, string>` | canonical | Notes on Activity Log gaps, keyed `date\|scopeId\|startMin\|endMin`. Persist v9. |
| `confirmedEventIds` | `string[]` | canonical | Calendar events Day Log has confirmed into tracked blocks. Persist v9. |
| `enableCycleTracking` | `boolean` | canonical | View settings **Enable cycle tracking**. False on a new store, so the Tracking log shows no cycle section. Persist v15 sets it true only when an older blob had no key, and does not rewrite the rest of the blob or `brain2-cycle-marks`. |
| `cycleDetailsOpen` | `boolean` | canonical | **Show cycle** / **Hide cycle** on the Tracking log cycle well, and the same latch for Data → Time → Cycle phase while cycle tracking is on. False (concealed) on a new store and when an older blob omitted the key. No persist bump. Does not clear `brain2-cycle-marks`. |

Derived Done rows written from tracking are ordinary `Task`s with deterministic ids (`pen-action-<entry or span id>`, `LOGGED_ACTION_TYPE_ID`), so they are upserted rather than duplicated — see `lib/pen-action-sync.ts`.

---

## Cycle day marks (`lib/cycle-marks.ts`, `lib/cycle-phase.ts`)

Persisted in `brain2-cycle-marks` (Zustand persist **v1**, hub-safe, included in the full backup). One local `YYYY-MM-DD` → the flags set that day. A day with every flag clear is dropped. This is a calendar record, not medical advice. No `TimeEntry` is written for these flags.

| field | type | class | notes |
|---|---|---|---|
| `CycleDayMark.date` | `string` | canonical | Local `YYYY-MM-DD`. |
| `CycleDayMark.bleeding` | `boolean?` | canonical | `true` starts or continues a bleed run. Stored only when true. |
| `CycleDayMark.spotting` | `boolean?` | canonical | Stored only when true. Does not start, extend, or change phase. |
| `CycleDayMark.ovulation` | `boolean?` | canonical | Stored only when true. The day is ovulatory unless it is also bleeding. |

`phaseForDate(date, marks)` in `lib/cycle-phase.ts` derives a label and does not store it:

| phase | when |
|---|---|
| `menstrual` | The day is inside a bleed run (contiguous `bleeding` days). Wins over ovulation on the same day. |
| `ovulatory` | That day has `ovulation` and is not menstrual. |
| `luteal` | From the day after an ovulation mark until the next bleed run starts. If no later bleed, later days stay luteal. An ovulation during a bleed still opens luteal once that bleed has ended. |
| `follicular` | After a bleed run ends, when no ovulation during or after that bleed is still in effect — including the whole gap to the next bleed when nobody marked ovulation. |
| `unknown` | No marks, or a day before the first bleed and before any ovulation. |

`useCycleMarksStore` is the hook. `readCycleMarks`, `setCycleFlag`, and `toggleCycleFlag` are the non-React writers (`cycle:` in BIM uses them).

---

## Cleanup candidates (PROPOSED — do NOT action yet)

Conservative list. Each item needs human confirmation before removal because the
data is user-owned, persisted, and partly a roadmap surface.

| field | location | evidence | recommendation |
|---|---|---|---|
| `Task.isSummary` | `lib/types.ts` L260 | Only occurrence is the declaration; no reads/writes in `components/**` or `lib/**`. | **Likely removable**, but it is a Brain2 Gantt placeholder. Confirm the Gantt feature is abandoned before removing; otherwise keep as documented placeholder. |
| `Task.parallelGroup` | `lib/types.ts` L262 | Declaration only; no usages. | Same as `isSummary` — needs human confirmation (Gantt concurrency feature). |
| `Task.riskFlag` | `lib/types.ts` L264 | Declaration only; no usages. | Same — Brain2 placeholder, needs confirmation. |
| `Task.definitionOfDone` | `lib/types.ts` L268 | Declaration only; referenced solely in roadmap markdown. | Same — perfectionism-guardrail placeholder; keep until that feature is cut. |
| `Task.taskDescription` (naming) | `lib/types.ts` L273 | Actively used, but the name collides conceptually with `description`/`title` and the `PointsEntry.taskDescription` / `data-source` field of the same name (unrelated). | **Do NOT remove** — in active use. Flag for a future *rename* (e.g. `body`/`detail`) to reduce confusion. Needs human confirmation. |
| `WeeklyTask.categoryId` | `lib/types.ts` L601 | Commented `deprecated — kept for data compat`. | Keep until a habit-store migration drops it; confirm no persisted habit data relies on it. |
| `IncrementalHabitLegacy.currentValues` / `weeklyIncrement` | `lib/types.ts` L588–591 | Pre-cadence multi-metric maps. Migrated in habits-store persist v3 via `lib/incremental-habits.ts`. | Keep optional until all local stores have run v3. |
| `TaskCompletion.incrementalValues` | `lib/types.ts` L612 | Legacy per-key climb logs. New completions write `value` only (`incrementalCompletionPayload`). | Keep as read fallback until v3 has run everywhere; then consider drop. |
| `priorityFormula` vs `priorityWeights` | `lib/task-store.ts` | Two parallel weighting systems persisted on the store: `priorityFormula` (4 weights, leftover from an older score helper) and `priorityWeights` (`PriorityWeights`, the transparent formula in `lib/priority.ts`). | Possible duplication of intent. Needs human confirmation on which is canonical before consolidating. |
| `TodoItem` overlap with `Task` | `lib/types.ts` L371–394 | `TodoItem` re-declares `scheduledWeek/Month/Year`, `daysPushed/weeksPushed/monthsPushed`, `hiddenFromTodo`, `rewardValue`, `estimatedDuration` that also live on `Task`. | Likely a separate view-model, not the persisted item. Verify whether `TodoItem` is still constructed anywhere or is itself dead before touching. Mark **needs human confirmation**. |

Not proposed for cleanup (explicitly keep): `entropy`, `cognitiveLoad`, `stage`,
`lists`, `context`, `pertEstimate` — all intentional per owner / in active use.

---

## Type ↔ Zod drift (`lib/types.ts` vs `lib/data/schemas.ts`)

`taskSchema`, `taskCategorySchema`, and `categoryFolderSchema` all use
`.passthrough()`, so "missing" fields are *allowed through unvalidated* rather
than rejected — but they get no runtime type checking on the data-access boundary
(backup/restore + import).

**On `Task` — declared in types, NOT explicitly in `taskSchema`** (passthrough only):
`context`, `allowPartialCompletion`,
`minimumChunkSize`, `scheduleable`, `why`, `consequences`, `daysPushed`,
`weeksPushed`, `monthsPushed`, `hiddenFromTodo`, `notes`,
`isSummary`, `parallelGroup`, `riskFlag`, `pertEstimate`, `definitionOfDone`,
`completionReview`, `completedChunks`, `taskDescription`, `schedulingConstraints`,
`isRepeated`, `repeatSettings`, `icon`, `timeLogs`.

**On `ItemLink`** — ✅ **fixed.** `itemLinkSchema` now lists `stance` (a
`linkStanceSchema` enum over the five-level spectrum) and `weight`. This was
worse than the "unvalidated" framing suggested: unlike its neighbours,
`itemLinkSchema` is **strict**, not `.passthrough()`, so Zod was *stripping*
both fields rather than letting them through — a belief graph
(`lib/belief-strength.ts`) would have come back flat from a backup restore.
Regression tests in `lib/data/schemas.test.ts`.

**On `Subtask`** — ✅ **fixed.** `subtaskSchema` now lists `isMolecular` and
`context` (both used by `lib/molecular.ts`). This one is `.passthrough()`, so
nothing was being lost; they are now validated rather than merely tolerated.

**Entirely unvalidated types** (no Zod schema exists at all): `ItemTypeDefinition`
(+ `ItemTypeCapabilities`, `ItemTypeRule`, `ItemRuleCondition`, `ItemRuleAction`),
`AttributeDefinition`, `TimeLogEntry`, `TaskCompletionReview`, `PeriodReview`,
`CalendarEvent`, `DayPlan`, `MonthlyItem`, `WeeklyTask`, `Goal`, `ScheduleBox`.
Only `Task` / `TaskCategory` / `CategoryFolder` / `ItemLink` / `Subtask` /
`AttributeValue` have schemas today.

**Date handling (persistence, not Zod) — resolved.** `DATE_KEYS` in
`lib/task-store.ts` revives `createdAt`, `deadline`, `scheduledDate`,
`completedDate`, `missedAt`, `startedAt`, `completedAt`, `mustBeDoneAfter`,
`mustBeDoneBefore`, and now `date`. The reviver matches on the **key name at any
depth**, so nested `completionReview.completedAt` *is* revived as a `Date` — an
earlier version of this document claimed otherwise.

`completedChunks[].date` was the one real gap and now round-trips as a `Date`.
Adding `"date"` looks unsafe because `timeLogs[].date` holds a `"2026-06-20"` day
key that must stay a string, but it is not: the guard `ISO_DATE_RE` requires a
`T..:..:..` time component that a date-only key cannot match, so only real
timestamps are revived. Both directions are covered in
`lib/task-store.dates.test.ts`. Consumers should stay defensive regardless (most
already use `safeToDate` / `new Date(...)`); those call sites are correctness,
not redundancy, because backups and imports can carry either form.
