# Agent notes for Brain2

For coding agents other than Claude Code. Cursor, Codex, and the rest read this file. Claude Code reads `CLAUDE.md` and skips this one. Keep them separate. Do not paste this file into `CLAUDE.md`, and do not `@import` it from there.


## The docs library is private

Since 2026-12-05 every `.md` except this file, `AGENTS.md` and the root `README.md` is gitignored, and so are `docs/`, `readme/` folders, source art, and the big `public/` image libraries. They live only in the main checkout on this Mac. A git worktree does not get them: read them from the main checkout (`../../..` from `.claude/worktrees/<name>`). Never `git add -f` them; the pre-push hook refuses them.

## Keep the room docs current

Every room folder has a `README.md`, and `lib/README.md` covers `lib/`. Read those before mapping code yourself. A big README is a short index with its sections in `readme/*.md` beside it: open only the part you need.

When you change code, follow `.cursor/rules/update-docs-after-each-step.mdc`: once, at the end of the task, the colocated README (and a spec, style, or overview sentence only when that claim is now false). The tree, the gallery, and a repo-wide sync are `.cursor/rules/doc-sync.mdc`, and only when asked.

When you map a module in depth (by reading it or through a subagent), write back anything future agents would otherwise have to re-derive:

- Add findings that are missing from that folder's README, or that disagree with it. Fix the README where the code wins. Where the doc describes intent the code has not reached yet, label it **Planned**.
- Put `_Last mapped: YYYY-MM-DD_` at the top of each section you add or change.
- If changes are planned for the module, say so in its README and link the plan doc (for example `docs/archive/TODO_REDESIGN.md`).
- Keep the house voice: short, plain sentences, file paths in backticks, and approximate line numbers (`~123`) only where they save a search.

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

Design language is in `docs/DESIGN_STYLE.md`. Redesign plans live in `docs/*_REDESIGN.md`.

The iOS / mobile app follows `docs/MOBILE_STYLE.md` and does not follow the desktop style.

To update the iPhone app, from the repo root, unsandboxed, and without reading anything else first: `BRAIN2_IOS_TEAM_ID=25YWDVDMKT npm run ios:reinstall -- --force`. The phone must be unlocked, on the same Wi-Fi or plugged in. Wait for `[ios-reinstall] … installed`.

Style slants (Hipgnosis, retrofuturism) live in `docs/mockups/slants/`. Use one only when asked for it by name. A slant never changes the house style.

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

## Test account

To sign in to the running app for a test, use `testpilot` (user 3, demo fiction only). How, and where the password is: `docs/TEST_ACCOUNT.md`.

## Rules that are not pasted here

Cursor already loads `.cursor/rules/`. Other agents should open the matching file when the task needs it, rather than carrying every rule in this note:

- `amap.mdc` — AMAP means do as much as possible, in parallel.
- `maximize-beauty-perfection-genius.mdc` — extend what works; the smallest true shape.
- `update-docs-after-each-step.mdc` — the end-of-task doc pass.
- `doc-sync.mdc` — tree, gallery, and push prep, only when asked.
- `verify-change.mdc` — run the touched tests; do not rewrite the feature to make a test pass.
- `design-style.mdc` — while styling.
- `three-task-editors.mdc` — do not merge the three task editors.
- `modules-files-stay-long.mdc` — files under `components/Modules` stay long.
- `ios-phone-install.mdc` — the iPhone install command. It is already in this file, above.
