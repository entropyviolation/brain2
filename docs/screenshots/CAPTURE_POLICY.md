# Capture policy

_Last mapped: 2026-12-05_

Every screen capture an agent makes is evidence. Do not leave it in `/tmp`, a
scratch folder, or `test-results/`. Save it in the screenshot reel before the
task ends, with a caption and a note about what changed on screen.

## The one command

```bash
npm run screenshot:add -- /tmp/inventory-closet.png \
  --view "Inventory → Closet" \
  --caption "Closet with the coat rail, packing rows, and lookbooks line." \
  --area "Inventory" \
  --appearance "Coat rail is now a cutout board; packing rows moved under it." \
  --source components/Inventory/closet-scene.tsx \
  --doc components/Inventory/README.md
```

The command:

1. Copies the PNG to `docs/screenshots/`.
2. Copies the frame it replaces into `docs/screenshots/history/<name>/` first.
3. Writes the matching `.txt` sidecar with `VIEW`, `AREA`, `CAPTURED`,
   `APPEARANCE`, `SOURCE FILES`, the global chrome, and the view-specific
   caption.
4. Appends the appearance note to `docs/screenshots/APPEARANCE.md`.
5. Rebuilds `docs/screenshots/reel.js` and fills the feature-note fields the
   reel can seed.

Open the reel with `npm run screenshot-reel` and check the picture, caption,
and history frames.

## What to pass

| Flag | What it is |
|------|------------|
| `--caption` | One or two sentences on what the frame shows. Required. This is the reel description. |
| `--view` | Where the screen is reached, e.g. `Home → Tracking → Day Log`. |
| `--area` | Reel group. `Inventory`, `Agents`, `iPhone`, or `Agent captures` (the default). |
| `--appearance` | What changed visually since the previous frame. For a new surface say so. Never skip it silently. |
| `--source` | A file that drew the screen. Repeat it, or use `--sources a.tsx,b.tsx`. |
| `--doc` | The README or doc that owns the surface. The reel shows it beside the picture. |
| `--name` | Target basename. Reuse it to keep an evolution frame instead of a second surface. |
| `--move` | Delete the source after the copy. Use it when the capture is in `/tmp`. |

## Naming

The tool picks a name from the area and caption:

| Prefix | Group | Example |
|--------|-------|---------|
| `13-` | Inventory | `13-inventory-closet.png` |
| `14-` | Agents | `14-agents-desk.png` |
| `15-` | Account | `15-login.png` |
| `30-` | iPhone | `30-ios-home.png` |
| `90-` | Agent captures | `90-agent-<caption-slug>.png` |

Pass `--name` when the surface belongs to an existing numbered set (`01-`,
`02-`, `05-`, `07-`, `08-`, `10-`, `12-`, `20-`, `21-`). Re-using the same
`--name` is how the reel gets a new evolution frame.

## What counts as an appearance change

Say what a person would notice side by side:

- A moved, added, or removed control.
- New chrome, color, type, or spacing that changes the read.
- A new empty, loading, error, or success state.
- A dialog or panel that did not exist before.

Not an appearance change: a bug fix with no visual delta, copy edits invisible
at normal zoom, or a data change in the test vault. Say "No visible change; the
frame is a data update" instead of inventing one.

## Keep the reel honest

- A capture of a new surface is not proof that the old frame is current. If
  the surface already has a live PNG, upload to the same `--name` so the old
  frame lands in `history/`.
- Do not edit `docs/screenshots/feature-notes.json` by hand for an ad-hoc
  capture. The sidecar seeds it on the next reel build; hand edits win forever
  after and hide newer captions.
- These frames are sidecar-only and are not in `scripts/screenshot-manifest.mjs`,
  so `npm run capture-screenshots` will not overwrite them. Only the manifest
  shots are part of the 97-shot pipeline.
- The reel is the live index. The saved-frames table in
  `docs/screenshots/README.md` is a dated snapshot (5 December 2026); update it
  on a doc-sync pass, not on every save.
- Personal vault frames do not belong in the public repo. Capture the
  testpilot demo account or an empty state. See `docs/TEST_ACCOUNT.md`.
