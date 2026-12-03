<!-- Part of `lib/README.md`. Its Sections list names every part. -->

## Persistence outside stores

Some data still writes directly to `localStorage` from components or helpers rather
than through a Zustand store:

- **Client UI prefs** (not vault rows) — To Do `brain2-todo-prefs`, Tracking view `brain2-tracking-view-prefs`, Data window `brain2-analytics-range`, Plan dark `brain2-plan-dark`, Plan gem `brain2-plan-gem-mode`.

- **Tracking summaries** — `brain2-tracking-day-notes` (`day-notes-persist.ts`; `cogs-tracking-day-notes` alias). The bottom **day summary** on Home Tracking, plus `week:` / `month:` / `quarter:` / `year:` texts in the same map. Written as you type. This profile's plain text wins over a larger historical hub copy. An old append-log envelope flattens to prose so those lines are kept. Mirrored in memory on `brain2-timegrid-store.dayNotes`. The timegrid persist blob does not carry them on every edit. If that key's last write failed, the well says the summary is only in memory (`persistKeyFailed`).
- **Screen Time prefs** — `brain2-screentime-prefs` (`lib/screentime/prefs.ts`; `cogs-screentime-prefs` alias). ActivityWatch URL, lookback, min duration, window-titles opt-in (off), last success, honest `lastSyncNote` (empty AW vs filtered vs painted). Not rewritten into the timegrid blob.
- **Plan text** — `plan-text.ts` keys (`dayPlan-*`, `weekPlan-*`, `monthPlan-*`): the same append log, keyed by period, hub-synced like other persist keys. Envelope may include unsubmitted `draft` so typing survives refresh before Submit. A draft that only repeats an already stamped entry, or the stamped list of those entries, does not refill the composer (trailing space included). A draft that is still unsent writing does. Submit clears that draft instead of unioning it back. An empty string on those keys is a tombstone (the hub had `monthPlan-2026-09: ""`); hydrate skips it. Hub merges **union entries by id** so a Telegram `plan for rn` is not dropped by a thinner desktop Sync. Opening a period waits on the hub so an entry appended to the file (and missing locally) is copied in. Month identity is local `YYYY-MM` (`formatLocalMonthKey`); week identity is the Plan Monday–Sunday range (`getWeekString`) with ISO `YYYY-Www` copied on read. View mode `appendLogView` (`list` / `bulk` / `latest`; leftover `planTextView` still read).
- **Desktop companion** — `brain2-baby-animals-store` (gallery metadata + cute names + `friendHistory` + `personalities` + `friendMissions`, persist **v7** card-id identity), `brain2-friend-worn` (selected friend pin; unnamed pack cards still pin), `brain2-friend-dismissed` (union-only removed **card ids** / catalog species so a hub snapshot cannot resurrect them). Gallery JSON holds `friend:<id>`. Cutout bytes live in IndexedDB `idb:friend_<id>`. `brain2-friend-pic:` copies are stripped on boot. Each gallery card is its `photo.id`; a name typed on one picture never moves to another. Hub/Electron snapshots merge **by id** and keep a local name when the hub copy is blank. **Preapproved pack:** `animalsrcs/` processed into `public/friend-pack/` (71 PNGs; 10 studio knockouts). **The pack and your own uploads are the only sources — no picture is ever fetched or invented from the web.** Cards ship unnamed so you name them in Gallery; shuffle wears another gallery card, and naming in the Gallery field names the next unnamed pack card. Pack is seeded once; deleted pack ids/URLs are not re-injected on Monday roll, refresh, or hub overlay. Naming a pack card “bunny” does not dismiss the catalog bunny. **Remove asks “Are you sure you want to delete …?”** **The worn friend persists across refresh** (pin + empty `weekKey` does not reshuffle; worn `displayName` is always the current card’s name) and only auto-changes on the first load of a new **Monday** week, or when the user shuffles, clicks a card, requests, or uploads. Returning friends may say **Hi again** / **hey there, remember me?** the first time they are assigned again — not on refresh. Header nest: **64px** picture. Click it for a Stardew-style bubble (daily habit / today's To Do / Next Action / affection / whim; species quirks). **Click the bubble** for the mission sheet (**Open item** → item detail); **click the animal again** to decline and roll a new one. Finishing the asked work (or **I did it** on a whim) can grant friend points. **Escape**, the bubble **×**, or a click outside closes it without declining. **Gallery** (naming lives only there; **Details** = history + personality; equal cards; **navy** text-field focus; placeholder **Name this friend**). **Change picture** uploads your own photograph and vaults the cutout. Settings → **Baby animal friend**. Future clock / trinkets / listBias picker: [`docs/FRIEND_COMPANION.md`](../../docs/FRIEND_COMPANION.md).
- **Legacy habits** — `habits-store` imports once from old `weekly-habits-*` keys.
- **Appearance pins** — `brain2-pcb-mode`, `brain2-habit-led-tint`, `brain2-habit-grade-tube`, `brain2-habit-output-tube`. Written when the matching store pick persists. A blob with `appearanceRev` > 0 stamps the pins from that blob; Electron preload does not copy a present theme blob or pin from the hub. A pick this page is also remembered on `brain2-pcb-pick` / `brain2-led-pick` (sessionStorage; cleared on a real reload by the boot script) so Fast Refresh or a late hub rehydrate cannot roll the plate or LED hue back. Hub POST merge keeps an incoming blob whose `appearanceRev` is higher instead of painting the previous hub plate onto it.

Brain2 is **offline-first**: `localStorage`, hydrated through the persist hub in
`persist-storage.ts`, is the source of truth, and the app is fully usable with no
network. The sync that exists is the manual phone hub (`lib/mobile-sync.ts`).
MongoDB Atlas, `@brain2/core`, and Expo are speculation. Sketches in
`data/mongo/collections.ts` are unwired (no driver). The
stray keys above are the ones that do not yet go through a store; see
`docs/SPEC_MAPPING.md` §3.

## Autogenerated values are always flagged

The app derives a lot of data the user never typed — how long a habit took, when
in the day it happened. None of it is presented as observed fact. Anything derived
carries a `FieldEstimate` on the record (`Task.estimates`, `lib/estimated-values.ts`)
naming the field, how it was produced, and the sentence explaining it. That buys
two things at once: records get filled in automatically, and the review can hand
the user a short list of "is this right?" instead of a wall of silent guesses.
A separate glance, `usualDurationMinutes`, medians observed sessions of the same
title or named type and paints **usually ~N** — it is never persisted as
`estimatedDuration` or a `FieldEstimate`.

Wave 13 (GS-1) grows `FieldEstimate` with an order — observed, recorded,
derived, inferred — and uses this same mark everywhere a number was computed
or guessed. Do not add a second provenance type.
[`docs/ScienceandSanityBrain2.md`](../../docs/ScienceandSanityBrain2.md).

The rules that hold this together:

- **Observed beats assumed.** Painted Tracking minutes and a habit already measured
  in minutes/hours are recorded *unflagged*; a per-unit rate or a flat length is
  flagged. `precision: "definite"` on a habit's time estimate opts out.
- **Confirmation is sticky.** `canRegenerate` blocks any later sync from
  overwriting a value the user confirmed, which is what makes it safe to re-derive
  on every habit edit.
- **Never chase the clock.** A finish time is stamped once, when the goal is first
  met. Logging more later lifts the duration and slides the *start*, so the record
  does not rewrite itself while the user types.

## Notes

- Prefer `types.ts` + `calculations.ts` + `date-utils.ts` as canonical; older parallel files (`weekly-*`) have been removed.
- `task-store` runs attribute migration via `attribute-utils.ts` on load.
- Completion points for Lists/Next Actions items: `resolveCompletionPoints()` in `item-utils.ts` (default **1** from Points rules, or numeric **Points** list attribute). Beat-the-clock’s cap (default 0.2) is a Points rule too. A new completion-tier formula reads the tier point rows; a formula already stored on a list is left alone. On top of that, contributing to an Objective applies a **stacking multiplier** (1.5× default from Points rules, or a prioritized objective's custom value) via the completion popup — see `goals-store.ts` (`taskObjectiveMultiplier`) and `components/Completion/`. The first time an objective is prioritized for a period, the multiplier starts at the seed (default 2×).

- `browser-history.ts` — Chrome history export → analysis (sites, sessions, searches, YouTube topics). JSON, CSV, and Excel rows from Quick Chrome History Export, one file per profile, plus Google Takeout `Browser History`, plus the Brain2 extension envelope (`historyFileFromPayload`). `mergeInto` only adds visits that are not already kept. Used by `components/Analytics/sources/BrowserHistoryView.tsx`. `browser-history-store.ts` keeps the merged visits in IndexedDB. `chrome-history-inbox.ts` accepts the extension’s nightly post. `chrome-sessions.ts` paints those runs on Screen Time and merges through `mergeSessionEntries`, so a re-run adds what is new and deleted ids stay deleted.
- `chrome-history-reader.ts` — _Last mapped: 2026-11-01_ Node only. The phone hub runs it every `BRAIN2_BROWSER_SYNC_MINUTES` (default 15; `0` is off). It copies each Chrome profile's `History` SQLite aside (Chrome locks it), reads visits past the profile's last `visits.id` (`data/browser-sync/cursors.json`), and merges them by local day into `data/chrome-history-inbox/` in the extension's envelope. The app's inbox poll files them as before. All profiles, named from Chrome's `Local State`. Chrome's microsecond clock passes 2^53, so rows are read as bigints. Needs no Full Disk Access. Tested in `chrome-history-reader.test.ts`.

## `idea-swarm/` and `keyphrase/` (2026-11-03)

`keyphrase/` is RAKE, TextRank and a YAKE-style scorer: no model, deterministic, one `extractKeyphrases(method, text)`. `idea-swarm/` is the engine behind the Idea Lab (`/lab/idea-swarm`): lenses and a default config, a pipeline runner that records every node, vector helpers (cosine, clustering, medoid, PCA), embeddings through Ollama, gold-set scoring and an IndexedDB store. See `components/Lab/IdeaSwarm/README.md`. `lib/bim-flow/ollama.ts` gained an optional per-call `temperature` and `modelEndpoint()`.

## `e2e/` (2026-12-01)

_Last mapped: 2026-12-01._ Code-only vitest chains: a line typed into BIM chat, followed through every store and sync it reaches, with the real stores and syncs started. `harness.ts` records one neuron per hop (line → lane → store → sync → store) in the `vitest` TestRun shape. First chain: the Kitchen loop. See `e2e/README.md`. Root `e2e/` is Playwright; `vitest.config.ts` now excludes only that one.
