_Last mapped: 2026-10-27_

## Agent card

Home is the default screen: a date plate, the Visual dashboard, Needs Attention, and five tabs (Habits, Plan, To Do, Goals, Tracking). The dashboard stays mounted on every tab. A phone page and a desktop page share the data. They do not share the layout.

The three task editors stay separate. Item detail → Subtasks, the To do drawer, and the To do task card do not merge. See `components/Home/ToDo/README.md`.

Task edits commit in `updateTask` in `lib/task-store.ts`. `taskRepository.update` calls that same function. Habits, plan events, and the Tracking log are out of this card.

Readers that must stay in step: the To do drawer, the To do task card, Plan, Needs Attention (`taskRepository.getAll()`), and Today's Progress.

Test: `npx vitest run components/Home/home-dashboard.test.tsx`

Plan: `docs/archive/TODO_REDESIGN.md`. No Home redesign doc.

Do not touch Item detail's editor, Tracking's log writer, or Lists.

# `components/Home/` — Home Dashboard

The Home tab is the default screen each session. The global **BRAIN2** pinned mill title bar lives in `components/AppHeader.tsx` (wired from `app/page.tsx`), not in this folder — Friend / Review / System / Capture. The optional **now** well lives in Capture (idle → hidden; live Working sessions show name, elapsed, Stop, Pause↔Resume). First-wave Names stamps (`data-ui-name` + `data-ui-docs`) sit on `HomeOverview`, `NeedsAttention`, the Home tabs bay, and the Tracking window here; Habits / Plan / To Do / Goals / Tracking interiors stamp their own desks. Click the **photograph** for that friend’s details. The **chat button** asks for a Stardew-style bubble (habit / today's To Do / Next Action / affection / whim). Click the **bubble** for the mission sheet (the task opens item detail on top; Accept until the end of the day; Decline asks for smaller tasks, then a first step, then a reason). Esc / × / outside dismisses the bubble without declining. Gallery **Details** is the same page. Pack friends start unnamed so you can name them. Worn friend persists until Monday. Returning friends may say hi again. Gallery delete is confirmed and stays gone. Plan + future: [`docs/FRIEND_COMPANION.md`](../../docs/FRIEND_COMPANION.md). Text fields (Gallery names included) use navy focus, never WebKit orange. Home combines a date plate, the **Visual dashboard** (installed widget copies; see [Visual dashboard](readme/visual-dashboard.md#visual-dashboard)), a **Needs Attention** queue card, and five sub-tabs: **Habits**, **Plan**, **To Do**, **Goals**, and **Tracking**. The Visual dashboard is the same on every sub-tab — not a Habits-only instrument.

**Habits is the favorite Home surface** — most developed, closest-to-perfect. Plan / To Do / Goals / Tracking interiors look at its Habits Tab Control Panel, analog furniture, Willpower gems (**chrome + black-mirror** oval), CRT phosphor, and designrefs skeuomorph ([`docs/DESIGN_STYLE.md` — Look at Habits](../../docs/DESIGN_STYLE.md#look-at-habits--how-to-extend)). Do not clone `.hab95` onto those rooms; steal the language. Repeat milled chrome around a black-mirror well for other precious objects.

## Sections

_Split 2026-12-02 to save agent tokens._ This README is an index. The rest lives in `readme/` beside it, one part per line below. Open only the part you need, or grep `readme/` for a file name. After a code change, edit the part that covers it and keep this index short.

- [`readme/files-rows-home-dashboard-tsx-needs-attentio.md`](readme/files-rows-home-dashboard-tsx-needs-attentio.md) (33 KB): Files — rows `home-dashboard.tsx` … `needs-attention/NeedsAttention.tsx`
- [`readme/shared-date.md`](readme/shared-date.md) (17 KB): Shared date · Subfolders · Layout
- [`readme/phone-and-desktop.md`](readme/phone-and-desktop.md) (3 KB): Phone and desktop
- [`readme/visual-dashboard.md`](readme/visual-dashboard.md) (25 KB): Visual dashboard
- [`readme/stores.md`](readme/stores.md) (2 KB): Stores
