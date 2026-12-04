<!-- Part of `components/Home/README.md`. Its Sections list names every part. -->

## Visual dashboard

_Last mapped: 2026-10-20_
| Id | Default | Notes |
|----|---------|-------|
| `review` | on | CRT counts rites due for this day (morning and night), not the older backlog. Footer names the next slot and its state. Open resumes that rite. A clear day stays on the strip at 0. Dismiss still hides the square for the session. Star Lord stays off this numeral. |
| `points` | on | One tile: all time, today, week, month. Today's footer splits habit pay, bonuses, and the rest. The today meter is habit points paid over the habit ceiling, so a mixed habit day does not read as finished. Click opens navy LED wells, shared gradient meters, and one D / W / M / Y / ALL ticker plate per period with New / Cumulative keys. |
| `award` | on | A habit completion or a bonus on this day, the larger one. A later inbox +1 does not take the face when a +50 is already on that day. Click lists recent awards under the split; a row opens its breakdown, and the foot jumps to the Data ledger. |
| `progress` | on | Habits split into done, miss, and blank, plus the to-do fraction. The habit line is those three piles, not one leftover. Footer keeps both fractions. Detail lists what is still open; a miss is its own row. Each list folds with `>` shut and `^` open. _Last mapped: 2026-10-16_ The detail has **Today**, **This week**, and **This month**, each with **Remaining to-dos** and **Undone habits**. A to-do opens item detail on top (`stackAbove`); the dialog drops its modal lock while it is open. `ProgressTile` in `home-overview.tsx` holds the open item and the open folds, because Radix remounts the dialog content when `modal` flips. |
| `pet` | on | Pixel screen pet + clock. The habit count is done, miss, and blank. At night, a sheet that is underway keeps that progress; asleep is under 20% or a blank sheet. Pleased stays a finished sheet. Not today's friend |
| `daysuntil` | on | One or more live tiles (unit or decimal). Each mark is countdown-to, count-up-from, or auto (Until ahead, Since once past). Optional target time, attach a Plan event, and optionally schedule that mark as an all-day Plan day. **+** / **Add another** appends a mark; tile × hides the family. |
| `moon` | on | 8-bit moon on the tile and one phase voice: the name uses the same local day as the countdown. The detail header is a photographic phase. Detail: illumination and trend, previous and next major phase with local time, then the eight planets as photographs. Disks use `displayBodyRadiusPx` unless **True sizes** is on (session only; orbits may still be √r). **Chart zoom** (Inner, Earth, Moon, System, Stars, Galaxy) magnifies the glass for the session; **System** is the wide √r view. **Moon** shows Earth and the Moon at true size. A Date control sets the chart anchor; **Now** returns to the widget day and clears elapsed. Real time shows that anchor. A faster rate plays forward only while the detail is open, and a same-day minute tick does not rewind it. **Pause** freezes the clock and leaves the saved rate and width. **Reverse** plays that clock backward and is not saved. A planet name eases to its orbit. Double-click opens its moons (Earth keeps the lunar phase; Mercury and Venus are the globe alone). **Facts** fills the glass with the globe. The card lists Name, Seen, and Science lines. Under the chart: view width, time rate, and how fast eight familiar motions cross a 1,000 px view. **Reset to real time** restores the rate, clears elapsed, returns to forward, and keeps the width. View width and rate persist (`brain2-sky-motion`, default 3.5 and real time). Zoom, pause, reverse, and the chosen date do not. View width does not move the glass. Handoff: [`MOON_SKY_MOTION.md`](../MOON_SKY_MOTION.md). |
| `affirmation` | off | _Last mapped: 2026-10-16_ `home-affirmation-tile.tsx` (2 columns wide). Today's five are the morning ritual's five for that day (`morning.affirmations`, else `shownAffirmations`), else a seeded draw of five from Lists → affirmations (`dailyAffirmationSet`). The face shows the next line not said today in the stored lens; five pips on the foot light as lines are said. Hover keys beside ×: **⇄** flips the lens, **✓** logs one recitation. The detail has three modes. **Today**: chips 01–05 (a glow dot once said today), a graph-rule card that rolls between lenses (Original, E-Prime, Français, Italiano, Español, Vivid in three steps, Higher Self; ← → or the lens strip; ↑ ↓ change line; Enter logs; S speaks), and a phosphor console with today / total / days / streak, a 14-day ledger, and last / first said. **✓ Said it**, **Say it** (browser speech in the lens language), **Undo** (newest row that day). **Library**: your list, or **+ Bank** for all 57 rows, searchable in any language, with counts; **+ Add N bank lines to my list** appends the missing originals. **Log**: recitations by day with time and source (widget, ritual, spoken). A line outside the bank shows only Original. Styles: `home-affirmation.css`. |
| `weather` | off | City caption, CRT temp + sun/cloud/rain, and a glance at the next change still ahead. A high that already passed is not the glance. Click opens the instrument (city, beach, rain, week, tides). Empty/error keeps the tile (`No reading.`) |
| `next` | off | The next timed Plan event or planned action, including one on a later day. An all-day event says All day and the date. An untimed inbox cue is not the hit. Click opens the hit; the dialog jumps to that tab. Stays hidden until the user adds it. |
| `daylamp` | off | Quiet / Dim / Warm / Bright / Full. When both bars exist, the word follows the lower one. Full means every present bar is finished. A cleared to-do list does not call a partly done habit sheet Bright. |
| `solar` | off | Live sun remainder at the weather pin (else Settings city / San Diego). Before sunset, time until today's sunset. After sunset, time until the next sunrise. |
| `tracking` | off | Current (covering block, Working on now, Telegram `currently`) or last-known Activity / Location / Mood / Company, and the age of that last stamp. **Update** stamps up to now and clears later hours. |
| `night` | off | When tonight and the morning before are blank, the last real night, and the footer names that morning. Stays hidden until the user adds it. |
| `harvest` | off | Habit points still unpaid. CRT is that remainder; footer is `N left of M` of the habit ceiling. A to-do reward is not this number. Stays hidden until the user adds it. |
| `inbox` | off | Revisit-Inbox count (Monkey brain excluded). Footer is the newest title and the oldest age. The handheld is the count, how many titles are bare, and that age. Stays hidden until the user adds it. |
| `flow` | off | **Already flowing.** CRT word Quiet / Flowing / Pushed / Mixed. Footer is `N already · N new`, or `Nothing finished`. Finished daily habits and older to-dos are already in motion. A to-do created and finished the same day is new. A generated Done row, a habit mirror or a tracking copy, is not. Stays hidden until the user adds it. |
| `paint` | off | **Plan and lived.** CRT word Open / Planned / Tracked / Short / Close / Over. Prospective forward scheduled minutes against retrospective waking painted minutes (each minute once). Duration copied onto done rows, and sleep, stay out of both numbers. Stays hidden until the user adds it. |

The widget grid above the sub-tabs is the **Visual dashboard** (it was the Home overview strip; the root keeps `data-ui-name="Home overview"` and `#layout`). It reads like a vintage digital car dash: small faces you read at a glance, and the depth in each widget's detail. Plan and reasons: [`docs/WIDGETS_REDESIGN.md`](../../../docs/WIDGETS_REDESIGN.md).

**Kinds and installed copies.**

- A **kind** is the app, as the Widget gallery lists it (Points, Countdown, Language study). Its manifest is in `lib/widgets/kinds.ts`: name, install rule, the sizes its face can draw, its gear settings, its gallery page, and an optional first-run guide.
- An **installed copy** is one instance of a kind on the dashboard. It has its own id, title, lamp, size, place, and settings (`WidgetCopy` in `lib/widgets/types.ts`). Every face, detail, and gear reads one copy.
- Each kind says how often it installs: `once` (one copy), `perKey` (one copy per language or place), or `many` (any number). Points and Countdown are `many`. Weather, Solar remainder, and Language study are `perKey`. The rest are `once`.
- Kind ids did not change, so a saved layout keeps its widgets. Countdown is still `daysuntil` and Language study is still `vocab`.
- A copy of a kind this build does not know is kept, never dropped, and draws a quiet `.home-tile.is-unknown` face.
- A user-made kind will register through `registerWidgetKind` under a `user:<slug>` id. **Planned:** nothing user-made ships yet.

**Face, detail, gear.**

- **Face.** Clicking a face opens its detail. Today's tiles are the faces, and their handheld dialogs are the details.
- **Detail.** The silver handheld (`home-widget-dialog.tsx`) is the frame. A kind can use any UI inside; Moon and Language study use a wide sheet.
- **Gear.** Inside a copy, the detail caption has a gear (`.vd-gear`). It swaps the detail for that copy's settings (`widgets/copy-settings.tsx`), with **Done** to return. Settings save to that copy alone, so two Points copies can show different periods.
- The gear lists the kind's own fields first (see the table below), then the face (title, lamp, footer, size), the day it reads (same as the dashboard, the wall clock, or the day being viewed), and the copy itself (show the guide again, hide, remove).
- Every setting changes what the face or detail shows. `widgets/visual-dashboard.test.tsx` checks that.
- **First-run guide.** A kind with a `guide` (Points, Moon, Countdown, Language study) shows a few cards the first time a copy's detail opens (`widgets/widget-guide.tsx`). **Skip** is always there, and `guideSeen` keeps it from coming back.

**Styles.**

- **Milled** is the look the strip had before: the satin handheld bodies, nameplates, and CRTs of `home-widget-face.css`. A vault that already had a saved strip opens on Milled.
- **Dash** is the new car-dash look, on a grid of small cells. A fresh vault opens on Dash.
- Each style keeps its own order and sizes, so switching never loses the other layout.
- Both styles are permanent options. Keep Dash and Milled working in every future version; never remove either, and new kinds should draw in both (a kind with no Dash face falls back to its Milled tile).
- The Dash faces are in `dash/` (`dash-faces.tsx`, registered through `widgets/dash-face-registry.ts`); see [`dash/README.md`](../dash/README.md). The Milled / Dash switch is in the Widgets popover.

**Edit mode.**

- Moving and resizing work only in edit mode (`widgets/edit-mode.ts`). Edit mode is not saved, so a reload is always locked.
- In edit mode each cell gets a grip, a corner resize handle that snaps to the kind's sizes, and ×. Clicking a face does not open its detail.
- Keyboard: arrows move the focused copy, and Shift+arrows resize it.
- Drag uses pointer events, with no drag library (`widgets/dashboard-cell.tsx`).
- The **Edit** key on the date plate, beside the Widgets key, turns edit mode on (`home-widgets-menu.tsx`).

**Where it is saved.**

- The dashboard is one blob, `brain2-home-dashboard` (`lib/widgets/dashboard-store.ts`): copies, unknown copies, the style, and the Dash and Milled layouts. See [`lib/README.md`](../../../lib/README.md#widgets-libwidgets).
- The first load builds it from the old stores (`dashboardFromLegacy`). Each old id becomes a copy, each Days Until mark a Countdown copy, and each Vocab language a Language study copy. Only the active language shows.
- Every change still writes `order` and `hidden` back to `brain2-home-widgets`, so an older build opens the same strip.
- `home-dashboard` is in the full backup and live restore (`lib/data/backup.ts`, label Visual dashboard). **Reset to my old layout…** in the gallery rebuilds the old strip's showing set and order in Milled, without uninstalling anything.

**Widget gallery.** The Widgets popover opens the **Widget gallery** (`home-widget-catalog.tsx` around `widgets/gallery/`; see [`widgets/gallery/README.md`](../widgets/gallery/README.md)). It starts with **How widgets work**, then one page per kind: what it does, how it works, sample faces at each size, its settings, its installed copies, and Install. Countdown, Language study, Weather, and Solar remainder ask a few setup questions first (`hasSetup`). A kind with a guide can play it from its page.

### Countdown

_Last mapped: 2026-10-20_

**Countdown** replaces Days Until and Days Since. Kind id `daysuntil`, installs `many`: one copy per mark.

- Each copy holds `settings.markId`. The mark's fields stay in `brain2-home-days-until` (`lib/home-days-until-store.ts`), and `reconcileCountdowns` keeps marks and copies one to one.
- Kept from Days Until: label, date, optional time, mode (count down to, count up from, or auto), the Plan event link, and the all-day Plan day (`lib/home-days-until-event.ts`).
- **Units:** days, weeks, sleeps, or working days, plus today's unit and decimal faces.
- **Repeats:** yearly or monthly. The face rolls to the next occurrence.
- **Start date:** an optional start draws how far along the span is.
- **Milestones:** a count-up can light its lamp at round numbers (every 100 days, each year).
- **When it passes:** a countdown can stay at 0, switch to counting up, or hide.
- × hides only that copy, not the family. **Remove** in the gear deletes the mark and its copy. The face math is `lib/countdown.ts`. The gear panel is `CountdownSettings` in `home-days-until.tsx`.

### Language study

_Last mapped: 2026-10-20_

**Language study** replaces Vocab. Kind id `vocab`, installs `perKey` by language: one copy per language. The tile is `home-vocab-tile.tsx` with a `lang` prop. The gear panel is `widgets/language-study-settings.tsx`.

- **Role.** A copy's language is `studied` or `native`. English is native by default; the others are studied.
- **Levels.** A studied language sits on the CEFR ladder, A1 to C2 (`lib/widgets/language-levels.ts`). The level picks the word pool: A1 and A2 read common words, B1 everyday words, and B2 and up the harder banks. Setting the level also sets the Vocab bank level (`applyCefrLevel`).
- **Placement quiz.** Optional, from the gear. Each language names the real exam its format follows: DELF / DALF (French), DELE (Spanish), CELI (Italian), Goethe-Zertifikat (German), JLPT (Japanese), HSK (Mandarin), and Cambridge English. The questions are written for Brain2, not copied. The quiz is `language-study/placement-quiz.tsx`, with banks in `lib/language-study/placement/`; it registers through `widgets/placement-registry.ts` and runs from the gear and from install setup.
- **Native languages** get vocab building only: word of the day from Everyday to Extremely advanced, favorites, and flashcards. No CEFR level, no quiz, no 1000 words.
- **Modes.** Vocab is the one mode today: word of the day, 1000 words (studied only), flashcards, and look-up. **Planned:** reading, listening, and grammar modes join as more modes, not more widgets.
- **Face.** Today's word, or the level and a known-word meter (`face`: `word` or `level`).
- **Data stays put.** Favorites and shuffles stay in `brain2-home-vocab`. Known words stay as the `vocab-known` attribute on `vocab-1000-<lang>` items, and My words stay in `vocab-mine-<lang>`.

### Widget kinds

_Last mapped: 2026-10-20_

These notes are the readings in [`docs/archive/widget-improvement/plan/`](../../../docs/archive/widget-improvement/plan/), recorded in each kind's `gallery` field and in `HOME_WIDGET_CATALOG`. Score faces share one today: habits split into done, miss, and blank; the to-do fraction; points split into habit pay, bonuses, and the rest; habit points still unpaid. A mixed day is not finished. Clock and sky faces name what is still ahead, or the last real mark. Capture faces name today's rite, the pile's age, and the line's place. Why: the squares were each scoring the same evening with a private formula. Hidden copies stay hidden, including a layout the user already saved. The face, the dialog, and the catalog sample share one name.

**Gear** lists each kind's own fields. Every copy also has the shared face, day, and copy settings above.

| Kind (id) | Starts | Installs | Gear | Notes |
|----|----|----|----|-------|
| Rituals (`review`) | on | once | Keys on the face | CRT counts rites due for this day (morning and night), not the older backlog. Footer names the next slot and its state. Open resumes that rite. A clear day hides the face. Dismiss still hides it for the session. Star Lord stays off this numeral. |
| Points (`points`) | on | many | Period, chart, period keys on the face | One period at a time (D / W / M / ALL): total, change against the previous period, and a chart. Today's footer splits habit pay, bonuses, and the rest. The today meter is habit points paid over the habit ceiling, so a mixed habit day does not read as finished. Click opens navy LED wells, shared gradient meters, and one D / W / M / Y / ALL ticker plate per period with New / Cumulative keys. Migration moves `brain2-home-points-period` into the first copy's period. |
| Latest award (`award`) | on | once | — | A habit completion or a bonus on this day, the larger one. A later inbox +1 does not take the face when a +50 is already on that day. Click lists recent awards under the split; a row opens its breakdown, and the foot jumps to the Data ledger. |
| Today's Progress (`progress`) | on | once | Columns (today; today and week; today, week, and month) | Habits split into done, miss, and blank, plus the to-do fraction. Footer keeps both fractions. The detail has **Today**, **This week**, and **This month**, each with **Remaining to-dos** and **Undone habits**. A to-do opens item detail on top (`stackAbove`); the dialog drops its modal lock while it is open. `ProgressTile` in `home-overview.tsx` holds the open item and the open folds, because Radix remounts the dialog content when `modal` flips. |
| Screen pet (`pet`) | on | once | Caption (clock, pet name, mood), pet name | Pixel screen pet + clock. The habit count is done, miss, and blank. At night, a sheet that is underway keeps that progress; asleep is under 20% or a blank sheet. Pleased stays a finished sheet. Not today's friend. Can be made `1x1`. |
| Countdown (`daysuntil`) | on | many | Its own panel | See [Countdown](visual-dashboard.md#countdown). |
| Moon (`moon`) | on | once | Readout (phase, days to full or new, percent lit), pixel moon | 8-bit moon on the face and one phase voice: the name uses the same local day as the countdown. The detail header is a photographic phase, then illumination, the previous and next major phase, and the eight-planet chart. The chart is described under `home-moon-orrery.tsx` above. View width and rate persist (`brain2-sky-motion`). Zoom, pause, reverse, and the chosen date do not. Handoff: [`MOON_SKY_MOTION.md`](../MOON_SKY_MOTION.md). |
| Language study (`vocab`) | on | perKey (language) | Its own panel | See [Language study](visual-dashboard.md#language-study). |
| Affirmation (`affirmation`) | off | once | Quick keys, said pips | `home-affirmation-tile.tsx`. Today's five are the morning ritual's five for that day (`morning.affirmations`, else `shownAffirmations`), else a seeded draw of five from Lists → affirmations (`dailyAffirmationSet`). The face shows the next line not said today in the stored lens; five pips on the foot light as lines are said. Quick keys beside ×: **⇄** flips the lens, **✓** logs one recitation. The detail has three modes. **Today**: chips 01–05, a graph-rule card that rolls between lenses (Original, E-Prime, Français, Italiano, Español, Vivid in three steps, Higher Self; ← → or the lens strip; ↑ ↓ change line; Enter logs; S speaks), and a phosphor console with today / total / days / streak, a 14-day ledger, and last / first said. **✓ Said it**, **Say it**, **Undo**. **Library**: your list, or **+ Bank** for all 57 rows. **Log**: recitations by day with time and source. Styles: `home-affirmation.css`. |
| Weather (`weather`) | off | perKey (place) | Place, units (°F / °C), footer (what changes later, high and low, chance of rain) | City caption, CRT temp + sun/cloud/rain, and a glance at the next change still ahead. A high that already passed is not the glance. Click opens the instrument (city, beach, rain, week, tides). Empty/error keeps the face (`No reading.`) |
| Next (`next`) | off | once | Sources (events then to-dos, events only, to-dos only) | The next timed Plan event or planned action, including one on a later day. An all-day event says All day and the date. An untimed inbox cue is not the hit. Click opens the hit; the dialog jumps to that tab. |
| Day lamp (`daylamp`) | off | once | Reads (both bars, habits only, to-dos only) | Quiet / Dim / Warm / Bright / Full. The word averages the bars it reads. Full means every present bar is finished. |
| Solar remainder (`solar`) | off | perKey (place) | Place, counts to (sunset then sunrise, always sunset, always sunrise) | Sun times at the copy's place, else the Weather pin, else Settings city, else San Diego. Before sunset, time until today's sunset. After sunset, the default face counts time since sunset; **Always the next sunrise** counts down to it. Can be made `1x1`. |
| Tracking now (`tracking`) | off | once | Lead lane, Update key on the face | Current (covering block, Working on now, Telegram `currently`) or last-known Activity / Location / Mood / Company, and the age of that last stamp. **Update** stamps up to now and clears later hours. |
| Night well (`night`) | off | once | Format (hours and minutes, decimal) | When tonight and the morning before are blank, the last real night, and the footer names that morning. |
| Harvest leftover (`harvest`) | off | once | Readout (points left, percent harvested) | Habit points still unpaid. CRT is that remainder; footer is `N left of M` of the habit ceiling. A to-do reward is not this number. |
| Inbox mill (`inbox`) | off | once | Footer (newest title and oldest age, oldest age only) | Revisit-Inbox count (Monkey brain excluded). Footer is the newest title and the oldest age. The handheld is the count, how many titles are bare, and that age. |
| Already flowing (`flow`) | off | once | Readout (one word, counts) | CRT word Quiet / Flowing / Pushed / Mixed. Footer is `N already · N new`, or `Nothing finished`. A to-do created and finished the same day is new. A generated Done row is not. |
| Plan and lived (`paint`) | off | once | Readout (verdict word, planned time, lived time) | CRT word Open / Planned / Tracked / Short / Close / Over. Prospective forward scheduled minutes against retrospective waking painted minutes (each minute once). Duration copied onto done rows, and sleep, stay out of both numbers. |

**Old strip store.** `brain2-home-widgets` still holds `order`, `hidden`, and `widgetsFollowClock`, and the dashboard mirrors into it. Its ladder: version 2 tucks `next` and `daylamp`; version 3 folds `alltime` / `today` / `week` / `month` into `points`; version 4 tucks `solar` and `tracking`; version 5 tucks `night`, `harvest`, and `inbox`; version 6 places `award` after `points`; version 7 places `moon` after `daysuntil`; version 8 adds `widgetsFollowClock`, default off; version 9 appends `flow` and `paint`, hidden; version 10 appends `vocab`, showing.

**Follow the clock** passes the wall clock into the dashboard: Rituals, Points, Today's Progress, the pet's habit pose, Affirmation, Weather, Next, Day lamp, Moon, Night well, Harvest leftover, Already flowing, and Plan and lived. Countdown, Solar remainder, Tracking now, Latest award, and Inbox mill already read the live clock or a pile that is not a day. The Moon face uses its own minute tick when the widget day is today, and noon local of another day when Follow the clock is off. A copy's **day source** in the gear overrides this for that copy.

Weather city and beach persist under `brain2-home-weather` (the `cogs-home-weather` alias is only read; it does not write Settings `homeCity`). Countdown marks persist under `brain2-home-days-until` (**v3** `items[]`). The **Widgets** key in the corner of the date plate holds Follow the clock, the Milled / Dash switch, and one row per installed copy (show or hide, step left or right), and opens the **Widget gallery**. The date plate is the clock's date (weekday CRT + calendar nameplate), not the selected day. Language: [`docs/DESIGN_STYLE.md`](../../../docs/DESIGN_STYLE.md#milled-fascia). Face copy is Karla, one step above the pixel plate (`home-chrome.css`); the opened handheld stays pixel. Progress fill bars and detail meters use the same three Habits hues as Percent LED + Week grade tube + Perfect output tube. Detail LED numbers use vibrant navy (`--friend-nixie`). Ideas for more kinds: [`docs/FUTURE_WIDGET_IDEAS.md`](../../../docs/FUTURE_WIDGET_IDEAS.md).
