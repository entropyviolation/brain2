# `docs/` — Project documentation

> **Name history:** Brain2 was formerly **COGS**, the *Cognitively Optimizable Generative System*. See the root [`README.md`](../README.md#name-history-cogs).

Brain2 is intended as a **new type of software**: a **living, perfect second
brain** — adaptable, alive, beautiful, cutting-edge, infinite. These files are
how that ambition stays load-bearing while the working tree stays honest. The
root [`README.md`](../README.md) holds the vision and what runs today; this
folder holds the north stars, checklists, and screen truth that keep the
organism from becoming a pile of features.

In the app, turn on Names (the header question mark). A **CODE DOCUMENTATION**
key appears beside it and opens this folder in a reader. That open turns Names
off, so the reader uses a normal cursor and ordinary clicks. It shows every markdown file,
the screenshot set, and the other files under `docs/`. The dev server and the
production window server answer `GET /api/code-docs`. A window on `app://`
reads the same folder through Electron when `docs/` sits next to the app.
The in-app Docs tab is the person's notes and is a different room.

**Key points (do not lose them in a feature list):**

1. **Item, used everywhere.** Capture once; connect and use in as many rooms as
   the record can honestly serve. Isolation is a bug.
2. **Data is the heart.** Analytics, analysis, visualization, stats, a
   library, and annotation. Combined suites over all vault data; plain
   spreadsheet libraries for viewing the rows; sources such as Instagram,
   texts, and browser history; screens that clean, annotate, correct, or
   confirm. Other rooms write tasks, habits, and tracking. The statement of
   what ships and what is planned is
   [`components/Analytics/README.md`](../components/Analytics/README.md).
3. **Map, loop, meaning, grain.** Four books read as rules for BIM and the
   BIMBIES: say what a reply read and how sure it is, steer the agents gently,
   show what recurs in a person's words without claiming a cause, and never
   make anyone file. The short version is
   [`MAP_LOOP_MEANING.md`](MAP_LOOP_MEANING.md) (rewritten 2026-12-05).
   Essays and paper readings live in [`source/`](source/) and as source files
   at this folder's top. The slices they describe are unbuilt. Build only an
   open wave in [`PLAN_OF_ACTION.md`](PLAN_OF_ACTION.md).

The product is **Brain2**. Chrome is **BRAIN2**. Live persist keys are
`brain2-*`; `cogs-*` is a legacy alias — see
[`lib/app-brand.ts`](../lib/app-brand.ts) and
[`lib/storage-keys.ts`](../lib/storage-keys.ts).

## Five drawers

_Last mapped: 2026-12-03._

Keep [`PLAN_OF_ACTION.md`](PLAN_OF_ACTION.md) as the only build queue. A file
is findable from its first lines. Open work is grep `^status:`.

| Drawer | What a reader may treat as true | Where |
|--------|---------------------------------|-------|
| **Law** | Decisions and field rules. Agents may follow these. | [`DESIGN_STYLE.md`](DESIGN_STYLE.md), [`MOBILE_STYLE.md`](MOBILE_STYLE.md), [`CANONICAL_FIELDS.md`](CANONICAL_FIELDS.md), [`COUNTS_AS.md`](COUNTS_AS.md), [`TEMPORAL_POLARITY.md`](TEMPORAL_POLARITY.md), [`PEN_ACTION_FORMATS.md`](PEN_ACTION_FORMATS.md), [`MODULE_PLATFORM.md`](MODULE_PLATFORM.md), [`SPEC_MAPPING.md`](SPEC_MAPPING.md), [`BIMBY_RULES.md`](BIMBY_RULES.md) |
| **Now** | How the running app behaves. | Room READMEs under `components/` and `lib/`. Here: [`MESSAGE_INGEST.md`](MESSAGE_INGEST.md), [`BIM_COMMANDS.md`](BIM_COMMANDS.md), [`DAY_LOG.md`](DAY_LOG.md), [`phone-sync/`](phone-sync/), [`shortcuts/`](shortcuts/), [`INSTAGRAM_AUTO_UPDATE.md`](INSTAGRAM_AUTO_UPDATE.md). The chat-usage map is private (`data/private/docs/BIM_CHAT_USAGE.md`); [`BIM_CHAT_USAGE.md`](BIM_CHAT_USAGE.md) is a pointer. |
| **Open** | A plan that still has unbuilt work. `status: open` or `partial`. | `*_PLAN.md` and `*_REDESIGN.md` with that line. Cluster survivors: [`BIM_CHAT_IMPROVEMENT_PLAN.md`](BIM_CHAT_IMPROVEMENT_PLAN.md), [`TRACKING_REDESIGN.md`](TRACKING_REDESIGN.md). Built and frozen plans move to [`archive/`](archive/). |
| **Source** | Essays, idea banks, paper readings, audits, personal forecasts. Not a wave. | [`source/`](source/) (astrology and frozen paper readings). Still at the top of this folder until a later pass: [`BRAIN2_FEATURE_IDEAS.md`](BRAIN2_FEATURE_IDEAS.md), [`JungBrain2.md`](JungBrain2.md), [`ScienceandSanityBrain2.md`](ScienceandSanityBrain2.md), [`cyberneticsbrain2.md`](cyberneticsbrain2.md), [`KNOWLEDGE_GRAPH_PLAN.md`](KNOWLEDGE_GRAPH_PLAN.md), [`MAP_LOOP_MEANING.md`](MAP_LOOP_MEANING.md) |
| **Archive** | Nothing. Kept for history: built or frozen plans, dated audits, finished briefs, one-off handoffs. Links into it still work. | [`archive/`](archive/) and its [`README.md`](archive/README.md) |

`status:` values: `open` · `partial` · `built` · `frozen` · `source`.

### Folders that already have a job

| Folder | Job |
|--------|-----|
| [`analytics/`](analytics/) | One file per shipping Data view |
| [`analytics-plan/`](analytics-plan/) | Unbuilt redesign briefs |
| [`modular-splits/`](modular-splits/) | Structure, not product. Only the splits still open; done ones are in `archive/modular-splits/` |
| [`mockups/`](mockups/) | Labs and slants; a slant applies only when named |
| [`source/`](source/) | Paper readings and personal forecasts |
| [`archive/`](archive/) | Stale docs kept for history. Not true now, not a queue |
| [`screenshots/`](screenshots/) | Capture set. Freshness: [`screenshots/README.md`](screenshots/README.md) |
| [`tree.md`](tree.md) / `tree.txt` | Room map / `npm run tree` snapshot. Loop B only (`.cursor/rules/doc-sync.mdc`) |

See also the root `README.md`, the per-folder `README.md` files, [`DESIGN_STYLE.md`](DESIGN_STYLE.md) for desktop, and [`MOBILE_STYLE.md`](MOBILE_STYLE.md) for iOS / mobile.

### Screenshot index

The folder is the capture set. File dates, freshness, and the surfaces that
still have no file are the status table and the gap list in
[`screenshots/README.md`](screenshots/README.md) and
[`screenshots/GAPS.md`](screenshots/GAPS.md). Saving a capture you already
took: [`screenshots/CAPTURE_POLICY.md`](screenshots/CAPTURE_POLICY.md).
Prefixes:

| Prefix | Area |
|--------|------|
| `01-*` | Home → Habits — **favorite / most developed UI**; look here first |
| `02-*` | Home → Plan |
| `03-*` | Home → To Do |
| `04-*` | Home → Goals |
| `05-*` | Lists (folder + content displays) |
| `06-*` | Scheduler |
| `07-*` | Data studio |
| `08-*` | Home → Tracking |
| `09-*` | Modules |
| `10-*` | Operations |
| `12-*` | Docs |
| `13-*` | Inventory |
| `14-*` | Agents |
| `15-*` | Account / login |
| `20-*` | Global header dialogs |
| `21-*` | Item detail popup |
| `30-*` | iPhone / mobile |
| `90-*` | Ad-hoc agent captures |
