<!-- Part of `components/README.md`. Its Sections list names every part. -->

## From Notes (Apple Notes ingest)

**From Notes** (`notes-ingest.tsx`), opened from Settings and from Lists settings (**Notes and ingest**). Reads **Notes.app on this Mac** (iCloud and On My Mac). The dialog title is **Notes on this Mac**. Electron uses `window.desktop.fetchAppleNotes`; Chrome at `http://localhost:3000` uses the same reader through `/api/notes` (loopback only). A phone browser cannot list Notes. The first run may prompt macOS Automation permission for Notes. Listing walks each Notes folder and reads titles in bulk — it does not ask Notes for the whole library at once.

Flow:

1. Pick a **date range** (dialog opens immediately; listing shows the scope instrument). Closing the dialog does **not** cancel listing — **From Notes** / **Resume Notes** / **Listing…** on that same button brings the session back. **Continue in background** is the same dismiss. **Done** or closing the finished empty screen starts a fresh period next time.
2. **Parse / skip** each note. The card shows the **title plus a content preview** (snippet fetched per card, not the whole library).
3. For each parsed note: freely edit **bulk-add** syntax (`ListName:` then items), or **Save for later ingestion**.
4. Parked notes go in an auto-created Lists folder **Mac Notes**, list **notes to ingest**, with the **full note body** (not title-only). A folder still named **iPhone Notes Ingest** is renamed to **Mac Notes** the next time a note is parked. Bulk-add writes real items onto the named lists.

Header syntax is the same rule as Quick/Bulk Add (`parsePathHeader`), so a second colon names a **new folder**: `Trip ideas: Packing:` files the items on a new **Packing** list inside a new **Trip ideas** folder. Both notes dialogs resolve destinations through `ensureCaptureTarget`, the same door Quick Add uses, so nothing is created twice.
5. Apple Note ids that were already bulk-added or parked are **skipped** on later runs (`appleNoteId` on items + `cogs-apple-notes-ingested-ids`).

Helpers: `lib/apple-notes.ts`. Native reader: `electron/apple-notes.js` + `electron/apple-notes.jxa` (modes `preview` / `snippet` / `bodies`). Local `npm run dev` also serves `/api/notes` (`scripts/notes-api.mjs`, loopback).

## Phone Notes (iPhone Notes Store)

**Phone Notes** (`iphone-notes-store.tsx`), opened from Settings and from Lists settings (**Notes and ingest**). The mobile shell still shows this button on its top bar. On My iPhone notes that never sync to this Mac: generate the signed shortcut with `npm run shortcut:iphone-notes` ([recipe](../../docs/shortcuts/dump-iphone-notes-to-brain2.md); the `.shortcut` is not in the repo, and `.wflow.json` will not import). It dumps `iphone-notes:` to the Telegram bot; Brain2 parks full bodies on Lists → **iPhone Notes Store** → **Parked** (`ensureIphoneNotesStoreDestination`). Queue: bulk-add (same header syntax as From Notes), keep parked, skip, or **Open in Lists**. Text the bot something that names no list and it parks here too, rather than replying with a picker of near-misses. Install: [`docs/shortcuts/dump-iphone-notes-to-brain2.md`](../../docs/shortcuts/dump-iphone-notes-to-brain2.md). Distinct from Mac From Notes parking (**Mac Notes** / **notes to ingest**).

## Message ingest (Telegram)

**Ingest** (`ingest-log-dialog.tsx`, under **Notes and ingest** in Settings and Lists settings) plus Settings → **Message ingest**. Phone texts with `groc`, `got milk`, `needed:`, `get:`, `plan for rn:`, activity spans, discrete events / `log:` (trailing `loc:`) / `intake:` / `intake food|drink|drug:` / `switch:` / `log categories` / `st:` / `switch task:` / `so:` / `switch goal:` / `note:` / `transit:`, `dh:` habit keywords (bare keywords are log lines), `nfc:` NFC tags (Settings → NFC tags; `nfc:ibuprofen 2` sets the count), `n …` (a point at send time), `qa:`, `habit:`, `at:`, `read: grocery list`, `lists`, `info`, `iphone-notes:` (On My iPhone Shortcut dump), and the rest of the phrase list in [`docs/MESSAGE_INGEST.md`](../../docs/MESSAGE_INGEST.md) apply through `lib/ingest/` (writes reuse desktop paths; grocery dumps pin in Telegram; bare `g` → a log line; no verb → `log:`, `inbox:` → Inbox, trailing `-i` / `-inbox` → also Inbox; send time is `message.date`). GPS / Live Location still paints Location; those points stay off this log unless **Show GPS**. `npm run phone:hub` is the always-on executor. Pairing required. Text-pipeline analytics: **Text events** / **Text spans**. Photos / PDFs / receipt OCR: [`docs/MESSAGE_INGEST.md`](../../docs/MESSAGE_INGEST.md).

## Data stores (see `lib/`)

Components read/write Zustand stores (localStorage-backed) — the offline-first
source of truth. The sync that exists is the manual phone hub
(`lib/mobile-sync.ts`, [`Mobile/README.md`](../Mobile/README.md)). MongoDB Atlas,
a shared `@brain2/core` package, and an Expo app are speculation, not the
storage plan (see `docs/SPEC_MAPPING.md` §3). Append logs
(`lib/append-log.ts`) are the shared composer for Plan period keys
(`plan-text.ts`) and Tracking day notes (`day-notes-persist.ts`). Catalog and persist versions: [`lib/README.md`](../../lib/README.md).

| Store | Used by |
|-------|---------|
| `task-store` | Lists, Scheduler, Plan, ToDo, Inbox, Modules, From Notes ingest |
| `habits-store` | Home Habits, Lists Daily Habits, Data |
| `goals-store` | Home Goals |
| `event-store` | Plan panel, Actual Day View |
| `points-store` | Points stats, completions across app |
| `time-tracking-store` | TimeGrid, Data Tracking tab |
| `reviews-store` | Reviews header, Data Reviews tab |
| `modules-store` | Modules panel |
| `item-type-store` | Item type registry (system Task/Item/Note/Operation re-seeded; catalog Book/Film/Furniture/… persist) |
| `lists-ui-store` | Lists UI prefs (folder view, icon positions, orb gallery) |

A growing pure-logic layer in `lib/` (e.g. `search`, `links`,
`graph-layout`, `calibration`, `streaks`, `plan-vs-reality`, `critical-path`,
`priority`, `needs-attention`, `decision-matrix`) and a `lib/data/` data layer
(`DataSource` sources are unwired scaffolding; JSON `backup` and `taskRepository` are live) and
`lib/services/` (completion / review / scheduling / item-mutation + implied actions) back these components.

## Notes

- Item detail lives under `components/ItemDetail/` (`ItemDetailPage` + `ItemDetailPopup`). Tabs follow the item type; generic list items are not Tasks.
- `components/Tracking/` is the metric logger. The time grid is `components/Home/Tracking/`.
- Lists module hooks live in `components/Lists/hooks/` (not top-level `hooks/`).
- See each subfolder's `README.md` for file-level detail.
