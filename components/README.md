# `components/` — All React UI

Every React component in Brain2 lives here. Top-level files are cross-cutting dialogs and shared widgets; each subfolder is one **module** surfaced from the main tab bar in `app/page.tsx`.

Brain2 is meant to be a **living, perfect second brain** — adaptable, alive,
beautiful, a new type of software. These folders are rooms on **one item
graph**, not a suite of separate products: an item captured once should be
connected and used in as many of them as it can honestly serve. **Data**
is the heart: analytics and combined analysis over the vault, visualization
and stats, spreadsheet-style libraries for viewing the rows, sources such as
Instagram, texts, and browser history, and screens whose job is to clean,
annotate, correct, or confirm the data. The suites ship; the plain libraries
and the annotation pass are **Planned**
([`Analytics/README.md`](Analytics/README.md)). A record is a map: dated, incomplete, and kept at
its own order. Description stays distinct from inference. Look and feel: **Lists** (`Lists/`) is the
gold-standard combination of Win95 furniture and surreal orb/velvet contents.
New UI should preserve both halves — [`docs/DESIGN_STYLE.md`](../docs/DESIGN_STYLE.md). A word key is the silver [keycap](../docs/DESIGN_STYLE.md#keycaps) there; seafoam and cornflower are the spare plastics. [The screen stays pleasing](../docs/DESIGN_STYLE.md#the-screen-stays-pleasing) overrides a local packing note.
The build that extends the map is [`docs/ScienceandSanityBrain2.md`](../docs/ScienceandSanityBrain2.md).

## Public door

`AppHeader.tsx` is the pin bar. It mounts `header-now-box.tsx` (`HeaderNowBox`)
inside Capture (idle → hidden). `header-doors.tsx` keeps the Inbox, Quick Add,
Rituals, and Settings keys on that bar. The Quick Add key also mounts
`QuickAddWroteHost` so the floating "added" confirmation outlives the dialog.
Those rooms load the first time they open, so a refresh does not download a
closed door. The Now key stays in
`cognitive-state.tsx`; its popup loads when Now opens. A Settings bay loads
when that bay is selected. The first Rituals press loads the menu; the next
press opens it. The shared clock hook is `useWorkSessionClock` from
`Operations/WorkingNowControl.tsx`. `Home/Tracking/working-now-strip.tsx` is
the Tracking strip. Other rooms may import the header well and the hook.
They may not fork a second timer.

## Sections

_Split 2026-12-02 to save agent tokens._ This README is an index. The rest lives in `readme/` beside it, one part per line below. Open only the part you need, or grep `readme/` for a file name. After a code change, edit the part that covers it and keep this index short.

- [`readme/top-level-tabs.md`](readme/top-level-tabs.md) (12 KB): Top-level tabs (from `app/page.tsx`)
- [`readme/subfolders.md`](readme/subfolders.md) (12 KB): Subfolders
- [`readme/top-level-files.md`](readme/top-level-files.md) (23 KB): Top-level files
- [`readme/from-notes.md`](readme/from-notes.md) (7 KB): From Notes (Apple Notes ingest) · Phone Notes (iPhone Notes Store) · Message ingest (Telegram) · Data stores (see `lib/`) · Notes
