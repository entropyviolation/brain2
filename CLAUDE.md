# Claude Code notes for Brain2

This file loads on every Claude Code session. While it exists, Claude Code does not load `AGENTS.md`. Do not `@import` `AGENTS.md`, a README, or a doc from here. An import is copied into every session.

Room folders and `lib/` each have a `README.md`. Read that before mapping the code yourself. A big README is a short index: its sections live in `readme/*.md` beside it. Open only the part you need, or grep `readme/` for a file name. Never read every part.

After a code change, update the README part that covers the code once: current behavior, and why it left a plan if it did. Fix its file list when files were added, renamed, or removed. Keep an index under about 10 KB; when a part passes about 35 KB, split it and list the new part in the index's Sections. Edit `docs/SPEC_MAPPING.md` or `docs/DESIGN_STYLE.md` only when that claim changed. Edit a parent README only when an overview sentence is now false. Leave `docs/tree.md`, `docs/tree.txt`, screenshot recaptures, and unrelated docs alone unless asked. A capture you took yourself is different: save it with `npm run screenshot:add` (below).

When you map a module in depth, write the findings back. Label unbuilt intent **Planned**. Date a section you change with `_Last mapped: YYYY-MM-DD_`. Short plain sentences. Paths in backticks.

**BIMBY** (BIM + baby; plural **BIMBIES**) is the name for every small, single-job sub-agent LLM system, such as the Tracking Helper and the Lists BIMBY. A BIM is the big routed flow; a BIMBY does one specific thing. Use the word in docs, UI copy and code names for new ones. Existing file and route names stay.

AMAP means do as much as possible, in parallel. Extend what already works: the smallest true shape, one named idea, a seam the next person can grow.


## The docs library is private

Since 2026-12-05 every `.md` except this file, `AGENTS.md` and the root `README.md` is gitignored, and so are `docs/`, `readme/` folders, source art, and the big `public/` image libraries. They live only in the main checkout on this Mac. A git worktree does not get them: read them from the main checkout (`../../..` from `.claude/worktrees/<name>`). Never `git add -f` them; the pre-push hook refuses them.

## The Self-image

Brain2 keeps a picture of the person outside them: wants, intentions, values,
open loops, plans. A few words a day, or none; chat, texts, places, spend,
listening, calendar, and the rooms say the rest. Code counts and places;
small models propose. BIM is the talk door. BIMBIES each do one job (file,
ask, correct, tidy). You can ask the vault questions about yourself, and a
plain-language correction should change every room that held the wrong idea.
The same code must build an equally good picture for the next person. Shape
and slices: `docs/BRAIN_MODEL_PLAN.md`. Rules: `docs/BIMBY_RULES.md`.

## Build for more than one person

Brain2 is meant for more people now, starting with a trusted circle. Keep it adaptable, not bespoke. No name, phrasing, place, or number from one life goes in code or env. It belongs in that person's data or settings. A router rule names a class of line, not one sentence. A new room composes items, lists, and types before it gets its own store. Type rules suggest and never block a save. Full list: `docs/PEOPLE_AND_KEYS.md` → Trusted circle first.

Design language is `docs/DESIGN_STYLE.md`. Redesign plans are `docs/*_REDESIGN.md`. A slant in `docs/mockups/slants/` applies only when asked by name.

The iOS / mobile app follows `docs/MOBILE_STYLE.md` and does not follow the desktop style.

To update the iPhone app, from the repo root, unsandboxed, and without reading anything else first: `BRAIN2_IOS_TEAM_ID=25YWDVDMKT npm run ios:reinstall -- --force`. The phone must be unlocked, on the same Wi-Fi or plugged in. Wait for `[ios-reinstall] … installed`.

To sign in to the running app for a test, use the test account `testpilot` (user 3, demo fiction only): `docs/TEST_ACCOUNT.md`. Its password is in the gitignored `.env.local`.

## Screen captures

When you take a screen capture (Playwright, macOS, a simulator), do not leave it in `/tmp`, `test-results/`, or a scratch folder. Save it in the screenshot reel with a caption and an appearance note:

```bash
npm run screenshot:add -- /tmp/shot.png \
  --view "Inventory → Closet" \
  --caption "Closet with the coat rail and packing rows." \
  --area "Inventory" \
  --appearance "Coat rail is now a cutout board." \
  --source components/Inventory/closet-scene.tsx
```

It copies the PNG into `docs/screenshots/`, archives the frame it replaces under `history/`, writes the `.txt` sidecar, appends the note to `docs/screenshots/APPEARANCE.md`, and rebuilds the reel. Reuse `--name` to add an evolution frame instead of a second surface. Say what changed visually; if the surface is new, say that. Full rules and naming: `docs/screenshots/CAPTURE_POLICY.md`. Do not recapture the whole gallery for this.

Open a file in `.cursor/rules/` when the task matches it. Those notes stay out of this file: doc sync, verify-without-rewriting, design style while styling, the three task editors, and long files under `components/Modules`.
