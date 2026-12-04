# Brain2 design style

This file is the desktop style only. The iOS / mobile app is
`docs/MOBILE_STYLE.md`. Desktop rules here do not apply there.

This file is how a screen is judged. Product features live in the spec mapping.
Major redesigns are planned. The three layers below are the order a change is
read in. Motif pictures are a material in the palette. They are not the first
screen. Inside layout, [the screen stays pleasing](#the-screen-stays-pleasing)
wins when a local note would make it ugly.

A room may be much more magical, esoteric, and beautiful in how it moves.
The house already has three of these, and wants more of this kind of thing:

- **Willpower gems and their physics** on Home → Habits. The plate is
  `components/Home/Habits/panel/willpower-gems.tsx`, on the control panel
  `habits-control-panel.tsx`. The integrator is `lib/willpower-physics.ts`.
  The week’s stones come from `lib/willpower-stones.ts`.
- **Orbs in Lists.** Photographs in `public/orbs-removebackground/`, named by
  `lib/orbs-manifest.ts`, placed by `components/Lists/views/FolderViewIcons.tsx`,
  picked in `components/Icons/OrbPicker.tsx` (`OrbPickerDialog`).
- **Collapsing sand** on the Habit detail window. Add/Edit Habit
  (`components/Home/Habits/daily-task-form-dialog.tsx`, `data-ui-name="Habit form"`)
  closes through `useWindowSandClose` / `WindowSandClose`
  (`components/ui/window-sand-close.tsx`). The grains are
  `components/ui/window-sand-sim.ts`.

Person birthday cakes join that family later. The plaque on a person
(`components/People/person-detail.tsx`) ships now as a drawn pixel cake:
milled silver, a phosphor candle, the same machine as the fascia. The cake
will later be a photograph chosen from a folder of cute PNGs, the same idea
as willpower gemstones (`public/gems-removebackground/`) and list orbs
(`public/orbs-removebackground/`). That folder is not built in this step,
and the plaque does not load images.

The feel to add, through the whole house, is an old Nintendo DSi: pixel type,
hard pixel edges, and small glowing indicator lights. The retrofuturistic,
esoteric-technology vibe is the direction of the redesigns. These docs should
help that, not freeze a plainer costume.

Under the magic, the hardware discipline is 1970s and 1980s Braun and
Teenage Engineering. See [Braun and Teenage Engineering](#braun-and-teenage-engineering).
Two house rules ride with it: [no emojis anywhere](#no-emojis), and
[no orange](#no-orange), ever.

[`DESIGN_REFS.md`](DESIGN_REFS.md) is the stills. [`UI_NEXT.md`](UI_NEXT.md) is
the open layout work.

---

## Failures

Four bugs. A screen that does one of these is wrong even when it is pretty.
They are bugs, not a style.

1. **Hidden doors.** Do not hide working chrome behind a File / Capture /
   Review menu, or behind a popover that swallows doors that are the chrome.
   The header’s capture, review, and system keys are the machine. A menu that
   replaces them is the bug.

2. **Card restack.** Do not restack a working instrument into floating white
   cards. Related numbers and tools stay one instrument. A white card on the
   desktop for each sibling stat is the bug.

3. **Sanded rooms.** Do not sand a module’s own interior into the shared kit.
   An installed room may keep its own furniture. Pulling that interior into
   `components/ui/` so two rooms match is the bug. Its records stay Items
   ([`MODULE_PLATFORM.md`](MODULE_PLATFORM.md)).

4. **Fake quotations.** Captions that teach Korzybski, Alan Watts, and Jung
   are welcome. The failure is unsourced, invented, or paraphrased-as-quote
   content. A quote or a teaching on screen must be real and verified, and it
   must carry a source. Do not avoid philosophy. Do not invent a line and set
   it in quotation marks.

A status line that reports an event, a date, and a count is still a good voice
for a count (“Pushed 9 times since Jul 3”). That voice is not a ban on a
teaching caption. The note on the count voice is
[`ScienceandSanityBrain2.md`](ScienceandSanityBrain2.md).

## No "should"

_Last mapped: 2026-10-16._ A house rule. No UI text tells the person what they
should do. A label, a tooltip, an empty state and a help line each state a
fact, in neutral ink.

- Say when, not how late: "Waiting since Tue", not `waiting 3d` or "Overdue".
- Say what happened, not what it means: "Pushed ×3", not "Behind".
- No "should", "must", "absolutely", "too late" or "!" in chrome. Required is
  the person's own mark, so it reads "you marked this one", not "must be done".
- No alarm color for a state of the person's day. Missed, a full load and a
  pushed row wear neutral ink. Warm red is kept for one thing: an estimate
  overrun (minutes past the estimate).
- A verb keeps its word, its key and its record. Renaming a verb (for example
  **Missed**) needs the person's yes first.
- The person's own words (a ritual prompt, a note, an affirmation) are theirs.
  The rule covers chrome, not what they typed.

Phase 15 B audit: [`archive/TODO_REDESIGN.md`](archive/TODO_REDESIGN.md) (resolved 2026-10-27; the rule above is what still binds).

## No emojis

_Last mapped: 2026-11-24._ A house rule, on the desktop and on the phone. No
emoji anywhere: not in labels, keys, tooltips, empty states, toasts, menus,
placeholders, chat replies a BIM or BIMBY shows, generated copy, or docs.

- A key says its word, or carries a drawn icon from the house set. A Braun or
  Teenage Engineering legend is a word or a small engraved glyph, never a
  picture-font sticker.
- Plain typographic marks are type, not emoji: `×`, `~`, `→`, `·`, `•`.
  A symbol that the system may draw as a color emoji (for example `⚙`, `✅`,
  `❌`, `✨`, `⭐`) counts as an emoji. Use a drawn icon or a word.
- Star *icons* drawn in the house line are fine. A star emoji is not.
- The person's own words may hold emoji. That is data, not chrome. The rule
  covers what the app draws and writes.
- A prompt for a model that writes UI text says no emojis.

Moved off emoji on 2026-11-24. A React screen uses `lucide-react`. A thing
lucide does not draw is a house glyph in `components/Icons/house-glyphs.tsx`
(same `createLucideIcon` grid). Vocab words name an icon in `picture`
(`lib/vocab/pictures.ts`, drawn by `components/Icons/vocab-picture.tsx`).
A module that builds HTML strings uses lucide's paths as inline SVG
(`components/Modules/workspace/gradsearch/icons.ts`). Plain text (a BIM chat
line, a Day Log) uses a word: "Photo", "New to try:", `[auto]`. Two tests
still hold emoji because they stand for a person's own message.

---

## Layout

Placement, before materials. These rules are how someone lays out a screen.
They are not a lecture on metal or phosphor.

<a id="the-screen-stays-pleasing"></a>

### The screen stays pleasing

Pleasingness is a requirement. A screen that is ugly is wrong even when a
room README, a packing comment, or a feature line asked for the cram, the
clip, or the wrap. That local note loses. Simplicity stays with the
requirement: do not add chrome to look busy.

**Gestalt.** Related controls sit together (proximity). Peers look like one
set (similarity). A row or a column is one path (continuity). A group reads
as finished (closure). One frame holds one job (common region). The simplest
figure that still tells the truth wins (prägnanz). Peer controls share one
baseline and one row when the container has room.

**Order.** Gaps inside one group are even. Edges that should match, match.
A frame and the panels inside it are one color family. Do not put a foreign
border color on the outside of a panel.

**No orphan wrap.** A row of peer buttons does not wrap as three with one
left alone underneath when a fourth fits on the first row, or when two and
two would be even. Tracking did this: Time Grid, Activity Log, and Day Log
on the first row, Tracking log alone on the second. That wrap is wrong.

**No clipped chrome.** A button bar or a submit control inside a bordered
panel needs inset padding on all four sides. Overflow must not shave the top
bevel or the outer buttons. Clipped toolbars have shown up in several
places. The day summary well used to be one: LIST, BULK, LATEST, COPY, and SUBMIT NOTE. That log is now a single retrospective textarea, so those keys are gone. When
you see a clipped toolbar, fix the padding first.

**Type.** The three sizes below still hold. The smallest hint has to be
readable at a glance. Do not specify a size so small the hint fails. A 9px
nameplate is a short engraved word on the mill. It is not a size for a
sentence. Collapsed overview cards left that size: Home tiles and Modules
catalog cards set their words in Karla, about 2px larger (plates 13px,
footers 11px). The date plate, Home panels, and opened instruments stay on
the pixel face.

**Dead instruments.** Hide a control that does not apply to the current
view. Leaving it up as a dead instrument is the miss. A door that still
works stays visible (failure 1).

**Clocks and popovers.** A clock and a popover belong to the instrument
panel: beveled chrome, phosphor for the selection. The closed field accepts
a typed time (`8:00 AM`, `16:02`, `1pm`); blur or Enter stores `HH:MM`. A
clock mark opens the panel. Now lives inside that panel. The popup receives
its own clicks inside a dialog, above the dialog and its backdrop. An armed
hour or minute holds the page still so the wheel steps that drum. The analog
face is the cream ceramic clock — rim and metal 12, 3, 6, and 9 — with ornate
silver hands on a small brass cap. Ceramic is the default dial. A small
control switches center paintings, shuffles them, or hides and restores one
for this browser. Confirm writes the drums. Cancel, Escape, and a click
outside close without changing the field. A double-clicked drum takes a typed
part. They are not the platform's flat blue picker.

### One job per region

Name the regions before decorating them. Each region answers one question:
where am I, what can I do, what am I looking at, what just happened.

A header does not also hold the document. A document well does not also hold
the room’s settings. A status strip reports counts; it does not grow a second
toolbar. A sidebar that is “things I can drop onto the document” does not
also become a settings form.

If a region has two jobs, split it. If two regions have the same job, they
are one region.

### Reading order

One path, top to bottom and left to right: identity, then the period or the
mode, then the work, then the utilities. The verb that opened the screen sits
on that path. The eye should not have to hunt for it.

The current day or current period is a state of a key or a column in that
same row — sunken, marked, obvious. It is not a second navigator floating
somewhere else, and it is not a balloon that changes the row’s height.

When a global date and a panel date can disagree, they are one cursor, or
they are labeled as two different jobs. Two unlabeled date bars are a broken
reading order.

Urgent content sits on the path. A queue with a count is not tucked behind a
disclosure while empty counters take the fold. The open task is in
[`UI_NEXT.md`](UI_NEXT.md).

### Shared alignment edges

Sibling controls share one left edge, one top edge, or one baseline. A row of
keys shares one height. A column of labels shares one width so the values
line up. Nested regions align to the parent’s content edge, not to a new
center. Do not center one control in a row of left-aligned siblings.

Sibling wells of one instrument share one height. Leftover width becomes
another module of that same height, or the row wraps. Do not stretch one pane
(`fr` plus `align-items: stretch`) so it eats the row. The Home top strip
already does the equal-height version (`home-overview.tsx`, `--home-tile-h`).
That wrap is for equal-height wells that do not fit. It is not permission
for an orphan button
([no orphan wrap](#the-screen-stays-pleasing)).

### Related controls in one group

Controls that change the same object sit in one group, in the order the hand
uses them. Sort sits with the view it sorts. A rocker sits with its sibling
rockers. Previous / next / today sit on the period they move. A destructive
action stays in that group, separated by space or a rule, still visible.

Do not split one verb across a toolbar, a popover, and a footer. Do not give
one group two different alignments. A control that does not apply to this
view is hidden, not left on the panel as a dead instrument.

Header, when the window is wide: title at the left, period or mode in the
center, utilities at the right — one strip. Stack that strip only when the
window is actually a phone. “Today” is a pressed state in the period group,
not a larger control.

### Empty space only as a pause

Leave empty space where the eye rests between regions: after the header,
before the document, between two different jobs. Inside one group, pack tight,
about 4–8px. Those gaps stay even. The pack is not a reason to drop the
inset that keeps a bevel intact. Do not open a wide gap between every
sibling, and do not crush two regions into one strip so the pause disappears.

Reserved empty furniture may stay when it is the place work will land — an
empty bucket, an empty queue, a column that is today’s and happens to be
clear. That space is a region with a job. It is not a hole, and it is not a
reason to collapse the region away.

### Type size is the hierarchy

Three sizes are enough.

- The largest type is the thing the region is for: the title, the value, the
  name.
- The next size is the control the hand uses.
- The smallest size is the caption, the count, and the basis of an estimate.

Sibling labels in one group share one size. Do not set a hint larger than the
value it explains. Do not give every label the same size and weight and hope
color will sort them. The smallest hint is still readable at a glance. A
size so small the hint fails is the wrong size.

Precious marks stay small, about 12–16px, so they do not become a second
caption. A pressable jewel may be a little larger (the Habits row edit stone
is 18px) and still not a toolbar icon.

### Phone layout

_Last mapped: 2026-10-27_

Guidance from 2026-10-21 for a phone layout inside one room. No existing room changes because of that list. The model is the To do tab (`components/Home/ToDo/todo-chrome.css`, "Redesign 2026-10-21" blocks).

Under 720px a room gets its own layout, not a shrunk desktop.

- **Header as a held machine.** The screen strip (title, count, one-line readout) sits on top, the settings key beside it. Then full-width rows: the nameplate, then the view keys as equal word keys, then the action keys in one even row.
- **Keys at least 44px tall.** Peers share one row and one width. No orphan on a second line; drop a key into its sibling's menu instead.
- **Rows in two lines.** Name first (up to two lines), with at most two keys at the right. Then one small meta line.
- **Verbs in the drawer, in an even grid** (3 × 2), with the rest under More….
- **Wells stack one per row.** Empty ones are hidden.
- **Trays open as a bottom sheet.**
- Same materials as desktop when the phone page stays on the mill: phosphor glass, silver keycaps for word keys, milled keys, small lamps. A Home phone page may leave that skeuomorph.

**Home, decided 2026-10-27.** On Home, a phone screen and a desktop screen are two pages. They share the data and the writes. They do not share the layout. The desktop mill stays the desktop page. Do not restyle that mill with media queries so it becomes the phone. The phone page may leave the skeuomorph. Habits, Plan, To Do, and Tracking switch at `max-width: 767px`. Goals keeps `(max-width: 720px)`, the width its fascia already used. How the five sections switch is in [`components/Home/README.md`](../components/Home/README.md#phone-and-desktop). A slant (Hipgnosis, retrofuturism, and the others) still applies only when someone asks for that slant by name.

### Laying out a room

1. Name each region and its one job.
2. Put the regions in one reading order.
3. Align siblings to one edge, one height, and one baseline. Peer buttons
   stay one row when they fit. If they must break, break even.
4. Put related controls in one group, in hand order. Hide a control that
   does not apply to this view.
5. Put a pause only between regions. Inside a group, keep the gaps even,
   and inset a button bar on all four sides.
6. Set the three type sizes. The smallest hint is still readable at a glance.
7. Then choose materials from the palette, or invent furniture. Invention is
   allowed when the layout above holds, including
   [the screen stays pleasing](#the-screen-stays-pleasing), and the four
   failures are avoided.

### Placement that already works

These are examples of where things sit. They are not furniture to clone onto
the next screen.

| Room | Regions | Where |
|------|---------|--------|
| Habits Daily | The grid is the document. One column holds the gauges, sort, rockers, and the willpower plate. | `habits-control-panel.tsx`, `.hab-desk` |
| Lists | Tree, desktop, inspector. Toolbar keys are grouped. The two status counts are labeled (this folder / tree). | `components/Lists/enhanced-list-view.tsx` |
| Home top strip | Date, review, points, and today’s progress are one instrument on all five Home tabs. Leftover width is equal-height squares. | `home-overview.tsx`, `home-chrome.css` |

### Dialogs

One body. The actions are one row at the foot, in the order of the decision.
One size ladder is enough: small, medium, large. The list picker on item
detail is secondary to the item body.

### Choosing a list or an item

_Last mapped: 2026-10-24_

A list or an item is a catalog. It can hold thousands of rows. Do not put
that catalog in a `<select>`, `NativeSelect`, or Radix `Select`. Those menus
grow into one unreadably long line, cannot be searched, and do not fit the
field.

Use the shared pickers. They are the same shape as **Lists** on the item
detail rail: a search field, one name per row, a bounded scroll.

- **Lists** — `ListPicker` (`components/Lists/list-picker.tsx`).
  `mode="single"` chooses one list. `mode="multi"` ticks several. A
  single-choice field stays single. `pinnedChoices` adds a row such as
  **Any list**; an empty id means nothing is chosen. `SingleListPicker` is
  that one-list field. **New list** is on when creating a list belongs in
  the moment (an attribute’s scope) and off when the field must name a list
  that already exists.
- **Items** — `ItemPicker` (`components/Lists/item-picker.tsx`). Pass
  `{ id, title }[]`. Single or multi the same way. A long catalog stays
  capped; the rest of the rows ask the person to keep typing.
- **A long set of option strings** (a selection attribute whose choices come
  from a list) — `StringPicker` in that same file, once there are more than
  a handful.

`NativeSelect` stays for a short enum: a type, a status, a period, a pen, an
item type. **Add attribute → Add to** lists only the lists this item already
belongs to, so that one menu stays short.

The picker is the width of its field (`.catalog-field`). Names truncate.
The control does not grow with the longest name.

A dirty editor does not close as if it were clean. Cancel, close, ×, and
overlay-click prompt when the draft differs from the open baseline: **Save
changes**, **Cancel** (stay), **Exit without saving**. A clean editor closes
at once. Use `lib/unsaved-changes.ts` and
`components/ui/unsaved-changes-guard.tsx`. Auto-saving surfaces (Docs,
Tracking view prefs, global Settings fields) stay clean and close at once.

### Numbers the person did not type

A duration, a clock, or a time the app filled in is marked: a leading `~` and
a dashed amber **est.** chip (a paper chip, not a light — the no-orange LED
rule under [DSi pixel and lights](#dsi-pixel-and-lights) still applies).
**Planned:** move the chip off amber, per
[No orange](#no-orange). The tooltip states the basis in plain words
(“4 pages × 10 min each”) and the chip can confirm or correct it. The same
mark anywhere a derived value shows. Implementation:
`lib/estimated-values.ts`,
`components/Home/ToDo/ledger/CompletionTimeLine.tsx`.

### Tag chips

One chip language for Tags (not mood, context, op categories, or keywords):

- **Tracking catalog tag** — color bead + name everywhere it is shown
  (Tags library, pen settings, block editor, Habits catalog, working-now,
  Activity Log “counts as”, Day Log block beads).
- **Item tag** — plain chip of the string name; when
  `normalizeTag(name)` matches a catalog tag, add that tag’s bead (the value
  stays a string, not an id).
- **Double-click** opens tag settings (`openTagSettings` /
  `openTagSettingsFromName`), the same gesture as double-clicking a pen color
  for pen settings. Single-click on a toggle chip still selects. Data
  chart rectangles drill; they do not open tag settings.
- Mood tone / mood-pen chips use `.trk-mood-chip`, not `.trk-tag`.

Implementation: `catalog-tag-chip.tsx`, `ItemTagChip.tsx`,
`open-tag-settings.ts`.

The packing half of the old depth notes — one instrument, tight gaps inside a
group, equal-height siblings, one header strip — is this section. Nested
metal, hairlines, and phosphor are [Depth](#depth--spacing), below.

---

## Palette

Not a quota. These are materials a room **may** use. Home → Habits and Lists
are rooms that turned out well. They are not templates to clone onto the next
screen. A new room may invent its own furniture when the layout rules hold
and the four failures are avoided.

The direction is more magic, not less. More esoteric technology, more pixel,
more small lights, more interaction that is beautiful because it moves.
Object chrome, the milled fascia, phosphor, nested depth, and the willpower
plate are materials and examples. They are not a rule that the next room must
wear them. A word key is the exception: it is the silver keycap
([Keycaps](#keycaps)). Seafoam and cornflower are the spare plastics.

### Braun and Teenage Engineering

_Last mapped: 2026-11-24._ The industrial-design ancestors of every
instrument in the house: Braun hardware of the 1970s and 1980s (Dieter Rams
and Dietrich Lubs: the ET calculators, the T and SK radios, the clocks and
lighters) and Teenage Engineering (OP-1, OP-Z, the Pocket Operators, the
field series). They sit under the DSi lights and the esoteric technology.
They are the discipline, not a second costume.

What to take from them:

- **Less, but better.** Every key, lamp, and readout has a job. Nothing is
  added to look busy. This is the same rule as
  [The screen stays pleasing](#the-screen-stays-pleasing).
- **A grid you can see.** Keys sit on one even pitch, in ranks and files.
  Round or near-square keys, the same size within a group. The grid is the
  ornament.
- **Small, exact legends.** Short words or a tiny engraved glyph, in one
  small face, set to the same edge every time. Labels sit on or right beside
  the thing they name.
- **Color as code, not decoration.** A quiet body (silver, pale gray, white,
  graphite) with one accent per job. An accent marks a function (the action
  key, the on lamp, the selected track) and means the same thing in every
  room. Take the accents from the house lamps: phosphor green, ice blue,
  dusty violet, seafoam, cornflower. Do not borrow the Braun or TE orange or
  the Braun yellow.
- **Honest controls.** A knob turns, a slider slides, a key presses down,
  a switch has two states you can read across the room. Show state with the
  part itself (a lit lamp, a key that stays down), not with a floating badge.
- **Playful precision.** TE's humor lives in tiny pixel graphics and odd
  little animations inside a strict frame. That frame is where the house's
  magic goes.

<a id="steer-away-from-orange"></a>

### No orange

_Last mapped: 2026-12-02._ **No orange. Allie does not like orange.** This is
a hard rule, not a preference. It covers chrome, rims, keys, lamps, accents,
charts, focus rings, hover states, tags, warnings, and borders, on the desktop
and on the phone. Amber and peach count as orange. Reach for green, blue,
violet, seafoam, cornflower, silver, or neutral ink.

- **Focus rings.** The browser's own ring follows the system accent, which is
  orange on some Macs. Every ring is set by hand: navy `#121266` on fields,
  ice `#9ad7ff` on keys. A dialog panel (`.ui-dialog-content`) shows no ring
  at all (`app/win95.css`). That stray ring was the orange rim around the
  Inbox. _Fixed 2026-12-02._
- **Warm red** stays only for its few named jobs (the now line, a true fault,
  an estimate overrun).
- **A color the person picked** (a pen, a tag) is theirs and may be orange.
  Nothing the house paints is.

The LED rule in [DSi pixel and lights](#dsi-pixel-and-lights) is the same rule
for lights.

### Magical interaction

Make more interactions in the family of the three already named at the top of
this file.

- Willpower gems: a photographed crystal in a chrome well; one habit gem per
  weekday completion; plate-click stirs a real integrator; grabbing a gem does
  not press the well. Detail:
  [Willpower gems](#willpower-gems--example-of-perfect-design).
- Lists orbs: personal photographed objects on velvet, dragged free, swept
  into a grid by auto-organize (`FolderViewIcons.tsx`,
  `lib/lists-icon-grid.ts`). The sweep can leave a trace. The objects are the
  beauty.
- Habit-form sand: the window becomes lit grains, heaps, then blows away
  (`useWindowSandClose`, about 4.8s). Reduced motion snaps shut.

A motion earns its place by being the verb: organize, open, drag, close,
complete. `prefers-reduced-motion` cuts to the end state. A looping sticker
on a white card is not this family. A rare dissolve, melt, or flock on a real
verb is.

### Type faces

_Last mapped: 2026-11-02_

**DotGothic16 is a favorite house face.** the owner really likes it. Reach for it
first when a screen wants a pixel face with character, in the web app, the
Electron app, and the phone. It is the face of the habit names and detail
lines on the phone Habits page, and of the BIM console chat history
(`--bim-mono`). It reads well at 13–16px.

- Load: `app/layout.tsx` puts `--font-dotgothic` on `<html>` (from
  `lib/fonts/dash-segment-faces.ts`), so every screen has it.
- Use: `font-family: var(--face-dotgothic)`. The stack is in `app/win95.css`
  and falls back to `w95fa`.
- One weight, 400. Set `font-synthesis: none`. No bold, no light outline (see
  [DSi pixel and lights](#dsi-pixel-and-lights)).

The other faces stay. Karla is the body and tile copy. `w95fa` is the chrome
pixel face. Silkscreen is legends and − +. DotGothic16 joins them; it does not
replace any of them.

### DSi pixel and lights

_Last mapped: 2026-10-29_

The wanted handheld feel is an old Nintendo DSi: chunky pixel type, hard pixel
edges, and small glowing indicator lights. The pixel face already in the app
is `public/fonts/w95fa.woff`. It is a Windows pixel font, not a DSi font file.
Use it as pixel type. The DSi part still to push is the lamp: a few pixels of
glow that say power, mode, or on.

Pixel fonts are filled glyphs only. That is Silkscreen, DotGothic16, `w95fa`,
and any other pixel face, in the web app and in the phone / iOS app. Do not
put a white, cream, or light outline, lace, halo, or stroke on them. No
`-webkit-text-stroke` or `text-stroke`, no `paint-order` stroke, and no
multi-offset `text-shadow` or `drop-shadow` filter that traces the glyph in a
light color. A one-pixel light lip does the same lace on these faces. The
Needs Attention title (`.home-na-title`) was
`text-shadow: 0 1px 0 rgba(255, 255, 255, 0.75)`, and each block picked up a
white edge. Habits phone tabs such as “Season (2)” had the same look. `w95fa`
has one real weight. `font-weight` above that weight (600, 700, bold) makes
WebKit paint a light fringe around the glyphs. That fringe is the same lace.
On pixel faces set `font-synthesis: none` (and do not use a light
`-webkit-text-stroke`). Do not “bold” a pixel face by synthesis. A dark
shadow for depth is a different thing. The Dash word glow stays the ink’s own
bloom. The phone states the same ban in `docs/MOBILE_STYLE.md`.

Lights already in the house, to make more of:

- Yes/No cells: `HabitLedLamp` in `components/Home/Habits/sheet/habit-led-lamp.tsx`.
  Square plate, circular well, a visible die. **Small LEDs** (default on)
  keeps them at 15px.
- Round power lamps on fascia keys (a radial phosphor in a gunmetal ring).
  Active mode is that lamp plus a CRT well, not a sunken gray folder tab.
- The glass percent tube `percent-led-bar.tsx`, and the numeric luminaire
  `percent-led.tsx` when the loading bar is off.
- Grade meters: `noble-gas-tube.tsx` — glass finger-tubes, plasma length is
  the percent.

**LED colors: green, blue, purple. No orange.** A lamp, LED, meter, or
glowing indicator lights in phosphor green (`--hab-crt-green`, `#74c695`),
ice blue (`#9ad7ff`), or dusty violet (`#7d6bb8`). Sage `#aacdb8` is the
default habit LED tint (`DEFAULT_PERCENT_LED_TINT` in `lib/habit-led.ts`,
since 2026-11-02; it was the violet). On the phone it also lights the week
grid squares, the heatmap, and the selected day (`--hab-phone-sage`). Red is
kept for the now line and for a true fault. Do not use orange or amber
light: no amber LED, no amber “ghost” or “warning” lamp, no orange plasma.
Keep orange out of chrome as much as possible. A pen color the person
chose is theirs and may be orange; that is data, not chrome. Older amber
lamps in the house (`noble-gas-tube.tsx`, `home-chrome.css`,
`tracking-chrome.css`, and others) are to be moved onto these colors.

The stills do not include a DSi. What they do cover, and what they do not, is
in [`DESIGN_REFS.md`](DESIGN_REFS.md#gaps).

### Retrofuturistic esoteric technology

The house is a machine that is also an esoteric instrument: racks with
something living wired into them, stones set where solder would be, pixel
pointers that become a figure, a scrying glass, voltage drawn like an
engraving. That is the vibe of the redesigns. Win95 bevels
(`app/win95.css`) are one ancestor inside it — a quote of inset, navy focus,
and pixel type — not the costume every new room must keep, and not a ban on
leaving it.

<a id="personal-computer-ancestors"></a>

### Personal computer ancestors

_Last mapped: 2026-12-02._ Brain2 is inspired by old personal computers and
consoles, roughly 1977 to 1998. **Sony is a huge inspiration.** The stills are
in `designrefs/personal-computers/` (see
[`DESIGN_REFS.md`](DESIGN_REFS.md#personal-computers)). Read them as
machines you could hold.

- **Commodore PET 2001.** A pale plastic body with a black glass band across
  the front, a wide wordmark in that band, and a small model line beside it.
- **Apple II.** A warm case, a monitor that sits on top, separate paddles and a
  tape deck: one machine made of parts you can point at.
- **Pyramid handheld.** Smoked black glass, a grid of lights, one thin green
  pinstripe along the edge, and a row of small slide switches with tiny
  legends under them.
- **Sony PlayStation and PSone.** Platinum gray plastic, round discs set into
  flat planes, soft chamfers, small colored marks used sparingly, and very
  quiet type. The calmest machines in the set, and the one to lean on most.
- **Sega and Nintendo.** Deep black cases with one red or blue band, vents
  drawn as rows of slits, and labels set straight onto the plastic.

What to take:

- A **nameplate band**: smoked glass in a platinum chamfer, a wide 1970s
  wordmark in silver chrome (Michroma, `lib/fonts/device-faces.ts`), and an
  engraved model line in small tracked caps.
- **Chamfer and plinth** for depth: a light top lip, a darker lower lip, and a
  solid ledge under the part, so it reads as a raised object, not a flat card.
- **Front-panel switches** for a setting the person flips often. A slot, a
  ribbed nub, a tiny lit tell when it is on.
- **Vent slits** and one **phosphor pinstripe** as the quiet ornament.
- **Mystery:** dark glass, low contrast type on it, one faint glow. The device
  keeps a little back.

What not to take: orange or amber (see [No orange](#no-orange)), the yellowed
beige of aged plastic (stay platinum and silver; see Metal), brand logos, and
any single machine copied whole.

The worked example is the Inbox body in `components/inbox.css` ("Device
body"). The Inbox tried the nameplate band as its mast on 2026-12-02 and went
back to the plain caption: it was not liked there.

<a id="chrome-and-black-mirror"></a>

### Object chrome

A material for a precious object. The willpower plate is the worked example,
not a piece to stamp onto every control.

- **Rim:** photoreal silver chrome. Stacked silver / pewter rings, a specular
  highlight on the top arc, a raised outer bevel. Milled, not a 1px outline
  on a gray pill.
- **Well:** black lacquer / black mirror. A dark radial glass. The object
  sits *in* a cavity.
- **Object:** a photograph (crystal, gem, orb), not a generic line icon.
  Y-sort and physics may treat it as a solid in the well.

Use this when the point of the control is the object. A room that is not
showing a jewel does not owe the plate a twin.

<a id="milled-fascia"></a>

### Milled fascia

_Last mapped: 2026-10-29_

A material for a row of instruments, when the room wants machined keys. Not
the required start for every new tab.

| Piece | What it is |
|-------|------------|
| **Bay** | Brushed mill (1px horizontal hairlines) on cool silver. Outer `#5c6064` stroke, white top lip, inset pewter, a soft inner shadow. Radius 2–3px. |
| **Nameplate** | 9–12px, weight 700, tracking ~0.14em, uppercase, ink `#2a2c2e`, engraved highlight `0 1px 0 rgba(255,255,255,0.78)` on a smooth face such as Karla. Do not put that light lip on a pixel face. It traces each block and reads as lace; the glyph stays filled ([DSi pixel and lights](#dsi-pixel-and-lights)). A round power lamp may lead the label. Visual dashboard plates (Milled style) and Modules catalog cards are the exception: Karla at 13px, because the 9px pixel plate was too small to read. |
| **CRT** | The value in black glass (`#040a08`–`#070c0a`), a faint phosphor bloom at the top, a gunmetal ring. One green: `--hab-crt-green` (`#74c695`) and `--hab-crt-glow`. Pad the glyphs (about 8px 14px). Do not paint phosphor straight on the mill. |
| **Label** | A padded silver chip (about 6px 9px), two lines at most. Sibling labels share one height. |
| **Key** | A main room switcher (Home, Tracking, Habits period, Operations, Item detail, Plan, Scheduler, Inbox partitions) is a latching [keycap](#keycaps): pale silver skirt at rest, a gap so each cap reads alone. The selected key stays CRT glass plus the round green on-light. A press is the keycap drop: about 2px (`translateY(2px)`), the bottom skirt from about 4px to about 2px, and a soft inner shadow. The face stays the silver gradient. There is no keyframe flash. Every other key on a fascia is a keycap too (since 2026-12-02). There is no raised-metal word key any more. `--fascia-key-face`, `--fascia-key-ring` and `--fascia-key-pressed` now resolve to the keycap. |

A title-bar × is the keycap close (`KeycapClose`; see [Keycaps](#keycaps)),
including Settings and every dialog that uses the shared close. It sits in
the title bar, on `--b2-close-top` / `--b2-close-right` when it is the corner
key. It is not a transparent pip, and it is not a smaller off-center mark.

**Caption keys.** A caption bar that carries a row of actions (the open list’s
Search / Add / Settings / Close in Lists) wears the window title-bar keys: a
22px milled-metal square (the `.fm-title-btn` face and ring) with a small
dark mark (ink over a 1px light lip), and the × is `KeycapClose`. An “on”
key (search open) turns to CRT glass with a phosphor mark.
`.fm-cap-key` + `CaptionKeyGlyph` in `components/Lists/`.

<a id="dash"></a>

### Dash

_Last mapped: 2026-10-20_

Dash is a permanent option: every future version keeps it and the Milled /
Dash switch. Do not remove or fold it into Milled.

A material for the Visual dashboard (the Home widget row), and its second
style beside Milled. Milled stays exactly as it is and is the default for any
vault that already had a layout. Code: `components/Home/dash/`.

Two clusters are the reference. A 1980s Oldsmobile vacuum-fluorescent dash:
one long smoked-glass panel under a gray molded hood, cyan segment digits with
the unlit 8s still faintly showing, gauges built from separate blocks, tiny
engraved legends (FUEL, VOLTS, RPM × 100). A 2011 Prius multi-display: soft
white-blue LCD words, a boxed P R N D column, a stair fuel meter, thin line
pictograms, a clock in the corner.

| Piece | What it is |
|-------|------------|
| **Panel** | One glass for the whole row: near-black teal (`#020708`–`#061214`), a hood shadow along the top edge, a faint diagonal glare, a gray hood rim. Pods are printed on the same glass with a 1px outline at 9% ink. Never a floating card per widget. |
| **Cell** | About 88 × 60 px, 6px gap, dense flow. A kind lists its sizes (`1x1` to `3x2`, `1x3`). Screen pet and Solar remainder draw at `1x1`. |
| **Face** | One reading, one legend, one lamp. At most one foot line, never at `1x1`. No keys on a face. Depth is in the detail. |
| **Digits** | Seven-segment, ghost segments at 8% ink, glow from a drop-shadow. Units (H, M, DAYS, °F) are small printed legends beside the digits, not more segments. |
| **Words** | DotGothic16 in LCD white-blue `#cdeeff` with a soft glow. Legends and units are Silkscreen, 7–9px, uppercase. |
| **Gauges** | Arcs of separate blocks, bar rows of blocks, the Prius stair. A position (the sun across the day) lights one block; an amount lights up to it. |
| **Selector** | Every mode printed, the live one boxed and inverted, like the Prius D. It tells which mode a reading is in. It is not a control on the face. |
| **Ink** | The copy's lamp tints the whole face: phosphor `#5cf2d6`, blue `#8fd3ff`, violet `#b39cff`, white `#e4f3ff`. No amber or orange light, as in [DSi pixel and lights](#dsi-pixel-and-lights). A saved amber reads as violet. |
| **Quiet** | A face with nothing to read turns its lamp off and drops to 55%. It does not go red. |
| **Detail** | The same dialog as Milled with a gray hood frame and the body as cluster glass. The gear is a 22px cap beside the close key. Settings and the first-run guide use the same glass, legends, and boxed choices. |
| **Edit mode** | Pods get a brighter outline and a faint hatch, a dotted grip on top, a resize corner, and ×. Out of edit mode × is hidden and nothing moves. |

Motion stays a verb. Nothing on a face blinks or scrolls. A Countdown that
reaches a milestone glows brighter and holds still.

### Dash readouts outside the dashboard

_Last mapped: 2026-10-20_ The Dash cluster is the house answer for any figure the person reads and sometimes edits, not only the Home row. Reach for it before a bordered box, a serif numeral, or a round button.

- **One glass, no boxes.** Related readouts share a single smoked panel (`#020708`–`#061214`, top-edge hood shadow, faint glare). Readouts are printed on it, split by a fading 1px hairline. No per-readout border, ring, or fill.
- **Segment digits.** Use `SegDigits` (`components/Home/dash/dash-primitives.tsx`) with `cells` set so the ghost 8s show and the width never jumps. Phosphor `#5cf2d6` for the main figure, blue `#8fd3ff` for a secondary one. A value inherited from a rule shows dimmer.
- **Type.** Silkscreen for legends and − +, DotGothic16 for captions and links. Digits are never Georgia or a UI mono.
- **Keys are glyphs.** − and + are bare glowing characters, 50% until hover. No round or boxed keys.
- **Equal pods.** Peers in one panel get equal width, digit height, and row height. A lone one spans the panel.
- **Editable tube.** Put a transparent input over the digits (`caret-color` is the ink) rather than restyling the input.

Shipped example: `PointsDial` in `components/Home/ToDo/task-card/TaskCardSide.tsx`, styled at the end of `task-card.css`. Do the same next for other steppers and counters (estimate cells, count ticks, habit targets). **Planned.**

### Keycaps

_Last mapped: 2026-12-02_

**Keycap buttons are the way to go.** Every button in Brain2 is a keycap: word keys, segmented switches (Day / Week / Month, List / Bulk / Latest), toggle chips (Refer to · Plans · Events), Collapse and Expand, Copy, gear and icon keys, dialog action rows, room switchers and tabs. A new button is a keycap. An old button that is still milled metal, a flat chip, or a pill is a bug to fix, not a style to copy. The only non-keycap controls are the transport disc (Pause, Play, Stop), switches and checkboxes, and text links.

A checkbox is a small square recessed well with a 3px corner, never a blue box, a round pill, or a key. Checked, the well is CRT glass with a phosphor tick (`app/win95.css` → Checkboxes, `components/ui/checkbox.tsx`; 2026-12-02).

The owner likes this button and wants more of it. A word key is this cap. Reach for the pale silver one. Seafoam and cornflower are the only other plastics, for a word key that needs a color. Do not invent a new word-button shape.

Word keys use the ortholinear keycap, from a round-screen terminal the owner picked. The cap is nearly square with a 3–4px corner.

**Rest.** The face is flat, with a soft top-to-bottom gradient (`#f1f3f5` → `#dfe2e6`). A darker skirt is drawn with inset shadows: about 4px on the bottom, about 2px on the sides. A 1px edge, a dark legend, and a small cast shadow under the cap (`0 1px 0 rgba(0, 0, 0, 0.35)`) so the plastic reads as thick. The skirt is dark enough to see. A washed-out skirt looks flat. Dead and disabled keys grey the plastic and the legend. They keep the skirt. On `.todo-cap:disabled` that grey is legend `#7d8185` and face `#c4c8cc` → `#b9bdc1`.

**Hover.** The face lightens slightly. The skirt stays.

**Press.** The cap drops about 2px (`translateY(2px)`). The bottom skirt shortens from about 4px to about 2px. The side skirts stay about 2px. A soft inner shadow appears (`inset 0 2px 3px rgba(0, 0, 0, 0.25)`, the one `.todo-cap` already uses). The face stays the silver gradient. It does not turn into milled metal, and it does not use the 1px fascia sink (`--fascia-key-pressed` / `--b2-shell-key-pressed`). There is no keyframe flash.

- **Default cap (use this):** pale silver. Top `#f1f3f5` → `#dfe2e6`, skirt `#b3b8be`, edge `#6e7378`, legend `#1f2226`. Class `.todo-cap`.
- **Modifier cap** (Session, Sessions, Show, sort, Needs…, View, Delete): darker grey. Top `#c9ccd0` → `#b9bdc1`, skirt `#969a9f`, edge `#55595d`. Class `.todo-cap.is-mod` (`.is-quiet` is the same grey).
- **Primary cap** (+ Add task, Done, Docs New): the silver cap with a navy legend and a small navy lamp before the word. Class `.todo-cap.is-primary`. Navy `#22306c`.
- **No blue rim.** No key carries a navy or blue ring (`outline`) around the cap, primary or not. Removed app-wide 2026-12-03 at the owner's ask. The legend and the lamp mark the primary key. A keyboard `:focus-visible` ring is the one outline that stays.
- **Seafoam cap** (use this green): the same cap in a muted sage. Top `#c8dcd6` → `#b4ccc5` (highlight), skirt `#86a99f`, edge `#4a6b62`, legend `#102820`. Set on the Lists toolbar (`.fm-cap-seafoam`, New List). The older minty seafoam (top `#d4f3e8` → `#b7e6d4`, skirt `#7ebfa8`, edge `#3f7564`) is retired: do not use it for new keys. Class `.todo-cap.is-seafoam` still carries the old paint until it is moved over.
- **Cornflower cap** (use this blue): the same cap in a dusty blue. Top `#aebcda` → `#9eafd1` (highlight), skirt `#7b93c1` (shadow), edge `#4a6298`, legend `#17243f`. Set on the Lists toolbar (`.fm-cap-cornflower`, New Folder and BIMBY). The older pale cornflower (top `#dce6fb` → `#c0d0f6`, skirt `#8aa6e0`) is retired: do not use it for new keys. Class `.todo-cap.is-cornflower` still carries the old paint until it is moved over.
- **Latching keys** (the span keys, and every main room switcher): a lamp at the left. Span keys drop and light green when current. Main switchers (Home’s five rooms, Tracking’s four views, Habits period, Operations HOME / TO DO / PHASES / PARTS / LOG, Item detail, Plan’s season row, Scheduler’s period row, Inbox partitions) use the same pale cap at rest. The selected key does not sink into grey: it stays the CRT, black glass `#070c0a`, green legend `#74c695`, phosphor `--hab-crt-glow`. The on-light stays the small round green lamp (about 7–8px, `#f4fff8` → `#74c695` → `#0b4a32`). Operations and Item detail also keep a dim lamp on the keys that are off. A press is the keycap drop above. The selected CRT stays. The click does not turn it into a grey sink. There is no keyframe flash. Class `.b2-keycap-tab` in `app/win95.css`, on the bay. Header Go keys are already this cap; their CRT glyph stands in for the lamp. To Do span keys stay `.todo-span-key` and are the reference, not a second paint.
- A word key that stays on (`.todo-cap.is-on`, or `aria-pressed="true"` on `.todo-cap`) keeps that dropped cap. A latched room switcher does not: selected stays the CRT, and only the click drops.
- Never cream, yellow, or orange caps.

The two color faces set the four locals the shape already uses (`--cap-top`, `--cap-top2`, `--cap-skirt`, `--cap-edge`) and the legend color. They add no tokens. Silver and the grey modifier keep the `--todo-cap-*` tokens. Do not stack a color face on `.is-mod` or `.is-primary`.

The milled fascia key (raised metal with a mill sink) is retired, 2026-12-02. The bay stays milled metal; the keys on it are caps. Pause, Play, and Stop stay the transport disc. A title-bar × stays `KeycapClose`.

**The cap as tokens.** `app/chrome-tokens.css` carries the whole cap as three recipes for any button that is not the `Keycap` primitive or `.todo-cap`: `--keycap-face` (the silver gradient), `--keycap-ring` (skirt, lip, 1px edge, cast) and `--keycap-drop` (the press). Pair `--keycap-drop` with `translate: 0 2px`, which composes with a button's own `transform`. The skirt in these recipes is glass-dark (`--keycap-skirt-glass`, `rgba(40, 48, 58, 0.25)`), so it reads on any face: over pale silver it lands on `#b3b8be`, over a colored face it is that color, darker. The old names `--fascia-key-face`, `--fascia-key-ring` and `--fascia-key-pressed` point at these, so every rule that used them is already a cap. The global Win95 button skin in `app/win95.css` paints every unskinned button with `--keycap-ring`, a top lip, a 4px corner and the drop, and so do the global `[role="tab"]` and App tabs. That skin outranks most room rules and sets `background-image`, so a room key gets its silver from `background-color: var(--keycap-top2)` (the lip on top makes the gradient). The skin sets no color, so a selected key's CRT `#070c0a` still wins and stays black.

Title-bar × keys are this cap. `KeycapClose` in `components/keycap-close.tsx` is the grey modifier at 26px with a round ×. Hover and keyboard focus turn that plastic brick: face `#7A3C31`, lower face `#78292E`, a darker skirt, a warm legend. The brick is only that hover. It is not a word-key color. The open-list caption × is this key too.

Tracking’s period ‹ › and Today, and the Day | Week span keys, are this same short cap (`.trk-keycap` in `tracking-chrome.css`, about 26px). The selected Day or Week stays the CRT. A press is the keycap drop. They do not stretch up to the date plate.

Code: `.todo-cap` in `components/Home/ToDo/todo-chrome.css`. Other rooms may reuse the class. Working on Now word keys reuse it too. Those strips and popups are not inside `.todo95`, so the same cap is also at the end of `components/shell-chrome.css`, on `.b2-now`. The pinned header paints the same skirt on its own press keys (Go, Friend chat and gallery, Rituals, System, Capture) without requiring the class, because the mill button skin would flatten it. Nav Back/Forward uses that cap with a darker skirt (`#9aa0a6`) and a thicker foot (`0 2px 0 rgba(0, 0, 0, 0.5)`), so the two chevrons read as thick plastic on the mill. Dead Nav keys keep that skirt and grey the face. The Friend fold is a hairline on the Friend nameplate, the same 12px height as Nav, Go, and Rituals, with a centered bar. Nav Back/Forward and the Go keys stay that cap at rest. Focus on Nav and Go, and Go’s current tab, turn the cap into black CRT glass (`#070c0a`) with a green legend (`#74c695`). That focus look stays. Those words have no white shadow and no synthetic bold stroke. The Rituals count is centered on its key. A press is the keycap drop above. Quick Add is the primary cap. The completion popup's word keys (Undo, Skip, Save, Done at, Add) reuse it in `components/Completion/completion-dialog.css` (`.completion-dialog`); that caption is its own full-width CRT bar. Play, pause, and stop on the clock stay the transport disc. The close cap is `components/keycap-close.tsx`. Item detail's Add attribute key reuses this pale silver cap (`.id-keycap` in `item-detail-chrome.css`). Every Inbox button (all three tabs, Clarify, and its small dialogs) is this cap, painted in the "Word keys" block of `components/inbox.css`; `inbox-cap-primary` is its primary cap.

**How it sticks.** Reuse `.todo-cap` in `components/Home/ToDo/todo-chrome.css`, or the header keycap skin in `components/shell-chrome.css`. Do not invent a second word-button shape. The global Win95 button rule in `app/win95.css` (`body.win95-app button:not(...)`) sets `background-image` and `box-shadow`. It is a glass-skirt keycap now, so an unskinned button is already a cap; a room only needs its own rule for a different plastic or size. Each extra `:not()` on that rule raises its specificity. A keycap rule that sets the face, the skirt, or the press must include at least those same exclusions, or an equal number, plus a class. Otherwise the mill paints over the cap and the click goes flat.

The task card header draws this skirt in `task-card.css` (`.task-card-keycap`), not `.todo-cap`, because the card's own key skin flattens a shared cap. Those keys are ↗ Item, Just Start, Just 25, Session with this, Required, and Prioritized. Just Start's face is deep indigo (`#1B143D`, skirt `#070E31`; hover and active a slightly lighter indigo, white legend). Required lights warm when on. Prioritized keeps a soft green glow. The CD transport stays the disc. The push flag is the card's one violet: dusty `#7d6bb8` at one push, deeper by twenty, wash `#b39cff`.

### Transport keys

_Last mapped: 2026-10-27_

This is the Pause, Play, and Stop the house likes. Reuse it whenever a clock
or a player needs those three. `DvdTransportKey` in
`components/dvd-transport-keys.tsx` brings its own face
(`dvd-transport-keys.css`). Do not draw a new one: not a Lucide stroke, not a
square key, not a word button that says Pause.

A 28px circle in the same shallow mill as the header fascia, not a chunky
separate housing. The disc is lightly smoked glass so the metal shows
through, with a thin specular lip and about a 1px press (the disc sinks, the
highlight flips, the mark nudges down). The marks are filled and stamped: two
pause bars, a play triangle whose weight sits just right of center, and a
solid stop square. Near-black ink with a one-pixel lower highlight. The mill
skin in `app/win95.css` excludes `.dvd-key`. An extra `:not()` on that skin
was painting these square; leaving the discs off it keeps this glass face.

Call it with `mark` (`pause` | `play` | `stop`), `label` (the accessible
name), and `onClick`. `pressed` and `disabled` are optional. The header now
well and the Tracking pen clock already use it.

Visual dashboard tiles in the Milled style (`home-chrome.css`, one rule shared with `.mod95` catalog
cards) paint that copy in Karla (`--font-karla` from `app/layout.tsx`), not
`w95fa`. Nameplates are 13px, footers and the old 9px labels are 11px, secondary
lines that were 10px are 12px, and CRT values the Habits sheet had pinned at
18px are 20px. Award stays 22px. The weather degree is 24px. Colors, bevels,
and phosphor stay. Detail handhelds, the date plate, and Home panels stay on
the pixel face.

Padding is part of the material. A nameplate, a CRT, and a label each need
air inside the bay so type does not touch the ring. A milled group keeps
horizontal inset so the first and last key are not clipped by the group edge.
A button bar or a submit row inside a bordered panel needs that inset on all
four sides
([no clipped chrome](#the-screen-stays-pleasing)). Gaps between sibling bays
stay near the header (about 8–14px).

### Left inset

_Last mapped: 2026-10-27_

Left-aligned type needs its own left padding. About 12px inside the control,
and a heading in a well wants closer to 16px before the word. The first glyph
must not sit on the edge of the button, the field, or the well.

This keeps coming back. A heading button whose padding is reset to 0 paints
the word on the well’s edge. An input or textarea that inherits the preflight
`padding: 0` does the same inside a sunken field — the placeholder starts
flush with the left border. A parent’s padding is not a substitute: the
control is what you read. Set `padding-left` on that control. Tracking log
shelf headings (`.trk-logbook-heading-open`) and shelf add fields
(`.trk-logbook-well-add`) are the reference.

`app/win95.css` `:root` exposes `--fascia-*` plus the CRT greens. Unskinned
dialogs, menus, buttons, and nested tabs already inherit that face. Module
CSS imported after `win95.css` still wins. Portaled private skins (`.set95`,
`.inbox-dialog`, `.id95`, `.hab-grade-sheet`, `.hpp95`, `.ops95-dialog`, …)
stay on their own faces. The face token is `--chrome-face`. Settings →
Window gray walks that face along specific computer-chrome grays from the
design refs (`lib/chrome-patina.ts`). It is a piecewise path through those
hexes. It is not a red/blue filter on an arbitrary gray.

Warmth, mix 0 → 100:

| Mix | Face | Where it was found |
|----:|------|--------------------|
| 0 | `#999683` | IRIX cattle, `designrefs/designref1.jpg` (3718 px). Warmest olive furniture. |
| 8 | `#999686` | Warmer olive on that same walk. |
| 16 | `#9a9889` | TENO console, `designrefs/5d58e7b46cf9bd493eb09f761340fb17.jpg` (2827 px). |
| 32 | `#c0c1b9` | Pocket PC silver, `designrefs/36bc1715c629f42e163d54abe8741ac6.jpg` (3641 px). |
| 40 | `#c0bfba` | Same Pocket PC (492 px) and Tek 465B `a898e04c534aeed3017938c701efdb2f.jpg` (39 px). |
| 50 | `#c0c0c0` | Display Properties `60d7202cb958e11734ce0567eb382868.jpg` (716520 px), Win95 MDI, and `app/win95.css`. Classic. |
| 75 | `#b7bcbf` | Cooler gray in the flower-CRT / gadget-wall family. |
| 100 | `#b8bbc0` | Flower CRTs `9d225800a3f631bc7559c83d11f1aaa2.jpg` (435 px). Cooler pole. |

Mix 50 is the **default** preset: the chrome colors measured in the app
before this path replaced the old warmth endpoints. **Default** writes those
tokens back and pauses, the same way Bouba/Kiki Default restores today’s
radii. Sheen, shadow, and highlight at each knot are the companions sampled
with that gray (IRIX and TENO olive ladders, the Pocket PC silver ladder, the
flower-CRT / gadget-wall cool ladder). Between knots the family interpolates
only from one of those palettes to the next. Ink `#404040` / `#3a3a3a` stays
the stored ink. A new room is not required to stay inside that gray. Habits
metal still must not freeze on `#c5c3bc`.

Settings → Bouba/Kiki is an experimental corner mix on shared radius tokens
(`lib/corner-mix.ts`). The **default** preset is the radii measured before
the mix (`--radius` `0.75rem`, fascia `2px` / `3px`, square `0`, the other
literals counted there, and the later GradSearch `11px` / `20px`). Mix 50
restores them and can sit paused. Fields, buttons, selects, windows,
dialogs, list / habit / plan / tracking / settings / header chrome, Tidy,
and the GradSearch shadow root follow those tokens. Tailwind `rounded-none`
is square chrome via `--r-0`. Circles, pills, elliptical lamps, and
non-chrome art (clock paintings, SVG animals, the noble-gas tube drawing)
stay put. CRT green stays put. Bay copy that says “Radius 2–3px” is that
snapshot, not a ban on the mix.

A timed manual shift, on warmth or on corners, previews only inside the
Settings panel. The panel’s own faces, fields, buttons, and edges move
through the in-between values. The rest of the app keeps the previous gray
or corners until that interval ends, then takes the new state and the drift
speed resumes. Instant applies to the whole app immediately. Pause holds.
`prefers-reduced-motion` finishes a timed shift at once, and that end state
is the whole app, because there is no in-between to preview.

Opening another popup does not change that speed, does not start a shift,
and does not ease the gray. Dialogs use `duration-200` for their enter/exit
animation. That utility also sets a transition duration, and the initial
transition property is `all`, so a dialog would fade `--chrome-face` on
mount and on every later token write. `app/win95.css` sets
`transition-property: none` on dialogs. Drift stays on the clock. Only the
Settings dialog, and only while a timed preview is running
(`.set95-drift-preview`), eases its own face between samples.

### Phosphor

One green for CRT values: `--hab-crt-green: #74c695`, glow
`--hab-crt-glow`. Readable. Overlay off by default (`.hab-crt`). Phosphor on
a trace is allowed to be the other green, `#3dff8a`, on Data line traces
only — not a dark CRT canvas, and not on metal readout values. Do not use CRT
grain as a chart that pretends the sample is larger than it is. A clock or a
popover uses this instrument for its selection: beveled chrome, phosphor on
the chosen drum. The closed field takes a typed time. Now is inside the
popup, and the popup receives its own clicks inside a dialog. The analog
face is the cream ceramic clock with ornate silver hands. Ceramic is the
default dial; other paintings switch in the center. Confirm writes the drums.
Cancel, Escape, and a click outside leave the field. A double-clicked
drum takes a typed part. An armed hour or minute keeps the page from
scrolling so the wheel steps that drum. It does not use the platform's flat
blue picker.

<a id="depth--spacing"></a>

### Depth

Nested metal is one way to build a region. The outer case is raised
(`--w95-raised`). Inside it, a sunken well (`--w95-sunken`) holds the document
or the readout. Controls on a sunken strip are raised again. Fields use
`--w95-field`. That stack is depth. A soft drop-shadow card is the floating
card in failure 2.

Fine grooves, pinstripes, engraved rules, and inset hairlines on furniture
are welcome. They are texture on the object, not clutter to sand off. Steal
FR4 traces as engraved rules, not as a circuit-board photograph pasted on the
grid.

Ink on a light surface stays dark (`#111`, or a true muted gray). Do not
inherit the desktop’s white muted text onto a pearl or gray field. Text-field
focus is navy `#121266` on every input (`win95.css` / `--ring`). A frame and
the panels inside it stay one color family. A foreign border on the outside
of a panel is the wrong paint.

The app page’s gutters stay the desktop field (`pcb-backdrop`; teal by
default). The BRAIN2 title bar spans the window. A room’s own field meets
those gutters. It does not paint a full-bleed sheet over the title
(`margin-left: calc(50% - 50vw)` was the white shifting block).

Where the mill already is, and which surfaces are still flatter, is
[Fascia rollout](#fascia-rollout). Using the mill there is a choice. Inventing
furniture is the other choice.

<a id="willpower-gems--example-of-perfect-design"></a>

### Willpower gems — example of perfect design

An interaction that turned out well. More of this kind of motion. Not a plate
to copy onto every jewel, and not a Habits skin to paste onto Plan.

The plate is a photoreal chrome and black-mirror oval
(`willpower-gems.tsx`). **Willpower gems** is the face. It is a real
push-button (`data-no95`, so the global bevel cannot flatten it). Press sinks
the face (`.is-pressed:not(.is-holding)` only — never CSS `:active`, so a gem
drag cannot fake a press) and stirs: a visible hop plus a short whirl. Each
stir uses a fresh seed.

- **Week satellites.** Each completion this week adds one copy of that habit’s
  photographed gem around the central crystal (`lib/willpower-stones.ts`,
  derived from completions). Undo that day and that copy leaves. At the
  compact panel, satellites stay about 12px. Physics enlarges the same
  handful on a larger oval. Gems do not tunnel through the crystal (solid XY
  cylinder). Stones behind the PNG paint behind it (Y-sort).
- **Invert.** The far-left row gem inverts while that habit has any completion
  on the visible week. Invert leaves when the last hit this week is undone.
- **Grab is not a press.** Pointer-down on a satellite, including through
  transparent PNG holes, does not fire the plate button. Grab lifts z; release
  keeps that height and the pointer velocity. Airborne gems skip the oval
  fence until they land. Gems paint outside the rim (`overflow: visible`).
  The photographed shape stays honest (no squash, no drop-shadow).
- **Physics lab.** Opens a wider window with a live twin plate on the same
  integrator (`lib/willpower-physics.ts`), mapped onto the larger oval. CRT
  wells name the step’s laws. Knobs are painted thumbs over a native range.
  The dialog does not spin at 60fps while idle. Edits persist until Reset.
  The crystal is a solid and the PNG is the occluder.
- **Settings changes the crystal.** Upload, knock-out, and restore live in
  Habits Settings (`WillpowerGemsSettingsField`). The plate is not a file
  picker.

The control column stays compact (196px). Open Physics to enlarge the plate.
Do not auto-grow the oval to hold a crowded Sunday. Later ideas stay in
[`components/Home/Habits/README.md`](../components/Home/Habits/README.md).

<a id="house-motifs"></a>

### House motifs

Three pictures are available materials. Use one when the region’s job is
that picture. Invent another picture when the layout holds and the four
failures are avoided.

| Picture | It can mean | Already nearby |
|---------|-------------|----------------|
| **Brain** | Memory, identity, the mind of the house. A hemisphere, folds, or copper traces in the shape of cortex. A photographed brain or an engraving. A face drawn on it is a mascot. | **BRAIN2** caption (`AppHeader`); Inbox brain key |
| **Light bulb** | A spark: capture, an idea, something just noticed. Glass, filament, screw base, a glow inside the glass. A flat yellow glyph is not this object. | Header pin-bar capture (`.hpp95`) |
| **Graph nodes** | Items, lists, folders, pens, or tasks that relate. Nodes (pads, jewels, small orbs) joined by traces or patch cables. Density is welcome when the edges stay traceable. | Scheduler Dependencies (`components/Scheduler/DependencyGraph.tsx`); counts-as chains; folder relations |

A motif may be engraved, phosphor-lit, or a photograph in a chrome well. It
sits beside the room’s own furniture. The frame does not become brain
wallpaper, a bulb theme, or a chart-library graph.

<a id="look-at-habits--how-to-extend"></a>

### Habits Daily — a room that turned out well

Open it to see one interior that went far. Do not clone `.hab95` onto the
next room. Do not extract its chrome into `components/ui/`.

| What is there | Where |
|---------------|--------|
| Control panel: gauges, sort, rockers, willpower plate in one column | `habits-control-panel.tsx`, `.hab-desk` |
| Cockpit rockers, metal sort plate, panel lamps, glass percent tube, noble-gas tubes | `cockpit-switch.tsx`, `habit-sort-control.tsx`, `habit-led-lamp.tsx`, `percent-led-bar.tsx`, `noble-gas-tube.tsx` |
| Small bar rocker (15px plate) for a short caption. Not the cockpit rocker | `habit-led-switch.tsx` `HabitBarRocker`, `.hab-bar-rocker` |
| Willpower gems | [above](#willpower-gems--example-of-perfect-design) |
| CRT phosphor | `habit-chrome.css` |
| Period keys Daily / Weekly / Monthly above the sheet; active key is CRT plus a power lamp | `habit-chrome.css` |
| Day view: today plus the weekly % column. Heatmap: a light sidebar, not a dark board | `task-grid.tsx` |
| Sand close on Add/Edit Habit | `daily-task-form-dialog.tsx` |

Yes/No cells are the panel lamps. **Small LEDs** default on (15px); off lets
the lamp fill the cell. The loading bar defaults on (a thin glass tube plus a `%`). A background click, Escape, or the skip × leaves the Add/Edit Habit sand close immediately. Add/Edit Habit keeps one scrolling page. A milled section-jump strip — raised keys, the active key sunken navy — sits above that well and scrolls only the well. It is not a set of tabbed panes.
Habit **Tags** and **Auto-fill** chips are one catalog: pressed chips wear a quiet
**counts** / **minutes** role mark; **Edit** and double-click open the same tag
settings dialog as the Tracking Tags library (not an inline rename field).
Sort sits on the control bar above the grid. Grade plasma hues are set
on each grade’s sheet (`.hab-grade-sheet`). Defaults: week-grade green
`#508b51`, perfect-output navy `#25366a`, percent LED `#7d6bb8`. Today’s
column is a solid mint fill. Furniture metal is `--chrome-face` /
`--hab-metal`. The packing notes for this room stay in
[`components/Home/Habits/README.md`](../components/Home/Habits/README.md).

### Lists — a room that turned out well

A cabinet you can file things in. The Explorer verbs stay. The frame may be
milled. The interior is velvet and orbs, and it does not have to become a
Habits console.

- Folder **Icons**: crushed velvet (`public/newvelv.jpg`, `.fm-desktop.velvet`).
  Lists are orbs. Folders are photographed cut-outs (`folderFor` in
  `lib/folders-manifest.ts`). Labels stay utilitarian. The objects carry the
  beauty.
- **Auto-organize** sweeps folder icons into a grid (`FolderViewIcons.tsx`,
  velvet pack in `lib/velvet-icon-grid.ts`; the older `lib/lists-icon-grid.ts`
  helper is not the live pack). Freeform drag, an orb gallery, and uploads with
  knocked-out backgrounds (`lib/remove-background.ts`) are the same family.
  The folder sweep may leave a fading trace of snowflakes or cursor-pixels.
- **List Icons desktop.** The inspector **Desktop** control is the small bar
  rocker (`HabitBarRocker`, 15px plate), not `CockpitSwitch` and not a shadcn
  `Switch`. Off, list Icons stays a wrapping grid. On, the same velvet canvas
  free-drags item orbs. **PILE UP** is live rectangular-container physics
  (`list-icon-pile.ts`, willpower gems on a flat floor — not sand grains, not
  a morph into a static pile). A single flight-layer camera
  (`list-icon-pile-camera.ts`: translate3d then scale) eases with the fall —
  overview, follow the pile centroid, settle to native icon size — so orb CSS
  size never pops. Fixed-timestep accumulator (1/60, max 6/frame); collision
  radius matches the velvet orb; floor restitution + rest cutoff + ground
  friction. DOM paints every frame during flight; one React commit at end with
  `motionPos` cleared so freeform drag works. Late in the fall (and while
  settling) grab/throw is live — the heap responds. Playfield metrics freeze
  after start (reshape only on real width change). After settle the freeform
  heap **sticks**: drag, scroll, persist; a fast fling briefly re-awakens
  physics then re-commits — until Auto-organize or Desktop off. Reduced motion / huge lists skip the long bounce. (DOM camera,
  not Three.js.) **Gravity** is the interactive connection-field on the same
  Display toolbar (`listIconsGravity`, default off; `list-icon-gravity.ts`):
  weighted springs, soft collisions, mild orbital swirl — icons suspended by
  information weight. Grab / throw one orb while others keep simulating; empty
  canvas stirs the field. Soft force cords (`list-icon-force-links`) and heavy
  hub glow read the graph. **Gravity settings** (a gear icon, separate from On/Off) tunes
  global G and connection-source gains (`listIconsGravityField`). **Skip to
  stable** fast-forwards to the settled layout under those **current** settings
  (not hardcoded defaults). **Reset** restores the pre-Gravity freeform snapshot
  and turns forces off. Mutually exclusive with PILE UP / Auto-organize at
  runtime. Reduced motion snaps without long thrash. Large lists degrade
  gracefully (capped edges, chunked Skip, quieter juice) so toolbar clicks stay
  responsive.
- Inside a list, Default and Icons use the same contract: personal orbs on a
  working surface. A checklist still shows its checkbox.
- Frame skin: `components/Lists/filemanager98.css` (`.fm98`). Toolbar keys
  keep a reserved lamp gutter so the active lamp never shoves the label.

### Other rooms that invented their own furniture

These stay themselves. A redesign of a different room does not sand them to
match, and does not sand them into one shared kit.

- **Plan.** Milled frame (`.plan95`, `plan-chrome.css`) and opalescent event
  chips (mint / lilac / teal, user `CalendarEvent.color`, default `#8cd4a5`).
  The chips are the room’s objects. Cells breathe. Period nav is a nameplate
  with metal previous / next / today keys.
- **Data.** An esoteric data plate (`analytics-atlas.css` over
  `analytics-chrome.css`): cobalt range bay with field rings and a degree
  ruler, typewriter keys and ball-bearing lamps, steel catalog drawers and
  index-card tabs for the index, cool white paper over a cobalt graph rule,
  FIG.-numbered double-ruled plates, graphite scopes. Type is Bricolage Grotesque
  and Instrument Sans (`lib/fonts/analytics-type.ts`). No yellow, no celestial or astrology theme (star icons are fine). Title bar and status bar keep the room in the house. Item
  Types stays the library surface; Settings still edits types. Tooltips say
  what a control or a blank cell means (`ANALYTICS_TAB_HELP` and per-control
  titles). Match that density of explanation when a control would otherwise
  leave someone guessing.
- **Tracking.** Milled frame, plain steel pen well, white plot. The red now
  line and the gray sunrise / sunset lines stay (`trk-time-markers.tsx`).
  Block editors open on the click. Tag library keys stay steel chips with a
  color bead; **Edit** and double-click open tag settings (create-from-name
  for an item-only string), the same dialog habit chips use.
- **Installed modules.** Tidy, Film DNA, and the other rooms may keep their
  own stylesheets, overlays, and motion. Failure 3. Shared components are for
  a shared verb (a period, a stroke, a confirm), not to make two rooms match.

<a id="fascia-rollout"></a>

### Where the mill already is

A catalog, not a rollout order. A surface on this list used the milled fascia.
A surface that is still flat may take the mill or invent furniture.

| Surface | Where |
|---------|--------|
| Unskinned dialogs, menus, buttons, nested tabs | `app/win95.css` |
| App tabs | `app/win95.css` |
| Pinned header bays | `components/shell-chrome.css` |
| Home date plate and overview tiles | `components/Home/home-chrome.css` |
| Home → Plan | `components/Home/Plan/plan-chrome.css` |
| Home → Tracking | `components/Home/Tracking/tracking-chrome.css` |
| Home → To Do | `components/Home/ToDo/todo-chrome.css` |
| Home → Goals | `components/Home/Goals/goals-chrome.css` |
| Home → Habits frame | `components/Home/Habits/habit-chrome.css` |
| Operations | `components/Operations/operations-chrome.css` |
| Settings | `components/Settings/settings-chrome.css` (`.set95`) |
| Lists settings | Same `.set95` fascia; navigator well in `components/Lists/lists-settings/lists-settings.css` |
| Inbox | `components/inbox.css` (`.inbox-dialog`) |
| Header pin-bar popups | `components/header-popup-chrome.css` (`.hpp95`) |
| Item detail | `components/ItemDetail/chrome/item-detail-chrome.css` |
| Lists Explorer frame | `components/Lists/filemanager98.css` (velvet and orbs stay) |
| Docs outer chrome | `components/Docs/docs.css` (white paper stays) |
| Week grade / Perfect output sheets | `.hab-grade-sheet` in `habit-chrome.css` |
| Data range and left index | `components/Analytics/analytics-chrome.css`, skinned by `analytics-atlas.css` |
| Scheduler frame | `components/Scheduler/scheduler-chrome.css` (`.sch95`) |
| Search palette | `components/Search/search-chrome.css` (`.b2-search`) |

Still flatter, as of this note: Modules catalog chrome
(`components/Modules/modules-chrome.css` — phosphor token there is `#3dff8a`),
the completion popup (`components/Completion/CompletionDialog.tsx`), and some bare
`components/ui/dialog.tsx` sheets. Module interiors stay their own. Friend
instrument and Needs Attention are already on a machine face.

<a id="easy-alignments"></a>
<a id="easy-alignments-not-started"></a>

### More interaction, some of it shipped

_Last mapped: 2026-10-27_

- **Sand close (shipped, opt-in).** Add/Edit Habit crumbles from the title-bar
  × into lit grains, heaps, then blows off (`useWindowSandClose`). Any other
  captioned window can use the same hook. Reduced motion snaps shut.
- **App tabs (shipped).** Header Go keys are pale silver keycaps. Focus and the current tab are black CRT glass (`#070c0a`) with a green legend (`#74c695`). A press is the keycap drop in [Keycaps](#keycaps): about 2px, a shorter bottom skirt, a soft inner shadow, the silver face kept. Home’s five sub-tabs, and the other main room switchers, are the same cap with the green on-light kept (`data-ui-name="Home tabs"`, `.b2-keycap-tab`). Their press is that same drop.
- **Lists auto-organize.** Folder Icons may leave a fading trace of snowflakes
  or cursor-pixels (`FolderViewIcons.tsx`). List Icons desktop uses the same
  velvet pack without that trail. **PILE UP** is the separate live container
  bounce with a camera-follows-pile flight layer; after settle freeform sticks
  (drag/scroll) until Auto-organize.
- **Today’s friend.** Opening the bubble may give that well a short power-on.
  Contained to the well.
- **Header keys.** The Friend / Review / System / Capture strip may become
  more like a held machine — pixel lamps, milled wells — without hiding the
  doors. Failure 1.

---

## Implementation map

| Concern | Where it lives |
|---------|----------------|
| Global furniture and pixel font | `app/win95.css`; `public/fonts/w95fa.woff` |
| Shared metal tokens | `app/chrome-tokens.css`: `--chrome-*`, `--fascia-*`, `--hab-crt-*`, `--crt-phosphor` / `--crt-scope` / `--crt-glow`, `--plate-ink`, `--mill-lines-*`, `--key-gloss`, `--keycap-*`, `--period-*`. Rooms alias these; they do not re-type `#74c695`, `#070c0a`, `#2a2c2e` or the mill gradients. |
| Keycap, Fascia, CrtWell, Nameplate | `components/chrome/` (`chrome-primitives.css`). A new room reaches for these first, and sets the locals (`--cap-*`, `--fascia-face`, `--crt-ink`, `--plate-face`) to differ. Existing room skins (`.todo-cap`, `.b2-keycap-tab`, `.hpp95`) still paint themselves from the same tokens. |
| Chrome warmth and Bouba/Kiki | `lib/chrome-patina.ts`, `lib/drift-clock.ts`, `lib/corner-mix.ts`, `app/chrome-patina.css`, Settings → Window gray / Bouba/Kiki |
| Sand close | `components/ui/window-sand-close.tsx`, `components/ui/window-sand-sim.ts`; wired from `daily-task-form-dialog.tsx` |
| Pause / Play / Stop | `components/dvd-transport-keys.tsx` (`DvdTransportKey`) and `dvd-transport-keys.css`. The glassy 28px disc. Reuse it; do not invent another transport icon. |
| Word keys (keycaps) | Every button. `--keycap-face` / `--keycap-ring` / `--keycap-drop` in `app/chrome-tokens.css` for any room rule; `.todo-cap` in `components/Home/ToDo/todo-chrome.css`, and the header skin in `components/shell-chrome.css`. Pale silver is the face to use more of. `.is-seafoam` and `.is-cornflower` are the only other plastics; they reuse `--cap-*` and add no tokens. Press is the 2px drop. The rule has to outrank `body.win95-app button:not(...)` in `app/win95.css`, or the mill paints over the cap. |
| Keycap × | `components/keycap-close.tsx` (`KeycapClose`) and `keycap-close.css`. Grey modifier cap, 26px, round ×. The shared dialog close, and the other title-bar × that used to be the metal key. Hover and focus turn the plastic brick (`#7A3C31` / `#78292E`). |
| Willpower gems | `willpower-gems.tsx`, `lib/willpower-physics.ts`, `lib/willpower-stones.ts`, `habits-control-panel.tsx` |
| Habits lamps and tubes | `habit-led-lamp.tsx`, `percent-led-bar.tsx`, `percent-led.tsx`, `noble-gas-tube.tsx`, `cockpit-switch.tsx` |
| Lists orbs | `FolderViewIcons.tsx`, `lib/orbs-manifest.ts`, `lib/lists-icon-grid.ts`, `components/Icons/OrbPicker.tsx`, `public/orbs-removebackground/` |
| Person birthday cake | Drawn pixel SVG on `components/People/person-detail.tsx` (milled plaque, phosphor candle). A later folder of cute cake PNGs will work the same way as willpower gemstones and list orbs. That folder is not in the repo, and the plaque does not load images. |
| Velvet | `public/newvelv.jpg`, `.fm-desktop.velvet` |
| Folders | `public/folders-removebackground/`, `lib/folders-manifest.ts` |
| Gem photographs | `public/gems-removebackground/`, `lib/gems-manifest.ts` |
| Upload cutouts | `lib/remove-background.ts` |
| Unsaved edits | `lib/unsaved-changes.ts`, `components/ui/unsaved-changes-guard.tsx` |
| Estimated values | `lib/estimated-values.ts`, `components/Home/ToDo/ledger/CompletionTimeLine.tsx` |
| Visual dashboard Dash style | `components/Home/dash/` (`dash-primitives.tsx`, `dash-faces.tsx`, `dash.css`); Milled stays in `home-widget-face.css` |
| Stills | [`DESIGN_REFS.md`](DESIGN_REFS.md), `designrefs/` |

When a new room needs chrome, lay it out first. Then use a material from this
palette or invent the furniture. Identity for a list or an item may be an
orb. It may also be an object that room invented.

---

## Checklist before shipping UI

- [ ] None of the four failures: doors still visible, no floating-card restack,
      the room’s own interior not sanded into the shared kit, any quote real
      and sourced.
- [ ] Layout: one job per region, one reading order, shared edges, related
      controls in one group, empty space only as a pause, three type sizes.
- [ ] [The screen stays pleasing](#the-screen-stays-pleasing): peers share a
      baseline and one row when they fit, gaps are even, one color family,
      no orphan wrap, no clipped toolbar (padding first), the hint is
      readable, a dead control is hidden, clocks and popovers are the
      instrument. No chrome added to look busy.
- [ ] Every button is a [keycap](#keycaps); a word key is the silver one. Seafoam and cornflower
      are the spare plastics. No cream, yellow, orange, or a new word-button
      shape. Pause / Play / Stop stay the transport disc.
- [ ] [No emojis](#no-emojis) anywhere the app draws or writes.
- [ ] [No orange](#no-orange) anywhere the house paints, focus rings and
      rims included. Amber and peach count.
- [ ] Reads like a Braun or Teenage Engineering instrument: an even key grid,
      small exact legends, one accent per job, nothing added to look busy.
- [ ] If it moves, it is a verb (or one rare gesture on that verb), and
      reduced motion snaps to the end state.
- [ ] A number the person did not type wears `~` and an **est.** chip.
- [ ] [No "should"](#no-should): no UI text tells the person what they should
      do. States read as neutral facts ("Waiting since Tue", "Pushed ×3"), and
      warm red is kept for estimate overruns.
- [ ] A dirty editor uses Save / Stay / Discard. A clean close is silent.
- [ ] A list or item catalog is `ListPicker` / `ItemPicker`: search, truncated
      rows, single or multi as that field requires. Not a `<select>` of the vault.
      See [Choosing a list or an item](#choosing-a-list-or-an-item).
- [ ] Habits, Lists, Plan chips, and the Data studio were left as their
      own rooms. New furniture was invented here, or a palette material was
      used, without cloning `.hab95`.


## Math, shown

_Added 2026-10-20_

Where a screen computes something, offer the math. Typeset the formula, plot the quantities, and keep it data rich, in the spirit of 3Blue1Brown. Keep it optional: behind a settings switch or a "Show the math" key, never in the daily path. First instance: `components/Home/ToDo/fascia/PriorityFormulaPanel.tsx`.

## Metal: silver, never gold

_Last mapped: 2026-10-20_ Metal is always silver mirror chrome. Never choose gold or brass (hand caps, pivots, rivets, trim) unless forced. The clock picker's center cap is a small chrome nub.

## Web-design laws, applied

_Last mapped: 2026-10-20_ Short checks drawn from the usual UX laws. They sit on top of the rules above and lose to them on a conflict.

- **Hick / Miller.** A row holds about 7 peers. More than that is grouped, or the rare ones move behind a disclosure (the tracking view-key row, the toolbars).
- **Von Restorff / Fitts.** One primary action per region, distinct and large (START). Destructive keys (CLEAR DAY) sit apart and wear a quieter fascia.
- **Proximity / Similarity.** Same-role controls share one fascia. A control that acts on a region lives beside it.
- **Doherty.** Every press answers within 400 ms: key depth, a lit lamp, or a skeleton.
- **Recognition over recall.** Icon-only keys carry a label or tooltip. The active mode is named in words, not only by a lamp.
- **Progressive disclosure.** Advanced knobs (time base, ghost layers) start collapsed.
- **Empty states.** A blank grid says what fills it and offers the one action that does.
- **Contrast.** Small caps text on a metal fascia meets WCAG AA. Dim labels (GHOST, MIN) are checked, not assumed.
- **8pt rhythm.** Gaps and paddings are multiples of 8 (4 for tight pairs).
- **Focus and motion.** A visible focus ring on every key, and reduced motion snaps to the end state.
