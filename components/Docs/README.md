# `components/Docs/` — Docs tab

_Last mapped: 2026-12-01._

On a phone (`max-width: 767px`) the window fits the width, fields are 16px, and the link sheet scrolls inside the screen. Desktop chrome is unchanged.

_Last mapped: 2026-12-01._ **Phone editor.** The wrapped desktop toolbar (four 44px rows of keys and native font pickers) no longer mounts on a phone. While the page has focus, `phone-format-bar.tsx` docks one row of keys on top of the keyboard, the Notion / Google Docs mobile shape: **Aa**, **Select all**, bold, italic, underline, strikethrough, lists, outdent / indent, link, image, clear formatting, undo, redo, and a pinned **hide keyboard** key. The row scrolls sideways. **Aa** opens a text sheet above it: style (Title, Heading, Subheading, Body, Quote), size − / +, and a font list drawn in each font. The sheet applies to **Selected text** or **Whole doc**. It opens on Selected text when text is highlighted, else on Whole doc. Whole doc font strips every inline family and sets the page font. Whole doc size strips inline sizes and sizes the whole page.

Why: on iOS a tap on a toolbar key or a native picker took focus from the page and dropped the selection, so bold, font, and size landed on nothing, and select-all-then-font changed nothing. Now every key cancels its pointer down so focus stays, and `DocumentEditor` keeps the last range in the page (`keptRange`) and puts it back before a command. The size and font sheet styles that kept range directly (`applyInlineStyleToRange` in `lib/doc-html.ts`), so it works even after a blur. The bar sits above the keyboard by `visualViewport` (`useKeyboardInset` in `use-docs-phone.ts`), because the iOS web view lays the keyboard over the page. The first build put the bar under the app's own keycap deck (`components/Mobile/keyboard/`), not the iOS keyboard: the deck is a page layer at z-index 14000, so `visualViewport` never shrank and the bar sat at the bottom behind it. The bar now sits on `--m-keyboard-h` while `html.m-keyboard-open` is set, above the deck. It carries `data-m-kb-companion`, so a tap on it is a tap on the deck and does not put the deck away; its hide key carries `data-m-kb-leave` and does. The bar's caps and the Aa sheet use the deck's chassis and silver caps.

**Phone keycaps.** On a phone every Docs key is a silver keycap (`docs.css`, "Phone keycaps"): the menubar as a 4-column grid of icon-over-word caps (Save and Archive gained icons), Secret, the info key, folder and document rows, home keys, the link sheet, and the Day / Week Log bars. The save pill is a small CRT window.

**Desktop keycaps.** _Last mapped: 2026-12-01._ The menubar, the home Blank / Upload keys, the info key, and the format tools are the same silver keycap (`.docs-cap`, skirt from `.todo-cap`). New has a navy legend and no ring (no blue rim on any key, 2026-12-03). Delete and Archive are the grey modifier. The caption's minimize, maximize, and close marks are small keycaps; they are still drawn chrome, not a window manager. The save pill stays a CRT.

Top-level **Docs** workspace in **Brain2**: Windows 95 chrome around a single-pane WYSIWYG
editor (Notion / Google Docs style). Outer window caption, menubar keys, and status
counts are a whisper of the house [milled fascia](../../docs/DESIGN_STYLE.md#milled-fascia);
the white document surface and editor paper stay as they are. Documents are ordinary `note` items in
`task-store` (`lib/note-types.ts`) with rich **HTML** in `Item.body`, optional
folder / font / status attributes, and auto-save.

Mounted from `app/page.tsx`. Last selected doc + folder filter persist via
`lib/app-navigation.ts` (`docsDocId`, `docsFolder`). In-document scroll, folder
homepage scroll, and the recent-docs sidebar restore after refresh or leaving
the Docs tab (`ui-scroll` slots `docs:<id>` / `docs-home:<folder>` / `docs-sidebar`).

Copy in a document stays the person's words. A later gutter (Wave 13, GS-4) may
mark an is-of-identity or an allness word and offer a dated rewrite; it will
not block save or replace the sentence on its own.
[`docs/ScienceandSanityBrain2.md`](../../docs/ScienceandSanityBrain2.md).

## Public door

`app/page.tsx` mounts `DocsPanel`. Trip Itinerary Plan
(`components/Modules/workspace/itinerary/DocPlanView.tsx`) mounts `DocumentEditor`
and calls `documentFont`, `loadDocumentBody`, `setDocumentBody`, and `setDocumentFont`
from `doc-actions.ts`.

Those helpers write `note` items through `useTaskStore` (`addTask`, `updateTask`,
`deleteTask`; type `NOTE_TYPE_ID`) and the HTML body through `lib/doc-persist.ts`
(`putPersistedDoc`, `deletePersistedDoc`).

Interiors: `DocumentEditor` and `LinkDialog`.

## Files

| File | Purpose |
|------|---------|
| `DocsPanel.tsx` | Tab orchestrator: folder sidebar, document list, title/folder fields, auto-save, archive/delete. Caption **Brain2 Docs**. Recent rows show orb/thumbnail identity (`orbFor` / `.docs-doc-orb`). `data-ui-name="Docs"` — this tab is **user notes**, not the repo manual Help/Inspect would load. |
| `DocsHome.tsx` | Empty / home face: **Blank**, **Upload**, and the import keys (`.docs-milled-key`). |
| `text-mirror-host.tsx` | _Last mapped: 2026-11-07._ Mounted in `app/layout.tsx`. While a `typed-text` rule is on (BIM Chat adds it, `lib/rules/`), watches real keystrokes in every input, textarea, and contenteditable. On blur, Enter/submit that clears the field, removal, or page hide, it raises one `typed-text` event (`fireRuleEvent`); the rules engine adds text over each rule's threshold to that rule's Docs note under a bold "source › field · time" header and a blank line. Skipped: pastes and drops, password fields, `.docs-editor` (a Docs page would re-add itself whole), `data-text-mirror="off"`. A field is added once per identical text. Source comes from the open dialog and the field's aria-label, label, placeholder, or `data-mirror-source`. If the target note is open in the editor it will not show new entries until reopened. |
| `selection-menu.tsx` | _Last mapped: 2026-11-07._ Right-click menu for highlighted text in a document: Add to Quick Add, Add to BIM chat, Add to list, Attach to item as note, Turn into log. Each send is recorded per document. |
| `DocumentEditor.tsx` | contenteditable surface + formatting toolbar (fonts, sizes, lists, images, PDF ingest, links, topic links) |
| `format-menus.tsx` | _Last mapped: 2026-12-01._ Desktop font list (each name drawn in that face), size stepper, and ink / highlight swatches. A pointer down on the menu does not take the selection out of the page. |
| `DocGraph.tsx` + `doc-graph.css` | _Last mapped: 2026-12-02._ Graph of documents. An orb is a page and grows with the links pointing at it. A hollow ring is a `[[name]]` with no page yet; a small square is a `#tag`. Solid edge: a link, thicker when named more than once. Dashed edge: near in words. Keys: **Animate** (pages appear by creation time), **Local** (the open page and its links, depth 1–3), and the gear: Obsidian's graph settings in house form. Filters: search (`#tag`, `title:word`), tags, names with no page, orphans, near lines. Groups: a query and an ink (house plastics); the first match wins. Display: arrows, local depth. Kept per device on `brain2-docs-graph`. Logic in `lib/doc-topics.ts`. |
| `TextNetwork.tsx` + `text-network.css` | _Last mapped: 2026-12-02._ **Network** on the menubar. A text network of the words in the open page, the shown docs, or all docs (InfraNodus-style, logic in `lib/text-network/`). Size is betweenness, ink is topic (house lamps only). Beside it: the diversity state, main concepts, topics, gaps with bridging questions (**Add** to Quick Add, **Ask BIM** fills BIM chat), gateways, and compare with another page. Pick up to three words to light their neighbors and list the paragraphs that hold them, words marked; a paragraph opens its doc. **Page** opens or makes a page named by the picked word. **Hide** leaves words out (kept on `brain2-text-network-hidden`); **Hide top** rebuilds without the main concepts. **GEXF** and **CSV** export. |
| `TopicRail.tsx` | _Last mapped: 2026-12-03._ Every key on the rail is the silver keycap; Link keys are the grey modifier. A **Topics** key folds the whole rail to one line of counts, and each row label is a key that folds that row (kept per device, `brain2-docs-rail`). Under the title: Links, From, Near, Outline, Mentions, Unlinked, Tags. **Context** (Obsidian's "show more context") turns From and Unlinked into one row per page with how many places and the paragraphs that hold the mention. Each Unlinked page has a **Link** key: the plain words in that page become links to this one (`linkMentionIn` in `DocsPanel.tsx`, write surface `docs-link-mention`). |
| `phone-format-bar.tsx` | _Last mapped: 2026-12-01._ Phone only. Format row docked on the keyboard and the **Aa** text sheet (style, size, font, Selected text / Whole doc). |
| `phone-format-bar.test.tsx` | Phone editor: bar on focus, Select all, whole-doc font, size on a kept range after blur. |
| `use-docs-phone.ts` | `useDocsPhone` (767px gate) and `useKeyboardInset` (keyboard height from `visualViewport`). |
| `doc-find-bar.tsx` | _Last mapped: 2026-12-01._ Cmd/Ctrl+F find bar over the page. `findRanges` matches case-insensitively and never across two blocks. |
| `doc-find-bar.test.tsx` | Matcher, and Cmd+F → count → Enter / Shift+Enter → Escape in the editor. |
| `LinkDialog.tsx` | Ctrl/Cmd+K hyperlink dialog (optional display text + URL) |
| `DocInfoDialog.tsx` | _Last mapped: 2026-11-12._ Read-only **Document info** sheet behind the round "i" key beside the save pill. Dates (created, last modified, last opened before this visit, opened now), size (words, characters, blocks, images and links, reading time, HTML size), and place (folder, status, font, secret, source, times text was sent out, tags, id). |
| `day-log-bar.tsx` | _Last mapped: 2026-11-24._ The Day Log BIMBY in Docs. `DayLogBar` sits above an open Day Log: **Rebuild**, and a box to correct or add in your own words (kept word for word, then rebuilt), with the kept amendments listed and ✕ to drop one. `DayLogMaker` sits on the DAY LOGS folder home: a date and **Build day log**. Logic: `lib/day-log-bimby/`. |
| `week-log-bar.tsx` | _Last mapped: 2026-11-24._ The Week Log BIMBY in Docs, same face and classes as `day-log-bar.tsx`. `WeekLogBar` above an open Week Log (**Rebuild**, amend box, kept amendments). `WeekLogMaker` on the WEEK LOGS folder home: any day, its week is built. Logic: `lib/week-log-bimby/`. |
| `doc-actions.ts` | Create / rename / folder / font / body / status / delete helpers over `note` tasks. `createImportedDocument` keeps the source created and modified times. `markDocumentOpened` stamps the open time. |
| `docs-import-sheet.tsx` | _Last mapped: 2026-12-02._ **Import from Google Drive**, **Import from Mac Notes**, and **Import from iPhone Notes**. One file at a time: Back, Skip or Import. Nothing is written in bulk. A small Docs window: milled caption with a CRT title and count, the shared `.b2-close-key` ×, a progress meter, the page on white paper in its own font, and keycaps (`data-no95`) in the bottom bay. For Google, each page comes in through your browser (below); a failed or slow download shows **Try again** in the alert strip. |
| `doc-actions.test.ts` | Unit tests for doc-actions |
| `docs.css` | Outer window chrome: milled caption bay, metal menubar keys, CRT status counts (paper untouched) |
| `document-editor.css` | Page surface, list markers, toolbar, embedded link/video cards |

## Related helpers (`lib/`)

| File | Purpose |
|------|---------|
| `doc-page-setup.ts` | _Last mapped: 2026-12-03._ Paper (Letter, Legal, Tabloid, Executive, Statement, A3, A4, A5, B5), orientation, margin, kept on the note as `docsPageSetup`. Save as PDF prints on that paper. Also the per-device view prefs and a pure `paginate`. **Planned:** the full-screen editor (menus, outline, Pages or Scroll view, zoom) that draws sheets from it. |
| `doc-html.ts` | Sanitize HTML, selection and range styles (`applyInlineStyleToRange`, `clearInlineStyleIn` for whole-doc changes), markdown→HTML one-shot migration, word count |
| `doc-links.ts` | URL detect / normalize / auto-linkify for typed and pasted links |
| `doc-topics.ts` | _Last mapped: 2026-12-02._ Wiki titles, aliases, and typed links, plus saved `data-topic` anchors. Builds the graph and the term index (shared words only; a word in one page cannot make a near edge). Links carry a count. Obsidian-style reads: `backlinkContexts`, `unlinkedContexts` (paragraphs, cut around the mention), `localTopicGraph` (depth), `filterTopicGraph`, `groupInks`, `docTags`, `matchesTopicQuery`, `inboundCounts`, `timelapseOrder`. |
| `google-fonts.ts` | Allow-listed Google Fonts catalog + stylesheet loader |
| `image-resize.ts` | Client-side downscale/compress for image uploads |
| `pdf-to-html.ts` | pdfjs ingest → editable HTML paragraphs/headings/lists |
| `doc-opened.ts` | Last-opened time per doc id, per device (localStorage). Kept off the item so opening is not an edit: no `docsUpdatedAt` bump, no History row, no sync write. |

## Behavior

- **Folders** are free-form labels on `NOTE_ATTR.folder` (`docsFolder`); sidebar shows All / Unfiled / named folders.
- **Status** (`draft` / `evergreen` / `archived`); archived docs are hidden from the default list.
- **Font** defaults per document via `NOTE_ATTR.fontFamily`. _Last mapped: 2026-12-01._ The desktop font key opens a list where each family is drawn in that face, with **Selected text** or **Whole page**. Whole page strips every inline family, then sets the page font. Selected text (and the size stepper, ink, and highlight) put the last range back before they style, so opening the menu no longer drops the highlight. A new doc starts in **Source Sans 3**, and a doc with no stored font falls back to it (`DEFAULT_DOC_FONT` in `lib/google-fonts.ts`). It replaced Merriweather. Docs already saved with Merriweather keep it. Headings no longer jump to Playfair on their own.
- **Writing tools** on the desktop bar, the same set the phone bar already had plus a few more: strikethrough, alignment, indent, checklist, table, line, subscript, superscript, text color, highlight, undo, redo. **Planned** for a later pass, and not this bar: comments, suggestions, version history, footnotes, headers and footers, equations, and more than one person in the same page.
- **Topics.** _Last mapped: 2026-12-01._ A topic is a document title. Type `[[` and pick a title, or close `[[Title]]`, `[[Title|alias]]`, or `[[relation::Title]]`. The token becomes a link (`a.docs-topic`). Opening a name that has no page creates that page. The title row lists Links (out), From (backlinks), and Near (the term index in `lib/doc-topics.ts`). **Graph** on the menubar draws the same picture. The Ollama chunk index in `lib/doc-retrieval/` is still the question ranker.
- **Network.** _Last mapped: 2026-12-02._ The Graph pane has two faces: **Graph** (pages and their links) and **Network** (the words inside them). Same `graphOn` switch, `graphFace` picks the face, so every path that closes the graph closes both. See `TextNetwork.tsx` above and [`lib/text-network/README.md`](../../lib/text-network/README.md).
- **Images** are resized before insert; **PDFs** are ingested as editable HTML (best-effort for text PDFs). Telegram journal photos and forwarded PDFs also land here as notes in folder **From phone** (`lib/ingest/apply-scan-doc.ts`).
- **Import.** _Last mapped: 2026-12-02._ On this Mac, **Import from Google Drive** lists every Google Doc and Sheet from Drive for desktop (created time, modified time, folder). The page is Google's own HTML export, so a Sheet keeps its cell colors and column layout. A Sheet comes in as one table per tab. The font most of a page uses becomes the doc's page font, and other fonts named inline are loaded in the preview and the editor (`fontsInHtml` in `lib/google-fonts.ts`). _Last mapped: 2026-12-02._ The page comes over through the default browser: `exportGoogleDriveDoc` in `electron/google-drive-docs.js` opens Google's export link there (in the background), waits up to 2 minutes for the `.html` (Doc) or `.zip` (Sheet) to land in `~/Downloads`, reads it, and moves it to the Trash. Why: the `.gdoc` files on disk are only an id, and Google refuses sign-in inside Electron ("This browser or app may not be secure"), even with a Firefox user agent, so the app never signs in to Google itself. Images are fetched without a sign-in; one that needs it keeps its Google link. **Import from Mac Notes**, and **Import from iPhone Notes**. One file at a time: Back, Skip or Import. Nothing is written in bulk. A small Docs window: milled caption with a CRT title and count, the shared `.b2-close-key` ×, a progress meter, the page on white paper in its own font, and keycaps (`data-no95`) in the bottom bay. For Google, each page comes in through your browser (below); a failed or slow download shows **Try again** in the alert strip. |
| `doc-actions.test.ts` | Unit tests for doc-actions |
| `docs.css` | Outer window chrome: milled caption bay, metal menubar keys, CRT status counts (paper untouched) |
| `document-editor.css` | Page surface, list markers, toolbar, embedded link/video cards |

## Related helpers (`lib/`)

| File | Purpose |
|------|---------|
| `doc-html.ts` | Sanitize HTML, selection and range styles (`applyInlineStyleToRange`, `clearInlineStyleIn` for whole-doc changes), markdown→HTML one-shot migration, word count |
| `doc-links.ts` | URL detect / normalize / auto-linkify for typed and pasted links |
| `doc-topics.ts` | _Last mapped: 2026-12-02._ Wiki titles, aliases, and typed links, plus saved `data-topic` anchors. Builds the graph and the term index (shared words only; a word in one page cannot make a near edge). Links carry a count. Obsidian-style reads: `backlinkContexts`, `unlinkedContexts` (paragraphs, cut around the mention), `localTopicGraph` (depth), `filterTopicGraph`, `groupInks`, `docTags`, `matchesTopicQuery`, `inboundCounts`, `timelapseOrder`. |
| `google-fonts.ts` | Allow-listed Google Fonts catalog + stylesheet loader |
| `image-resize.ts` | Client-side downscale/compress for image uploads |
| `pdf-to-html.ts` | pdfjs ingest → editable HTML paragraphs/headings/lists |
| `doc-opened.ts` | Last-opened time per doc id, per device (localStorage). Kept off the item so opening is not an edit: no `docsUpdatedAt` bump, no History row, no sync write. |

## Behavior

- **Folders** are free-form labels on `NOTE_ATTR.folder` (`docsFolder`); sidebar shows All / Unfiled / named folders.
- **Status** (`draft` / `evergreen` / `archived`); archived docs are hidden from the default list.
- **Font** defaults per document via `NOTE_ATTR.fontFamily`. _Last mapped: 2026-12-01._ The desktop font key opens a list where each family is drawn in that face, with **Selected text** or **Whole page**. Whole page strips every inline family, then sets the page font. Selected text (and the size stepper, ink, and highlight) put the last range back before they style, so opening the menu no longer drops the highlight. A new doc starts in **Source Sans 3**, and a doc with no stored font falls back to it (`DEFAULT_DOC_FONT` in `lib/google-fonts.ts`). It replaced Merriweather. Docs already saved with Merriweather keep it. Headings no longer jump to Playfair on their own.
- **Writing tools** on the desktop bar, the same set the phone bar already had plus a few more: strikethrough, alignment, indent, checklist, table, line, subscript, superscript, text color, highlight, undo, redo. **Planned** for a later pass, and not this bar: comments, suggestions, version history, footnotes, headers and footers, equations, and more than one person in the same page.
- **Topics.** _Last mapped: 2026-12-01._ A topic is a document title. Type `[[` and pick a title, or close `[[Title]]`, `[[Title|alias]]`, or `[[relation::Title]]`. The token becomes a link (`a.docs-topic`). Opening a name that has no page creates that page. The title row lists Links (out), From (backlinks), and Near (the term index in `lib/doc-topics.ts`). **Graph** on the menubar draws the same picture. The Ollama chunk index in `lib/doc-retrieval/` is still the question ranker.
- **Network.** _Last mapped: 2026-12-02._ The Graph pane has two faces: **Graph** (pages and their links) and **Network** (the words inside them). Same `graphOn` switch, `graphFace` picks the face, so every path that closes the graph closes both. See `TextNetwork.tsx` above and [`lib/text-network/README.md`](../../lib/text-network/README.md).
- **Images** are resized before insert; **PDFs** are ingested as editable HTML (best-effort for text PDFs). Telegram journal photos and forwarded PDFs also land here as notes in folder **From phone** (`lib/ingest/apply-scan-doc.ts`).
- **Import.** _Last mapped: 2026-12-02._ On this Mac, **Import from Google Drive** lists every Google Doc and Sheet from Drive for desktop (created time, modified time, folder). The page is Google's own HTML export, so a Sheet keeps its cell colors and column layout. A Sheet comes in as one table per tab. The font most of a page uses becomes the doc's page font, and other fonts named inline are loaded in the preview and the editor (`fontsInHtml` in `lib/google-fonts.ts`). The export is fetched with the saved sign-in's cookies written as the Cookie header (`signedInFetch` in `electron/google-drive-docs.js`): a plain session fetch left out Google's SameSite=Lax cookies, so Google answered 401. _Last mapped: 2026-12-02._ That fix was not enough: Google refused the sign-in inside Electron, so the session never got its `SID` cookies and every export still answered 401. The sign-in window and the fetches now present as Firefox (`BROWSER_UA`), and `electron/google-login-preload.js` hides `navigator.userAgentData` in that window only. `googleDriveStatus` (IPC `cogs:drive:status`) says whether `SID` / `__Secure-1PSID` / `__Secure-3PSID` is saved. The sign-in window closes itself once it lands back on Drive signed in. **Import from Mac Notes** reads Notes.app (iCloud and On My Mac), one note at a time, and keeps the note's dates. **Import from iPhone Notes** is on the iPhone app: install **Brain2 Docs Notes** once, then Read Notes. The shortcut posts each note to the Mac, and this sheet asks Import or Skip. A file already brought in is left off the list.
- **Links**: click to open, right-click to edit, Ctrl/Cmd+K, paste URL onto selection, type URL + space to auto-link.
- **Find**: Cmd/Ctrl+F opens a find bar over the open document instead of the browser's own find. It starts with the highlighted text if there is a short one. Enter and Shift+Enter (or Cmd/Ctrl+G and Shift+Cmd/Ctrl+G) step through matches, with a count. Escape closes it and leaves the current match selected in the page. Matches are painted with the CSS Custom Highlight API, so the saved HTML is never touched. The `::highlight()` colors sit in `doc-find-bar.tsx` because the build's CSS parser rejects that selector. When the Docs tab is hidden, Cmd+F stays the browser's.
- **Paste**: Cmd/Ctrl+V pastes plain text (no rich formatting), like Google Sheets.
- **Place**: refresh or switching tabs restores the open document (or folder homepage) and scrolls back to the last reading position. Hiding the Docs tab does not store a zeroed `scrollTop`.

Trip Itinerary module **Plan** views reuse `DocumentEditor` via the module `doc` view kind (`workspace/itinerary/DocPlanView.tsx`).

_Last mapped: 2026-11-02_ The toolbar has a **Secret** checkbox. A secret document is left out of search and BIM answers unless secrets are unlocked (`lib/secrets-store.ts`). It still shows in the Docs list.

_Last mapped: 2026-11-07_ **Selection doors.** Highlight text and right-click (a link still opens the link dialog). `components/Docs/selection-menu.tsx` offers five doors:

- **Quick Add** and **BIM chat** go over window events (`lib/doc-selection/doc-selection-bus.ts`). `hooks/useQuickCaptureHotkey.ts` opens Quick Add seeded with the exact text. `components/Bim/bim-key.tsx` opens the console and `use-bim-chat.ts` shows the text in the compose well. It is not sent; the person sends it.
- **Add to list** makes an item (`createListItem`) in a list picked with `ListPicker`.
- **Attach to item as note** appends a dated `noteLog` entry to an item picked with `ItemPicker`.
- **Turn into log** reads a clock out of the text (`lib/doc-selection/detect-clock.ts`, "10:30 walked outside"), prefills time, day and text, and writes through `applyDiscreteLog` at that minute.

Every send adds a record to `useDocOutLinks` (`lib/doc-selection/doc-out-links.ts`): doc id, kind, text, target id and label. The target keeps its own copy, so the record is only a map of where a doc's text went. **Planned:** an editor sidebar that lists those records and jumps to the target, and removal of a doc's records when it is deleted.

_Last mapped: 2026-11-24_ **Nested and built-in folders.** A `/` in a folder label nests it: `LOG DOCS/DAY LOGS` shows as DAY LOGS under LOG DOCS. A parent folder lists its own docs and every nested folder's. `LOG DOCS`, `LOG DOCS/DAY LOGS` and `LOG DOCS/WEEK LOGS` always show, even empty (`folderTree` in `DocsPanel.tsx`). **Day Logs** (one per day, `DAY LOG · 2026-11-24 · Tuesday`) are written there by the Day Log BIMBY ([`lib/day-log-bimby/README.md`](../../lib/day-log-bimby/README.md), standard in [`docs/DAY_LOG.md`](../../docs/DAY_LOG.md)). **Week Logs** (`WEEK LOG · 2026-W48 · Nov 23–29`) are written to WEEK LOGS by the Week Log BIMBY ([`lib/week-log-bimby/README.md`](../../lib/week-log-bimby/README.md)). Log Docs use the Karla font. A Day Log or Week Log rebuilt while it is open reloads in the editor unless there are unsaved keystrokes. **Planned:** MONTH LOGS, SEASON LOGS, YEAR LOGS, TRIP LOGS and SPAN LOGS beside DAY LOGS, and [E12] links that open the row in Tracking ([`docs/LOG_DOCS_PLAN.md`](../../docs/LOG_DOCS_PLAN.md)).
