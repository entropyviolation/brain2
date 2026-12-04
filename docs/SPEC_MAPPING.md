# Spec → Code Mapping (Brain2)

This document maps every section of `Cognitive_Management_System_Spec.docx`
("Personal Cognitive Management System", historically titled COGS v2; COGS = cognitively optimizable generative system, Brain2's former name) to the
current **Brain2** codebase. The running product’s header and window title are
**BRAIN2** ([`lib/app-brand.ts`](../lib/app-brand.ts)).

The spec is the **checklist**, not the ceiling. Brain2 is intended as a
**revolutionary living second brain** — adaptable, alive, beautiful,
cutting-edge, infinite; a new type of software. **Item, used everywhere:**
capture once, then connect and use in as many rooms as the record can honestly
serve. **Data is the heart:** analytics and combined analysis over the vault,
visualization and stats, spreadsheet libraries for viewing rows, sources such
as Instagram, texts, and browser history, and screens that clean, annotate,
correct, or confirm the data
([`components/Analytics/README.md`](../components/Analytics/README.md)).
Features below are how the current body matches that document. The larger claim
(one Item graph, installable rooms, infinite adaptability) lives in the root
[`README.md`](../README.md) and [`MODULE_PLATFORM.md`](MODULE_PLATFORM.md).

Legend:
- ✅ **Implemented** — present and broadly matches the spec.
- 🟡 **Partial** — exists but diverges from or under-delivers the spec.
- ⛔ **Missing** — not implemented yet.
- 🕓 **Deferred** — explicitly out of scope for v1 per the spec.

> Direction chosen for this rebuild: **incremental evolution** of the existing
> localStorage/Zustand + Electron app toward the spec (not a from-scratch
> rewrite). **Storage model:** the local store stays **offline-first** (the
> working source of truth). The sync that exists is the manual phone hub
> (`lib/mobile-sync.ts`). MongoDB Atlas, a shared `@brain2/core` package, and
> an Expo app are speculation, not the storage plan. The spec's original
> SQLite recommendation is being adopted in stages, server side only: the hub
> mirrors the task vault into SQLite rows with a change cursor (stage 1,
> **Built**); the JSON file is still the source of truth. See
> [`ORACLE_INTERIM_SYNC.md`](ORACLE_INTERIM_SYNC.md) → Row store. Store catalog:
> [`lib/README.md`](../lib/README.md).

Screenshots and per-screen write-ups: [`docs/screenshots/`](screenshots/).

---

## §1 Overview & Design Philosophy
Design intent only; no code. Guiding principles to honor going forward:
capture-first, one underlying "item" concept **used in as many rooms as
possible**, progressive scheduling, local-first/sync-ready,
AI-ready-not-AI-dependent, everything reviewable. Product overlay (not in the
original spec wording, load-bearing here): the organism is a **living perfect
second brain**; **Data is the heart** — analytics, visualization, stats, a
library, sources, and annotation — not a side report. A record is a **map** of a life, not the life:
it leaves characteristics out, carries a date, and keeps its order of
abstraction (observed, recorded, derived, inferred). Description comes before
inference. The next period starts from a handoff. Full parallels and the
ten-slice build: [`ScienceandSanityBrain2.md`](ScienceandSanityBrain2.md)
(Wave 13 in [`PLAN_OF_ACTION.md`](PLAN_OF_ACTION.md)).

## §2 System Architecture
- **Shape chosen by this repo:** Option B (Electron) + localStorage via Zustand
  `persist`, kept **offline-first**. Electron main is a **thin shell**, not the
  data host. IPC and Mongo files under `electron/ipc/` and `lib/data/mongo/`
  are unwired scaffolding. A separate read-only **external data** layer
  (Open-Meteo weather, Photon places) feeds widgets, cached with a TTL and
  degrading offline. MongoDB Atlas, a shared `@brain2/core` package, and an
  Expo app are speculation, not the storage plan. The sync that exists is the
  manual phone hub (§3). See `electron/`, `README.md`.
- Module list (§2.2) maps to top-level tabs in `app/page.tsx` and
  `components/<Module>/` folders:
  **Home** | **Lists** | **Docs** | **Scheduler** | **Operations** | **Modules** |
  **Data**, plus a global header cabinet (**BRAIN2** caption, today's friend
  with a Stardew Next-Action bubble on click, Friend / Review / System / optional
  **now** well (inside Capture; idle → hidden; live Working sessions
  show name, elapsed, Stop, Pause↔Resume) / Capture groupboxes).

## §3 Data Storage & Sync — 🟡
- **Current:** Zustand stores persist to localStorage. Live persist keys are
  `brain2-*` (`lib/storage-keys.ts`). `cogs-*` is a legacy alias. The store
  catalog — sleep, metrics, regret, planned actions, home widgets, ingest, and
  the rest — is [`lib/README.md`](../lib/README.md). `task-store` is
  `brain2-task-storage` at persist **v17** (`TASK_STORE_PERSIST_VERSION` in
  `lib/task-store.ts`).
- **Also persisted outside stores:** append logs (`lib/append-log.ts`) — plan
  period keys (`lib/plan-text.ts`: `dayPlan-*`, `weekPlan-*`, `monthPlan-*`,
  hub-synced; optional `draft` on the envelope) and
  Tracking summaries (`lib/day-notes-persist.ts`, day text plus `week:` / `month:` / `quarter:` / `year:` keys); one-time import of legacy
  `weekly-habits-*` keys into `habits-store` (an early habits migration also
  moves climb config onto `IncrementalHabitData` and logs onto
  `TaskCompletion.value`). Detail is in [`lib/README.md`](../lib/README.md).
- **Done:** one-click **JSON export/import** of all data — `lib/data/backup.ts`
  (`createFullBackup`/`downloadBackup`/`previewBackup`/`restoreBackup` over every persisted store,
  including home layout, weather place, sun history, and Names, plus plan text, attachments, docs,
  and `extras` for every other durable key — item history, friend pins, module notes, navigation,
  ingested-note ids, and unprefixed relics; split `brain2-*` / `cogs-*` copies and a bare plan draft
  are folded into the key restore reads; a hydrated store is included when disk is behind; leftover
  `friend-pic:` bytes and open-window gallery `data:image` URLs fold into attachments; doc export
  keeps the newer body; per-store merge/replace;
  per-category and per-module-definition exports too; new files use `app: "brain2"` and still accept
  legacy `app: "cogs"`; an older file with no `extras` field does not wipe live extras;
  `data/recovery-backups/` lists via GET `/api/recovery-backups` when present),
  surfaced in the header **Settings** dialog. Settings also has a **Live vs Demo**
  data profile (`brain2-data-profile`); Demo lives on `brain2-demo-*` keys and
  cannot restore onto Live. `lib/data/` is that backup, the Zod schemas
  (`schemas.ts`), and `taskRepository` (`task-repository.ts`) over the local
  store. `DataSource`, the IPC source, and `lib/data/mongo/` are unwired
  scaffolding (no Mongo driver).
- **Sync that exists:** the manual phone hub. Settings → Mobile Sync and
  `/mobile` pull a snapshot (`lib/mobile-sync.ts`,
  [`components/Mobile/README.md`](../components/Mobile/README.md)). There is no
  always-on multi-device engine. Telegram `npm run phone:hub` is message
  capture ([`MESSAGE_INGEST.md`](MESSAGE_INGEST.md)), not vault sync across
  devices. The phone-as-window plan is [`PHONE_WINDOW_PLAN.md`](PHONE_WINDOW_PLAN.md).
  Sync away from home, through a temporary Oracle relay until a home server
  exists, is [`ORACLE_INTERIM_SYNC.md`](ORACLE_INTERIM_SYNC.md) (**Planned**).
- **Speculation, not the storage plan:** MongoDB Atlas, a shared `@brain2/core`
  package, and an Expo / React Native app. They are not scheduled. The spec
  recommended SQLite; the hub now mirrors the task vault into SQLite rows
  (stage 1), and Atlas is not the replacement plan.
- **Gap vs spec:** the working store is localStorage plus JSON export/import.
  A numbered schema-migration runner separate from each store's Zustand
  `migrate` is not wired. Multi-device sync beyond the manual phone hub is
  not built.

## §4 Inbox / Capture
- §4.2 Quick Add — ✅ `components/quick-add.tsx` + `lib/smart-parse.ts` +
  `lib/capture-target.ts`. Colon paths (`list: item`, `folder: list: item`,
  nested `folder: folder: list: item`). `folder: all: item` (also `all items`)
  files on that folder's All Items (`__all-items__{folderId}`), not a list
  named all. A bare `all: item` is still a list named all. A name may contain digits (`brain2: item`
  is the list brain2, not brain). A prefix that is only a clock, date, or
  duration (`3:30`, `in 3 days:`, `at 3:`, `for 30m:`) stays that. Live destination chips, optional
  **Send to Inbox for clarification** (on by default; uncheck to file on the
  target list or All Items). A date, time, duration, or priority is applied and
  left in the title. A leading `log:` is the tracking log (same write as Telegram
  `log:`), shown as a dark blue **LOG** mark rather than a list chip, and is
  never sent to Inbox. **Plain** (checkbox, default off) or `-p` / `-plain` stores
  the line as written and detects none of that. `-mb` / `-monkey` files the line
  in **Monkey brain** unless Plain is on. A successful write shows one floating
  added confirmation (`.qa-wrote` / `quick-add-wrote.tsx`, hosted on the pin bar
  so it survives dialog close) naming that destination (Inbox, the list,
  `{folder} All Items`, Monkey brain, or the tracking log). Bottom-right with a
  comfortable inset; Bulk says how many landed, and where, when they shared a
  destination. Click, ×, or **1 minute** dismisses it. No layout shift. A no-op
  or a log error does not show it.
  Shorthand help in-dialog
  (`components/capture-shorthand.tsx`). **Bulk** in the same dialog writes
  through `writeBulkCapture`. **Cmd/Ctrl-Shift-A** opens Quick Add and prefills
  a highlighted selection. A list this shorthand creates is not
  sent to the Scheduler, even when its folder is.
- §4.3 Bulk Add — ✅ `components/enhanced-bulk-add.tsx` `writeBulkCapture`,
  reached from Quick Add’s **Bulk** checkbox (same dialog) and from Inbox bulk
  edit. Header lines ending in `:` (`list:`, `folder: list:`, or `folder: all:`
  for that folder's All Items), same path +
  smart-parse on item lines, auto-creates folders/lists. A date, time, duration,
  or priority on an item line stays in the title. **Plain** (the Quick Add
  checkbox) stores every line as written. `-p` / `-plain` on one line does that
  for the line; a header above it still files the item. The Quick Add inbox
  checkbox stays as the user left it (on when the dialog opens). The standalone
  Bulk Add dialog (Inbox edit, mobile) still defaults the inbox checkbox off.
- Apple Notes ingest — ✅ This Mac: `components/notes-ingest.tsx` +
  `lib/apple-notes.ts` + `electron/apple-notes.js` / `apple-notes.jxa`. Electron
  IPC **or** localhost `/api/notes` (`scripts/notes-api.mjs`, loopback only) so
  Chrome at `http://localhost:3000` can list the same Notes.app library. Date-range
  listing, parse/skip with title+content preview, then bulk-add (`List:` syntax,
  or `Folder: List:` to create a new folder by name)
  or park the **full note** on Lists → **Mac Notes** → **notes to ingest**.
  The dialog session survives close/reopen so a slow first listing can finish in
  the background. Already-ingested Apple Note ids are skipped.
  **On My iPhone notes that do not sync:** recipe
  [`dump-iphone-notes-to-brain2.md`](shortcuts/dump-iphone-notes-to-brain2.md)
  and `npm run shortcut:iphone-notes` (the signed `.shortcut` is not in the repo;
  `Dump iPhone Notes to Brain2.wflow.json` will not import;
  Find Notes “is in the last” + Pick a note / Shortcut Input; composite
  `id: Name|Folder|Modified` — not `properties.notes` / Identifier);
  `lib/ingest/apply-iphone-notes.ts` parks on Lists → **iPhone Notes Store** →
  **Parked**; **Phone Notes** (`components/iphone-notes-store.tsx`, Settings and
  Lists settings → **Notes and ingest**) is the queue. Separate from Mac From Notes.
- **Message ingest (Telegram first)** — ✅ **BIM** (Brain Interface Manager).
  Phone texts with short key phrases apply through the same capture / habit /
  tracking writes as the desktop UI, and **read back** lists, folders, inbox,
  habits, and status as plain text
  (`groc` / `read: grocery list`, `lists`, `folders`, `info` + `{prefix} info` /
  `{prefix} commands` / `all commands`; bare `g` → Inbox).
  A multi-line `Name:` dump files onto that list (grocery headers use the store
  list; identical open lines ask see / again / dismiss; `before 9/12:` is due that
  day). **`needed:`** / **`get:`** (colon required) add to list **needed** with notes **sent from text**.
  **`plan for rn:`** stamps plan log entries **from text**. Whole-message habit
  keywords (hemisync, read N pages, …) and Settings **discrete event triggers**
  (`log:` / `log` / `log-`, saved keywords such as went outside, woke up, ate {item}, …) label tracker rows.
  Log lines, switch lines, and tracking-note clocks use `parseExpectedWhen` (a bare clock is military). Ordinary inbox text is not parsed this way.
  `generatedBy.kind === "text"`. **Activity spans:** `currently` / `stopped` /
  `switched to`. Text dedupe is chat plus `message_id` (an edit does not re-apply) and `update_id` for the first delivery. Live Location re-applies per update. A missing pair is logged, not applied. Data tabs
  **Text events** / **Text spans**. Grocery dumps **pin** in the Telegram chat
  so a store trip can read the last list with the laptop off. The live grocery
  list is the Settings picker (`groc` / bare `store`); other open shopping-list
  counts sit once on that pinned card, and the dump reply is the same card. Live 24/7 replies:
  `npm run phone:hub` (hydrate persist, own Telegram, webhook optional,
  `POST /api/scan` for one `nfc:` line while the hub is awake). The iPhone
  app can read a blank sticker and post that line. The signed Shortcut stays
  until that scan is proven ([`shortcuts/nfc-tags.md`](shortcuts/nfc-tags.md)).
  Dedupe stores `telegramMessageId`. An update with neither id is logged with a
  null dedupe key and is not applied.
  Shortcuts: `got:` / `bought:` (or a real open grocery line), `n …` (a discrete tick at send time, also on the covering
  block; `day:` stays the day jot), custom first-word aliases. Built-in `store`
  dumps the live list when the shortcut map is empty. `/quicklists` is the
  numbered list pull. `now` with a payload is Now capture; bare `now` / `status` /
  `where` stay the status readout. `text` / `call` / `did` / `add` need a colon. **On My iPhone Notes:** generate the signed shortcut with
  `npm run shortcut:iphone-notes` ([recipe](shortcuts/dump-iphone-notes-to-brain2.md)),
  AirDrop that file, then `iphone-notes:` → iPhone Notes
  Store. **iPhone Screen Time / Calls / Texts:** typed Telegram verbs
  (`screen:`, `call:`, `text:`, `plan for rn:`, `do:`, `to do today:`, `gm`, `review`, `gps:` — a repeated pin, within 80 m, can be named on Data → Places and the next fix uses that Location pen) or AirDrop
  [`Screen Time to Brain2.shortcut`](shortcuts/Screen%20Time%20to%20Brain2.shortcut),
  [`iPhone Call to Brain2.shortcut`](shortcuts/iPhone%20Call%20to%20Brain2.shortcut),
  [`iPhone Text to Brain2.shortcut`](shortcuts/iPhone%20Text%20to%20Brain2.shortcut),
  [`Location to Brain2.shortcut`](shortcuts/Location%20to%20Brain2.shortcut)
  (Ask-for-app ping, after-call Ask, Ask-for-text, Arrive/Leave location; no If actions — iOS rejects a
  hand-written one). Apple cannot export Screen Time, Phone recents, or the Messages
  database — those views are never a silent watcher. Channel-agnostic command core (`lib/ingest/`); Telegram adapter
  (Electron `safeStorage` token, or phone hub / `npm run ingest`). Pairing
  allowlist, not open DMs. Prefix-less text → Inbox Quick Add. **Media ingest**
  is built: journal photos → deskewed PDF + searchable Docs note (From phone);
  forwarded PDFs extract text on the desktop/hub path; receipt OCR checks off
  grocery and bumps Inventory/Pantry (asks when a name is new). Local Tesseract
  — no hosted vision API. See [`MESSAGE_INGEST.md`](MESSAGE_INGEST.md). Other
  messengers and Atlas-backed ingest are 🕓 later.
- §4.4 Clarification — 🟡 Public component `components/inbox.tsx`. The clarify sheet is `components/inbox/clarify/clarify-dialog.tsx`.
  Open ideas are listed **newest first** (`sortInboxNewestFirst`).
  Keyboard **Walk** starts at the caret when nothing is checked, and **Walk selected**
  steps the checks (Select all / **Select N** / **Select unsorted** / Deselect).
  `/` slices the pile to Dated or Bare. **Search ideas** is pinned on the list
  (case-insensitive title substring). Select all, Select N, Select unsorted,
  shift-click, and the other foot actions use the rows in view; a check the
  search hides is cleared. The list scrolls and the foot stays in view.
  Required: after a move, the scroll offset stays. The rows that remain stay
  in view. Do not remount the scroller or zero its scrollTop. That is the
  preferred behavior for every inbox bulk move, including Transfer to log, and
  for any later action that removes or updates rows in that scroller.
  Pencil and trash show on row hover, and stay on the caret row.
  A navy bar is the caret; a filled well
  is the selection. Click the words; shift-click ranges.
  Clarifying, filing, or discarding awards **1 point**; emptying the revisit Inbox awards
  **50** (`lib/inbox-credit.ts`).   The foot counts this sitting. The walk sheet stays
  mounted for the queue, and the pile behind it does not repaint until the walk
  ends. While walking, the sheet shows how that idea arrived (`captureOrigin`):
  **BIM**, **Quick Add**, **Bulk Add**, **From notes**, **Phone Notes**, or
  **Scheduled**, with the stored detail under the subtitle. An idea with no
  stored door shows nothing there. **Clarify idea** is one column on the inbox mill. Assigned lists show
  the folders they are filed in (shared folder set, one plate; `Life \ Writing`
  when the folder name is not unique; unfiled lists have no plate). Double-click
  an assigned chip previews that list (`HabitListPopup` browse) on top of the
  sheet; the × removes it; the folder plate does not. After a check: Apply list, due,
  merge (two or more), **File** (onto assigned lists, or All Items when none),
  **Save & Clarify** keeps `createdAt` — the time the idea entered the inbox, not
  the moment of clarify — and a second save does not move it forward. A missing
  clock is not filled in with now.   **Transfer to log** (`t`, `lib/inbox-transfer-log.ts`, `lib/inbox-transfer-queue.ts`:
  the rows leave the pile on the click (required: the scroll offset stays; do not
  remount the scroller or zero its scrollTop); one later write paints a Text log instant
  for each at that same `createdAt`, not the keypress; a clipped duration or clock
  chip is put back on the title; a failed write puts the rows back; undo before
  the write cancels it, and undo after drops the notes. The restore clears the
  delete tombstone (`restoredTaskIds`) so a reload keeps the ideas; no `createdAt`
  stays in the pile). **Bulk edit** copies that arrival onto each rewritten line,
  in selection order. Merge keeps the earliest `createdAt`.
  **Monkey brain** / **To inbox**, **Bulk edit**, or **delete** after Are you sure?
  (one row’s trash asks the same way). **Apply list** search `folder: all` or `all folder`
  (also `all items`, and `folder:all`) selects that folder’s All Items. The row is a
  folder nameplate and All, not a list named All. Apply adds `__all-items__{folderId}`
  and leaves other list ids (`lib/folder-all-query.ts`). A tie shows each close folder.
  **Apply and clarify** from the list popup
  files onto the chosen lists and leaves Inbox; **Apply** alone keeps them in the pile
  (`lib/inbox-batch.ts` + `lib/item-merge.ts`, `#243`). **Monkey brain** is a second Inbox partition
  for compulsive dumps (`-mb` / `-monkey` on Quick Add and Telegram); it does
  not count as the revisit pile. The header Inbox well is that same count:
  blank when the revisit pile is empty, never the Monkey brain total. The
  dialog’s Monkey brain tab still shows its own count. More than **100** open revisit ideas adds a To Do
  for today named **process inbox information** with Auto-push on
  (`lib/inbox-process-todo.ts`, mounted from `app/page.tsx`). One open copy
  is enough; marking it done waits until the next local day to add another
  if the pile is still over 100. The partition name stays the resting ink color;
  the lamp and CRT count still change. A count of 10 or more uses a heavier phosphor.
  Still task-only (no type switching among task/note/event/log).
- §4.5 Inbox vs. review queue — ✅ Inbox exists, the Review header surfaces pending
  period reviews, and a separate **Needs Attention** queue ships on Home
  (`components/Home/needs-attention/NeedsAttention.tsx` over the pure selector in
  `lib/needs-attention.ts`): overdue / blocked / unclarified / stale plus
  neglected (goals / operations / list items) and zombie (pushed or
  long-resident), grouped by reason. Title click opens the detail popup; kill /
  split / clarify sit on neglected / zombie / unclarified rows.

## §5 Item Data Model — 🟡 (most important refactor target)
- Current model: `lib/types.ts` `Task` is the persisted document; **Item** is
  the ontology. Prefer `ItemRecord` (`type ItemRecord = Task`) on new
  signatures. Runtime array is still `tasks[]` on `brain2-task-storage`
  (task-store persist **v17**). Live persist keys are `brain2-*`; `cogs-*` is
  a legacy alias. The catalog is [`lib/README.md`](../lib/README.md).
  Store aliases: `addItem` / `updateItem` / `deleteItem` /
  `getItems` → `addTask` / `updateTask` / `deleteTask` / `tasks`. UI still
  calls `useTaskStore`. Separate interfaces for habits (`WeeklyTask`), events
  (`CalendarEvent`), time-grid intervals, reviews (`PeriodReview`), modules
  (`ModuleInstance`).
  `entropy` vs `cognitiveLoad` and `context` vs tags are **intentional keeps**
  (owner instruction), not a merge target — see
  [`CANONICAL_FIELDS.md`](CANONICAL_FIELDS.md). The old `category` /
  `categories` collision is gone: they are now `Task.stage` (lifecycle bucket)
  and `Task.lists` (list membership), two real axes under two honest names.
- **Gap vs §5.1–5.3:** a unified `Item` core exists (`id/type/title/tags/links/
  attributes` in `lib/types.ts`);   the runtime record is still named `Task` /
  stored in `tasks[]` (aliases started). A missing `type` is filled
  (Next Actions or inbox → `"task"`, else `"item"`) and an explicit type or
  `description` is never overwritten. Rows that already carry `type` (including
  `"task"` stamped by an older default) are left as-is. Persist history is in
  [`lib/README.md`](../lib/README.md). The one overlap left
  on the document is `title` vs `description`. `Item.title` is
  the field of record and every display read now goes through `itemTitle()` /
  `itemTitleOrUntitled()` in `lib/item-utils.ts`; `description` is a pure title
  mirror (persist v18); parked-note prose lives in `body`.
  Graph edges are `Item.links`; `Task.dependencies` / `parentTaskId` stay
  separate. Built-in types include
  `task`, `item`, `note`, `goal`, `habit`, `event` plus catalog Book / Person /
  Furniture / Resource / Shopping / Flight and seeded Source/Belief. **People I
  Know** (`lib/people-i-know.ts`) is a built-in list of Person items. Birthday
  and standing notes stay attributes. The rest of the biography is
  `Task.personProfile` (full name, nicknames, optional relation, date met, Instagram, address,
  dated notes, interactions, gift notes, and Close). How long known and time since last
  seen are derived. Company time follows pen color: `company-pen` is the association, and a
  Company block painted with that pen counts without a per-block join. A stored
  `company-timeblock` row is kept and is not how membership is chosen. Close
  (`personProfile.close`) creates one Gift ideas folder and a list named for that person
  (`giftIdeasPersonId`). Turning Close off keeps the list. Relation is optional free text.
  **People I follow on Instagram** and **People who follow me on Instagram**
  (`lib/instagram-lists.ts`) are two more built-in lists. One username is one
  item and can sit on both. Follow-back is the intersection of this import and
  stays blank until that side was loaded. The file that ships is the person’s
  own Download your information → Followers and following export. The detailed
  steps live in Settings → Import from Instagram data. List settings on those
  two lists keeps the same file control. Instagram
  Login and the Graph API do not return a personal account’s following or
  followers list, or those accounts’ follower counts
  ([IG User](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/)
  exposes `follows_count` / `followers_count` only;
  [Instagram Login scopes](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login/)
  are `instagram_business_basic`, messages, comments, and content publish).
  Brain2 does not ask for an Instagram password. The logged-in-tab private API
  used by [InstagramUnfollowers](https://github.com/davidarroyo1234/InstagramUnfollowers)
  is not called from this app (cookies, CORS, and its unfollow queue). Export
  shape: [following.json / followers_N.json](https://github.com/ignromanov/safe-unfollow/blob/main/docs/instagram-export.md).
- §5.4 Task fields — ✅ mostly present on `Task`.
- §5.5 Detail view — ✅ consolidated `components/ItemDetail/` (`ItemDetailPage` +
  `ItemDetailPopup`). The fascia lamp (`ItemSaveFlag`) stays on: green **Saved**
  while the draft matches the stored item, pink **Unsaved changes** while it
  does not. **Cmd/Ctrl+S** saves that draft while the surface is in front.
  A click on the page behind the popup saves and minimizes. Refresh while
  detail is open saves and the next load opens that minimized dock.
  Tabs and chrome follow `resolveDetailView` (item type +
  list `detailPanels` / `hiddenDetailPanels` + capabilities). _Last mapped:
  2026-10-27._ Several assigned types show fascia cards; a click sets
  `viewAsTypeId` and the panels, capabilities, and layout follow that type.
  The stored type stays. Book shows a cover
  and featured page fields; non-task types do not inherit Scheduling by default.
  Computer Project (a subtype of Operation) has its own desk on Details.
  History tab is always on (`lib/item-activity.ts` append-only ledger). Adding a
  dependency that would loop is refused (`wouldCreateCycle` + Win95 confirm).
- §5.6 Recurrence — 🟡 `Task.repeatSettings` exists in types (count / frequency
  completions; finishing a count-type task ticks `completedCount`). Habit bridge:
  implied-action `incrementHabit` can add a numeric delta to a daily habit
  (e.g. Book pages read → “Read at least 10 pages per day”). **Timed reminders**
  are a separate clock, not that model: the built-in Reminders list
  (`lib/reminders.ts`) fires at `scheduledDate` + `scheduledTime`, once, every
  day, weekdays, every week, every month, every year, each new moon, or each
  full moon (`Task.reminder`), into the Inbox and, when Text me is on (the
  default), a Telegram text. Persistent (the default) keeps the current
  occurrence in the header bell until Dismiss; off does not nag. The header
  Reminders popup schedules a new row with quick times (in 1 hour, tonight,
  tomorrow morning, next Monday) and the same repeat / Text me / Persistent
  options as Lists → Reminders. Dismiss hides once for good and a recurring
  reminder until the next cycle. Seeded **new moon tonight** / **full moon
  tonight** nag on the header bell from local midnight of the Meeus phase day,
  inbox and text at 18:00 local, then advance by lunation. They only fire while
  the app is open.
- **Operations as a configured item** — ✅ an Operation is a `Task` with
  `type: "operation"`: a little graphic tool for any project, its ideas, its
  data, and its progress. Shape lives in attributes rather than in code:
  `categories` (free-form, many per operation — grouped/filtered on the
  Operations home board), `panels` (which prebuilt panels the workspace
  shows, from `OPERATION_PANELS`, with `OPERATION_PRESETS` for a fast start;
  the default strip is Home / **To do** / Phases / **Parts** / Log, and the
  To do tab keeps the panel id `tasks`), and `trackingTagIds` (Tracking-library
  tags so **Working on this now** can auto-fill linked Goal / Yes-No habits).
  The home board hides completed and inactive operations (`done`, `paused`,
  `abandoned`, or `completed`) until **Show archived**. Sort includes
  **Recently modified** (`Task.modifiedAt`). Home notes are the item note log
  (`Task.noteLog`), not a separate pad; a leftover `homeNotes` attribute is
  folded into that log. Settings can **delete**
  the operation after an Are you sure dialog. **Parts** are formulas
  (`partFormulas` / `partInstances`): a kind such as Issue → Article
  (drafted → written → formatted, then ordered / printed) or a plain Room.
  Each part page is name, then status (current stage on the part, plus one
  status report), then that part's to-dos, then notes. The stage progression
  does not create or complete to-dos. Notes are the part's `ideas` and are
  not tasks. Glance meters are chosen with **Metrics** and read the part's
  stage. Older stage tasks already on the operation stay.
  Same composition idea as `ItemTypeDefinition.detailPanels` /
  `List.detailPanels`, applied per *item*. Panel ids migrate
  `activities`→`locations` and `itinerary`→`timeline`. Live work sessions
  (`lib/operation-work-session.ts`) stamp To Do Done, `timeLogs`, and the
  Tracking minute grid from one clock. The Log tab
  (`components/Operations/panels/OperationLogFeed.tsx`) lists those punches oldest
  first and always includes a **created** row from the operation's `createdAt`,
  including when no time has been logged. Pen colors on the log are `Task.penLinks`.
  Double-clicking a punch opens the matching Tracking block (`EntryDialog`) when
  the punch shares that block's id or start and end. _Last mapped: 2026-10-27._ See `lib/operation-types.ts`,
  `lib/operation-parts.ts`, `components/Operations/README.md`.

## §6 Next Actions / Lists — ✅/🟡
- Renamed **Lists** tab; Win98 file-manager UI — ✅
  `components/Lists/enhanced-list-view.tsx` (orchestrator) + subfolders
  (`hooks/`, `views/`, `list-content/`, `dialogs/`, `toolbar/`) + `filemanager98.css`.
  Grid entry builder: `lib/lists-grid-entries.ts`; open-target reducer: `open-target.ts`.
- Folders, drag-and-drop, smart Home lists (Daily/Weekly/Monthly To-Do + Habits),
  plus built-in singleton lists kept in `homePinned` (`lib/home-system-lists.ts`:
  Reminders, People I Know, People I follow on Instagram, People who follow me
  on Instagram, eventually, Completed, Missed Opportunities, Habits,
  the created Inventory list, affirmations, needed, notes to ingest, Parked),
  four folder views (Icons/List/Details/Cards), five list display modes — ✅.
  List **Icons** stays a wrapping flex grid until the inspector **Desktop** rocker
  is on (per open target, `lists-ui-store.listIconsDesktop`, default off). On,
  that list uses the velvet free-drag canvas (`items:${openTargetKey}`), plus
  toolbar **Auto-organize**, optional **Gravity** (`listIconsGravity`, default
  off — connection-weight springs; Reset restores the enable-time snapshot;
  **Skip to stable** settles under current `listIconsGravityField` knobs via
  time-sliced steps; **Gravity settings** gear tunes global G + source gains via
  `listIconsGravityField`, persist v9), and **PILE UP** (live willpower-style
  bounce inside the playfield box; DOM flight-layer camera follows the fall —
  no Three.js; late-sim grab/throw; after settle freeform sticks —
  drag/scroll/persist, fling wake optional; playfield freezes mid-run and
  reshapes only on real width change). Gravity and PILE UP are mutually
  exclusive at runtime. Folder icon positions are a different key. Not Task x/y.
- Custom attributes per list (reorderable), CSV import, orb icons + gallery — ✅
  (`attribute-editor.tsx`, `lib/csv.ts`, `lib/orbs-manifest.ts`,
  `lib/lists-ui-store.ts`).
- Per-folder **All Items** uncategorized pool — ✅ `lib/folder-all-items.ts`.
  Right-panel list checkboxes filter which lists appear; **Select all** /
  **Deselect all** mass-toggle those plus Uncategorized (`AllViewCheckboxFilter`).
  Inspector **List Settings** on folder All Items edits view modes on
  `__all-items__{folderId}` (no Delete / Clear / In folders / Connected lists).
  Home / global All uses the same inspector on `__all-items__root` (folder
  inclusion checkboxes in that rail). See
  [`FOLDER_ALL_ITEMS.md`](../components/Lists/FOLDER_ALL_ITEMS.md).
- **Lists panel reused outside the Lists tab** — ✅ an Operation's **To do** panel
  mounts `list-content/ListContentPanel` over a real per-operation list
  (`lib/operation-lists.ts`, filed in an **Operations** folder). Phase steps and
  to-dos filed on a part are on that list, so operation work is ordinary items
  and appears in Lists / All Items / search. A part's stage checklist and its
  notes are not list items. Older stage tasks already created stay on the list.
- Category shape — ✅ `TaskCategory`; **nested categories / sublists** — ✅
  `parentCategoryId` + `lib/list-tree.ts` (ancestor/descendant/move-cycle
  helpers), nesting rendered in `FolderTree.tsx`/`BreadcrumbNav.tsx`, per-category
  JSON export/import in `settings-dialog.tsx` (`lib/data/backup.ts`) (§6.2).
- **Connected lists** (membership, not nesting) — ✅ `List.linkedTargetListIds`
  + `Task.listMembershipExclusions` (`lib/list-links.ts`). List settings →
  **Connected lists** (`EditListDialog` / `ConnectedListsEditor`). Creating
  A→B copies existing + future source items onto B; a manual remove stays
  off (exclusion); unlink stops future auto-adds without mass-deleting.
  See [`components/Lists/LIST_LINKS.md`](../components/Lists/LIST_LINKS.md).
- **In folders** — ✅ a list may be filed in many folders (`Folder.listIds`,
  not `parentListId`). List Settings → **In folders** (`InFoldersEditor`) with
  searchable multiselect, chips, **Show nested** (inherited ancestors are
  distinct from direct filing). ~600px List Settings dialog. **Clear list**
  (Dangerous actions) removes membership on that list only; items stay in the
  universe. **Delete** the list itself also lives here, not on the inspector rail.
  See [`components/Lists/LIST_FOLDERS.md`](../components/Lists/LIST_FOLDERS.md).
- Completed view, settings, search — ✅. Search clears when the user chooses a
  Quick Access / folder-tree / Up location so they land on that folder, not the
  previous query (`chooseListsLocation`). **Missed Opportunities** is the
  too-late twin of Completed: both are real Next Actions lists
  (`na-smart-completed` / `na-smart-missed`, membership on `Task.lists`). Open
  them from the tree — the old Lists toolbar buttons are gone. Marking missed
  (`status: "missed"`) clears the row from To Do / Next Actions like complete
  does, without points or the completion popup
  (`markMissedOpportunity` in `lib/services/completion-service.ts`). Checklist
  default is one labeled **Completed** tick; extra checkbox variables are
  opt-in in List Settings → View mode settings → Checklist view mode settings.
  Details table columns are chosen in **Details view mode settings**
  (`List.detailsColumns`, independent of Spreadsheet `sheetConfig.columnIds`).
  Details has no complete/missed ticks (Checklist only); Select mode still
  overlays selection checkboxes. Name + Open stay as chrome.
  Ticking Completed opens the reflection dialog before the completion sticks.
  Default display is a reading row (status pip, not a complete checkbox).
  Per-list Default chrome is optional in View mode settings → Default view
  mode settings (`List.defaultView`; unset keeps the built-in look).
  Prebuilt view features (a labelled semantic search bar over one attribute)
  hook onto a list's Default view as filled slots (`List.defaultView.features`,
  `lib/list-view-features/`); the Lists BIMBY adds them.
- New list rows default to generic `item` (or `list.itemTypeId`); Next Actions
  still creates Tasks. List settings overlay extra/hidden detail panels and
  implied-action rules (`logAction` / `incrementHabit`).
- Points on complete — ✅ `resolveCompletionPoints()` in `lib/item-utils.ts`
  (default 1, or numeric **Points** list attribute).
- §6.5 "to schedule" as a **tag** (not category) — 🟡 tags exist (`Item.tags`,
  `lib/links.ts`); a dedicated "to schedule" tag workflow is not built.

## §7 Scheduler & Calendar — ✅/🟡
- Period funnel Always→Year→Month→Week→Day — ✅
  `components/Scheduler/enhanced-scheduler.tsx`. The switch is **Send to Scheduler**
  (`scheduleable: true` only). New lists and folders start off. A dated list, such
  as a trip itinerary, is scheduled on its own and is not sent here. A task or
  next action is not included on its own. A card **title** opens Schedule Card
  Detail across the board (work at this grain, finer periods, and open Undone);
  **Open list** jumps to Lists on that period's To do list (`To do 8/31-9/6`). The same folder also has **Done** for the period and **Undone** once it has ended.
  Home → To Do Day / Week / Month has the same **Open list**. The card body still
  schedules a selection. A past card is that Undone queue
  (Push to the current period of that size, Mark done, Dismiss, Unschedule).
  Shared selection: drag of a
  selected task schedules the whole selection (`taskIdsForDragSchedule`);
  **Deselect all** clears checks only; **Delete** / **Mark complete** act on the
  selection (complete is quiet — no popup stack). Placing a task into a real
  period bucket awards **1 point** when the assignment changes
  (`lib/schedule-credit.ts`); Eventually / Later does not.
- Calendar Month/Week/Day views — ✅ `components/Home/Plan/*` (**prospective**
  calendar; [`TEMPORAL_POLARITY.md`](TEMPORAL_POLARITY.md)). Month / week /
  day rails share `planned-tasks-sidebar.tsx` (period-planned todos +
  incomplete period habits + Lists **Next Actions** workable in that period,
  search/sort/**To Do / Habits / Next actions** toggles, period add). Day agenda
  drag from the rail **plans** at that time (`lib/plan-drag.ts` `text/plain`
  plus a live payload and pointer fallback onto `[data-plan-drop]`;
  `brain2-planned-actions` placements with notes — not events; habit
  drop does not complete). Click-drag empty minutes or toolbar **Add Plan**
  creates a planned action; click without drag still opens Add Event. Day hour
  rows are 152px. Past hours of the day agenda outline **retrospective** painted
  Tracking blocks from the active scope (same slabs as Day Log); a block crossing
  now is clipped there; future times stay clear; the outlines do not take clicks
  and never merge into plan chips. Week and
  month do not draw them. Month cells are
  compact numbered squares. A month task chip is scheduled for that day, or
  completed on a day already past (`taskOnPlanCalendarDay`). Inbox captures
  and list membership (Reminders included) do not place a chip; a date parsed
  from Inbox prose is not a schedule on the month grid, the week hours, or the
  day agenda, and it does not sit on the day rail. Optional Plan-only dark chrome (`data-plan-dark`,
  persist `brain2-plan-dark`) is a latch — default remains gray Win95. Optional
  **Gem and trinket** mode (`brain2-plan-gem-mode`, `#plan-gem-mode`) is Month
  past-days only: completed daily habits use `resolveTaskGem`, completed list
  items use `iconFor` orbs; events stay chips; default off. Edit Event
  is a bounded Win95 window (title-bar ×, Cancel + Create/Update); dirty close
  uses the house unsaved-changes guard
  (`lib/unsaved-changes.ts` + `components/ui/unsaved-changes-guard.tsx`).
- §7.3 single source of truth — 🟡 scheduling fields shared via task-store;
  panels compute filtered lists independently (`lib/item-utils.ts` helpers).
- Persisted plan text — 🟡 **append log** via `lib/append-log.ts` +
  `lib/plan-text.ts` (`dayPlan-*` / `weekPlan-*` / `monthPlan-*` JSON logs,
  persist-hub writes; unsubmitted `draft` survives refresh; **Submit plan**
  stamps writing time; List / Bulk / Latest). **Prospective** written intentions —
  not day-summary prose. A Mongo `plans` collection is
  speculation in `lib/data/mongo/`, not the storage plan.
  Plan log + `planReflection` shown in Reviews — ✅.
- §7.5 Events with linked checklist — ✅ `lib/event-links.ts` derives each linked
  task's `mustBeDoneBefore` from the event date; attach/detach a prerequisite
  checklist in `Home/Plan/event-dialog.tsx`; `agenda-grid.tsx` renders the
  "must be done before <date>" badge + multi-day/all-day banner rows. **Paste
  Events** — ✅ `paste-events-dialog.tsx` + `lib/parse-event-text.ts` turns
  unstructured itinerary text into bulk-editable calendar events.
- §7.6 Auto-scheduling — 🕓 deferred (constraint fields retained on `Task`).
- §7.7 Carry-over logic — 🟡 partial: unfinished periods that have ended are
  settled by `rollUpExpiredSchedules` (hydrate, local midnight, and when the
  window becomes visible). **Auto-push off** (default): roll up one funnel
  level — day → that week, week → that month, month → that year, year → fully
  unscheduled — without incrementing push counters. **Auto-push on**
  (`autoPush` in item detail, To Do only, not the Scheduler): push the same
  grain onto the next To Do period (week 1 unfinished → Undone for week 1 and
  `scheduledWeek` for week 2) and increment that counter; every missed step on
  the way is recorded. Prior placements stay on `schedulePlacements` for gray
  past cells, analytics, and Undone. Periods are independent. Tomorrow's stored
  date becomes Today when that date arrives. An explicit push writes the next
  period and wins. Completed and missed stay put. Day / week / month pushes
  (open-list Push, Undone Push, review carry-over, review Push, message-ingest
  ritual) record the period being left as Undone. Home → To Do on a **past**
  day / week / month lists those placements as **Undone** (Assimilate keeps the
  coarser list, Push schedules the next still-open period, Discard cancels).
  Push and assimilate do not clear the period off Home Undone. An explicit push
  and auto-push set `resolved: "pushed"` so the Scheduler queue drops that
  period; roll-up leaves it unset so the card can still triage it. A past
  card's Push assigns the current period of that size. Mark done finishes the
  task inside the period and is the action that removes it from that Undone
  list. Dismiss and Unschedule set `resolved: "clarified"` (the queue clears,
  the Undone list keeps the row, Unschedule returns the task to Always).
  Discard sets `resolved: "discarded"`. The earliest non-discarded Undone start feeds the priority date
  (`priorityDateOf`), which To Do overdue and (with no deadline) regret measure
  from.

## §8 Home Dashboard — ✅/🟡
- Tabbed dashboard (Habits/Plan/To-Do/Goals/**Tracking**) + top bar — ✅
  Header **Nav** Back/Forward (`header-nav-buttons.tsx`) walks an in-app screen
  stack (`lib/screen-history.ts`) across tabs, Lists folders, and full-page item
  detail — not only `window.history`.
  `components/Home/home-dashboard.tsx`, `app/page.tsx`.
  Global header **today's friend** (`baby-animal-nest.tsx`) is the first
  gamify beat: click the **photograph** for that friend’s details. The **chat
  button** above Gallery asks for a Stardew-style bubble (unmet **daily
  habit**, **today's To Do**, open **Next Action**, affection, or a whim). Click
  the **bubble** for the mission sheet. The task row opens item detail **over
  the sheet**. **Accept** runs until the end of the day for friend points
  (`lib/friend-reward.ts`) and a small cheer; **Decline** asks to break the
  task down, then to do the first step, then for a reason — all logged in
  Details. **Escape**, the bubble close, or a click outside dismisses without
  declining. Request and shuffle live in **Gallery**; **Details** (also the
  photograph) is the friend instrument: lace portrait, bond tubes, voice dial,
  equalizer, tabs (Today, Personality, Keepsakes, Journal), mission card, and
  list-bias beads. The **worn friend persists across refresh**
  (`brain2-friend-worn`; reads prefer `brain2-*`) and auto-changes only on **Monday**
  or when the user changes it. Returning friends may say **Hi again**. Cutout
  bytes live in IndexedDB `idb:friend_<id>`; gallery JSON holds `friend:<id>`. A **preapproved pack** (`animalsrcs/` →
  `public/friend-pack/`) seeds unnamed gallery cards you name yourself; shuffle
  picks among those cards. Gallery text fields use navy focus.
  Gallery **Remove** confirms; dismissed friends stay gone. Plan + remaining
  clock / trinkets: [`FRIEND_COMPANION.md`](FRIEND_COMPANION.md).
- **TOP strip** (large weekday + Review due + one Points tile + **Today's Progress** + screen pet + **Countdown** copies (was Days Until / Days Since; one per mark, optional Plan all-day link) + **Moon** + **Language study**). The strip is now the **Visual dashboard** of installed widget copies ([`WIDGETS_REDESIGN.md`](WIDGETS_REDESIGN.md)) — ✅
  shared by **all five** Home tabs. Equal-height tiles (caption + CRT + footer)
  flex up to 200px. Optional affirmation / weather / Next / Day lamp /
  Solar remainder / Tracking now / Night well / Harvest leftover / Inbox mill /
  Already flowing / Plan and lived (both default off). **Widget catalog** on the
  Widgets menu walks every square.
  **Moon** on the tile is an 8-bit moon and one phase voice: the name and the countdown
  share the same local day. The detail header is a photographic phase.
  Detail adds illumination, the previous
  and next major phase with local time, and a heliocentric chart of the eight
  planets as photographs at true relative size (the Moon shows only in the
  Earth zoom, at true size and distance). Under the chart, view width and time
  rate show how fast eight familiar motions cross a 1,000 px view (frozen /
  barely moving / visible motion / too fast to follow). The time rate plays
  the planet clock; **Reset to real time** restores it. Both settings persist
  in `brain2-sky-motion` (default width 3.5, real time). A Date control on the
  open detail sets the chart anchor; **Now** returns to the widget day. That
  date and any fast-forward elapsed time are not saved. The true-scale AU scene
  (log camera fed by that view width, same Kepler elements) is specified in
  [`components/Home/MOON_SKY_MOTION.md`](../components/Home/MOON_SKY_MOTION.md)
  and is not this chart.
  **Latest award** prefers a habit completion or a bonus on the widget day over a later
  inbox +1, and shows that amount and why. A +50 already on the day keeps the face.
  × asks Are you sure? before hide. The weekday plate is the clock's date.
  Overview squares follow the selected day unless **Widgets → Follow the clock**
  is on (`brain2-home-widgets` persist v9, default off). Habits, Plan, To Do,
  Goals, and Tracking stay on the selected day either way.
  Centered CRT numerals, three Habits tints, shared `--hab-crt-green`.
  All time / today / week / month share one Points tile. **Widgets** sits in
  the corner of the large weekday plate. Click a tile for a silver handheld: dark wells, the CRT figure in phosphor green, chunky keys. The plate, the dialog, and the catalog sample share one name.
  `home-overview.tsx` + `home-widgets-menu.tsx` + `home-widget-dialog.tsx` +
  `lib/home-widgets-store.ts`.
  See [`DESIGN_STYLE.md`](DESIGN_STYLE.md#depth--spacing).
- **Today's Progress** quickview (to-do fraction + habits split into done, miss, and blank) — ✅
  `daily-progress-quickview.tsx` as a hidable tile on every Home tab (meters
  in the CRT, one footer line). A miss is not a blank, and a mixed day is not one leftover.
  Detail lists undone to-do titles and habit names; each list folds with `>` shut and `^` open.
- Points stats — ✅ `components/Home/points-stats.tsx`. One hidable Points tile
  on every Home tab (all time, today, week, month). Today's footer splits habit pay,
  bonuses, and the rest. The today meter is habit points paid over the habit ceiling.
  Cards and the instrument quad still list the four periods.
- §8.4 To-Do tiers + overdue — ✅ `components/Home/ToDo/todo-panel.tsx` (the door) and `components/Home/ToDo/desk/todo-desk-panel.tsx` (the desk).
  Open rows are **assigned**; `todoMarks` adds **Required** (leads the one list,
  marked with its gem) and **Prioritized** (pinned next). The load strip shows days left,
  estimated time (all / required / required + prioritized; typed estimate or the
  sum of nested steps, whichever is larger), hours left, working hours left,
  and comfort (`lib/todo-commitment.ts`). One search at the top covers every row. Rows break into
  nested steps (`lib/todo-steps.ts`). The row trash icon deletes the task.
  **Done** also includes Operation **Working on this now** sessions as
  `worked on {name}` (`lib/operation-work-session.ts`). Past periods add
  **Undone** (`UndoneTodoSection.tsx`) for each past period a task was scheduled
  on To Do and not finished then. Periods stack independently. Push leaves the
  left period Undone. Item detail **Auto-push** (default off) continues that
  push when the period ends. Open rows show `waiting Nd` from the priority
  date (live scheduled day, or an earlier Undone start, or an earlier deadline).
- §8.7 Review entry points — ✅ header Review button with a pending badge
  **plus** a Visual dashboard **Review due** square
  (`components/Home/home-review-banner.tsx`) with Start review / Dismiss.

## §9 Habit Tracker — ✅/🟡
- Five habit types, week/day grid, daily/weekly/monthly frequency tabs,
  per-day/per-week % — ✅ `components/Home/Habits/*`, `lib/calculations.ts`,
  `lib/incremental-habits.ts`. Climb (`INCREMENTAL`) has two cadences: **weekly +**
  (goal-like target; rises Monday only after ≥4 hits last week) and **daily +**
  (log a running score; next day’s target = last log + increment, including drops).
  Completions persist as `TaskCompletion.value`. Meeting a habit goal also writes
  a `loggedAction` Done row (`lib/habit-done-log.ts`) for that day/week/month,
  carrying a derived **duration and clock window** rather than the old noon stamp.
  Daily tab **Week grade** is the mean of elapsed days' overall % after an
  optional daily curve (`gradeTolerance`: raw % that counts as 100; **0% stays 0**).
  Click the grade for a raw-vs-curved breakdown (scrollable; the CRT also shows the average week grade across every week that has a completion; notes 50-pt habits,
  the user accomplishment bonus, 75% bonuses, and the grade-lift bonuses). Optional **50% floor** from
  prioritized habits (`lib/habit-priority.ts`; toggles in the grade / Good-day
  dialogs). **Perfect output** is a second, independent
  grade: mean of each habit's elapsed-paced row % (`outputGradeTolerance`, same
  curve formula, zeros not lifted). Grid week % still uses /7, and an amount over the goal fills the other days in that week (one day at 7× the goal is 100% for the week; the column still stops at 100). Weekly, monthly, and season spans do the same, including a climb period (`incrementalSpanPercentage`). Double-click that far-right span % for the days or periods in it (`lib/habit-span-breakdown.ts`): a non-binary habit lists each period’s cell amount (the same current/target the grid prints, including over the target) because that amount is what the span percent is made of — a change from a names-only list; a yes/no habit stays the name. An in-progress span shows Running (through today, or through the last period that has started) and Total (the full span); a finished span shows Total only. Daily rows show 4+ day **week streaks**
  without changing climb bump rules. Per-habit week % and the daily-completion
  row are a thin glass thermometer by default (`percent-led-bar.tsx`) or a smaller
  numeric LED (`percent-led.tsx`; rail **Loading Bar**; tint `percentLedTint` in
  Habits Settings). Yes/No cells are recessed panel lamps (tint as on-color, not blast-white). Daily **Day View** shows today + week % only. Daily habits upsert **50 × completion
  ratio** plus a user **accomplishment bonus** when that day's raw score meets
  `accomplishmentThreshold` (default ≥80% → +50; Settings / Good days dialog), **+100 / +300**
  grade bonuses, editable lift bonuses when raw daily completion beats yesterday or rail grades beat last week, and two average bonuses (default +5 each, Habits → Settings) when raw completion is above the prior 7-day average and above the prior 30-day average (`lib/habit-points.ts`). **Good day streak** and **Good days in the last month**
  (previous 30 days at/above the threshold) sit in the Daily Habits Tab Control Panel, not in a header strip
  (`lib/habit-accomplishment.ts`). The Good days detail scores wall-clock today (the checklist’s today column), and shows yesterday plus the prior 7-day and prior 30-day raw averages against that figure, with the gap in percentage points. Under that, this week’s raw average (elapsed days, or all 7 when the week is finished) is compared with last week, this year, and every week that has data. Weekly and Monthly tabs use the same compact
  spreadsheet (weekly columns from `lib/habit-week-window.ts`, default seven weeks; monthly columns from `lib/habit-month-window.ts`), row % LEDs, period-completion footer (double-click that footer percent for the habit titles in it, `lib/habit-period-breakdown.ts`), **Span grade**
  (mean of the weeks or months on that sheet — seven weeks, this civil month, this app quarter, four weeks, or this synodic month; year so far, 12 months ending this month, or since the stored birthday, default 5 May) and **Perfect output**. Daily **New habit** is on
  the Habits Tab Control Panel on every tab. Optional Daily **heatmap** (control-bar Heatmap View rocker)
  with infinite scroll into the past, jewelry cells in the **same light metal well**
  as the checklist, a control bar (one wrapping rocker cluster: Highlight priorities, streaks, Heatmap View /
  **Day View** on Daily, **Week View** / **Month View** / **Season View** on that sheet only, **Hide Done** (persisted) / **Mask done and missed** (stored `hideCompletedAndMissed`, default off; hatches completed and missed-op cells, does not remove rows); **SORT:** sits beside the cluster; the one-line bar is abandoned because it cramped the rockers; no PRIORITY heading) above the grid, and rail rockers **Loading Bar** / **Small LEDs**, **Missed op wand** under **Exemption wand**, today as a **solid** mint fill, and noble-gas tubes for Week/Span
  grade and Perfect output (Willpower gems stay a crystal, plate pinned to the control panel
  foot with a solid **Physics** key; **New habit** matches that raised metal). Daily/Weekly/Monthly/Season sit in one **four-up** period bay. One inset gem/edit sits far left;
  the title wraps with streak/× under it; Delete is in habit settings.
  **Willpower gems:** completed daily-habit gems collect small around the plate
  all week (derived from completions); the row gem inverts while contributing;
  plate click stirs; grab/lift throws; photograph change is Settings-only.
  Add/Edit Habit lays the page out as neglect (when that banner is shown), then Priority, name, frequency, type, gem, and the remaining sections in the same scroll. A milled strip jumps to the sections that are mounted and does not hide them. **Prioritize habit** refreshes the star at once, then offers an optional why on `priorityEvents` (`reasoning`). Skip or a blank note stores none. Grades and priority weight do not read that prose.
  See
  [`components/Home/Habits/README.md`](../components/Home/Habits/README.md#daily-layout--chrome-intent).
- Shared store — ✅ `lib/habits-store.ts` persist **v27** (**v27** `showPausedHabits`; paused spans on `WeeklyTask.pauses` exempt every overlapping period and hide the habit while paused today (`lib/habit-pause.ts`); optional `shorthandName`; per-cell `TaskCompletion.changes` history with a source, newest 50 (`lib/habit-cell-history.ts`); **v23** Tracking Activity Occupancy + daily-floor link habits ensured on upgrade; **v20** exemption wand: automatic pre-creation waivers, all-nighter `logExemptions`, plus explicit `habitExemptions`; sleep-clock, next-action list, Activity Occupancy %, and daily-floor connections; sort direction; **v19** `contentRev` for titles/details/completions/overrides; hollow live maps overlay disk completions so grades keep paint; **`hideCompletedToday`** also hides exempt rows and sleep/coverage-met habits; **missed opportunity** is optional `TaskCompletion.missedOpportunity` (absence is not marked; grades, percents, streaks, gems, and points do not read it) plus `missedOpWand` and `hideCompletedAndMissed` (default false, migrate fills a missing key, no version bump); calm Willpower physics defaults; control panel width pinned compact;
  persist **v16** `habitsControlPanelWidth` / physics lab; persist **v15** (`habitSmallLeds` default on;
  persist **v14** `gradeTubeColor` /
  `outputGradeTubeColor` plasma hues for Week/Span vs Perfect output tubes;
  persist **v13** random catalog
  `WeeklyTask.gem` stamp for habits that lacked one; user-picked gems kept;
  `habitDayView` +
  `percentLoadingBar` + `percentLedTint` +
  `habitSortMode` +
  `gradeTolerance` +
  `outputGradeTolerance` + `accomplishmentThreshold` / `accomplishmentBonus` +
  priority blend toggles + heatmap/sort prefs; Home +
  Lists Daily Habits read/write the same data; v3 split legacy multi-metric climbs).
  Per-habit `WeeklyTask.gem` is a persisted catalog path or upload (not a type/category default). The catalog is every tight-cropped file in `public/gems-removebackground/`.
- §9.4 completion records keyed by ISO/local date — ✅ (`WeeklyData` keyed by
  date string). **Gap:** not a DB record; habits are `WeeklyTask`, not a unified
  `Habit` item.
- §9.5 Streaks — ✅ `lib/streaks.ts` + Data **Streaks** tab
  (`components/Analytics/behavior/StreaksWidget.tsx`); climb days use the derived target.
- **Habit time estimates** — ✅ `WeeklyTask.timeEstimate` (Add/Edit Habit →
  *Time estimate*): minutes per unit of the goal (10 min per page) or a flat length
  per completion, with an `estimated` / `definite` precision flag. `lib/habit-time-estimate.ts`
  derives the duration from the best evidence — the habit's own minutes/hours value,
  painted Tracking minutes, then the rate — and `lib/completion-window.ts` places it
  in the day. Everything assumed is flagged for confirmation (see §13).
- **Auto-fill from Tracking** — ✅ GOAL/BOOLEAN habits (daily, weekly, monthly, or season)
  can link TimeGrid **tags** (Add/Edit Habit → *Auto-fill from Tracking*) so tagged
  minutes count toward the goal with no manual entry, **or** link **Tracking Activity
  Occupancy %** (`activityOccupancyCoverage` — the same Occupancy figure Activity Time
  Grid / Week shows) for the habit’s period (editable threshold, default 75; seed:
  Log 75% of the day/week/month/season). The cell prints the real occupancy over the target
  (`printedGoalAmounts`: 90 against 70 reads 90/70). The old label cap
  (`coverageDisplayAmount`, which printed 75/75) is abandoned so the overage is
  visible. Stored percent and grades stay on the real percent. On the current period only, a second line is that occupancy divided by
  how much of the period has already passed (`lib/habit-period-pace.ts`) — the share of
  time already lived that has been logged. Goal habits can optionally draw a cell tube
  (`showGoalBar`, off unless the habit form asks for it) filled by the shown amount over
  the goal. Weekly, monthly, and season habits can also add up one daily habit across the
  days so far (`habitValueLink`, `lib/habit-value-sync.ts`). Weekly habits can also link
  **No daily habit at 0%**
  (`lib/habit-completion-source.ts`, `lib/habit-coverage-sync.ts`). Every daily habit’s
  completion for the period is above 0, or the habit is unmet. **Allow this many at 0**
  (`dailyFloorLink.allowAtZero`, optional, default 0) lets that many daily habits sit at 0.
  A missing number is 0, so an old habit still needs every daily habit above 0. Persist stays
  at 26. **Completion sources**
  are a pipeline on the habit form (`WeeklyTask.completionPipelines`, flattened to
  `WeeklyTask.completionSources`, `lib/habit-completion-trust.ts`,
  `lib/habit-completion-pipeline.ts`): the first source with an observation wins.
  An empty source is skipped. A hand-typed cell still wins. Broad types: By hand,
  Tags (the tagged-task count), Tracking tags (minutes), Tracking stats (activity
  occupancy and sleep clock), Habits stats (a set of daily, weekly, or monthly
  habits, then points: week grade, perfect output, a day’s percent or the set of
  days, a habit’s completion or the set of habits, plus the engines daily habits
  floor, daily habit total, and daily completion average — each included engine
  has a plain sentence and a live readout; a set previews names and percents.
  **Better than last week** stores which points, a previous-period compare, and
  how many must be strictly higher — default those three week points and 2 of 3 —
  on the pipeline row, `lib/habit-period-compare.ts`. A tie is not higher. It does
  not create a habit and it does not rewrite completion cells. A cell with no By
  hand source opens a read-only detail of that square instead of an editor),
  Lists (what is counted: Sent, Completed, or added this period; what the target is: this
  period’s set, the list length, or 1). List length and this period’s set share `listPeriodMeasure`: sends inside the period over the list length, frozen at the reconstructed end-of-period length once the period has closed, and the live length while it is open. The detail view shows list length, counted-in-span, and left to send, and a finished period’s length is frozen. The habit form puts completion sources above that target. List settings shows the reverse of a saved list source (habit title and role, `lib/list-habit-routes.ts`). That view is derived from the habit. It is not a field on the list. The old list modes still load: all complete,
  one complete, one added, sent this week. Sent this week is measure Sent and target this
  period’s set (8 sent and 5 unsent is 8/13). Phone whole-message keywords stay the
  **BIM Keywords** pipeline. The whole message must be the phrase. The source row
  uses that count three ways: true if one message arrives, true after a set number,
  or a logged phrase such as `read {n} pages of {bookname}` or `cleaned for {x} minutes`,
  which writes the parsed amount. `{x}` and `{minutes}` are the same kind of number as `{n}`.
  A minutes or hours phrase also paints the prior span on the habit’s tracking activity
  (`lib/habit-logged-span.ts`). No clock ends at the message time and is estimated
  (`precision` and `clockCertainty`). A trailing clock is the end; a bare clock is military,
  even when it is still ahead. A tracking link owns the cell number so the minutes are not
  added twice. With no link, the amount is written on `value`. The same message in the same
  minute counts once. A hit with no timestamp is not copied onto every period. The stored id
  for BIM Keywords stays `keywords`.
  **Daily completion average** (`dailyCompletionAverage`, `lib/habit-daily-completion-average.ts`)
  is the raw mean of each daily habit’s row percent for a Monday week (the week % column),
  or for the days of a month or season that have already happened. The habit’s goal is the
  percent that completes it. A typed cell keeps its number. Missing from the source list means off.
  **Tagged tasks**
  (`WeeklyTask.taggedTaskTag`, `lib/habit-tagged-count.ts`) counts Done tasks with that tag
  (two tagged cooking tasks in the week meet a goal of 2; a tracked activity with the tag
  files one Done line and counts once). The minute tracking-tags source is unchanged.
  Both rows share one Tracking catalog (`lib/catalog-tag.ts`, `habit-tag-catalog.tsx`).
  The count stays one normalized name (a typed name that is not in the catalog still
  counts). The minutes stay tag ids. Scoring stays split even when the chips look the same.
  When either source is on, the habit editor shows a shared legend — **Counts Done**
  (Tags / one name / each Done is 1) versus **Fills minutes** (Tracking tags / Auto-fill /
  many catalog tags) — and a both-sources status line when both are wired. Pressed chips
  carry a quiet **counts** or **minutes** mark. VIEW surfaces that wiring as catalog
  names (source detail, `HabitLinkedDetail` Counts/Minutes, quiet ·N cell hint) without
  a second editor. **Create tag** stays on the chip row; **Edit** and double-click open
  tag settings (`openTagSettings` / `TagSettingsHost` / `tag-settings-dialog`). Create-from-name
  promotes an item-only string into the catalog. A rename follows the count name and item
  tag strings that used the old name, and leaves the ids on that tag. Folding onto a tag
  that already has the name keeps that tag’s color and moves the ids onto it. Picking a
  chip on one row does not write the other field. `addTag` dedupes with `normalizeTag`;
  `removeTag` → `scrubDeletedCatalogTag` clears habit minute-links and operation
  `trackingTagIds`, and leaves `taggedTaskTag` and `Task.tags` alone. No persist bump.
  A new tracking tag can be created on the
  habit form and is a real Tracking tag. Daily tag links use that day’s minutes; weekly/monthly
  habits **sum** tagged minutes across the week or calendar month. `TaskCompletion`
  keeps `manualValue` and `trackedValue` apart, so repainting recomputes instead of
  accumulating and erasing time withdraws it; `value` stays the combined number every
  other calculation already reads. Climb/Text habits are excluded (`supportsTrackingLink`).
  An Operation can carry the same tags, so **Working on this now** paints minutes the
  habit already knows how to count. A tag pinned to a single block counts identically
  to a pen tag, and a logged sleep night feeds a Sleep-tagged habit with no sleep-specific
  code in the habit path. A list attribute type for `TrackTag` ids is design-only (not
  shipped); closest today is `Task.tags` or a `multistring` column. See §12.

## §10 Goals & Objectives — ✅/🟡
- **Objectives** — ✅ all-time aspirational directions (`Objective` entity, 26 seeded)
  that can be **prioritized per period** (day/week/month/year) with custom point
  multipliers (caps: 3/day-week-month, 5/year) and written period **reviews**.
  `Home/Goals/ObjectivesPanel.tsx` + `ObjectiveDetailDialog.tsx`.
- **Goals** — ✅ quantifiable metrics (`count|boolean|numerical`, period kinds incl.
  custom ranges) that each serve ≥1 objective. `Home/Goals/GoalsContainer.tsx`.
- **Contributions & multipliers** — ✅ tasks carry `contributesTo{Objective,Goal}Ids`;
  the global completion popup (`components/Completion/`) selects **or creates**
  objectives and goals, advances goals, and awards a
  **stacking** objective multiplier (1.5× default, or a prioritized objective's custom
  value) via `lib/goals-store.ts` (`taskObjectiveMultiplier`). A new goal from the
  popup is a year count of 1 serving the objectives selected there. **Undo** on that popup
  reopens the task (`uncompleteTask`) and drops that day's base points and any
  quick-review points; **Skip** keeps
  the completion without recording a contribution.
- **Direction in life** — ✅ `lib/objectives.ts` coverage (neglected goals, drift days)
  + `Home/Goals/DirectionReport.tsx`. Persisted in `lib/goals-store.ts` (persist v3).
- **Gap:** no **auto-progress** (a goal advancing itself from linked item/habit
  activity without the completion popup) and no **penalties** for a neglected
  goal. Progress today is written by explicit contributions; the Direction report
  only *reports* drift. This is the §10 line in the root README's gap list.

## §11 Modules — ✅ (spec §8 extension)
- User-composed dashboard **widgets** — ✅ `components/Modules/modules-panel.tsx`,
  `lib/modules-store.ts` (list-explorer, writing-prompt, random-task,
  list-summary, analytics-stat, rules).
- User-composed **workspaces** (full-screen mini-apps) — ✅ a workspace is a
  `ModuleInstance` with `kind: "workspace"` + bound `views[]`. Each view binds a
  source **list** to a presentation: editable **spreadsheet** (`SheetGrid`),
  **agenda**, **summary** (group-by + sum rollups), **randomizer** (pick-N +
  timer), **timer**, **checklist**, **gallery**, **stat**, **notes**,
  **decision-matrix**, **kanban**, **timeline**, **matcher** (link one list to
  another via `lib/book-match.ts`), **quiz**, **dashboard** (optional-inclusion
  rollup cards), plus Trip Itinerary **doc** (Docs editor), **itinerary-doc**
  (printable day blocks via `lib/itinerary-assemble.ts` / `lib/trip-itinerary.ts`),
  **trip-map** (Leaflet + Open-Meteo `lib/city-search.ts` / Photon `lib/places-search.ts`, cached in `lib/api-cache.ts`), **film-dna** (Film DNA
  Lab), **house-cleaning** (Tidy house-cleaning app), and **grad-search** (GradSearch
  program explorer — the standalone app, shadow-DOM mounted, full bundled catalog). Built/edited with `workspace/ModuleViewEditor.tsx`;
  the per-kind dispatch is `workspace/module-view-bodies.tsx`; itinerary-specific
  bodies live under `workspace/itinerary/`; Film DNA under `workspace/filmrecs/`;
  Tidy under `workspace/housecleaning/`; GradSearch under `workspace/gradsearch/`;
  rendered by
  `workspace/ModuleWorkspace.tsx` and **drag-reorderable**.
- **Templates** (`lib/module-templates.ts`) scaffold lists + attribute schemas +
  seed data + views + seeded workflows in one click: **Itinerary Creator** (Plan
  doc + printable Itinerary + Activities map + City Places + packing/pretrip
  checklists; print/export; on-Finalized workflow → **Sync to Plan**
  (`lib/module-plan-sync.ts`); older
  workspaces upgraded via `lib/itinerary-migrate.ts`), **Budget Tracker**
  (optional-inclusion rollup **dashboard**: liquid / net worth / expected spend /
  payments), **Book Tasting** (PDF→book **matcher** + **quiz** over `file`
  attributes with extracted text), **Film DNA Lab** (`film-dna` shelves /
  Watch ranking / Blend / Letterboxd import), and **House Cleaning App** (Tidy
  `house-cleaning` view), and **GradSearch** (`grad-search` explorer over the bundled
  catalog). This realizes the "custom-module platform" ambition on the unified Item model.
- **Build-from-scratch + definitions** — ✅ `ModuleBuilderDialog` offers build
  from scratch, saved **definitions**, or templates; `ModuleSettingsDialog` /
  `ModuleListsPanel` author a serializable `ModuleDefinition` stored in
  `lib/module-definitions.ts`; definitions instantiate into runnable workspaces and
  export/import via `lib/data/backup.ts`.
- **Workflow engine ("rules ACT")** — ✅ authored `WorkflowDefinition`s
  (`WorkflowBuilder`/`WorkflowStepEditor` → `lib/workflows-store.ts`) run on real
  item mutations via `lib/workflow-engine.ts`, wired through the
  `lib/workflow-hooks.ts` seam by `lib/services/item-mutation-service.ts`
  (`initWorkflowEngine` installed once on client mount in `app/page.tsx`, idempotent
  + SSR/static-export safe). Triggers (create/update/complete, attribute change,
  manual, schedule), conditions, and ordered actions.
- **Pop-out windows** — ✅ a workspace opens standalone at `/popout/?module=<id>`
  (`ModulePopoutView`, no app header/tabs); Electron uses a real `BrowserWindow` via
  `cogs:window:openModulePopout`, the browser falls back to `window.open`. Legacy
  `#popout/module/<id>` hashes still parse.
- **File / PDF attributes** — ✅ `file`/`multifile` (`FileValue`) attribute types
  (`components/Lists/attributes/**`) with PDF text extraction (`lib/file-extract.ts`
  + Electron `cogs:file:extractPdfText` / `pdf-parse`), plus catalog **Book** /
  **Flight** / Furniture / Resource / Shopping item types. Itinerary weather uses `lib/weather-client.ts`.
- **Module platform foundation (Phase 0)** — ✅ shared serializable contract in
  `lib/types.ts`: `ModuleDefinition`, `WorkflowDefinition`/`WorkflowTrigger`/
  `WorkflowAction`, and `FileValue` + `file`/`multifile` types; the dependency-free
  mutation seam in `lib/workflow-hooks.ts`.
- **Gap:** richer per-view filtering UI and a visual workflow graph are still thin.
- **Gap vs the north star** ([`MODULE_PLATFORM.md`](MODULE_PLATFORM.md)): there is
  no **module manifest**, no **bridge-grant** model, and no **install / port
  wizard** — so a module is *composed* in-app rather than *installed* from an
  arbitrary `.tsx` app. The LLM-assisted mapping step (rung 4) depends on the
  manifest landing first. Prerequisites are a single honest `Item` (§5,
  [`CANONICAL_FIELDS.md`](CANONICAL_FIELDS.md)) and one write path.
- **Violation of the Item model (partially bridged):** `module.config.houseCleaning`
  (`lib/house-cleaning.ts`) and `module.config.tripItinerary`
  (`lib/trip-itinerary.ts`) still store domain records *outside* the Item graph
  (Tidy/Trip remain the write source). **Module Lists import**
  (`lib/module-list-import.ts`) now **projects** those trees into nested lists
  and items (Tidy: Whole house → area sublists with priority, estimates, actuals,
  completed, `parentTaskId` subtasks; Trip: Itinerary → day lists). Lists, search,
  and Data can see the projection; two-way sync is still the north-star
  payoff. Field map: [`components/Lists/MODULE_LISTS.md`](../components/Lists/MODULE_LISTS.md).
  Tracked as debt, not as a pattern to copy.

## §12 Tracking / Activity Log — 🟡
- TimeGrid minute painter — ✅ `lib/time-entries.ts` (interval model) +
  `lib/time-tracking-store.ts` + `components/Home/Tracking/time-grid.tsx`; header
  **Now** opens a wide popup (`cognitive-state.tsx` → `components/header-tracking/`).
  The caption is **Recent now** or **Upcoming now**. **Current moment** (Activity,
  Location, Mood, Company, with when each was last true, plus the operation
  Working on clock, an activity-pen clock, Events, Notes, and Thought process)
  sits above the Tracking / Plan switch and is shared.
  **Update state** can extend one block through now or start a separate block
  at this minute. Tracking adds the day grid and day notes. Plan adds tasks,
  planned actions, and the day plan log. Home → Tracking stays the full desk.
  Later, Current moment may stack tracked past and planned future as rows of
  colored cards. Not built.
  Time is stored as minute-resolution intervals; **cell size** (1/5/10/15/30 min) is
  a rendering choice that never regroups stored time. Persist v4 migrates the old
  15-minute slot arrays. Cell size **1m / 5m / 10m / 15m / 30m** sits on the Time
  Grid chrome next to Day/Week/Infinite (not only in View settings); the live
  step is navy inset with a phosphor cap so the buttons show the current size.
- **Time Grid Fill** — ✅ `fill-range-control.tsx` + `empty-blocks.ts`. Defaults
  to the **longest empty (untracked) block** of the viewed day. Multiple gaps
  list **chronologically**; `<` `>` cycle them (longest is the default
  selection; arrows disabled at the ends). **Double-click** start or end for
  the clock picker. Sleep/tracked cells are not empty. Midnight wrap is one
  gap when both ends of the day are empty. View-settings **Day fill starts/ends**
  are the fallback when the day is fully untracked; a fully tracked day
  disables Fill. Week fill prefs are unchanged.
- **Now line + sunrise/sunset** — ✅ `trk-time-markers.tsx`. Red now line at the
  current minute on today; gray sunrise/sunset from Settings home location **for
  that calendar day**. Persisted per day in `lib/sun-times-store.ts`
  (`brain2-sun-times`, key `YYYY-MM-DD|lat|lng`); first write wins so historical
  rows are not overwritten with today's clock. Astronomy is `lib/sun-times.ts`.
  **Do not remove.** Day grid draws them **horizontally** across the plot (same
  clock as Plan agenda / Day Log); discrete events stay vertical ticks at the
  logged minute. Week/Infinite draw now/sun on that view's axis, looking up the
  row's date.
- **Day summary** — ✅ `tracking-day-notes.tsx` + `tracking-summaries.tsx` + `lib/day-notes-persist.ts`
  (`brain2-tracking-day-notes`). One retrospective *prose* textarea per day, not an append
  log (painted time and task actuals are retrospective too —
  [`TEMPORAL_POLARITY.md`](TEMPORAL_POLARITY.md)). An old envelope flattens to prose so existing notes are kept. Week, month,
  season (`quarter:`), and year summaries share that map and are not plan text.
  Collapsed is the Day summary legend and Expand. Expand (`notesWellExpanded`)
  opens the editor and the period switcher. Week boards also show truncated day
  summaries under each day and a week summary beneath them. Dedicated key, not
  rewritten into the huge timegrid blob per keystroke. Plain text: this profile
  wins. An envelope on either side keeps every paragraph. A failed write is
  reported in the well.
- **Day / week spans** — ✅ `components/Home/Tracking/grids/week-grid.tsx` behind a
  two-button switch on the grid, with the pen palette
  (`components/Home/Tracking/pen-palette.tsx`) shared between them so a selection
  survives the change. Optional **Infinite scroll** toggle next to Day/Week
  on the grid toolbar (not View settings) is one continuous looking: time
  left-to-right, day rows with week bands, hour labels sticky. Origin is frozen
  at mount; picking a day does not rebuild the list. Double-click a day tile
  to open that paged day; double-click a week band to open that paged week
  (`infinite-strip.tsx`, `infinite-window.ts`). Time Grid / Activity Log /
  Day Log share Habits' `.hab-view-changer` chrome.
  A week is seven columns at 15/30/60-minute cells, painting
  the same intervals into the same store and totalled by the same
  `lib/tracking-summary.ts`. A stroke stays in the column it began in; a typed
  range fills every ticked day at once (**Mon–Fri** in one press), which is what
  makes catching up on a routine practical; each column reports its own total and
  can be cleared on its own; a date heading drops back into the day view on that
  date. **Infinite zoom** — ✅ Cells / Hour / 3h / Day on that same strip
  (`infinite-strip.tsx`). Hour, 3h, and Day color the root category
  (`penAtDepth` 0). A month or a year is the Day zoom, scrolled. The week grid
  draws discrete-event ticks and opens the block editor.
- **Activity Log** — ✅ `components/Home/Tracking/tracking-activity-log.tsx`
  lists every block of the day with its times, duration, variants, title and the
  tags it feeds, shows untracked gaps as one aligned row (time, Untracked · duration,
  white note, Fill, 22px `.trk-gap-add` **+**), **Log activity** once on this tab’s `.trk-period` (Time Grid / Day Log keep the grid-rail latch next to TIME/DIV / view modes; optional name, notes, optional **Date** on start/end, **Now** inside the clock popup, and **discrete events** with one clock time that can
  start or end a state block), and **Done this day** (To Do items finished on this
  calendar day). **Place as assumed** writes a hatched block into an open gap
  (`precision: "estimated"`, `estimateOf: { kind: "done", id }`). **Confirm**
  clears `precision` on that row and on any block that is already estimated
  (Screen Time, phone ingest). Nothing stamps `estimateOf.kind === "import"`
  yet. **Find** on this view’s period bar uses `lib/tracking-search.ts`. Every row
  opens the block editor. A block may carry an optional **display name** (`TimeEntry.title`; empty
  falls back to the primary pen) and **secondary pens** (`secondaryPenIds`; older
  vaults omit this — primary only). Grid color stays the primary. Tags from every
  assigned pen feed habits / operations / goals. A block may be marked
  **assumed / reconstructed** (`TimeEntry.precision`);
  new strokes are certain.
- **Day Log** — ✅ `components/Home/Tracking/actual-day-view.tsx` with a local
  **Day \| Week** switch (default Day; not persisted). **Day** overlays the same
  painted intervals on the planned agenda (`AgendaGrid` log mode, `trackedBlocks`) —
  prospective ghosts beside retrospective paint ([`TEMPORAL_POLARITY.md`](TEMPORAL_POLARITY.md)).
  **Week** (`daylog-week.tsx`) is a compact seven-column plan-vs-tracked board for
  the week of the selected date — not Time Grid `week-grid.tsx`; period nav steps
  by week; a column date heading opens that day. An empty hour opens the Plan
  event dialog. Ghosts are the Plan — click to
  **confirm** (bridge: paint + optional notes; tasks go through `completeTask` so
  dependents unlock). Solid pen-colored blocks are Tracking; a multi-hour stretch
  in day mode is one continuous slab (title once, still clickable in every hour).
  Amber blocks are task `timeLogs`. Paint strip follows the selected day. Date
  keys are local calendar days. Agenda cards sit to the right of the time labels.
- **Tracking log** — ✅ `components/Home/Tracking/tracking-log/tracking-log-view.tsx` on the
  Home Tracking fascia (persisted with the other view keys). Local **Day \| Week**
  (default Day; not persisted; `lockDate` forces Day). **Day** is the selected
  local day’s shelves. **Week** (`tracking-log-week.tsx`) is a seven-column board
  of that week’s log lines (not Day Log agenda week, not Time Grid paint week);
  period nav steps by week; a column date heading opens that day. Composer still
  writes the selected day; Counts and Cycle stay. The composer is Event, Switch, Intake (Food / Drink / Drug), Spent, Note, and Thought process. **Spent** records an amount (integer cents on `spendAmount`; the field accepts dollars and cents such as 4.50), what it was spent on (`spendOn`, also `title`), and the source (`spendSource`: cash, card, account, person, or any short name). Empty, zero, and non-numeric amounts are refused. The Spent shelf totals the day by source and, when more than one thing was bought, by what. A spend is an Activity instant on the Spent pen (`eventKind` `spend`) and a discrete tick with the other log instants. The block editor edits the three fields. Unknown clocks have Edit and Remove.
  Under the composer, **Counts** (`brain2-count-statuses`) tallies a name (joints, days happy). Each + stores a time. An optional drug, food, or drink class also paints that intake instant. An optional keyword is saved in `brain2-log-keywords`, and `log:` of that phrase increments the count.
  Food, drink, and drugs are Activity instants with
  `intakeClass` and `eventKind` `intake.food` / `intake.drink` / `intake.drug`.
  The Food heading opens `components/Home/Tracking/tracking-log/food/food-detail-dialog.tsx`: meals and snacks, recipes, and a kitchen (fridge, pantry, spice cabinet, freezer) in `brain2-kitchen`. Calories and the face of twelve add up for accepted plates. More opens fatty acids, carbohydrate detail, vitamins, minerals, carotenoids, and amino acids. A food is searched on this device, then USDA FoodData Central, then Open Food Facts. A miss can become a saved food from a nutrition-facts link (a MyFoodData id is a USDA food). Saving a recipe does not log a meal. The Recipes tab plans a week and can open a plate that still has to be accepted. The grocery list is on the Kitchen tab. A week range shows each day's calories. Food notes for a day, week, month, and year are separate from the Tracking day summary. A keep guess uses the bought date and a typical keep time. It is a house guess, not a safety test.
  Bare intake (Intake pen, no class) sits in a short **Intake** group under
  those three. Events are other log-like instants (Text log pen and/or
  `eventKind`, no intake class); a new phrase such as left room is an Activity
  instant whose kind is the slug of the title. A location on an event reuses or
  creates a Location pen. Switch asks for an optional From, a required To, and
  a View (a real tracking scope; Activity is the default). Activity stores
  `started …` on the Switch pen plus `switchFrom` / `switchTo`. Another view
  paints that scope: To is the pen, the tick color is the destination.
  `so:` / `switch goal:` still store `objective …` on the Objective pen, in the
  same Switch list. Note is a Text log instant with no `eventKind`, on its own Notes shelf. The composer and the shelf add do not append it onto a covering block; BIM `n` still does. The composer opens on Note. Thought process is that same instant
  with `eventKind` `thought-process` (a guiding strand of this moment: why you are doing something, what you expect to do next, and how it lands — not a general note, a one-word mood, or a short activity log such as brushed teeth), shelved under Thought process. Every tracking-log instant (intake, event, note, keyword log, spend, and switch, including one painted on Location, Mood, Company, or Activity) is a vertical tick on the Time grid and a row or one-minute slab where Activity Log and Day Log already draw instants (`discrete-log-instants.ts`). A scoped switch stays on that view. Older rows are recognized from the fields they already have. A painted interval stays a block. The clock is exact unless
  Estimated or Unknown; an unknown clock is a badge, and the bot keeps the
  named minute for placement. Log lines, switch lines, and tracking-note clocks
  use `parseExpectedWhen` (a bare clock is military; ordinary inbox text is not).
  The same fields are `log:` (trailing `loc:`), `switch:`
  (`location from: home to: ralphs`, `to cleaning`, `company Carl`),
  `log categories` (a reply, not an event), `st:` / `switch task:`,
  `so:` / `switch objective:` / `switch goal:`,
  `intake:` / `intake food:` / `intake drink:` / `intake drug:`, `note:` /
  `n`, and `tp:` / `thought process:` / `log: tp:` (`eventKind`
  `thought-process`). The cycle section is hidden until
  **Enable cycle tracking** is on (View settings; `enableCycleTracking` on
  `brain2-timegrid-store`, persist v15; new stores start off; an older blob
  that omitted the key is set on without clearing other fields or
  `brain2-cycle-marks`). When on: bleeding, spotting, and ovulation toggles.
  `cycleDetailsOpen` on the same store defaults false (persist stays v15).
  While closed, the well shows only **Show cycle**, and **Hide cycle** on the
  well and on the open Cycle detail closes the latch and unmounts that dialog;
  Data → Time → Cycle phase, with
  tracking still on, shows a concealed line and **Show cycle** instead of the
  phase view.
  The phase is labeled from bleed days and ovulation marks, not a medical
  prediction. Spotting is recorded and does not change the phase. **Cycle
  detail** reads a recent-month calendar through three lenses: Clinical,
  Chinese medicine, and Esoteric, each in headed sections. Clinical then shows
  a sourced clinical page that does not change with the day; Chinese medicine adds
  its paper encyclopedia, herbs as traditional roles with no doses; Extra detail
  stays collapsed until opened; Esoteric stays
  four short sections. Cmd+F / Ctrl+F finds in the open reading. On every lens
  the four short sections are a sans overview, and the heading Physiology is
  not clipped. Extra detail starts collapsed and hides only the long library
  (**Extra detail** / **Hide extra detail**); Clinical extra detail is a cool
  sans clinical page with no seal and no five-phases plate, and Chinese
  medicine extra detail keeps the paper, seal-red accent, serif, and the
  five-phases figure. The Apple Watch note is not rendered, and the reference
  is not a diagnosis or a prescription. A marked bleed or
  ovulation day stays a solid wash of `phaseForDate`. An estimated day
  (`assessCycleDay`, basis `estimated`) is hatched, and the reading states the
  reason and confidence. Phase is derived, not stored.
- **Day summary** — ✅ `components/Home/Tracking/tracking-day-notes.tsx`. One
  retrospective description per local calendar day, plus week, month, season, and
  year summaries in the same well. Old append-log envelopes flatten to prose
  (nothing dropped). Collapsed is the Day summary legend and Expand. Expand opens
  the textarea (`notesWellExpanded` on `brain2-tracking-view-prefs`). Source of
  truth is `brain2-tracking-day-notes` (`lib/day-notes-persist.ts`). Shown under
  Time Grid, Activity Log, Day Log, and Tracking log. Week views also nest
  truncated day summaries under each day. Persist **v5** added `dayNotes` on
  the timegrid blob; that blob does not rewrite the field on each edit. The
  current timegrid persist version is **v15**. A hub pick of painted intervals cannot wipe the dedicated key;
  persist merge + vault-guard overlay copy that map back onto the timegrid blob.
  Plain summaries: this profile wins. Envelope copies keep every paragraph. A failed write
  shows **this summary is only in memory** in the well (`.trk-notes-unsaved`).
- **Consistent totals across views** — ✅ `lib/tracking-summary.ts` is the only
  place time is rolled up; Time Grid, Activity Log, Day Log and the Data
  Tracking tab all read it. Occupancy is a **union**. Pen totals respect
  `displayDepth`. `withPrecision` drops assumed blocks when Data **Include
  assumed** is off.
- Views (Activity / Location / Mood / **Company** / **Screen Time** / **iPhone
  Screen Time** / **iPhone Calls** / **iPhone Texts**) with configurable pens — ✅.
  Company is who you were with (Alone / Together / In conversation), not an
  Activity called hanging out. **Screen Time** (persist **v11**) is ActivityWatch
  meaning on its own scope (`id === "screentime"` or name "screen time"): category
  roots Work / Communication / Browsing / Media / System / Other, apps as child
  pens, AFK untracked (window ∩ not-afk). It does **not** switch `activeScopeId`
  on migrate, does not paint Activity/Location/Mood/Company, and does not embed
  aw-server. ActivityWatch only records from when its watchers run (no Apple
  Screen Time / pre-install import). A reachable sync with 0 blocks is success.
  Prefs: `brain2-screentime-prefs` (includes honest `lastSyncNote`). Sync: `lib/screentime/` +
  `window.desktop.fetchScreenTime` / loopback `/api/screentime`. Data Time
  tab **Screen Time**. Persist **v12** appends **iPhone Screen Time** (Telegram /
  AirDrop `Screen Time to Brain2.shortcut` Ask-for-app pings, estimated, no AW stamp), **iPhone Calls** (people
  pens, intervals; AirDrop `iPhone Call to Brain2.shortcut`), and **iPhone Texts** (people pens, instants; AirDrop `iPhone Text to Brain2.shortcut`) without
  switching `activeScopeId`. Phone is not Apple Screen Time / Recents / Messages
  export. New views are named inline in the palette
  (`window.prompt` does not work in Electron). Pens nest via `parentId`
  (`lib/pen-tree.ts`); **Show as** sets `displayDepth` (Exact by default). Nesting
  is retroactive. **Counts as** in pen settings is a searchable retro control with
  **Create new pen** and a collapsible color chain (this pen → parents; on a parent,
  pens that roll up to it). A pen may count as several others: `parentIds` is
  the full list, display parent first, and `parentId` stays that display parent.
  Persist **v14** copies a lone `parentId` into `parentIds`. The palette **Sort** is Recent (default), A–Z, or Tree
  (`lib/pen-sort.ts`; persist **v7** stamps `lastUsedAt` from existing paint).
  Persist **v6** added Company, parents, and depth.
- **Pen variants (sub-categorization)** — ✅ overlapping labels *inside* one pen,
  and the same ladder as counts-as. A detail of Exercise is a pen that counts as
  Exercise (Walk, Gym). Adding a detail creates or adopts that pen; nesting a
  pen adds it to the parent's detail list (`PenVariant.penId`, persist **v13**,
  `lib/pen-detail-sync.ts`). Several can still apply at once. Data drills
  children first, then Split / Reach — both include time painted on the detail
  pen itself. A same-name pen that already counts as something else is not stolen.
- **Block display name** — ✅ `TimeEntry.title` is an optional label for one
  block ("walk to the beach" on a block of *walking*). It changes what surfaces
  print, never what anything counts: rollups, tags, habits and Data all
  still read pens and tags. Blank falls back to the pen's name
  (`entryDisplayName`, `lib/time-entries.ts`), so the common case needs no typing.
- **Several pens on one block, one primary** — ✅ `TimeEntry.penId` is the
  **primary** (the color the grid draws) and `TimeEntry.secondaryPenIds` are
  extra pens over the same minutes — a red *youtube* block that is also gray
  *studying spanish*. Secondaries are **not cosmetic**: `effectiveTagIds`
  (`lib/tracked-time.ts`) unions the tags of every assigned pen
  (`assignedPenIds`), so the block reaches every habit, tag, operation and goal
  that *any* of its pens feeds, through the existing
  `tracked-time` → `habit-tracking` → `habit-tracking-sync` pipeline. No
  migration is needed: an older block simply has no `secondaryPenIds`, which
  means "primary only". UI: `components/Home/Tracking/block-editor/secondary-pens-field.tsx`
  behind **add pen color** in the block editor (`block-pen-section.tsx` shows
  only pens already on the block until then).
- **Counts as — explained, searchable, and drawn** — ✅ pen nesting. `parentId`
  is the display parent. `parentIds` is the full counts-as list, display parent
  first (`lib/pen-tree.ts`, persist **v14**):
  1. The copy now says what nesting actually does — painting still writes *this*
     pen; the grid and Data may roll it up to the parent — instead of
     implying that "Ocean Beach counts as San Diego" relabels the time.
  2. The native `<select>` is replaced by
     `components/Home/Tracking/pen-settings/pen-parent-picker.tsx`: a sunken Win95 field that
     filters as you type and offers **Create new pen…**, so a pen can be nested
     under a parent that does not exist yet.
  3. `components/Home/Tracking/pen-chain-visual.tsx` draws the chain in the
     pens' own colors — Home → Ocean Beach → San Diego — with the current pen
     marked and every node clickable through to that pen's settings. On a
     parent it also branches out every pen that counts as it. Collapsible.
  Reference: [`docs/COUNTS_AS.md`](./COUNTS_AS.md).
- **Default action format** — ✅ a pen can carry `actionFormats`, templates that
  turn a painted block into a **Done today** row: paint 1:00–1:15 of *Walking*
  and "Went for a walk" appears in To-Do Done. Templates take variables filled
  from the data (`{minutes}` `{hours}` `{duration}` `{location}` `{project}`
  `{start}` `{end}` `{name}`), and the **most specific template whose variables
  are all present wins** — so "went for an {x} minute walk at {location}" is
  used when the Location scope covers those minutes and "went for an {x} minute
  walk" when it does not. Two templates with the same placeholder count **tie
  on list order** (first listed wins); drag-to-reorder is not built yet.
  Create, retime, relocate, reproject or delete the
  block and the Done row follows; a title the user edited by hand is left
  alone. `lib/pen-action-format.ts` (pure) + `lib/pen-action-sync.ts` (store →
  `taskRepository` bridge, deterministic `pen-action-<id>` ids) +
  `components/Home/Tracking/pen-settings/pen-action-format-editor.tsx`. Separate from habit
  tag links: this names an action, tags feed a goal.
  Reference: [`docs/PEN_ACTION_FORMATS.md`](./PEN_ACTION_FORMATS.md).
- **Parallel counts-as** — ✅ `parentIds` on the pen, multiselect in
  `pen-parent-picker.tsx`. **Show as** follows the display parent only, so the
  grid keeps one color. Occupancy still counts a minute once. At Exact the
  painted pen gets the whole block; at a collapsed depth each distinct ancestor
  gets a share, and those shares sum to the block (`addSplit` in
  `lib/tracking-summary.ts`). A secondary pen still receives the full block.
  See [`docs/COUNTS_AS.md`](./COUNTS_AS.md#parallel-counts-as).
- **Find** — ✅ `lib/tracking-search.ts`. Time Grid bezel and Activity Log
  period bar (`tracking-find.tsx`) search display name, notes, project, pen,
  secondary pens, counts-as names, and action-format templates, then jump to
  the block. Data → Time → Tracking uses the same matcher
  (`components/Analytics/time/block-search.ts`).
- **Tags belong to time, not to pens** — ✅ `effectiveTagIds` (`lib/tracked-time.ts`)
  makes a block's tags the union of **every assigned pen's** standing tags (primary
  plus secondaries) and any pinned to that
  block alone (`TimeEntry.tagIds`, set from the block editor). Four hours of
  *San Diego Zoo* in the **Location** scope can count as *Exercise* without every
  zoo visit doing so, and the minutes reach habits and analytics exactly as a pen
  tag would. Data → Tracking → **By tag** → click a tag shows which pens, in
  which scopes, fed it. A block tag can be promoted to the pen ("always tag X as
  Y") from the same dialog.
- **Scopes attachable to each other** — ✅ `lib/entry-links.ts` + the **Also
  happening** section of the block editor (`components/Home/Tracking/block-editor/companion-section.tsx`).
  Clicking a block shows what every other scope says about those exact minutes and
  fills in what they are missing in one click: *Hugh's House* 1–5pm becomes *Social*
  too, with the party's guest list ticked off through the companion's variants
  without leaving the dialog. Attachments are one-offs by default and can be
  promoted to a standing `PenLink` on the source pen only, which then fires on each future
  stroke of that pen (`paintMinutes` → `applyPenLinks`). The reverse is not implied.
  Screen Time, iPhone Screen Time, iPhone Calls, and iPhone Texts appear in Also happening
  only when a block already covers the window, and then as a readout. Suggestions come from the user's own
  history of co-painting two pens, not from heuristics. **An attachment only ever
  fills minutes the other scope left blank**, so a rule can never overwrite a
  statement. Deleting a scope, pen or variant prunes the links pointing at it.
- **Tagged time feeds the habit tracker** — ✅ a daily GOAL/BOOLEAN habit carries
  a `trackingLink` (tag ids, minutes/hours, add·max·replace, optional threshold);
  minutes carrying a linked tag — from any pen, in any scope, whether the tag came
  from the pen or from that one block — land on that day's completion.
  Minutes are unioned across scopes so a doubly-tagged minute counts once.
  `lib/tracked-time.ts` (rollups) → `lib/habit-tracking.ts` (pure link math) →
  `lib/habit-tracking-sync.ts` (store bridge) → `habits-store.applyTrackedValue`.
  Tracked and manual contributions live in separate fields on `TaskCompletion`,
  so the sync is idempotent and reversible. See §9.
- **Operations → Tracking** — ✅ **Working on this now** on an operation (also
  Home → Tracking and the header Now dialog) paints a minute-accurate
  Activity block for the live session and, on stop, writes `worked on {name}`
  into To Do Done plus `timeLogs` on the operation. The block stays editable.
  Operation Settings tags are the same library habits link. See
  `lib/operation-work-session.ts`. Home → Tracking also has **Working on right
  now** for a searched pen color (`lib/pen-color-session.ts`): the timer starts
  at the current second and paints a block of that color until stop. It does
  not write a Done row and does not replace the Operations clock.
  Both clocks are open work sessions. A To Do **Session** is a planned work
  session (a name, a length, Bare minimum / Goal / Exceptional). Play on a
  line there starts this pen clock for that task or subtask. The countdown
  stays on the plan. See `components/Home/ToDo/README.md`.
  Both clocks carry **objectives for right now** (`lib/now-objective.ts`,
  `TimeEntry.nowObjectives`): a popup checklist on the live row (header now well
  and desk strips). Open rows are **Now** or **Next**. **Now** starts a stint.
  **Next** waits, and that wait does not count. **Completed** logs a line
  already finished this sitting, start unknown, not before the session began.
  Hide completed folds done rows of this sitting. A row click
  (away from the text and the checkbox) offers Delete, Save for later, and
  Attach to a task or subtask of the current activity (or a new task named from
  the objective). Save for later parks it on that task or subtask
  (`lib/unfinished-objectives-store.ts`) and takes it off this sitting, so the
  wait does not count as work. Stop, while any objective is still open, asks
  whether to save them. Yes closes and parks them on that store, and they come
  back in Next (banked minutes kept, no new stint) the next time that pen,
  task, or subtask is tracked. No closes without parking. Cancel leaves the clock running. After
  the clock stops, an optional end-of-session reflection
  (`lib/session-debrief.ts`) shows estimates against the minutes of that
  sitting, the log note, a note for the next start, a 1–5 satisfaction,
  energy, and what got in the way. Save keeps them. Skip leaves the log.
  The task stays open. Completing a task still uses the completion
  reflection. That objectives list
  mirrors onto the painted block and stays editable in the block editor. The
  pen clock's **Task** key (`components/Home/Tracking/clock-task-panel.tsx`,
  also on the header now row and the focus bar) puts one task on the minutes
  already running, marks the current step, and can open that task or step,
  add a step, finish the step, or complete the task and stop. The header name
  opens the task when one is on the clock. The painted minutes stay one block.
  Its notes, and the task's time log, say it was added from Working On Now,
  with the task and the subtasks and objectives that sitting finished. That
  block is what the item Time tab lists for the task and for a step the
  sitting is on or finished. The step's total counts that objective's worked
  minutes, and a parent's spent adds them, even when the block's own step
  tag is a different step. An open objective counts only the minutes inside
  its block. A saved actual is not added on top of those same minutes. A
  timed log counts its duration, not every minute from its start to its end.
  Minutes before any part was indicated stay on the
  ancestor. The task card's Spent list is those same rows. Not
  Home → Goals, and not the Tracking Objective pen (`so:`).
- **Sleep / wake log** — ✅ `lib/sleep-log.ts` (pure model) + `lib/sleep-store.ts`
  (`cogs-sleep-store`) + `lib/sleep-sync.ts` (derivation). Tracking no longer
  shows a **Sleep this day** / Fell asleep / Woke up form; nights are painted on
  the Time Grid, edited in the block editor, or typed in Morning Review. Storage
  is still keyed by **the morning it ended**, with signed minutes from that
  midnight, so duration is a subtraction. Clocks typed on a calendar day belong
  to that day (`placeAsleepOnDay` / `placeAwakeOnDay`): 1 AM Thursday is
  Thursday's night, 10 PM Thursday is Friday's. Filling both ends derives painted
  Sleep blocks split at midnight (stamped `generatedBy`), a deterministic Done
  row, and — through the ordinary tag path — habit minutes. Each end is marked
  **estimated** or **certain**. Morning Review still uses the noon-pivot
  `parseBedtime` against the morning you woke into.
- **Nights read off the grid** — ✅ `lib/sleep-inference.ts`. Sleep painted
  directly on the grid — anything carrying the Sleep tag, in any scope, from a pen
  tag or a block tag — is reconstructed into a night: a run touching midnight on
  each side, or a long stretch in the small hours. `resolveNights` reconciles
  stated and painted **per end**, so a typed bedtime always wins and a missing one
  is borrowed and marked estimated. Blocks the log itself generated are excluded,
  so it cannot read its own output back as evidence.
- **A night corrected from the grid** — ✅ `reconcileNightFromGrid`
  (`lib/sleep-sync.ts`) + `nightFromGeneratedBlocks` (`lib/sleep-inference.ts`).
  Derived sleep blocks are ordinary blocks: retiming, splitting or deleting one
  reads the night back out of them and corrects the log, which re-writes the Done
  row, the habit minutes and the Sleep tab — so the tracker and Data cannot
  describe the same night differently, and a grid edit is no longer silently
  reverted. The ends taken are the outermost, since a one-interval night cannot
  hold a wakeful hour; confidence is untouched, because moving a block says
  nothing about how well a time is remembered; and a log whose nights were never
  paintable is never emptied by a grid that was always silent. A `deriving` latch
  keeps the two directions from chasing each other.
- **Sleep respected app-wide** — ✅ Morning Review's time fields are a view onto
  the same log rather than a second copy (its `wakeTime` was previously write-only),
  and open pre-filled from the grid when nothing was typed. `lib/completion-window.ts`
  takes half an hour before that night's bedtime — stated, painted, or the user's
  median over the last month (`typicalSleepWindow`) — in preference to the fixed
  day anchor, says which of those it used in the basis line, and never backdates a
  window into hours the user was asleep. Settings → **Default time of day** reports
  what is actually in force. The Tracking strip offers the same derivation as a
  one-click **Fill**, rather than applying it silently.
- **Sleep analytics** — ✅ `components/Analytics/time/SleepAnalytics.tsx` (Data →
  **Sleep**), reading logged and painted nights alike: average/median duration per
  night tracked, average bedtime and wake time, the standard deviation of each end
  as a regularity measure, the **earliest and latest** bedtime and wake time with
  their dates, debt against a nightly target, a night-by-night chart on a fixed
  6 PM → noon axis, and a later-half vs earlier-half trend that declines to compare
  fewer than two nights per half. **Against the sun** times sleep onset against
  that evening's sunset and wake against that morning's sunrise (minutes before/after,
  per night plus median), from persisted per-day sun — not today's clock on every
  night. Productivity / joy around the sun is left for a later cut. Blank nights,
  estimated nights and nights read
  off the grid are each reported rather than hidden, and sleep that is not a night
  — a nap, or time running past the night as logged (`straySleep`) — is counted
  under the chart instead of being averaged in or dropped. The tab follows edits
  made to sleep blocks on the grid, since those correct the log itself.
- **Gap vs §12.2/12.4:** `TimeEntry` still differs from the spec's `LogEntry`
  (no `nextPlanned`, no structured geo, no `source` field) and is not a unified
  `log` Item — though it now has the identity, span, detail fields, midnight-crossing
  `spanId` slices, and edit surface the spec assumes. Old `tracking-store.ts` /
  slider form removed.
- **Assumed blocks from Done** — ✅ Activity Log **Done this day** can **Place
  as assumed** (`lib/estimate-proposals.ts` picks an open gap; the click writes
  the hatch). Confirm turns it into an ordinary block and leaves `estimateOf`
  so the same item is not proposed again. There is still no unattended writer
  that paints Done items, ingest, or other app evidence onto **Activity**
  without that click.
  **Screen Time** (ActivityWatch, own scope) writes estimated blocks
  stamped `generatedBy.kind === "screentime"`. Phone ingest paints **iPhone
  Screen Time / Calls / Texts** as estimated / instants without that stamp (Mac
  AW replace cannot delete them). Those already-estimated imports confirm the
  same way. Not Apple Screen Time, Recents, or Messages
  export. No Scolect import.

## §13 Rituals (reviews) — ✅
- **Rituals** — ✅ `components/Reviews/reviews.tsx` (`Rituals` / `Reviews` alias) +
  `lib/rituals.ts` + `lib/reviews-store.ts`. Day: morning (sun) + night (moon).
  Week/month/quarter/year: **Start ritual** (plan current period on
  `PeriodReview.start`) + **Review ritual** (end just-ended period on the review
  root + `endCompleted`). Carry-over, gratitude, reflection, plan text,
  `planReflection`. Available/undone list in the Rituals menu, Home **Rituals due**
  tile, and Telegram `rituals` / `reviews` board (command + in-app path per slot).
  Quarter copy is `Quarter YYYY Qn (Season)` (`lib/seasons.ts`: Q1 Spring, Q2 Summer,
  Q3 Fall, Q4 Winter), so 26 Sep 2026 reads **Quarter 2026 Q3 (Fall)**.
  Home → To Do day lens lists each rite on its calendar day (`lib/ritual-todo.ts`):
  morning and night every day, start of week on Monday, end of week on Sunday,
  start of month on the 1st, end of month on the last civil day (including Feb 29),
  season start on 1 Jan / 1 Apr / 1 Jul / 1 Oct, season end on 31 Mar / 30 Jun /
  30 Sep / 31 Dec, year start on 1 January, year end on 31 December. The week is
  the existing Monday–Sunday key, not an ISO week number. The menu still offers
  the current start all period and the just-ended review afterward; To Do does
  not repeat a rite on those later days. Week, month, and season lenses, and
  Open list, stay stored tasks.
- Period reviews (end) — ✅ same `ReviewDialog` / Telegram end walk as before;
  night for day is the same walk keyed to today (`gn`) or the prior day (`review day`
  and Header → Rituals → Night · yesterday). Unfinished rows use that period's
  ledger (`lib/ritual-unfinished.ts`), not whatever is scheduled today. **Push**
  uses the Scheduler queue (`lib/ritual-push.ts` → `pushCardWorkingQueue`) and
  the row leaves this ritual. Close saves a draft (`endCompleted: false`) and
  does not award points. Submit awards section points (default 10) plus a
  whole-ritual bonus (default 30), edited in Settings → Points → Points rules.
  Each answered longer-ritual question is a section; a photo with
  no caption counts; the stats panel does not. Night also keeps a wake-up
  reminder, what matters most tomorrow (both shown on the next morning), goals
  to focus tomorrow, and a glance at that day's time grid / day log / activity
  log in the pen colors. Week, month, season, and year add period stats and
  `PeriodReview.arc` (one reflection model; Data → Reviews reads it).
- **Star Lord Report** — ✅ `components/Reviews/StarLordReportDialog.tsx` +
  `lib/star-lord.ts` + `lib/lunar.ts` + `lib/star-lord-store.ts`. Opens from
  Header → Rituals on the local day of the new moon, the local day of the full
  moon, and the birthday in Settings → Birthday (`user-settings` persist v4).
  The same three days are the Star Lord rows on Home → To Do (`Star Lord ritual ·
  New moon`, `Full moon`, `Birthday`). The full moon is the mid-month rite;
  there is no civil 15th. An undone report stays in the Rituals menu through
  the next day and stays off that next day's To Do.
  A moon and a birthday on the same day are two rites. An undone report stays
  listed through the next day. Preparation, three ledger questions, three
  inner-alchemy questions, and a closing toward the north. Close saves a draft
  and awards nothing. Submit awards the same section points and whole-ritual
  bonus as other rituals (`ritual:star-lord:{kind}:{date}`). Telegram `rituals`
  names an open report and points at the app. The new-moon place is at home.
- **Morning ritual** — ✅ `components/Reviews/MorningReview.tsx` +
  BIM `gm` (`lib/ingest/apply-morning-gm.ts`). Unchanged flow; opened from Rituals → sun.
  `PeriodReview.morning`: all-nighter, wake/dream, affirmations, to-dos, priorities,
  required-today marks (`todoMarks`),
  habit priorities, day-plan, circumstances, best-day, gratitude; `source` labels
  text vs desktop. Partial progress + `STOP`. Surfaced on Home → To Do / Habits
  priority bands, Data → Reviews + To-do pulse.
- **Start ritual (week–year)** — ✅ `StartRitualDialog` + Telegram
  `ritual start week|month|quarter|year`: undone from last period, priorities,
  must-do, mark assigned tasks required / prioritized, intentions, plan, gratitude on `PeriodReview.start`.
- **Night / end over Telegram** — ✅ `gn` / `good night` / `night` / `ritual night`;
  `review <period>` / `ritual end <period>`; bare `review`/`ritual` opens the first
  available slot. Legacy `reviews`/`review` kept.
- **Structured "why blocked/skipped" reasons** — ✅ `BlockedReason` +
  `PeriodReview.blockedReasons` (`StoredBlockedReason`) in the carry-over step.
  **Other** stores the typed note beside the token. The same optional shape is
  asked on Scheduler and To Do **Push** (`SchedulePlacement.missReason`), on
  marking a task missed and on header-plan **Skip** when the linked task is
  still open (`Task.missReason`), and on an operation marked abandoned
  (`OperationReview.blockedReasons`; no menubar **Why missed** button). A habit
  missed-opportunity wand stores `TaskCompletion.missReason` as a string.
  Skip, close, or a blank save still does the action. Dismiss, grades, and the
  after-action form stay silent. Data → Reviews lists the dated notes
  with counts by preset token and by source (push, missed task, habit, missed
  op, ritual). Clustering is later.
- **Assumed-time confirmation** — ✅ `components/Reviews/end/AssumedTimesSection.tsx`.
  Autogenerated time data is never presented as observed: each derived value carries
  a `FieldEstimate` (`Task.estimates`, `lib/estimated-values.ts`) naming the field,
  how it was produced, and its basis. The day/week/month review lists the period's
  unconfirmed ones for correction or bulk **Confirm all as-is**
  (`lib/services/completion-time-service.ts`); the same rows expose an **est.** chip
  in Home → To Do → Done. Confirmation is sticky, so the habit sync stops re-deriving
  over a settled value.
- **Task completion review** — ✅ `CompletionDialog` (global, on every done).
  Separate from period rituals. Select or create objectives and goals, optional
  quick review: **Done at** is any date and time, **exact**, **estimated**, or
  **unknown** (`completedCertainty`; unmarked leaves the stamp; unknown keeps
  the stamp and does not treat it as the real clock). Length and start are each
  **exact / estimated / unknown** (unknown stores no minutes and no start time;
  a saved start of `known` reads as exact),
  optional 1–10 scores (expected vs
  actual difficulty, enjoyment, resistance, energy, focus, meaning), notes.
  A cleared score is removed; a save that omits a score leaves it. Agreeing
  awards **3 points + 0.1 per word** in those notes (`review:${taskId}`).
  Only that award writes the ledger row. `saveCompletionReview` /
  `lib/completion-review.ts`. Data → Reflection and Goals read that summary.
- **Task post-mortems (§13.7)** — ✅ `PostMortemDialog`, a later note from
  ritual **Reflect** or Data. Satisfaction, resistance, focus, distraction,
  and `reflectNotes` (not the quick-review notes). It does not create, revise,
  or delete the quick-review points. It does not replace the completion popup.
  Data → Reflection includes satisfaction and distraction on the feeling
  means and shows `reflectNotes` on the feelings plate and in prompt history.
  Operations have their own debrief (`addOperationReview` + `OperationPostMortemDialog`).
  Data → Operations shows mean execution, planning, and morale, the sum
  and mean of stored `hoursLogged`, and the summary / what worked / what failed
  / lessons for reports in the window. Missing scores stay out of the means.
- **Gap:** no scheduled prompting beyond the header badge.

## §14 Points, Rewards & Regret — 🟡
- Points ledger — ✅ `lib/points-store.ts` (task/habit/goal completions,
  quick review **3 + 0.1 per word** via `lib/completion-review.ts`,
  Inbox **+1 per handled idea** and **+50 when the Inbox hits 0** via
  `lib/inbox-credit.ts`, Scheduler **+1 per changed period placement** via
  `lib/schedule-credit.ts`,
  `upsertPoints` for revisable daily-habit scores, day/week/month totals + possible).
  Daily habits: 50 × that day’s completion ratio; user accomplishment bonus if that day’s raw column
  score meets `accomplishmentThreshold` (default ≥80% → +50); +100 if either Week grade or Perfect output is 75%+ that
  day, +300 if both; editable lift bonuses (default +25 each) when raw daily-habit
  completion is higher than yesterday, and when Week grade or Perfect output is higher
  than the prior full calendar week; and two more editable bonuses (default +5 each) when that day’s raw completion is above the prior 7-day average and above the prior 30-day average. Both can apply. A missing saved amount migrates to 5. 0 turns a rule off
  (`lib/habit-points.ts`, `lib/habit-accomplishment.ts`, Habits → Settings, and Settings → Points → **Points rules**).
  One popup is the catalog (`lib/points-rules.ts`). Habit settings stay and share those rows. Per-item rewards stay on the item. A missing `pointsRules` key keeps today’s default (`user-settings` persist v5). Past ledger rows stay as written, except daily habit marks and grade / accomplishment / lift bonuses, which the next habit sync already replaces. The morning-review × is a display mark, not a ledger multiplier. A daily habit pays completion ratio × the daily full mark; the habit’s own points field is the non-daily award and the stamp on a new habit.
- List completion points — ✅ `resolveCompletionPoints()` (default 1 or **Points**
  attribute).
- Objective point sources + configurable multipliers — ✅ contributing to an
  objective applies a stacking multiplier (1.5× default, or a prioritized objective's
  user-set value) via `lib/goals-store.ts` + `components/Completion/`.
  Tomorrow's goal focus (night ritual) applies its own multiplier (default 1.5×,
  Settings → Points → Points rules). If an objective multiplier is already
  above 1, the completion keeps the larger and does not multiply the two
  (`lib/goal-focus.ts`). Beat-the-clock stays inside the base. The same number
  weights friend suggestions toward those tasks.
- **Gap:** other configurable multipliers (urgency/consistency); retroactive adjustment.
- §14.4 Regret accrual — ✅ `lib/regret-store.ts` (accrues the cost of not-done
  important/overdue items; day/week/month totals) + `Analytics/RegretView.tsx`.
  Regret rows are local `YYYY-MM-DD`, same as the Data window. An old evening
  UTC key can still sit on the next civil day. Ledger equals `regretCost` for days
  written after the bridge; one stolen legacy date can stay one increment short.

## §15 Data — 🟡
**Heart of the product**, not a leftover tab: the vault of items, time, habits,
sleep, reviews, metrics, and operations is collected here, presented, analyzed,
and used to invent the next instrument. Chart → Lists (`open-in-lists.ts`) is
how a finding stays a living item, not a screenshot.
- Real charts — ✅ `components/Analytics/enhanced-analytics.tsx`: Lists **title
  bar + status bar**; interior is a **light instrument studio** (Karla, ink `#000`
  on Win95 face gray `#c0c0c0` nested wells, phosphor traces — not cream paper,
  not dark CRT). Five
  groups (Behavior / Time / Accuracy / Meta / Library).
  Views include **Observatory**, **Circadian**, **Places**, **Mood field**
  (any painted name, plus Same word / The water / Marks from the stretch
  reading — not only four pens — with wellbeing metrics still beside that),
  **Velocity**, **Cycle** (plus open-item survival), **Log** (Time group: counts
  by day and by kind, clock scatter of exact and estimated times, unknown clocks
  as a count, phase strip from bleed days and ovulation marks),
  **Cycle phase** (Time → Cycle phase: days in the shared window by phase. A
  bleed day or an ovulation mark is marked. A day with no ovulation in that
  cycle may show an estimate, labeled estimated, and is not counted as a logged
  phase. Spotting is not a phase. Not a diagnosis.),
  **Goals**, **Operations**, **Lists & areas** (size-by-items treemap + HHI),
  **Tags**, **Stages**, **Weight**, **Attributes**, **Diversity** (Shannon entropy
  + Gini + weekday/weekend), **Transitions** (Markov pen matrix + alluvial), **Spectrum**
  (autocorr / periodogram / sleep CV), plus Habits (horizon + weekday/weekend slope) /
  Tracking (**pie** + ranked rows + average-day ribbons + period filmstrip +
  up/down vs previous window + block-length violin + hour×pen small multiples
  + enlarged drill that lists and edits blocks; Untracked drills to gaps) / Sleep (weekday ridgelines) /
  Circadian (Cleveland cycle) / Cycle (age beeswarm) / Tags (UpSet) / Calibration.
  Settings still **edits** types. One remembered range (`analytics-range-store.ts`)
  — 7 / 14 / 30 / 90 **or** a custom inclusive from–to, labeled as the dates.
  Interpretive views show **n** and watermark when below `SAMPLE_FLOORS`. Empty
  charts keep the frame (`chart-frame.tsx`). Chart → Lists (`open-in-lists.ts`).
  Classical stats only (`lib/metrics.ts`, `signal-stats.ts`, `studio-plot-stats.ts`). Derived numbers use
  `~` / **est.** Every view has `ANALYTICS_TAB_HELP` plus tooltips.
- **Tracking find, grain, tags** — ✅ on Data → Time → Tracking.
  **Find blocks** (`block-search.ts` → `lib/tracking-search.ts`): a jump outlines
  the block on the period filmstrip and opens the editor; **Show matches in this
  view** reruns the Tracking measures on that set only. **Days** and **Weeks**
  strips (`grain-strips.ts`): one cell per period, colored by the pen at the
  current display depth that owned the most minutes. Overlap votes once. Empty
  days stay white. A tie keeps the earlier pen. The week strip shows when the
  window spans two Mondays. Tag bars by week (`tagWeekTrend`) and by month
  (`tag-trends.ts`, minute-union: a minute tagged in two scopes counts once).
  Hidden when the window is too short to trend (a series needs more than one
  bucket).
- **Time-context slices** — specified, not built.
  [`time-context-vision.md`](time-context-vision.md). A slice is a predicate
  over `TimeEntry`. Home versus away, alone versus with someone, and the other
  life-context pictures are not in the product. Find blocks is a word match,
  not a slice.
- **Self-tracking metrics & analytics** — ✅ `lib/metrics-store.ts` + `lib/metrics.ts`
  (classical trend/slope, Pearson correlation, change-point, context-switch counts,
  Shannon entropy, Gini, HHI, autocorrelation, periodogram, CV, survival;
  no LLM). Logger: `components/Tracking/MetricLogger.tsx`. Views: `MetricsTrends`
  (small-multiples of all five, phosphor trace), `CorrelationExplorer` (pairwise matrix),
  `ContextSwitchHeatmap`, `RegretView` (§14.4), `OvercommitmentView`,
  `Observatory` (Pearson findings + Cross-section), `DiversityView`,
  `TransitionsView`, `SpectrumView`.
- **Sleep analysis** — ✅ **Sleep** view over `lib/sleep-log.ts` /
  `lib/sleep-inference.ts`. Nightly strip; `~` estimated, **est.** read off the grid.
  Against the sun: sleep vs that evening's sunset, wake vs that morning's sunrise
  (`lib/sleep-sun.ts` + persisted `lib/sun-times-store.ts`).
- **Gap vs spec:** predictive analytics (§15.3) 🕓 deferred. CSV export not shipped.
  Custom Metrics chart builder not shipped.

## §16 AI-Readiness — 🕓
No AI features required for v1, and no analytics depend on a model
(`lib/metrics.ts` is classical statistics on purpose). Keep timestamps,
structured types, free-text fields and a generic `links` mechanism so an AI layer
can be added later.

**The one planned use of a model is a build tool, not a feature:** the module
**install / port wizard** ([`MODULE_PLATFORM.md`](MODULE_PLATFORM.md) rung 4)
calls the cheapest adequate structured-output model *once, at install time*, to
propose a manifest and a state→Item mapping for a pasted `.tsx` app. Its output
is reviewable code and JSON. The wizard still works with no model reachable (you
fill the mapping in by hand), and installed modules never call out at runtime. A
model is never in a render path or a write path.

## §17 V1 Scope & Build Order
The spec's suggested build order remains a good sequence. Export/import (§3.2)
has already landed (`lib/data/backup.ts` + Settings). The live ordering for
agents is [`PLAN_OF_ACTION.md`](PLAN_OF_ACTION.md): screens and Data honesty
first, with §5 naming debt continued in Wave 10 (title is the field of record;
persist v18 mirrors `description` and parks note prose in `body`). The module
platform still depends on that ontology, but UI style-breaks do not wait on it.

## Living application (beyond v2 spec) — 🕓
The spec describes a personal cognitive management system; the project's
ambition is a **new type of software** — a living, perfect second brain that
stays adaptable, alive, beautiful, and infinite. **Every item should be
connected and used in as many ways as possible.** **Data is the heart:**
analytics and combined analysis, visualization and stats, libraries for viewing
the rows, sources, and annotation. See "What this is trying to be" in
[`../README.md`](../README.md). Tracked here so it stays connected to the code:
- **User-defined item types/subtypes as a primary workflow.** Seam + UI exist
  (`ItemTypeDefinition`, Settings → **Manage Item Types**, Data →
  Library → **Item Types**, List Settings → **Item types** allowlist + default
  + **New type…**, `components/ItemTypes/`). New list items default to generic
  `item` (or `List.itemTypeId`). Catalog types include **Film** (`lib/film-types.ts`);
  Film DNA Films lists get `itemTypeId` / `itemTypeIds: ["film"]`. Lists →
  Quick Access → **Item Types** is one virtual list per type (including
  Operations and Computer Projects), filled from `Task.type`. Lists inspector
  **Filter types** show/hides by exact type id (All Items + multi-type lists;
  `lists-ui-store.hiddenItemTypeIdsByTarget`). Task remains the hardcoded work
  surface. Implied actions (`logAction`, `incrementHabit`) wire attribute deltas
  into Done / points / habits.
- **Dense relational network.** Richer composition of
  type ↔ category ↔ tag ↔ attribute ↔ link than today's mostly
  category-driven model. Primitives (`tags`, `links`, `attributes`) exist; the
  graph-style modeling/visualization does not.
- **Document-type items.** Notion / Google Docs–style rich-text editor as an item
  `body`/type. ✅ `Item.body` + built-in `note` type (`lib/note-types.ts` — Docs
  folder/font/status attrs), dependency-light markdown editor
  `components/Editor/RichTextEditor.tsx`, ItemDetail `"body"` panel
  `components/ItemDetail/tabs/body/BodyPanel.tsx`, and top-level **Docs** tab
  (`components/Docs/` — WYSIWYG HTML, Google Fonts, images, PDF ingest;
  helpers in `lib/doc-html.ts` / `doc-links.ts` / `pdf-to-html.ts`).
- **Spreadsheet-style grid displays.** Google Sheets–style editable grids over
  list/attribute data. ✅ `components/spreadsheet/SheetGrid.tsx` — inline cell
  editing, sticky header, frozen name column, numeric/currency column totals,
  add-row, add-column (pick on-this-list / vault attrs or create + assign-to-all),
  arrows/Tab/Enter/type-to-replace/Escape, header hide/insert without destroying
  attributes. Columns come from `lib/spreadsheet-catalog.ts` (built-ins + custom).
  Default visible extras are lean (list schema / `displayedAttributes` only;
  empty schema → Name-only) so All Items stays responsive; extras stay opt-in.
  Per-list layout on `List.sheetConfig`. Lists **Spreadsheet** display and Module
  **spreadsheet** view. See `components/Lists/SPREADSHEET.md`. Rollups
  (group-by + sum) power Module **summary** views via `lib/spreadsheet-utils.ts`.
  **Computed / formula attributes** — ✅ `lib/formula.ts` (safe expression
  evaluator: cell refs by attribute id, `+ - * / ( )`, `SUM/AVG/MIN/MAX`, no
  `eval`) drive the `"formula"` attribute type in grids + formula-aware rollups.
  Range selection, fill-drag, and per-cell `=A1` formulas also ship (`SheetGrid` v3).
  Lists **□ Fullscreen** is an in-app Win95 child window around the same grid
  (not OS fullscreen).
- **Self-tracking + analytics depth.** Track arbitrary user-defined metrics and
  analyze them (extends §12 Tracking and §15 Data).
- **Installable modules ("bring your own app").** ⛔ The end goal: any small
  `.tsx` app installs into Brain2 through a **port wizard** that maps its state
  onto Items, registers its views, and grants explicit **bridges** to Tracking /
  Habits / points / schedule / ingest — with a cheap, structured-output LLM doing
  the mapping once at install time and nothing depending on a model at runtime.
  This is what makes the second brain infinitely adaptable without forking its
  ontology: every module is a lens on the same graph, with its own feral skin.
  Contract, five laws, install ladder, manifest shape and migration order:
  [`MODULE_PLATFORM.md`](MODULE_PLATFORM.md).
- **Map and territory (general semantics as practice).** 🕓 The vault already
  keeps orders apart (est. chips, hatched assumed time, Counts-as at read time,
  plan ghosts beside solid tracking). Still to build, as Wave 13: one order on
  every derived value, extensional Data sentences, judgment copy that
  describes events, an optional is-of-identity check, description-then-inference
  reviews, a period handoff, a per-record differential, label ladders beyond
  pens, graded completion by default, and dated **formulation** items (the idea
  bank's Concept type, renamed). Sequence and done-when:
  [`ScienceandSanityBrain2.md`](ScienceandSanityBrain2.md) Part 3.

## §18 Resolved Contradictions
Reference notes; no code.

---

## Highest-leverage next steps (incremental path)

**Executable order for agents** (screens first, A’s mechanics kept, ontology
continued rather than restarted): [`PLAN_OF_ACTION.md`](PLAN_OF_ACTION.md).
UI-only ranking: [`UI_NEXT.md`](UI_NEXT.md).

Spec-facing remainder, still true, but **not** the next checkout:

1. **§5** `Item.title` is the field of record; persist v18 made `description` a
   pure title mirror and parked-note prose lives in `body`
   ([`CANONICAL_FIELDS.md`](CANONICAL_FIELDS.md)). `stage` / `lists`,
   `entropy` / `cognitiveLoad`, and `context` vs tags stay. Then one write door
   as [`archive/ARCHITECTURE_MODULARITY.md`](archive/ARCHITECTURE_MODULARITY.md) states
   (`task-store` + `taskRepository`, not a third API through
   `item-mutation-service.ts`).
2. **§11** Module **manifest** + **bridge grants**, then the install / port
   wizard, then its LLM-assisted mapping step. Tidy/Trip records write to Items
   (Wave 10) with a one-release config dual-write shim; finish dropping that
   shim and two-way Lists→module edit sync.

3. **§3** Multi-device sync beyond the manual phone hub is not built. MongoDB
   Atlas, `@brain2/core`, and Expo are speculation, not a scheduled storage
   plan. JSON backup/restore already ships; the local store stays the offline
   source of truth.
4. **§7.7** Automatic end-of-period carry-over — 🟡 partial: unfinished periods
   roll up one funnel level (`rollUpExpiredSchedules`); Reviews still offer
   per-task push-forward.
5. **§15** Predictive analytics still deferred. Category performance (**Lists &
   areas**) and cognitive-state (**Mood field**: painted names plus the
   three-part reading, not only the four starter pens and the wellbeing
   metrics) now ship as Data studio views. Honesty (sample-size, shared range, chart → Lists) shipped in Wave 1;
   the studio interior is the current house exception (title + status stay Lists).
6. **§13** Scheduled review prompts. Generic task post-mortems already ship
   (`PostMortemDialog`).
7. **Map and territory** — Wave 13, after the est. mark is the house language
   for derived values. Not the next checkout ahead of screens and honesty.
   [`ScienceandSanityBrain2.md`](ScienceandSanityBrain2.md) Part 3.
