# BRAIN2

_Name history: Brain2 was formerly called **COGS**, the **Cognitively Optimizable Generative System**. See [Name history](#name-history-cogs)._

**Brain2** is meant to be a **new type of software**: a **living, perfect second
brain** — adaptable, alive, beautiful, cutting-edge, and **infinite**. Not a
to-do list with extra tabs. Not a dashboard of orphans. Not a note dump that
never leaves its folder. A single organism that can become whatever tool the
moment demands, without becoming a different product.

Two laws hold the house together:

1. **An item is captured once, then connected and used in as many ways as
   possible.** Lists, Scheduler, Tracking, Habits, Docs, Modules, Reviews, and
   search are rooms on the same graph — not separate products that happen to
   share a name. Isolation is a bug.
2. **Data is the heart** (the desk tab formerly called Analytics). It is
   analytics, analysis, visualization, stats, a library, and annotation. The
   suites read and combine all data in the vault. Spreadsheet-style libraries
   are for viewing the rows that already exist. Sources such as Instagram,
   texts, and browser history can be added and updated. Some screens exist to
   clean, annotate, correct, confirm, or otherwise fix the data. The other
   rooms still write tasks, habits, and tracking. Capture without this room is
   a filing cabinet. What already ships, and what is still planned, is
   [`components/Analytics/README.md`](components/Analytics/README.md).

A record is a **map**, not the life it describes. The miss between an order
and what came back is the **next input**. What lines up without a cause is
shown as **meaning**, and never sold as a reason. How those three ideas
perfect the house — and the laws that keep them from eating each other — is
[`docs/MAP_LOOP_MEANING.md`](docs/MAP_LOOP_MEANING.md). The work orders stay
the work orders: map
[`docs/ScienceandSanityBrain2.md`](docs/ScienceandSanityBrain2.md), meaning
[`docs/JungBrain2.md`](docs/JungBrain2.md) (essay
[`docs/jungideas.md`](docs/jungideas.md)), loop
[`docs/cyberneticsbrain2.md`](docs/cyberneticsbrain2.md). Not built yet.

It captures the full range of a person's working thoughts (reminders, to-dos,
ideas, plans, activity/feeling logs, and reflections) and organizes them into a
small number of interconnected structures — an **Inbox**, **Lists** (categories
and folders), a **Scheduler/Calendar**, **Goals**, **Habits**, **Time
Tracking**, **Modules**, **Reviews**, and **Data**. Timed reminders live
on the built-in **Reminders** list: at the chosen time the open app drops a
copy in the Inbox and, unless Text me is off, texts the paired Telegram chat.
Persistent reminders also sit on the header bell until dismissed; that popup
can schedule a new reminder as well as clear what is due. Two seeded rows —
**new moon tonight** and **full moon tonight** — sit on the bell from local
midnight of that phase day, inbox and text at 18:00 local, then recur by
lunation. **People I Know** is
another built-in list: each person keeps a birthday and standing notes, plus a
biography (full name, nicknames, an optional relation, when you met, Instagram, an address as precise
as you know, dated notes, interactions, and gift notes). How long you have known
them, and how long since you last saw them, are read from the date met and from
time together. Company time follows a pen joined to them: blocks painted with that pen are theirs.
Close, when on, keeps a Gift ideas list for them, and turning it off leaves that list.
**People I follow on Instagram** and **People who follow me on Instagram** are built-in lists too: one username is one item and can sit on both, filled from the person’s own Instagram download of followers and following. Follow-back stays blank until that side of the download is included. The detailed steps are in Settings → Import from Instagram data. Instagram’s login does not hand over those lists. Those built-in lists, and the other singleton lists the app creates for itself, stay pinned on Lists → Home. Those structures are
the skeleton. The point is that the skeleton **grows**.

The name is one word. **BRAIN2** is the all-caps mark in the header (beside today’s friend — click the photograph for their details; the chat button asks for a mission; click the bubble to accept or decline; Esc / × / outside closes the bubble), the window title, and the tab title. **Brain2** is the name in sentences. CLI env vars use that name (`BRAIN2_STRICT_PORT`, `BRAIN2_TELEGRAM_BOT_TOKEN`, `BRAIN2_FRESH`, …). A `COGS_` name for the same setting still works. Zustand persist keys, IPC channel prefixes, and CSS classes such as `.cogs-color-swatch` still use a historical `cogs` prefix so existing local data keeps working. New backups write `app: "brain2"` and still restore files that say `app: "cogs"`. The single source is [`lib/app-brand.ts`](lib/app-brand.ts).

## What this is trying to be

**Who it is for (2026-12-05).** Brain2 is no longer built for one person. The
intent is more people, starting with a trusted circle close to the owner, each
with their own vault. So nothing should be too bespoke: a name, a phrasing, a
place, or a number from one life belongs in that person's data or settings,
never in code. A new room should be a composition over items, lists, and
types that anyone can bend to their own life. How:
[`docs/PEOPLE_AND_KEYS.md`](docs/PEOPLE_AND_KEYS.md) → Trusted circle first.

What exists in this repository today is an **early, working version** of that
ambition — already usable, already dense, already not finished. The destination
is a **revolutionary personal knowledgebase and time-management instrument**:
one deeply flexible **item** primitive composing into a mathematically rich,
densely interconnected network of **types, subtypes, categories, tags,
attributes, and lists**. Those structures form a living model of your ideas,
tasks, plans, goals, next actions, habits, and routines — and they track **how
your plans actually matched reality**.

Treat Brain2 as software that is **alive**: it fills in records, compares
intention to outcome, grows new rooms, and still looks like one vintage machine
that is also a painting — phosphor and silver and pixel as motif, the house
pictures used as much as possible (a brain, a light bulb, graph nodes joined
by traces), luminous contents, and room for a motion the 90s could not
render — on a teal desktop
by default (Settings → **Desktop**; optional PCB photographs).
The chrome stays furniture. The insides stay personal.
The graph has no ceiling.

The aim is for Brain2 to do all of this at once:

- **A living perfect second brain.** Define your own item types ("Book",
  "Friend", "Project", "Idea") with custom attributes, link them together, and
  let categories, tags, and subtypes weave a dense network that mirrors how you
  actually think. The same item should schedule, paint time, feed a habit, sit
  in a module, appear in review, and chart — as many honest uses as it can
  bear.
- **Data as the heart.** Track yourself on any number of metrics, then
  collect, present, and analyze that mass of personal data so the next tool can
  be invented from it. Other tabs live in the graph; Data is where the
  graph becomes instrument.
- **A planning and reflection engine.** Built-in **daily / weekly / monthly /
  quarterly / yearly reflections** assist planning. A quarter is a calendar
  season (`Quarter 2026 Q3 (Fall)`: Q1 Spring, Q2 Summer, Q3 Fall, Q4 Winter)
  on rituals, habits, goals, plans, and analytics. The system continuously
  compares intentions against outcomes (plan-vs-reality).
- **A custom-module platform.** Users compose workspaces from their lists and
  view kinds, save them as blueprints, and keep every record an item — turning
  Brain2 into whatever tool the moment demands.
- **A place to externalize everything.** Pour every idea and consideration into
  lists — reading lists, watch lists, vacation plans, decision matrices — then
  visualize, sort, and reason over them.

**Modules today — compose, then blueprint.** Rung 0 is a workspace built from
your lists and view kinds. Rung 1 is a `ModuleDefinition`: save it, make
another instance, export and import the JSON. The rule that matters now: a
new module does not get a private database. `module.config` holds bindings,
layout, and preferences. House Cleaning (`lib/house-cleaning.ts`,
`module.config.houseCleaning`) and Trip Itinerary (`lib/trip-itinerary.ts`,
`module.config.tripItinerary`) are the two existing violations, kept as debt,
not the pattern to copy. Records that stay Items show up in Lists and
Cmd/Ctrl-K, reach the Scheduler, Habits, Tracking, points, and Data, and
can be created from a text message. **Infinite adaptability, one nervous
system:** one body that can grow organs and still be one graph. Five laws are
in force — Item is the only noun, config is layout not domain, one write door,
skins stay feral, deterministic after install. The next platform step is a
hand-written manifest (rung 2): one serializable object, written by hand.
Detail: [`docs/MODULE_PLATFORM.md`](docs/MODULE_PLATFORM.md).

**Module platform (built):** the **Modules** tab is now a full place to compose
your own tools. Beyond single-card widgets, you can build full-screen
**workspaces** — mini-apps assembled from your own lists and a layout of bound
**views** (an editable spreadsheet, agenda, rollup summaries, a gamified
randomizer, a focus timer, checklists, a gallery, notes, plus specialized
**timeline**, **matcher**, **quiz**, **dashboard**, **decision-matrix**, Trip
Itinerary **doc** / **itinerary-doc** / **trip-map**, **film-dna**, **house-cleaning**, and **grad-search** kinds).
You can author per-module **workflows** ("Zapier for your data": a trigger →
conditions → actions that run on real item mutations) and **pop a workspace
out** into its own window. One-click **templates** scaffold the lists, attribute
schemas, seed data, views, and workflows for an **Itinerary Creator**, a
**House Cleaning App** (Tidy), a **Budget Tracker**, a **Book Tasting** shelf, a
**Film DNA Lab**. **GradSearch** is the graduate-program explorer with the full catalog
inside the module. List-backed templates sit on the same `Item` / `ItemType` / attribute foundation,
so their data also flows through Lists, Scheduler, and Data. Reusable module
**definitions** (blueprints) can be saved, re-instantiated, and exported/imported.

**Later, unbuilt.** An install wizard that ports an arbitrary `.tsx` app
(rung 3), an LLM that does that mapping once at install time (rung 4), and
sharing a module as a file or URL (rung 5). A sixth workflow law — intent, dry
run, pause, and a run log (CY-10) — is specified and not built. Those sit in
the UNBUILT appendix of [`docs/MODULE_PLATFORM.md`](docs/MODULE_PLATFORM.md).

**Google Sheets–style grids (built):** list/attribute data can be edited in a
spreadsheet display (`components/spreadsheet/SheetGrid.tsx`) — inline cells,
A1 column-letter headers + a row-number gutter, click-to-sort, free-text filter,
**drag + shift-click range selection** (with a Sum/Avg/Min/Max/Count summary
bar), **row & column resize**, freeze, a **fill handle** that copies down with
relative references, currency-aware totals, add-row/add-column, and **Delete** to
clear a range — available both as a Lists display mode and as a Module view.
Lists **Spreadsheet** can open the same live grid in an in-app Win95 maximized
child window (□ Fullscreen; Esc / restore / close). Formulas come in two flavors: read-only column-level **formula** columns, and
**per-cell `=A1` formulas** (`=B2+C2`) typed into any cell. A1 evaluation +
fill-drag ref-shifting live in `lib/sheet-a1.ts` / `lib/sheet-eval.ts`; the
expression engine and cross-item formulas (`LOOKUP`/`COUNTIF`/`ROLLUP`/`IF`) in
`lib/formula.ts`.

**File & PDF attributes (built):** `file`/`multifile` attributes (`FileValue`)
attach documents to items; PDFs are text-extracted (`lib/file-extract.ts`, via an
Electron `pdf-parse` IPC handler with a graceful browser fallback) so they power
the Book Tasting matcher/quiz. Catalog **Book** (cover, pages read, implied-action
rules) and **Flight** item types also ship, plus Furniture / Resource / Shopping
starters. Itinerary weather uses Open-Meteo (`lib/weather-client.ts`).

**Second-brain & knowledge features (built):** a top-level **Docs** tab
(`components/Docs/`) — Notion/Google Docs–style WYSIWYG over `note` items (HTML
body, folders, Google Fonts, images, PDF ingest); a **global Cmd/Ctrl-K search**
palette (`components/Search/`) over all items; a consolidated **item detail**
surface (`components/ItemDetail/`) with tags, typed links, related items, a
**History** tab (append-only `lib/item-activity.ts`: one line per change, plus Working-on-now sittings), item settings from the gear, dependency-cycle refuse,
a **Clarify** key on inbox items, text lists that can become list references,
and a rich-text/markdown body (`components/Editor/`); **Set up Second Brain**
(Source/Belief item types) and full **JSON backup/restore** from the header
**Settings** dialog (`components/Settings/`); and self-tracking via a quick
**metric logger** (`components/Tracking/`).

**Planning & analytics depth (built):** the **Scheduler** adds dependency and
**Gantt/critical-path** views. **Data** is the heart of that depth. What ships
is a studio, not only a report: **calibration** (estimate vs. actual), **streaks**,
**plan-vs-reality**, **regret**, correlation, context-switch heatmaps, a
**Cross-section** density over the shared range, an **Overcommit** early-warning
(sentence + n on day-pushes + logged minutes), an **Item Types** library
(Settings still edits types), and Sources for Instagram and browser history.
The intention for the whole tab — combined suites over all vault data, plain
spreadsheet libraries, source updates, and screens that clean and annotate —
is in [`components/Analytics/README.md`](components/Analytics/README.md). **Reviews** add a morning review and per-task
**post-mortems**; and a **Focus / Just-Start** mode (`components/Focus/`) breaks
paralysis with one smallest step + a short timer. These are backed by pure logic
in `lib/` and domain `lib/services/`. JSON backup, Zod schemas, and
`taskRepository` live in `lib/data/`. The Mongo / `DataSource` files there are
unwired scaffolding. The store catalog is [`lib/README.md`](lib/README.md).

**Phone capture (built):** text **BIM** (Brain Interface Manager — you can call
him BIM for short) at the Telegram bot with short phrases
(`groc`, `store`, `got: milk`, `needed:`, `get:`, `/quicklists`, `now … | … | …`, `plan for rn:`, `currently …`, `dh:` habit
keywords, discrete events + `log:` / `intake:` / `st:` / `so:` / `transit:`, `n stuck in aisle 4` (a point at send time), `qa: pick up milk`, `habit: exercise 30`,
`at: gym`, `do:`, `to do today:`, `gm`, `review`, `gps:`,
`screen: Instagram 30m`, `call: Hedy 12m`, `text: Hedy on my way`, `iphone-notes:` from the iOS Shortcut).
Send `info` for basics, `{prefix} info` / `{prefix} commands` for one family, or
`all commands` for every keyword. They land through the same writes as the desktop. `gps:` and Live Location still paint Location; a place seen more than once (within 80 m) can be named on Data → Places, and the next pin there uses that name. Those points stay off the Message ingest log unless you **Show GPS**. Pairing stays put across a refresh. Grocery dumps
**pin** in the chat so you can read the list at the store with the laptop off.
Inbox and tracking stamps use the Telegram send time. There is no morning
autotext: `gm` runs only while `phone:hub` or the desktop poller is awake.
A message that is a list name, then one item per line (`Grocery list:` / `before carl gets home:`), files onto that list — grocery names use the store list, identical open items ask see / again / dismiss, and `before 9/12:` makes the following lines due that day.
Snap a **receipt** (OCR → check off grocery + bump pantry), a **journal page**
(deskewed PDF + searchable Docs note), or **forward a PDF**. Live 24/7 replies:
`npm run phone:hub` on a machine that stays on. Pairing lives
in Settings → Message ingest. On My iPhone Notes: generate the signed shortcut with
`npm run shortcut:iphone-notes`
([recipe](docs/shortcuts/dump-iphone-notes-to-brain2.md); the `.shortcut` is not in the repo, and `Dump iPhone Notes to Brain2.wflow.json` will not import). Text the bot something
that names no list and it parks there too, to sort in **Phone Notes** rather than
answering with a picker of near-misses. iPhone Screen Time / Calls / Texts: AirDrop [`Screen Time to Brain2.shortcut`](docs/shortcuts/Screen%20Time%20to%20Brain2.shortcut), [`iPhone Call to Brain2.shortcut`](docs/shortcuts/iPhone%20Call%20to%20Brain2.shortcut), [`iPhone Text to Brain2.shortcut`](docs/shortcuts/iPhone%20Text%20to%20Brain2.shortcut) ([install](docs/shortcuts/screen-time-to-brain2.md), [install](docs/shortcuts/iphone-calls-and-texts-to-brain2.md)). See [`docs/MESSAGE_INGEST.md`](docs/MESSAGE_INGEST.md).

**Eventual expansion** (not yet built): deeper computed-attribute editing UX on
top of the in-grid **formula** columns and cross-item rollups that already exist.
Document items / Docs are built (see above). Other messengers are not built.
Atlas is speculation, not a reason they are waiting.
A **hosted webhook** for Telegram is built on the always-on phone hub
(`BRAIN2_TELEGRAM_WEBHOOK`). Telegram **media ingest** (journal photos stored as
PDF, forwarded PDFs, receipt OCR into inventory / grocery list) is built — see
[`docs/MESSAGE_INGEST.md`](docs/MESSAGE_INGEST.md). Still open: House Cleaning
and Trip Itinerary write a private tree on `module.config.houseCleaning` and
`module.config.tripItinerary` (`lib/house-cleaning.ts`,
`lib/trip-itinerary.ts`). A one-way **Module Lists** projection already ports
Tidy chores and Trip days into nested lists
([`components/Lists/MODULE_LISTS.md`](components/Lists/MODULE_LISTS.md));
Items are not yet the write path. **Later, unbuilt:** the module install /
port wizard and its LLM mapping step (rungs 3–4, appendix of
[`docs/MODULE_PLATFORM.md`](docs/MODULE_PLATFORM.md)).

The vision above is the design constraint. **What actually runs** is recorded in the folder READMEs: stores in [`lib/README.md`](lib/README.md), the spec checklist in [`docs/SPEC_MAPPING.md`](docs/SPEC_MAPPING.md), the time grid in [`components/Home/Tracking/README.md`](components/Home/Tracking/README.md), the metric logger in `components/Tracking/` (no folder README), and Habits in [`components/Home/Habits/README.md`](components/Home/Habits/README.md). The sync that exists is the manual phone hub ([`components/Mobile/README.md`](components/Mobile/README.md)). MongoDB Atlas, `@brain2/core`, and Expo are speculation, not the storage plan.

## What this repository is today

This repository implements **Brain2 v1**, evolved toward the **"Brain2 v2"
specification** (`Cognitive_Management_System_Spec.docx`). See
[`docs/SPEC_MAPPING.md`](docs/SPEC_MAPPING.md) for a section-by-section mapping of
the spec to the code, including what is implemented, partial, or deferred.

The groundwork for the bigger vision is already visible in the data model: a
unified **`Item`** type with user-definable **types** (`ItemTypeDefinition`),
free-form **tags**, typed **links** between items, and flexible per-item/per-list
**attributes** (`lib/types.ts`). New list items default to generic **`item`**;
**Task** remains the hardcoded work surface. Catalog types (Book, Furniture,
Resource, Shopping, Flight) own their detail views, and implied actions on
types/lists can log Done activity and increment habits.

Records also fill themselves in: completing a habit derives how long it took and
where in the day it sat. That data is **labeled, never asserted** — each derived
value carries a `FieldEstimate` (`Task.estimates`, `lib/estimated-values.ts`) naming
the field and the reasoning behind it, shown as an **est.** chip in To Do → Done and
queued for confirmation in the period review. A display-only **usually ~N** glance
(median of observed `timeLogs` / unflagged `actualDuration` on the same title or
named type) sits on Working Now, Done rows, and the completion dialog — it never
rewrites `estimatedDuration`. Autogeneration stays aggressive
because correcting it is cheap and nothing pretends to be observed.

> **Documentation convention:** nearly every source file begins with a `/** ... */`
> header explaining its purpose and the spec section(s) it implements, and every
> major folder has a `README.md`. Start with this file, then `docs/SPEC_MAPPING.md`,
> then the folder README nearest the code you're reading. For look and feel,
> [`docs/DESIGN_STYLE.md`](docs/DESIGN_STYLE.md) — Lists is the desktop gold standard.
> The iOS / mobile app follows [`docs/MOBILE_STYLE.md`](docs/MOBILE_STYLE.md) and does not follow the desktop style.
> [The screen stays pleasing](docs/DESIGN_STYLE.md#the-screen-stays-pleasing) wins when a local note would make the screen ugly.
> Next work (screens first, mechanics kept): [`docs/PLAN_OF_ACTION.md`](docs/PLAN_OF_ACTION.md).
> How map, loop, and meaning join: [`docs/MAP_LOOP_MEANING.md`](docs/MAP_LOOP_MEANING.md).
> Map, orders of abstraction, and the ten-slice build: [`docs/ScienceandSanityBrain2.md`](docs/ScienceandSanityBrain2.md).
> Meaning beside the average (not built): [`docs/JungBrain2.md`](docs/JungBrain2.md).
> The miss as the next input (not built): [`docs/cyberneticsbrain2.md`](docs/cyberneticsbrain2.md) Part 3.
> For reusable components and how to thin the UI without flattening skins,
> [`docs/archive/ARCHITECTURE_MODULARITY.md`](docs/archive/ARCHITECTURE_MODULARITY.md).

---

## Tech stack

- **Next.js 15** (App Router) + **React 19**, exported as a fully static site
  (`output: "export"` → `out/`).
- **TypeScript**, **Tailwind CSS**, **shadcn/ui** (Radix-based primitives in
  `components/ui/`), **lucide-react** icons, **recharts** for Data.
- **Windows 95 skin** — global retro chrome via `app/win95.css` (`body.win95-app`),
  loaded from `app/layout.tsx` together with module skins so Next Fast Refresh
  cannot drop them. Lists adds its own Win98 file-manager layer
  (`components/Lists/filemanager98.css`). That pairing (honest beveled furniture
  + photographed orbs on velvet) is the desktop UI gold standard — see
  [`docs/DESIGN_STYLE.md`](docs/DESIGN_STYLE.md). The phone follows
  [`docs/MOBILE_STYLE.md`](docs/MOBILE_STYLE.md).
- **Zustand** stores with `persist` middleware for state, backed by the browser's
  **localStorage**. That local store is the offline-first source of truth.
  The sync that exists is the manual phone hub
  ([`components/Mobile/README.md`](components/Mobile/README.md)).
  MongoDB Atlas, a shared `@brain2/core` package, and an Expo app are
  speculation, not the storage plan — see [`docs/SPEC_MAPPING.md`](docs/SPEC_MAPPING.md) §3.
- **Electron** desktop shell (`electron/`) that serves the static export via a
  custom `app://` protocol. The same build also runs as a plain web app.

## Architecture at a glance

```
Next.js (static export, all client-side)
        │  local store via Zustand + localStorage (offline source of truth)
        │  (+ plan text keys, legacy habit import)
        ▼
out/ (HTML/CSS/JS + public assets)
        │  loaded by
        ▼
Electron main process (electron/main.js)  →  desktop window (thin shell)

Manual phone hub — Settings → Mobile Sync and /mobile pull a snapshot
(lib/mobile-sync.ts). Atlas, @brain2/core, and Expo are speculation, not this picture.
```

Most features run entirely in the renderer and read/write localStorage through
the Zustand stores in `lib/` (plus a few direct localStorage helpers for plan
text). Trip Itinerary maps and weather call Open-Meteo / Photon from the client
(`lib/city-search.ts`, `lib/weather-client.ts`, `lib/places-search.ts`, cached by
`lib/api-cache.ts`) so they work
with static `output: "export"` — there is no required API layer. The app is
**offline-first**: the local store remains the working source of truth. The sync
that exists is the manual phone hub. See
[`docs/SPEC_MAPPING.md`](docs/SPEC_MAPPING.md) §3 and
[`lib/README.md`](lib/README.md).

### Application map

```
app/page.tsx
├── Pinned mill title bar (full width): BRAIN2 caption + Nav Back/Forward + friend jewel (click → suggestion bubble) | Review | Settings gear | Names ? (while on: CODE DOCUMENTATION opens the docs reader and turns Names off) | Search | Now | now (live Working sessions only) | Inbox | Quick Add (Bulk and Plain inside; Plain default off; Cmd/Ctrl-Shift-A)   (+ Cmd/Ctrl-K search, Cmd/Ctrl-Z undo). Metrics is the wellbeing key on Current moment inside Now. Ingest, From Notes, and Phone Notes are in Settings and Lists settings.
└── Tabs
    ├── Home ────── Habits | Plan | To Do | Goals | Tracking
    ├── Lists ───── Win98 file manager (folders, lists, items, orb gallery, spreadsheet). Quick Access → Item Types is one live list per item type.
    ├── Docs ────── WYSIWYG notes (folders, fonts, images, PDF ingest)
    ├── Scheduler ─ Always → Year → Month → Week → Day funnel (+ dependency / gantt)
    ├── Operations ─ Graphic tool for a project (work, ideas, data, progress); category board hides archived; Parts + To do (Win95 command center). Computer Project is an Operation subtype with its own item-detail desk.
    ├── Modules ─── User-built mini-apps (workspaces) + dashboard widgets
    └── Data ─ heart of the house: analytics, visualization, stats, library, sources, annotation
```

Selecting a task from **Lists** (or Modules, Inbox, or global search) opens the
full-screen detail view (`components/ItemDetail/ItemDetailPage.tsx`).

Home **Tracking** is a Win95 window (navy title, photographed orb) with a
plain steel well of pen beads (**Draw** tool, default). Beads show one row
until **Expand** (right of Tree) unwraps them — the key then reads **Conceal**; **New pen** reveals the hidden creator; selected name and detail sit on
steel plates. **Erase** and **Scissors**
are radios on the far-right tools rail — they hide the pen tray (a spacer keeps
the keys docked right) and never grow a banner. A stable **tool-detail** well
beside the keys keeps how-to copy for Draw, Erase, and Scissors. **Sort** defaults to **Recent** so the pens you actually paint
float to the top (A–Z and Tree are there when you need them). It logs the day to
the **minute**. Paint the grid with colored pens (cells render at 1, 5, 10, 15 or 30
minutes over minute-accurate data), and each painted block is a real event: it can
be reopened from the grid, the **Activity Log**, or the **Day Log**, retimed,
renamed, split, or deleted. **Cmd/Ctrl-Z** reverses the last
paint, erase, edit, split, move, or fill; a stroke on the plot takes focus so
that chord is the grid's, and typing in a field keeps the browser's own undo.
**Superimpose** sits under the view-mode bar on the time grid (day, week, and
infinite) and remembers the faint second view **per active view**, including
across day changes, while paint still writes the active view. Activity Log and
Day Log stay a single view. A **day / week** switch changes the
span without changing the data: the week shows seven columns side by side, where
an unlogged day is obvious at a glance and a routine can be filled in one press —
type 9:00–17:00, tick Mon–Fri, done. Click any date heading to drop back into
that single day. **Infinite scroll** sits next to Day/Week on the
grid toolbar (not View settings): one continuous strip, time left to right,
day rows with week bands, origin stays put when you pick a day. **Zoom** on
that same strip is **Cells / Hour / 3h / Day**; Hour, 3h, and Day color the
root category. Double-click a
day tile to open that paged day; double-click a week band to open that paged
week. **1m / 5m / 10m / 15m / 30m** cell size sits on the grid chrome next to
Day/Week as a rotary amp dial. Grab it and turn clockwise for a coarser
step; scrolling the page does not change the step. The minutes sit beside
the knob. A **red now line** and **gray sunrise/sunset** mark the day plot as
horizontal lines across the hours, like Plan agenda and Day Log (do not
remove). Week and Infinite label sunrise/sunset from **that row's date** (persisted
per day), not today's clock on every row. Discrete events stay small vertical ticks at the minute they were
logged. The week grid draws those ticks and opens the block editor. An empty
hour on the Day Log week opens the Plan event dialog. **Time Grid / Activity Log / Day Log / Tracking log** share the milled
`.hab-view-changer` keys. The four sit on one row when that bay is at least 40rem wide, and otherwise two and two. A beveled gear at the end of that row opens Tracking settings. Log keywords are edited in Tracking settings (the gear). **Day Log** has a local **Day \| Week** agenda switch (default Day, not persisted): Day overlays those same painted blocks on the planned agenda as **one continuous slab** per stretch; Week is a compact seven-column plan-vs-tracked board for that week (not the Time Grid paint week; click a date heading to open that day). **Tracking log** has the same local **Day | Week** pattern for its shelves vs a seven-column log-line board (`tracking-log-week.tsx`; not the Day Log agenda week). Ghosts are the plan; solid color is tracked time; click Sleep to edit. A **day summary** — what actually happened, not the plan and not each tracking block — sits under Time Grid, Activity Log, Day Log, and Tracking log. Week boards also show a truncated day summary under each day and a week summary beneath them. Month, season, and year summaries are in that same well (Tracking has no month, season, or year grid). Gunmetal well, white textarea. Existing day notes flatten into that summary and survive reload (`cogs-tracking-day-notes` / `brain2-tracking-day-notes`, not the timegrid hub blob). If a full origin keeps a write out of storage the well says so. **Tracked** and **% of the day** are occupancy: overlapping
blocks (derived Sleep sitting on Work that was already there) count once, so a
day cannot read as more than 24 hours. Independent **views** (Activity, Location,
Mood, **Company**, **Screen Time**) each have their own pens. The Mood view takes any pen name.
Great, Good, Meh, and Low stay in the vault as starter pens, equal to any other name. The block
editor holds a three-part reading on a mood stretch (the body, the water, and the heaps); the
derived sentence is not written into notes. Company is who you were with — Alone,
Together, In conversation — not an Activity called hanging out. **Screen Time** reads a running
[ActivityWatch](https://github.com/ActivityWatch/activitywatch) server (loopback `127.0.0.1:5600`);
Brain2 is the meaning layer, not a window watcher. AFK stays untracked. ActivityWatch only records
from when its watchers run — it cannot import Apple Screen Time or anything from before install.
A successful sync with 0 blocks means AW had nothing usable yet, not a broken pipe. Settings → Screen Time
connects and syncs; Data → Time → Screen Time reports active vs untracked. Chrome history is separate: the Brain2 extension (`extensions/chrome-history`) exports each finished local day at 12:05am, saves `Downloads/Brain2 Chrome/`, and, when this app is open at localhost:3000, files it under Data → Sources → Browser. Older months stay after Chrome drops them. Pens can **nest**
(trash under Cleaning, a park under Out under Mexico); **Show as** picks how coarse
the grid and Data read. **Counts as** is a searchable picker: a pen may
count as several others (`parentIds`). `parentId` stays the display parent,
first in that list. Persist **v14** copies an old `parentId` into `parentIds`.
**Show as** colors that first chain, so the grid keeps one color. A block's
minutes count once in the day. At Exact the painted pen gets the whole block;
at a collapsed depth each distinct ancestor gets a share, and those shares sum
to the block. A secondary pen still receives the full block. A block
is **certain** unless marked assumed (hatched in the pen color; sleep **est.** is steel, not yellow);
Data can hide assumed time. **Done this day** can **Place as assumed**
(a hatched block in an open gap, `estimateOf` kind `done`). **Confirm** clears
that hatch, and the same confirm clears an import that was already estimated.
**Find** on the Time Grid bezel and the Activity Log searches display name,
notes, project, pen, secondary pens, counts-as names, action-format
templates, and a mood reading (word, body, vibe, shorthand, reframe, about-that),
then jumps to the block (`lib/tracking-search.ts`). A painted block can carry a **display name**
(defaults to the pen) and **secondary pens** whose tags still feed habits. A pen
can carry a **default action format** so a Walking block logs "Went for a walk"
into To-Do Done. A pen can also carry overlapping
**variants**, so Data shows the share of a category first and then breaks
that share down.

Data → Time → **Tracking** uses the same search as **Find blocks**. A jump
outlines the block on the period filmstrip and opens the editor. **Show matches
in this view** redraws the Tracking measures on that set only. **Days** and
**Weeks** strips give one cell per period, colored by the pen at the current
display depth that owned the most minutes (overlap votes once; empty days stay
white; a tie keeps the earlier pen). The week strip appears when the window
spans two Mondays. Tag bars run by week and by month — a minute tagged in two
scopes counts once — and stay hidden when the window is too short to trend.
Life-context slices (home versus away, alone versus with someone) are specified
in [`docs/time-context-vision.md`](docs/time-context-vision.md) and are not in
the product.

Tracking and **Habits** are connected by **tags**, which belong to *time* rather
than to pens. Tagging a pen is the shorthand for "always" — tag a "Do dishes" pen
*Cleaning* and every minute of it lands on the cleaning habit — but a single
block can carry extra tags of its own, so four hours of *San Diego Zoo* in the
Location scope can count as exercise without the next zoo visit assuming the
same. Habits count any minute carrying a linked tag, from any pen in any scope —
a daily habit for that day, a weekly or monthly habit as the sum across the period.

Opening a block also shows **what else was happening**: the other scopes' view of
those exact minutes, and one click to fill in what they are missing. Paint *Hugh's
House* from 1 to 5 and attach *Social* to it, ticking off who was at the BBQ
without leaving the dialog. Attachments are one-offs by default and can be
promoted to a standing rule on the pen; either way they only fill minutes the
other scope left blank, so nothing you already logged is overwritten.

**Sleep** is typed on the calendar day you are looking at, not "last night": 1 AM
Thursday and 10 PM Thursday both belong to Thursday. Either end is enough;
**Add stretch** logs a second pair (the 10 PM bedtime pairs with Friday's 5 AM
wake). Mark each as estimated or certain; filling both paints the stretch on the
Sleep pen (split at midnight), logs it in To-Do Done, counts toward sleep habits,
and analyzes it in Data → **Sleep**. It reads the other direction too: sleep
painted straight onto the grid is reconciled back into the log, and **editing a
derived sleep block corrects the night**. A tracking fill of 11 PM–2 AM continues
onto the next morning as one block. Those times are the app's source of truth for
your waking hours — the Morning Review still writes "last night" into the same
store, and assumed completion times stay inside the hours you were actually up.
See [`components/Home/Tracking/README.md`](components/Home/Tracking/README.md).

## Future direction

Brain2 is **offline-first and stays that way**. Highlights:

- **More people, trusted circle first.** Each person gets a vault of their own
  (`lib/user-scope.ts` already scopes storage per user). Getting a trusted
  friend onto their own vault, off the owner's Mac, is the next audience step
  (**Planned**: [`docs/PEOPLE_AND_KEYS.md`](docs/PEOPLE_AND_KEYS.md)).
- **Offline-first.** The web and desktop renderer keep a complete local store
  (Zustand + `persist`). The app does not require the network for vault data.
- **The sync that exists** is the manual phone hub: Settings → Mobile Sync and
  `/mobile` pull a snapshot (`lib/mobile-sync.ts`,
  [`components/Mobile/README.md`](components/Mobile/README.md)). There is no
  always-on multi-device engine. Telegram `npm run phone:hub` is message
  capture ([`docs/MESSAGE_INGEST.md`](docs/MESSAGE_INGEST.md)), not that sync.
  The phone-as-window plan is [`docs/PHONE_WINDOW_PLAN.md`](docs/PHONE_WINDOW_PLAN.md).
  Sync away from home, through a temporary Oracle relay until a home server
  exists, is [`docs/ORACLE_INTERIM_SYNC.md`](docs/ORACLE_INTERIM_SYNC.md) (**Planned**).
- **Speculation, not the storage plan.** MongoDB Atlas, a shared `@brain2/core`
  package, and an Expo / React Native app are not scheduled. Unwired sketches
  live under `lib/data/mongo/` and `electron/ipc/`.
- **External data** (read-only, starting with **weather** via Open-Meteo) feeds
  itinerary widgets: fetched when online, cached locally with a TTL, degrading
  gracefully offline. Deliberately **not** on the user-data sync path.
- **Phone message ingest** (Telegram first: [t.me/brain2_phone_bot](https://t.me/brain2_phone_bot))
  long-polls the Bot API from Electron or runs headless via `npm run phone:hub`
  (hydrate persist, optional webhook). Grocery dumps pin in the chat for
  laptop-off reads. Writes reuse capture/habit/tracking paths; `groc` / `read:` /
  `lists` / `info` dump data back as plain text (bare `g` is Inbox only; `-mb` / `-monkey` dumps a capture in Monkey brain; `-p` / `-plain` stores a capture as written). Text-pipeline
  tracker rows show in Data **Text events** / **Text spans**. Data → Time → **Log** counts and plots any repeated event phrase (left room) plus food, drink, and drug instants. Token is gitignored `.env.local`
  or Electron `safeStorage`. See [`docs/MESSAGE_INGEST.md`](docs/MESSAGE_INGEST.md).
- **Electron main is a thin shell**, not the source of truth. IPC and Mongo
  files under `electron/ipc/` and `lib/data/mongo/` are unwired scaffolding.
  Treating Atlas as the remote side of that scaffolding is speculation, not the
  storage plan.

## Getting started

```bash
npm install --legacy-peer-deps   # react-day-picker peer-dep needs this flag
npm run dev                      # web dev server at http://localhost:3000
npm run electron:dev             # Next dev server + Electron window
npm run electron:local           # production out/ on port 3000 + Electron (build first)
npm run build                    # static export to out/ (staged; leaves dev .next alone)
npm run electron:build           # package desktop installers into dist/
npm test                         # vitest unit + integration tests
npm run ingest                   # optional Telegram queue poller (prefer npm run phone:hub)
npm run phone:hub                # always-on Telegram executor (gitignored .env.local / BRAIN2_TELEGRAM_BOT_TOKEN)
npm run shortcut:iphone-notes    # write + sign Dump iPhone Notes to Brain2.shortcut
npm run shortcut:iphone-phone    # write + sign Screen Time / Call / Text / Location .shortcut files
npm run shortcut:iphone-location # alias of shortcut:iphone-phone (includes Location to Brain2)
npm run test:e2e                 # Playwright (Lists flows; starts dev server)
```

_Last mapped: 2026-10-29._ `electron:local` is the production window. `npm run build` writes `out/`. It compiles in `.mobile-build` (`scripts/static-export-build.mjs`) and copies `out/` back, so a Turbopack dev server can keep `.next`. `electron:local` then serves that folder on port 3000 with the same `/api` handlers as `npm run dev`, and opens Electron on `http://localhost:3000`. The first run exports `data/` with `scripts/backup-data.mjs` before it serves. Later runs skip the export. It leaves port 3000 alone when something else is already listening. `electron:dev` is still the edit loop.

`electron:dev` runs the dev server directly (not through a nested `npm run dev`)
so Ctrl-C kills it instead of orphaning a listener on port 3000. It also sets
`BRAIN2_STRICT_PORT=1`: the server stays on `http://localhost:3000` (Electron never
follows a fallback port). If a leftover **Node** process is still listening after
a crash (heap OOM / SIGABRT), the next `electron:dev` SIGTERMs that listener and
binds 3000 itself. _Last mapped: 2026-10-25_ One dev stack at a time: if a healthy brain2 server already answers `/api/health` (on 3000, or 3000–3014 without strict port), a second `dev` / `electron:dev` prints "reusing it" and starts no second Next. It stays alive as a light watcher so `concurrently -k` keeps Electron up, and it exits when the first server stops. A hung server fails the probe, so the OOM reclaim above still applies. Set `BRAIN2_ALLOW_SECOND_SERVER=1` to opt out. A dev server on any port but 3000 builds into its own gitignored `.next-<port>` folder (with its own `tsconfig.json` there), so it never overwrites the `.next` that Electron's server on 3000 uses. Two servers sharing `.next` stalled Electron (fixed 2026-12-02). A non-Node occupant still errors — then
`kill $(lsof -t -nP -iTCP:3000 -sTCP:LISTEN)`. Both `dev` and `electron:dev`
raise the Node heap to 8 GB (`--max-old-space-size=8192`); webpack’s compiler
cache is on disk in dev so a long Fast Refresh session is less likely to abort. The desktop vault is **pinned** to
`~/Library/Application Support/cogs` even though package.json `name` is
`brain2` — fully quit Electron (not just reload) after that pin lands so it
picks up the live lists/habits instead of an empty `brain2` profile.

## Repository map

| Path | What lives here | README |
|------|-----------------|--------|
| `app/` | Next.js App Router entry: layout, single page, global + Win95 CSS | [`app/README.md`](app/README.md) |
| `components/` | All React UI — modules, dialogs, shared widgets | [`components/README.md`](components/README.md) |
| `components/Home/` | Home dashboard (Habits, Plan, ToDo, Goals, Tracking) | [`components/Home/README.md`](components/Home/README.md) |
| `components/Completion/` | Global task-completion popup (select or create objectives/goals, optional time and reflections, quick-review points; Undo reopens the task) | [`components/Completion/README.md`](components/Completion/README.md) |
| `components/Lists/` | Lists file manager — orchestrator, hooks, views, dialogs (`components/Lists/README.md`) | [`components/Lists/README.md`](components/Lists/README.md) |
| `components/Docs/` | Top-level Docs tab — WYSIWYG notes over `note` items | [`components/Docs/README.md`](components/Docs/README.md) |
| `components/Scheduler/` | Period scheduling funnel + dependency/gantt views | [`components/Scheduler/README.md`](components/Scheduler/README.md) |
| `components/Operations/` | Operations — a graphic tool for any project: category board (completed/inactive hidden until Show archived), per-operation panels, Parts formulas, Lists-backed To do, item clicks open the item-detail popup over the operation, delete from Settings (Win95 command-center chrome) | [`components/Operations/README.md`](components/Operations/README.md) |
| `components/Modules/` | Composable dashboard modules + workspaces | [`components/Modules/README.md`](components/Modules/README.md) |
| `components/Analytics/` | Heart of the app: analytics, visualization, stats, library, sources, annotation | [`components/Analytics/README.md`](components/Analytics/README.md) |
| `components/ItemDetail/` | Consolidated item/task detail (page + popup; type-owned tabs + History; cycle refuse) | [`components/ItemDetail/README.md`](components/ItemDetail/README.md) |
| `components/ItemTypes/` | Manage item types (Settings + Data) | [`components/ItemTypes/README.md`](components/ItemTypes/README.md) |
| `components/Editor/` | Rich-text/markdown body editor | [`components/Editor/README.md`](components/Editor/README.md) |
| `components/Search/` | Global Cmd/Ctrl-K search palette | [`components/Search/README.md`](components/Search/README.md) |
| `components/Settings/` | Grouped index and search (You, Appearance, Points, Data, Imports, Library). Points rules opens from Automatic point allocation. Data profile (Live/Demo), window gray (design-ref gray swatches, classic `#c0c0c0` default), Bouba/Kiki corners, desktop PCB, backup/restore, Message ingest (Telegram), NFC tags, item types, Second Brain setup, manual mobile hub | [`components/Settings/README.md`](components/Settings/README.md) |
| `components/Focus/` | Just-Start anti-paralysis mode | [`components/Focus/README.md`](components/Focus/README.md) |
| `components/Mobile/` | Sideload Home + Lists shell; manual hub pull | [`components/Mobile/README.md`](components/Mobile/README.md) |
| `components/Icons/` | Shared icon system: orb picker + photographed folder icons | [`components/Icons/README.md`](components/Icons/README.md) |
| `components/Tracking/` | Metric logger (`MetricLogger.tsx`): wellbeing datapoints. Not the time grid — that folder is `components/Home/Tracking/`. | — |
| `components/Reviews/` | Rituals (header sun/moon + start/end) + post-mortems | [`components/Reviews/README.md`](components/Reviews/README.md) |
| `components/spreadsheet/` | Reusable Google-Sheets-style editable grid | [`components/spreadsheet/README.md`](components/spreadsheet/README.md) |
| `components/ui/` | shadcn/ui primitives (Button, Dialog, Tabs, …) | [`components/ui/README.md`](components/ui/README.md) |
| `lib/` | Data model types, Zustand stores, pure helpers | [`lib/README.md`](lib/README.md) |
| `lib/data/` | Live JSON backup, Zod schemas, and `taskRepository`. Mongo / `DataSource` / IPC files are unwired scaffolding (Atlas is speculation). | [`lib/README.md`](lib/README.md) · [`lib/data/mongo/README.md`](lib/data/mongo/README.md) |
| `lib/services/` | Domain services (completion, review, scheduling, item-mutation / implied actions) | — |
| `electron/` | Desktop shell: main process + preload | [`electron/README.md`](electron/README.md) |
| `docs/` | Spec mapping, **plan of action**, analytics vision (including the language-analysis intention), the map-loop-meaning join, map-and-territory philosophy, meaning-layer plan, steersman plan, module-platform north star, design style, design refs, modularity assessment, screen write-ups | [`docs/README.md`](docs/README.md) · [`docs/PLAN_OF_ACTION.md`](docs/PLAN_OF_ACTION.md) · [`docs/archive/analytics-vision/06-language.md`](docs/archive/analytics-vision/06-language.md) · [`docs/MAP_LOOP_MEANING.md`](docs/MAP_LOOP_MEANING.md) · [`docs/ScienceandSanityBrain2.md`](docs/ScienceandSanityBrain2.md) · [`docs/JungBrain2.md`](docs/JungBrain2.md) · [`docs/cyberneticsbrain2.md`](docs/cyberneticsbrain2.md) · [`docs/DESIGN_REFS.md`](docs/DESIGN_REFS.md) |
| `AGENTS.md`, `CLAUDE.md` | Coding-agent notes. `AGENTS.md` is the full note for agents other than Claude Code. `CLAUDE.md` is the short note Claude Code loads every session. It does not import the other file. | — |
| `cosmeticsandperfume/` | Personal pantry and perfume kit: priced shopping list, sortable cart page, hair mist, rice shampoo bar, glitter mist, serum, dish brick, solid perfume, shimmer oil, perfume trials, perfume experiments, laundry scents, laundry detergent, fabric softener, and a safety note. Not part of the app. | [`cosmeticsandperfume/README.md`](cosmeticsandperfume/README.md) · [`cosmeticsandperfume/plan.md`](cosmeticsandperfume/plan.md) · [`cosmeticsandperfume/cart.html`](cosmeticsandperfume/cart.html) |
| `docs/screenshots/` | PNG captures + per-screen `.txt` write-ups (status table, not a fixed count) | [`docs/screenshots/README.md`](docs/screenshots/README.md) |
| `public/` | Static assets: orb PNGs (`orbs-removebackground/`), folder photos (`folders-removebackground/`), fonts, icons, link connectors | — |
| `hooks/` | Shared React hooks (`useUndoHotkey`, `useQuickCaptureHotkey`, `useVocalConfidence`); module hooks live in subfolders (e.g. `components/Lists/hooks/`) | [`hooks/README.md`](hooks/README.md) |
| `out/` | Built static export (generated by `npm run build`; git-ignored) | — |

### Home subfolders

| Path | README |
|------|--------|
| `components/Home/Habits/` | [`README.md`](components/Home/Habits/README.md) |
| `components/Home/Plan/` | [`README.md`](components/Home/Plan/README.md) |
| `components/Home/ToDo/` | [`README.md`](components/Home/ToDo/README.md) |
| `components/Home/Goals/` | [`README.md`](components/Home/Goals/README.md) |
| `components/Home/Tracking/` | Time grid (not `components/Tracking/`, the metric logger). [`README.md`](components/Home/Tracking/README.md) |

## Data layer

Zustand stores in `lib/` persist to **localStorage**. Live keys are **`brain2-*`**; historical **`cogs-*`** keys are a lossless alias (`lib/storage-keys.ts`). The catalog, including persist versions, is [`lib/README.md`](lib/README.md). `task-store` is `brain2-task-storage` at persist **v17**. The Moon detail saves view width and time rate in `brain2-sky-motion` (real time through one year per second; **Reset to real time** restores the rate and leaves the width). Chart zoom (`lib/sky-zoom.ts`) and pause are session-only and are not in that store. A chosen date is session-only. The true-scale log camera is not built; view width does not move the glass. The settings-bar contract is [`components/Home/MOON_SKY_MOTION.md`](components/Home/MOON_SKY_MOTION.md).

Files under `data/` are this machine's vault: the persist hub, mobile sync, message ingest, and recovery backups. They are gitignored, along with PDFs and `litrefs/`. Do not commit them. `data/.gitkeep` is the only path in that folder that belongs in git.

The sync that exists is the manual phone hub ([`components/Mobile/README.md`](components/Mobile/README.md)). MongoDB Atlas, `@brain2/core`, and Expo are speculation, not the storage plan ([`docs/SPEC_MAPPING.md`](docs/SPEC_MAPPING.md) §3).

Plan free-text and the other non-store keys are in that same catalog. Optional Plan-only dark chrome latches `brain2-plan-dark` (`1`/`0`); default stays gray Win95.

## Status vs. the v2 spec (summary)

Folder READMEs are the behavior record. This section is orientation.

**Implemented in some form:** Inbox (Walk from the caret or Walk selected, with the stored door — BIM, Quick Add, Bulk Add, From notes, Phone Notes, or Scheduled — under the walk subtitle when the idea has one, + rename/discard + recent lists + Clarify plates assigned lists by folder and double-click previews a list + +1/+50 points + Select all / Select N / Select unsorted + Dated/Bare slice + a search field pinned on the list, where those actions use the rows in view + Apply list (`folder: all` / `all folder` adds that folder’s All Items and keeps other lists) / due / merge / File / Transfer to log (rows leave on the click; one later write at each idea's original `createdAt`, the inbox arrival, which clarify, file, edit, and bulk edit also keep; clipped duration and clock chips restored; a failed write puts the rows back) / Monkey brain / bulk edit / mark completed (`f`, checked ideas or the idea on the clarify sheet; one undo) / delete + pencil and trash on row hover, with the foot kept fully in view; more than 100 open revisit ideas add today's To Do **process inbox information** with Auto-push on) / Quick Add / Bulk Add (colon paths `list: item` /
`folder: list: item` create the list, including a name that ends in a number such as `brain2`; `folder: all: item` files on that folder's All Items; a leading `log:` or `thought process:` / `tp:` is the tracking log and the Log or Thought Process list in the Tracking folder (never Inbox); a date, time, duration, or priority stays in the title; **Plain** or `-p` / `-plain` stores the line as written; optional skip clarification; a successful write shows a floating bottom-right added confirmation (inset, X, 1 minute, survives dialog close) naming where it went; a list created this way is not sent to the Scheduler) / **From Notes** (this Mac: Apple Notes via Electron or localhost hub; close the dialog while listing — reopen to return) / **Phone Notes** (`npm run shortcut:iphone-notes`, [recipe](docs/shortcuts/dump-iphone-notes-to-brain2.md); the signed `.shortcut` is not in the repo → Telegram `iphone-notes:` → iPhone Notes Store) — both notes dialogs bulk-add with the same `Folder: List:` headers, so a second colon creates a new folder by name; **Lists** board with
Win98-style folders, custom attributes, orb icons, CSV import, and per-folder All
Items; Scheduler period funnel (Always→Year→Month→Week→Day); Home dashboard
(Habits / Plan / To Do / Goals / Tracking, including the Habits **exemption wand** that waives a period without marking it done, a **missed opportunity** mark (`missedOpportunity` on the cell; grades ignore it) with a **Missed op wand** and a **Mask done and missed** LED (stored `hideCompletedAndMissed`), all-nighter blocks on each habit, connections that check bedtime, wake, and a done to-do from the log, and **completion sources** in a trust order, including a list’s sent ratio with grace (a list goal counts each period as sends inside it over the list length frozen when that period ended; list settings shows the habit and the role from that saved source)); five habit types (boolean, goal, text,
climb with **weekly +** / **daily +** cadences) with shared `habits-store` (double-click a bottom period percent for the habit titles in that column), **Week grade**
and **Perfect output** as glass noble-gas tubes, optional habit heatmap, priority sort, and an optional why when a habit is prioritized, daily points (50 × completion, user accomplishment bonus default +50 at ≥80% raw day, +100/+300
grade bonuses, and +5 when raw completion is above the prior 7-day average and +5 when it is above the prior 30-day average, both editable in Habits Settings and in Settings → Points → Points rules); minute-resolution time tracking (header Now + Home Tracking tab) in a
**day or week** span, the week filling a typed range across any set of ticked
days in one press, occupancy totals that cannot exceed 100% of a day even when
derived Sleep sits on already-painted Work, with
**tags on time** — standing pen tags plus tags pinned to a single block — that
auto-fill linked daily habits across scopes (the habit Tags row and Auto-fill from Tracking edit that same tag catalog; the count stays one name and the minutes stay ids), per-pen **nesting**, **Recent** sort,
and **variants**,
**Working on right now** for a searched pen color (or a Create row when the typed name is new in that view; timer from this second, a block of that color beside Operations **Working on this now**, under the Tracking view switcher in `.trk-now-module`; both clocks are open work sessions — a pen, or a task and subtask on that pen — and a To Do **Session** is a planned work session whose play starts this pen clock),
an **Activity Log** where every block is editable (plus **Log activity** on the Time Grid rail with TIME/DIV / view modes, and on Activity Log / Day Log’s plan-style `.trk-period` date bar — optional name, notes, optional **Date** on start/end, **Now** inside the clock popup, and discrete events — untracked-gap row as a grid with a 22px `.trk-gap-add` **+**, Done-for-day), a **Day Log** with local **Day \| Week** (default Day) that overlays painted time on the plan as **one continuous slab** per stretch in day mode and a seven-column plan-vs-tracked week board otherwise (click a ghost to confirm it, completing tasks so dependents unlock; click Sleep to edit; week date heading returns to that day), a **Tracking log** with local **Day \| Week** (default Day; not persisted) — day shelves for that day’s food, drink, drugs, and any repeated event phrase (left room), or a seven-column week board of those log lines (click a date heading to open that day) — composer modes Event, Switch, Intake (then Food / Drink / Drug), Spent (amount, what, and source — integer cents, a Spent shelf with the day’s total), Note, and Thought process; **Counts** under the composer (joints, days happy — each + keeps a time; an optional keyword increments on `log:`); the shared clock stays visible; Now stamps the current time; Estimated and Unknown are mutually exclusive checkboxes — plus, when Enable cycle tracking is on, a **Show cycle** / **Hide cycle** well (closed until opened) for bleeding, spotting, and ovulation marks whose phase is labeled from bleed days and ovulation marks, and a cycle detail popup with Clinical, Chinese medicine, and Esoteric lenses (four short sections; Clinical and Chinese medicine also show a sourced reference that does not change with the day, herbs as traditional roles with no doses; the Apple Watch note is not in the popup; the reference is not a diagnosis or a prescription), per-day **tracking notes** (metal well collapsed to legend + Expand; Expand opens a tall composer and tall history; white composer, gunmetal frame matching the fascia, no cream lace, 4px inset so List / Bulk / Latest / Copy / Submit note stay whole, hint text 11px; persist overlay so reload keeps them), **scissors** (split at a minute; same-pen adjacent merge unless cut), clickable **Sleep** (fell asleep / woke up; steel **est.** / certain; dialog opens immediately), optional infinite day/week from the grid toolbar (virtualized, origin-stable) and pen-image mosaic, hide pens per view, selected-pen settings vs view settings, cross-scope
**attachment** (one click to say the same hours were also *Social*, as a one-off
or as a standing rule on the pen), and an Data Tracking tab with percentage
views, category depth, an include-assumed switch, plus variant and tag drill-downs; a two-field
**sleep log** that derives painted Sleep blocks, a Done row and habit minutes from
a bedtime and a wake time (each marked estimated or certain), reads nights back
off the grid when they were painted instead of typed **or when a derived block is
retimed there**, and feeds an Data
**Sleep** tab for duration, timing, regularity, extremes, trend and naps counted
apart from nights;
**habit time estimates** (minutes per unit of a
goal, or a flat length) so completing a habit writes a Done row with a real clock
window and duration instead of a bare date, with every autogenerated value flagged
**est.** and confirmable in the review; period **Rituals**
(morning, night — including yesterday's night — and start/review for longer periods;
Home → To Do lists each one on its calendar day: Sunday for end of week, Monday
for start of week, the last civil day for end of month, and the Star Lord ritual
on the new moon, the full moon, or the birthday)
with unfinished work for that period (Push reassigns it the way the Scheduler
does, and **Other** on Why blocked? keeps the typed words). Scheduler and To Do
**Push** can take that same optional why; **Dismiss** does not ask. Marking a
task missed, skipping a still-open task from the header plan, or turning on a
habit’s missed-opportunity wand can take it too (the habit cell stores a
string, and grades ignore it). An operation marked abandoned stores that why on the operation review
(there is no menubar **Why missed** button) without changing the
after-action report. Data → Reviews lists those notes with counts by
token and by source. Assumed times and an
optional **Est.** mark, a night glance at the time grid / day log / activity log
in the real pen colors, a wake-up reminder and what matters most (shown the next
morning), goals to focus tomorrow, plan text, and reflection. Week, month, season,
and year also show the period's points, habit grade, and tracked time, then a
shared set of longer questions (growth, health, relationships, planning, plus
inspiration photos). On the local new moon, the local full moon, and the birthday
set in Settings, Rituals also offers a **Star Lord Report**: preparation facing
north, six questions, and a closing. Closing saves a draft; submitting awards points (default 10
per completed section — each answered question — + 30, Settings → Points → Points rules). The Star Lord Report uses the same section points and bonus, one
section per answered question. Per-task
post-mortems (a later note from Reflect) save on close when something changed.
Data → Reflection shows satisfaction, distraction, and those later notes.
Data → Operations shows the after-action means (execution, planning,
morale), hours logged, and the written summary, what worked, what failed, and
lessons for the range.
The completion popup — separate from those rituals — awards 3 points plus 0.1
per word for a quick review (both editable in Settings → Points → Points rules), and can mark a length exact, estimated, or unknown
and a start exact, estimated, or unknown;
**Modules** platform (user-buildable full-screen **workspaces** with bound
spreadsheet/agenda/summary/randomizer/timer/checklist/gallery/notes/decision-matrix/
timeline/matcher/quiz/dashboard/doc/itinerary-doc/trip-map/film-dna/house-cleaning/grad-search views,
authored **workflows** that run on item mutations, **pop-out** windows, reusable
**definitions**, plus templates for Itinerary / House Cleaning / Budget / Book Tasting
/ Film DNA Lab / GradSearch, and dashboard widgets); **Docs** tab (WYSIWYG over `note`
items); **Operations** tab (a little graphic tool for any project — its work, ideas,
data, and progress: many free-form **categories** per operation grouped on the
home board, completed and inactive operations hidden until **Show archived**,
per-operation **panel settings** chosen from prebuilt panels — To do / Phases /
Parts / Timeline / Locations / Plan / Resources / Log / Queue rail — presets,
a **Parts** tab of formulas and part pages, item clicks that open the item-detail popup over the operation, a To do panel that is a real Lists
panel over a per-operation list and also shows phase and part tasks, delete
from Settings after **Are you sure?**, and **Working on this now** which logs
the session into Home To Do Done, Tracking minutes, and tagged daily habits); **spreadsheet** display (v3: range select, fill
handle, per-cell `=A1` + formula columns, row/column resize) for lists;
**file/PDF** attributes and catalog **Book** / **Flight** / Furniture / Resource /
Shopping item types; all-time
**Objectives** (prioritizable per period with
custom point multipliers) + quantifiable **Goals** that serve them, with a
global **completion popup** that captures objective/goal contributions on every
task completion (**Undo** reopens the item as still to-do; **Skip** keeps the
win without a contribution); **Missed opportunity** (too late) clears the same
open To Do / Next Actions row onto an automatic **Missed Opportunities** list
under Next Actions instead of Completed, with no points and no popup; To Do open rows are **assigned**; **Required** is the lace band of one shared ledger and **Prioritized** stays on Assigned with a jewel (set from the row, item detail, morning ritual, or start ritual). A load strip shows Casio working hours and est. hours of work remaining (days left on week, month, and season), a Hofstadter comfort needle, scope lamps, an in-progress POWER lamp, and a via-channel for estimate vs working hours. Assigned can be searched. Closed rows are one instrument line (padded name, tier menu, active lamp, true completion percent); the clamshell lid is one name plus collapsible Flags / Time / Steps. Time is one segmented control, with the counts and progress readouts apart, and nested steps as rounded cards that fold — the time that counts is the greater of the typed estimate and the sum of the steps. The dove sits in a side well, not under a tall empty plate. Past
To Do days, weeks, and months list **Undone** (each missed period on its own;
a later push leaves the earlier period Undone) with Assimilate / Push /
Discard; item detail **Auto-push** (off unless turned on) keeps pushing an
unfinished day, week, or month onto the next To Do period without putting it
in the Scheduler; **Send to Scheduler** is the funnel opt-in (a trip itinerary
with dates is scheduled and is not that tool); a Scheduler card title opens
that period full width, **Open list** jumps to Lists on `To do 8/31-9/6` (Done and Undone lists sit in the same folder; Home
→ To Do Day / Week / Month has the same link), and a past card can push,
dismiss, or mark done while the period stays in the record; the earliest Undone start feeds the priority date behind
`waiting Nd`; points on task/habit/goal completion (with stacking objective
multipliers); Scheduler **dependency / Gantt** views; **global
Cmd/Ctrl-K search**; consolidated **ItemDetail** with tags/links/rich-text body;
**Second Brain** item types + **JSON backup/restore** (header Settings);
Plan **Paste Events**; Plan Day rail **To Do / Habits / Next actions** (Lists orbs on to-dos and next actions, habit gems on habits; double-click opens detail) drag onto the agenda to plan (notes + time, persist `brain2-planned-actions`, not events and not habit completion); Day agenda fills the column beside a long rail and outlines past tracked blocks (same painted intervals as Day Log; future hours stay clear); optional Plan **Dark** / **light mode** chrome; optional Plan **Gem and trinket** / **no gem no trinket** month mode (past days);
and Data charts
plus Brain2 views (calibration, streaks, plan-vs-reality, regret).

**Not yet matching the spec** (tracked in [`docs/SPEC_MAPPING.md`](docs/SPEC_MAPPING.md)):
unified Item fields (§5), auto-progress / penalties on the Goals→Objectives model (§10),
the full Reviews cadence (§13), the full set of spec Data views (§15), and
fully automatic carry-over (§7.7). Multi-device sync beyond the manual phone hub
is not built. MongoDB Atlas, `@brain2/core`, and Expo are speculation, not that gap's plan.

**Toward the living application** (beyond the current spec — see "What this is
trying to be" above): denser **type ↔ category ↔ tag ↔ attribute ↔ link** modeling
and visualization. User-defined item types already own detail views (generic
`item` default; Task is the special work surface; catalog types persist edits;
implied actions wire attribute deltas into Done / points / habits). The
**custom-module platform**, **spreadsheet-style grids**, **file/PDF attributes**,
and **Docs** are built. The unified `Item`/`ItemTypeDefinition`/`links`/`attributes`
primitives in `lib/types.ts` remain the foundation.

The module half of that vision, as it exists, is in
[`docs/MODULE_PLATFORM.md`](docs/MODULE_PLATFORM.md): compose a workspace
(rung 0) and save a blueprint (rung 1). A new module does not get a private
database. A hand-written manifest (rung 2) is the next platform step. Pasting
an arbitrary `.tsx` through a port wizard, and an LLM mapping step, are later
and unbuilt. A single honest `Item` (§5,
[`docs/CANONICAL_FIELDS.md`](docs/CANONICAL_FIELDS.md)) and one write path
remain open. Keep building screens. UI waves do not wait on that cleanup
([`docs/PLAN_OF_ACTION.md`](docs/PLAN_OF_ACTION.md)).

## Name history: COGS

Brain2 was first called **COGS**: the **Cognitively Optimizable Generative
System**. The spec file is still `Cognitive_Management_System_Spec.docx`. The
name still describes the product:

- **Cognitively:** it models how you think. Inbox and Monkey brain clear the
  head, Reviews and Clarify sort it, and BIM (Brain Interface Manager) takes
  thoughts in from the phone.
- **Optimizable:** what you record can be measured and tuned. Tracking, Habits,
  points, and the Data tab read your own history so you can change what works.
- **Generative:** the system makes new things from what you stored. Modules
  compose workspaces and save blueprints, and BIM suggestions and the local
  model propose items and links.
- **System:** one organism, not tabs (the two laws above).
