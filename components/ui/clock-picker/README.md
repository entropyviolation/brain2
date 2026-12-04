# `components/ui/clock-picker/` — Shared clock

One control for every place a clock is chosen. The closed field is a cream readout in a milled bay. It paints a 12-hour face (`09:00 AM`) and it is a real text field: focus it and type. Blur or Enter stores `HH:MM` at minute precision, the same string the platform time input used. A clock mark on the field opens the panel. Keystrokes stay in the field. A click in the text does not open the panel.

_Last mapped: 2026-12-03_ The panel is cool paper with a graph rule. On top is one Dash glass readout (`docs/DESIGN_STYLE.md`, "Dash readouts outside the dashboard"): Hour and Min as drums, the cursor row in segment digits (`SegDigits` from `components/Home/dash/dash-primitives.tsx`) with ghost 8s, the rows above and below in DotGothic16, legends in Silkscreen. A small lamp on the legend marks the armed drum. AM and PM are both printed; the live one is boxed and inverted, like the Prius D. The foot line is live: the time now (ticks every 10s while open) and how far the drafted time is from it, `In 1h 05m`, `20m ago` (violet), or `Now`. Under the glass is a keycap row: **Now** (writes at once) and `:00` `:15` `:30` `:45`, which set the minute in the draft; the matching one stays dropped. Then the ceramic face. Ornate silver hands turn with the draft; click or drag the face to set the minute. The action row is **Face** (shows the face settings), **Cancel**, and **Confirm** (primary cap, silver edge, no blue rim). Every button is the house `Keycap` (`components/chrome/keycap.tsx`). **Confirm** writes the drafted time into the field and calls `onChange`. **Cancel**, Escape, and a click outside close and leave the previously committed `HH:MM`. There is no platform time popup and no system blue.

**Day.** The clock is a time of day unless the caller passes `date` (`YYYY-MM-DD`). With a date, a day row sits on top of the glass (`Today · Dec 3`, `Tomorrow · Dec 4`, `Mon, Dec 8`), and the foot line counts from now across days (`In 1d 13h`, `2d 4h ago`). Without one, the foot shows only the time now: a bare time could be any day, so it never says "ago". With `onDateChange` too, `‹` `›` step the day; Confirm writes the time and then the day, Cancel leaves both, and Now stamps today. Wired in Tracking's log and block clocks (`ClockTime` → `OptionalClock`), the Countdown widget (`home-days-until.tsx`), and Plan's event start (`event-dialog.tsx`, which keeps a latest-draft ref so the two writes on Confirm both land).

**Typing.** Three ways. The closed field takes a typed time. The panel's **Type** line on the glass takes `9:30pm`, `0930`, `21:30`, and, when the clock has a date, a day word or `M/D` before or after it (`tomorrow 9am`, `12/24 6pm`); each keystroke that parses moves the drums, `OK` or `?` shows at the end, Enter confirms, Escape cancels (`parseTypedMoment`). One click on the armed hour or minute turns that drum into a typing box (double-click still works).

The panel measures itself. It opens under the field, or over it when there is more room above, and is clamped inside the viewport (and the safe area on a phone). A `ResizeObserver` re-places it when the settings open or shut. A panel taller than the screen scrolls inside.

A small **Dial** control switches the center painting. **Mix** (the shuffle key) picks another one. **Edit** hides or restores a painting for this browser. Those choices live in `localStorage`: `brain2.clock-dial` is the selected id, `brain2.clock-dial-hidden` is a JSON array of hidden ids. The PNG files stay. Ceramic is the default and cannot be hidden. A center painting sits in the ceramic well, under the hands. The list is `backgrounds/manifest.json`.

On a phone (under 768px) the closed field and the open key are at least 44px, the typed text is 16px, and the panel scrolls inside the safe area. Every key, drum row, and AM/PM box is 44px; the panel is up to 18rem wide. At 768px and wider the desktop sizes stay.

The popup is portaled above dialogs. Radix sets `pointer-events: none` on the page while a dialog is open, so the layer sets `pointer-events: auto` and a z-index above `.trk-entry`. Clicks on a drum, Now, Confirm, or the face hit the picker. A click on the backdrop closes the picker and does not fall through to the dialog.

While the hour or minute lamp is on, the page stays still. The wheel and the trackpad step that drum. The lock lets go on Confirm, on Enter, on Cancel, on a click outside, on Escape, and when the lamp moves to AM/PM. It also lets go if the clock unmounts. The page is not locked just because the panel is open.

The closed field accepts `8:00 AM`, `08:00`, `16:02`, `4.02pm`, `1pm`, and `1:00 PM`. Opening the panel shows that time on the drums and on the hands. Click the armed hour or the armed minute (or double-click) to type that part; Enter or blur sets it on the drums and returns. Confirm is what writes it. The other part stays.

## Files

| File | Purpose |
|------|---------|
| `clock-picker.tsx` | `ClockPicker`. The closed field takes a typed time (`09:15`, `16:02`, `1pm`, `4:02 PM`, `4.02pm`) and commits `HH:MM` on blur or Enter. The clock mark opens the panel. Arrow keys, digits, and `a`/`p` change the open drums without writing the field. **Now** is inside the panel and writes at once. **Confirm** writes the drums. **Cancel**, Escape, and a click outside leave the field. An armed hour or minute holds page scroll and takes the wheel. Double-click that drum to type the part. The layer keeps its own clicks inside a dialog. |
| `clock-dials.ts` | _Last mapped: 2026-10-27_ Loads `backgrounds/manifest.json`. Ceramic is the rim and the default. Other entries are center paintings. Each PNG is a dynamic `import()` of that dial only (`loadDial`), requested when the panel is open on the selected id. The face stays empty until that URL arrives, so a slow load does not flash another painting. Hide/restore and the selected id persist in `localStorage`. |
| `clock-hands.ts` | _Last mapped: 2026-10-20_ Loads `hands/manifest.json`: chrome hour/minute PNG pairs cut from hand sheets (480px, pointing at 12, pivot at center). A **Hands** select and Mix key under the dial row swap them in for the drawn filigree hands (the default). Selected id lives in `localStorage` `brain2.clock-hands`. |
| `ceramic-face.png` | The analog face. Cream ceramic rim and metal 12, 3, 6, and 9. Live hands are drawn in the component. Center paintings sit in the well. |
| `backgrounds/` | Isolated dial paintings on transparency. `manifest.json` lists `{ id, file, label }` for each, plus ceramic (`../ceramic-face.png`). |
| `clock-picker.css` | Milled bay and cream field (closed). Open: paper panel, Dash glass readout (day row, segment drums, AM/PM selector, Type line, live foot line; the glass inputs repeat the global Win95 field selector so they stay glass), keycap sizes for the panel, face, face-settings grid, phone sizes. |
| `clock-picker.test.tsx` | Typed `9:30pm` in the panel moves the drums and Enter confirms `21:30`. No date: no day row and no "ago". Day steps write on Confirm only. `parseTypedMoment` reads day words and `M/D` only when there is a date. Open from the clock mark, Confirm the `HH:MM` sent to `onChange`. Cancel and Escape leave it. A click outside closes. Typed `1:00 PM` commits `13:00`. Now is inside the popup and writes at once. The popup’s pointer events and z-index sit above `.trk-entry`. An armed minute wheel steps the minute and does not scroll the page. Hand angles for 1:00 and 6:30. Ceramic is the default dial; its plate image arrives after that dial loads. |
| `clock-dials.test.ts` | _Last mapped: 2026-10-27_ The dial module does not statically import the PNGs. The manifest ids are listed with empty `src` until `loadDial` of one id, and a different id stays empty. |

Pass `className` when a caller needs a different size or a room’s field class (`itinerary-time-input`, `habit95-input`). Do not add a second picker.

## Look and face

_Last mapped: 2026-12-03_ The drums, colon, and AM/PM share one Dash glass; the armed drum gets a faint ink box and a lit legend lamp. The panel is cool paper with a graph rule. A center painting now fills the whole round face (no ceramic plate behind it) and gets 12 tick marks. Ceramic still shows its plate. Click or drag on the face to set the minute from the angle.

## Parts and names

_Last mapped: 2026-12-03_ One vocabulary for the whole control. Class names follow it.

1. **Entry** (`.clock-picker-field`, `.clock-picker-open`). The typed field. It parses sloppy input (`1pm`, `4.02pm`, `0915`, `16:02`) and commits `HH:MM` on blur or Enter. Start and End are two separate pickers and never share state.
2. **Certainty buttons** (`CertaintyToggle` in `components/Home/Tracking/block-editor/entry-edges.tsx`, `.trk-edge-certainty`). Exact, ~ Est., ? for each edge, one at a time. Click the lit button again to clear it; a cleared edge saves as exact. The end-event link (`EndEventSection`) lives beside them. **Planned**: attach known values and events to an edge more directly from this row.
3. **Picker popup** (`.clock-picker-panel`), top to bottom:
   - **Readout** (`.clock-picker-glass`). Dash glass. **Day row** (`.clock-picker-day`, only with `date`): the day, `‹` `›` glyph keys with `onDateChange`. **Drums** (`.clock-picker-drums`): Hour and Min, three rows each, the cursor row in segment digits; double-click the armed one to type. **Selector** (`.clock-picker-selector`): AM and PM, the live one inverted. **Type** (`.clock-picker-type`): a typed time or day. **Foot** (`.clock-picker-foot`): the time now, and with a date the distance to the draft.
   - **Quick keys** (`.clock-picker-quick`). Now, then `:00` `:15` `:30` `:45`.
   - **Analog face** (`.clock-picker-analog`): face or painting, **ticks**, **hands**, nub. Click or drag sets the minute. **Planned**: a spinning-hands animation when the time jumps.
   - **Face settings** (`.clock-picker-settings`). One row each (`.clock-picker-set-row`): a fixed Silkscreen legend column, the select fills the rest, keys at the end. Dial select, Mix, Edit (the paintings list opens under the Dial row); Hands select, Mix; Ticks checkbox (off hides the tick ring and the rim circle). The **Face** key in the action row shows or hides it. Both choices persist: `brain2.clock-settings-open`, `brain2.clock-ticks`.
   - **Actions** (`.clock-picker-actions`). Face, Cancel, Confirm.
