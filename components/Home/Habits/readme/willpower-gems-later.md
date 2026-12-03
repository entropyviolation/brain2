<!-- Part of `components/Home/Habits/README.md`. Its Sections list names every part. -->

## Willpower gems — later

Shipped: chrome press-in plate (beats the global Win95 button bevel; photoreal **chrome + black-mirror** well), stir (short whirl, not a scatter bomb), grab/lift/throw (off-plate and in the lab; grab does not press or stir the well; equations follow), crystal as a solid (no tunneling), overflow past the rim, Physics lab with a mapped twin plate, **KaTeX** CRT equations (Show equation = the law; Explain = prose; knobs match), Show all / Hide all, Slow-mo, extra instruments, painted Win95 sliders, footer Reset, compact control panel (no seam). Ways this could grow without leaving the house:

- **Heavier click.** A one-frame metal tick + 1px extra sink on pointer-down, matching the rest of Habits chrome mute.

- **Vectors on the live gem.** Optional arrows for v and a while a stone is held or airborne; hide with the rest of the lab.
- **Trails.** Short phosphor fade of the last 200 ms of a throw — CRT persistence, not a particle fountain.
- **Slow-mo / replay.** Lab **Slow-mo** already scales dt. Later: record the last stir as a few hundred samples and scrub it.
- **Two-handed / multi-grab.** A second held body. Split the dish with two pointers.
- **Tilt.** Map trackpad or phone gyro onto dish κ direction so the bowl leans.
- **Audio.** Quiet glass ticks on rim hits, scaled by |v_n|; mute with the rest of Habits chrome.
- **Per-gem mass from the photograph.** Sample the cutout’s alpha area so a larger jewel is heavier, still `m` in K = ½ m |v|².
- **Pin / flick.** Double-click parks a gem; a stored impulse table for “flick” vs “lift-throw.”
- **Lab overlay.** Draw the predicted parabola on the plate itself, not only in the HUD.
- **Share a throw.** Tiny silent clip or JSON of one stir (seed + knobs + timestamp) for docs / bug reports.
- **True units.** Optional SI overlay (g in m/s², cm dish radius) next to the px lab, same integrator.
- **Air table vs marble-run.** A second preset that drops κ and raises restitution so the plate is ice; another that is a deeper bowl.
- **Collision sparks.** One-frame highlight at contact, no extra engine.
- **Do not:** squash/stretch the PNGs, clip the rim, let gems tunnel through the central crystal, Lucide the satellites, or grow a second physics package (matter.js / cannon). Keep one integrator in `lib/willpower-physics.ts`. Do not 60fps-remount the lab knobs, map lab gems in compact coordinates, treat a gem grab as a plate stir, or press the well while a gem is held.


_Last mapped: 2026-10-20_ — Control bar is gone from the sheet. **Edit default order** and **SORT:** now render in the panel's **Order** plate (`sortTools` prop), under **Views**. Views gained **Group by category** (daily only; store `groupHabitsByKind`, default on): off drops the kind bands and shows one sorted list (`TaskGrid` `groupByKind`). Rockers in Views are compact (no OFF/ON engraving, captions wrap).

_Last mapped: 2026-10-20_ — Lamp tint is now sage teal (`--hab-lamp-tint` in `habit-led-lamp.css`), not purple. Willpower gems keep their last resting spot across refresh: store `willpowerGemSpots` (fractions of the plate, saved when the world goes idle; used by `bodiesFor` only when a gem has no live body). Missing ids fall back to the halo. **Reset** in the Physics popup clears spots and re-seeds the halo. Panel foot (New habit, gems) no longer shrinks under the scrolling stack.
