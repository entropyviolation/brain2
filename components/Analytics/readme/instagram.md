<!-- Part of `components/Analytics/README.md`. Its Sections list names every part. -->

## Instagram (Sources)

_Last mapped: 2026-11-11_

Sources → **Instagram** shows the person's Instagram report: the page that
`build_report.py` writes from an Instagram data export. Brain2 does not redraw
it. The report keeps its own CSS, script, sticky nav, dialogs and dark mode
(it follows the system setting, as it does standalone). Brain2 adds only its
title bar, status bar, a line with the export date and last update, and the
last error. Do not reskin the report with the atlas CSS (`docs/DESIGN_STYLE.md`).

**Where it is served from.** The view reads `lib/instagram-report.ts`:

- Desktop: `window.desktop.instagram` (IPC) and the `brain2-ig://report/` scheme (`electron/instagram-ipc.js`).
- Chrome at localhost: `/api/instagram/*` from the dev server (`scripts/instagram-api.mjs`). It shows the last build. It never runs Python.
- Web and iOS: one sentence that the desktop app builds the report.

**Saved collections: links and new windows (2026-11-11).** A saved collection's dialog (also a hashtag's or an account's saves) has three keys in its header. **View all as links** shows the posts on screen as a plain list of URLs in a text box, with **Copy all** and an option to add the account and caption. **Open in new window** opens that collection in its own window (`report.html#coll=<i>`, `#tag=<tag>` or `#sacct=<user>`; the report opens it on load). **Report in new window** opens the whole report; the same key sits in the view's bar. On desktop a `brain2-ig://report/` window.open becomes a maximized report window with no preload (`reportWindowOpen` / `adoptReportWindow` in `electron/instagram-ipc.js`, wired in `installAppNavigationGuard`). Other links in it leave through the system browser. The report code lives in `~/instagram-analysis/build_report.py` (backup `build_report.before-links.py`).

**Pipeline** (`electron/instagram-report.js`, Electron main only):

1. Scan `~/Downloads`, an optional folder ("Watch a folder…") and, while `watchGoogleDrive` is on, each Google Drive `My Drive` (`googleDriveDirs` via `watchedDirs`) at start, on folder changes, and every minute. Match `instagram-<account>-<YYYY-MM-DD>-<id>` as a zip (several parts are grouped) or an unzipped folder with `your_instagram_activity/`. Skip `.crdownload`, `.download`, `.part`. A zip must hold still for 10 s. Other accounts are ignored. An export with any empty folder is still syncing (Meta never ships one) and is skipped; `ingestExport` refuses it as `incomplete` (added 2026-11-11, after a half-synced Drive export zeroed the report).
2. Copy or unzip into `<userData>/instagram/exports/<date>-<id>/`. Downloads is never changed. A Google Drive folder is copied by reading each file (`copyExportTree`). Drive's file provider cancels `copyfile` (`ECANCELED`) on a streamed, online-only file, which used to abort the whole day on one DM photo. A read is what makes Drive download the file. A photo or video that still will not download after retries is skipped and counted on `current.skipped`; a JSON file that will not download fails the copy, and that failure is tried again after 10 min (`COPY_RETRY_MS`) even when the folder has not changed. The Meta folder stays in Drive. It does not need to be available offline, and it is not in iCloud.
3. Write the view's manual DM matches to `matches.json`.
4. Run `analyze.py` then `build_report.py` with the configured Python and `-I`, into a new `builds/<stamp>/` (`IG_OUT`). Last run's thumbs are copied in first.
5. Only when both succeed, `state.json` points at the new build. The old build and its export stay until then, so thumbs and media never break. On failure the old report stays and `lastError` holds the step and stderr.
6. Keep the current and previous build and the newest `keepExports` exports (2).

`<userData>/instagram/config.json` holds the paths and names (defaults in
`defaultConfig()`): `scriptsDir` (`~/instagram-analysis`), `python`
(`~/texts-analysis/.venv/bin/python`), `me` (`IG_ME`, the DM sender name),
`handle` (`IG_HANDLE`, the subtitle and the account an export must match),
`downloadsDir`, `extraDir`, `matchesPath`, `ffmpeg` (`IG_FFMPEG`; otherwise
PATH, Homebrew, Anaconda), `keepExports`, `watchGoogleDrive` (default on). Missing Python, scripts, packages
(emoji, scikit-learn, vaderSentiment, Pillow) and ffmpeg show in the view.

**State the report keeps.** The report stores `ig-matches`, `ig-hide-cols` and
`ig-photos` in localStorage, which is per origin. Brain2 keeps a copy in
`ui-state.json`. A small script put in front of the report's own seeds those
keys and posts each change to the view (`injectBridge`). It draws nothing.
`ig-matches` starts from `matches.json` and is written back to it on every
change. Hidden columns and the photo choice from a standalone browser are
brought over once by a console snippet ("bring settings from the standalone
report").

**Network.** The report's CSP (`REPORT_CSP`) allows only the click-to-load
embeds (`https://www.instagram.com` frames) and the opt-in profile photos
(`https://unavatar.io` images). Links with `target=_blank` open in the system
browser (`setWindowOpenHandler`). Export data, builds and thumbs live in
userData, never in the repo.

**Limits of the export.** These are stated in `ANALYTICS_TAB_HELP.instagram`.
Do not fill them with made-up numbers:

- Who liked or commented on my posts and stories is not in the export. Per-person engagement comes from DMs only.
- Carousel posts have no insights.
- Follower counts of other accounts are not in it.
- Comments have no link to their post.
- Time active is an estimate. Before the recent view-log window it is a floor.

**Google Drive scheduled export.** _Last mapped: 2026-10-25_ Meta keeps one
folder in My Drive, `meta-<YYYY>-<Mon>-<DD>-<HH>-<mm>-<ss>`, and adds each
day's export inside it as an unzipped `instagram-<account>-<date>-<id>`
folder. `scanMetaFolder` returns each of those as its own export. It also
takes the folder itself as one unzipped export, or plain zips as the parts of
one export (dated by `parseMetaFolderName`). A Drive export with no files yet
is skipped; one with files must hold still for 15 min (`DRIVE_STABLE_MS`). The name has no account, so the username is read from
`personal_information.json` after unzipping (`exportAccount`); another
account's export is skipped. The newest
export builds the report. Every other export not yet archived is unzipped,
archived and its copy removed (`archiveOnly`); a failed one is retried hourly,
or at once if it changes. A copy canceled by Drive is retried after 10 min
even if the folder's fingerprint has not changed. The view says **Google Drive watched** when a Drive
folder is found. The first real export (2026-10-22) has the same top folders as a device export, media included. Copying it with `copyfile` failed on 2026-10-23 (`ECANCELED` on one DM photo) and left the report on that Oct 22 export. Drive stays in stream mode; Brain2 reads each file instead. See `docs/INSTAGRAM_AUTO_UPDATE.md`.

### Export archive (every export, merged)

_Last mapped: 2026-10-23_

The report pipeline keeps only the newest exports (`keepExports`). The
archive keeps all of them (`electron/instagram-archive.js`). It runs after a
build is marked good and before `prune`, and once at watcher start for any
export folder not archived yet.

- `archive/blobs/<aa>/<sha256>` holds every file of every export once, by content. Hard links when on the same disk, so an unchanged file across daily exports costs nothing. Pruning an export folder does not touch the blobs.
- `archive/manifests/<exportDir>.json` maps each export's paths to blobs, so any old export can be rebuilt.
- `archive/messages.json` merges all DMs. A message is keyed by thread folder, time, sender and a content hash, and keeps the first and last export that held it.
- `removedMessages` lists DMs an earlier export had and a later one does not: **removed** (unsent or deleted), **edited** (same time and sender, other text), or **chat gone** (the whole thread is missing). The view shows them under "Unsent, deleted and edited messages" (`cogs:instagram:removed`, `/api/instagram/removed` in dev).
- Limit: a message sent and removed between two exports was never in any export. Daily exports keep that gap to a day.
- Meta's Latin-1 text is fixed on the way in (`fixText`).
- Half-copied `exports/*.partial` folders are never archived. A blob copy goes to a temp file and is renamed, so a failed copy leaves no short blob.

**Planned:** checks for when the first real Google Drive export lands are in `docs/INSTAGRAM_AUTO_UPDATE.md` → "TO DO LATER". The same "gone since" merge for followers and following (unfollows), comments and likes. Showing archived photos of removed messages (the blobs are kept; the view lists them as attachments for now).

### Monthly export reminder

_Last mapped: 2026-10-23_

Everything after the request is automatic; a device export's request is not.
Accounts Center can also repeat an export to Google Drive or Dropbox on a
schedule (Meta's deep-link guide, checked 2026-10-23). That route is not
tested yet; see `docs/INSTAGRAM_AUTO_UPDATE.md`. A monthly row,
**Request a new Instagram export**, sits on the Reminders list
(`lib/instagram-export-reminder.ts`). It uses the normal reminder clock in
`lib/reminders.ts`: Inbox copy, header bell until Dismiss, and a Telegram
text with the Accounts Center link when Text me is on. Its description holds
the link and the steps. The steps and link have one copy,
`lib/instagram-export-steps.ts`, shared with the view's `ExportSteps`.

- The status line shows **Reminder** with the next fire time and a switch. On means the row exists. Off deletes it.
- The view seeds it once per device, after the report status loads. The first fire is one month after the export date at 10:00, or the next 10:00 when that has passed. A deleted row stays deleted (`brain2-instagram-export-reminder-seeded` in localStorage).
- Each switch-on gets a new id (`reminder-instagram-export-<ms>`), because a deleted id is tombstoned for sync.
- Export settings are always JSON, All time, all information. A date-range export leaves whole sections empty.

Later routes (iPhone app, APIs, free tools) and what each can and cannot
reach are in [`docs/INSTAGRAM_AUTO_UPDATE.md`](../../../docs/INSTAGRAM_AUTO_UPDATE.md).

## Instagram: open one account

_Last mapped: 2026-10-23_

`InstagramView.tsx` hosts the report frame. A Person's **View Instagram data ↗** stores the handle (`openInstagramFor`, `lib/instagram-report.ts`), switches to this tab, and on the frame's `load` the view posts `{ brain2Instagram: "open-account", handle }` into it. The bridge script that `injectBridge` (`electron/instagram-report.js`) puts in the report calls the report's own `openAcct(handle)`. An account not in the export opens an empty card.

_Last mapped: 2026-10-23_ **Account card ↔ Person.** The report's per-account card (`openAcct`: follow state, DM threads sent vs got, likes, saves, comments, rankings, timeline) is the Instagram relationship card. The bridge adds an **Attach to Person** bar to its header (`ACCOUNT_BAR` in `electron/instagram-report.js`): pick a Person, **New person**, or when linked, **Open** and **Unlink**. The frame posts `{ brain2Instagram: "account", action }`; `InstagramView` answers with `person-state` and writes `personProfile.instagram` through `lib/instagram-person-links.ts` (one account, one person). **Open** and the texts report's open-person now open the Person as a popup over Data (`openItemDetailPopup`, `lib/points-ledger-nav.ts`; the shell listens in `app/page.tsx`). The Points ledger still opens the item page. The pop-out has no shell, so the texts report there still alerts.

## Browser history (`browser`)

_Last mapped: 2026-10-27_

**Kept rows only grow.** The view stores merged visits in IndexedDB key `visits`. A later file adds visits that are not already here (same URL and millisecond, or the same second when CSV or Excel has dropped the milliseconds). A shorter export never removes older visits, including months Chrome itself has dropped. **Screen Time:** `lib/chrome-sessions.ts` paints each site stretch on the Screen Time scope (pen = site name, local servers by page title, sites under 3 visits in `Other sites`, notes start `logged from chrome browser data`, YouTube notes list minutes per video). It merges through `mergeSessionEntries`, so edits and deleted ids win. The backlog is ~3,500 blocks (~1.2 MB); watch the localStorage quota. It may overlap blocks from the ActivityWatch Screen Time sync.

_Last mapped: 2026-11-01_ **Live.** The phone hub reads every Chrome profile's own `History` file every 15 minutes (`lib/chrome-history-reader.ts`) and drops new visits in the same inbox, so the page stays current through the day without the extension. The extension still works; the merge drops visits both sent. Safari is not read.

`BrowserHistoryView.tsx` (Sources → Browser) takes one file per Chrome profile and merges them. The Brain2 extension (`extensions/chrome-history/README.md`) exports yesterday at 12:05am local and posts it to `/api/chrome-history`. While the app is open on localhost:3000, `hooks/use-chrome-history-inbox.ts` merges that day into the same IndexedDB and paints the new visits. A JSON copy also lands in `Downloads/Brain2 Chrome/`. Quick Chrome History Export still works: JSON, CSV, or Excel, and every profile downloads as `history.json` (or `.csv` / `.xlsx`), so the file name is the profile name — rename each file before adding (`Work.json`, `Phone.json`). Several files can be chosen at once or dropped on the page. A row missing a URL is skipped; it does not reject the file. Google Takeout `Browser History` JSON (`time_usec`) is read too. The extension’s envelope (`brain2: "chrome-history"`, `profile`, `day`, `visits`) is read by `historyFileFromPayload`. Files are kept in IndexedDB (`brain2-browser-history`, `lib/browser-history-store.ts`) because they are too big for localStorage. Picking the same file again still runs, and only new visits are stored. All analysis is `lib/browser-history.ts` (pure, tested in `lib/browser-history.test.ts`): merge, site kinds, sessions (30 min gap), Google searches, YouTube videos.

- YouTube topic is a keyword guess from the title (`TOPICS` in the lib). The export has no channel or description. **Planned:** fetch channel and category by oEmbed if the user opts in.
- Active time is session span plus one minute per page. An estimate.
- Not in the Instagram/Texts shell: charts are small inline SVG, skin is `browser-history-view.css`.
