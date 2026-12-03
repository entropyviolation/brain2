<!-- Part of `lib/README.md`. Its Sections list names every part. -->

## Accept grade

_Last mapped: 2026-11-11_ `accept-grade.ts`: `AcceptGrade` is `good` (the plain Accept) or `ok` (the **Neutral** accept). Both write the same; `ok` is kept on record but never counted as a success or used as a good example. `teaches(grade)` is the one check. Used by `skills/`, `tracking-helper/`, `habit-helper/`, `report-bimby/`, `wire-bimby/` and `bim-flow/suggestion-verdicts.ts`; see "Neutral accept" in `components/Bim/README.md`.

## Screen fonts

_Last mapped: 2026-10-28_

`fonts/` holds the Google faces that are not the shell. Karla stays in `app/layout.tsx`. Each file calls `next/font/google` once and exports the CSS-variable class. `stamp-font-variables.ts` copies that class onto `<html>` before paint so a portaled dialog inherits it.

| File | Face | Where it paints |
|------|------|-----------------|
| `fonts/home-pixel-faces.ts` | Silkscreen and DotGothic16 (re-export) | Home dashboard, lab bench |
| `fonts/dash-segment-faces.ts` | Silkscreen, DotGothic16 | Home (via the file above), session popup, task card. `dotGothicFace` puts DotGothic16 on the root `<html>` (`app/layout.tsx`), a house face. |
| `fonts/fraunces.ts` | Fraunces (SOFT, WONK, opsz) | Task card |
| `fonts/dm-mono.ts` | DM Mono | Task card, item detail |
| `fonts/deck-face.ts` | Chakra Petch | Phone keycap deck legends (2026-12-02) |
| `fonts/analytics-type.ts` | Bricolage Grotesque, Instrument Sans | Data |
