# Handoff: BIM iOS hardware look (2026-12-02)

The user said the first pass was **not close enough to the mockups**. Push it much further toward them.

## The user's asks
Mockups: three phones (Option 1 ergonomic, **Option 2 Apple II warm beige console**, Option 3 PET wedge). Keep Brain2's colors: silver, black CRT glass, green ink. Never orange. Never touch the fonts (DotGothic16, Silkscreen).
1. The silver runs to the very top of the screen, as in every mockup.
2. The chat screen sits in a **real 3D CRT housing** (Options 2 and 3): a thick raised bezel, a deep inset tube, the corners rounded like a monitor. Lose as little space as possible.
3. Attach and send: 3D round keys with a shadow under them, in our colors.
4. **All keys like Option 2:** chunky, photo-real 3D keycaps with a tall body, a visible front face and a heavy cast shadow. Our colors.
5. The ROUTER/LLM toggle **exactly like Option 2's**, in our colors, **no glow**.

## What exists now (uncommitted, on `main`)
- The app opens `BimConsole` (`components/Bim/console/bim-console.tsx`) as a dialog. The phone tab's `phone/bim-phone.tsx` is NOT what the screenshot shows.
- All the phone styling is the **last block** of `components/Bim/console/bim-console.css` ("iPhone hardware pass"). Phone widths only; leave the desktop alone.
- The base keycap reads `var(--cap-face)`, `var(--cap-3d)` and `var(--cap-3d-down)`. The phone block sets these per key. Use the same hook for bigger keys: no specificity fights.
- `.bim-bezel` wraps each pane's `.bim-glass` (chat, log, commands, settings, llm, planned). On the desk it is `display: contents`. On the phone it is now only a thin rim plus a funnel. **Make it much thicker and more sculpted.**
- Full bleed is done: dialog `inset: 0`, top padding `--bim-sheet-top`. Status-bar ink goes dark through `lib/mobile/status-ink.ts`, which calls `BrainStatusInk` in `ios/App/App/AppViewController.swift`. Both are done; keep them.
- The switch is `.bim-sw-track` / `.bim-sw-knob` (`ModeSwitch` in `bim-console.tsx`). Now: a silver frame, a black slot and a small ridged knob. Too small and flat compared with Option 2.

## Why it fell short (the likely gaps)
- Keys: a 3px wall is too shallow. Option 2 keys look about 6–8px tall, with a beveled top face, a darker front face, rounded edges and a big soft shadow. Try a 6px wall, a stronger face gradient, a bevel highlight and a larger blur shadow. Give the rows more gap.
- The bezel needs a thick (12–16px) beveled housing with highlights and shadows, an inner chamfer and a curved inset tube (heavy inner shadow, vignette). The whole monitor should look like a raised object on the plate.
- The toggle needs a bigger body (around 64×30), a deep slot and a tall knob with real bevels.
- Option 2's lower deck (the quick keys) sits in a recessed panel.

## Verify
- `preview_start dev`, then `resize_window` to the mobile preset. Open `http://localhost:<port>/` (the main app; the `/mobile` sign-in refuses the test account), sign in as `testpilot` (password `BRAIN2_TEST_PASSWORD` in `.env.local`), press Cmd-J, then screenshot. Compare side by side with the mockups.
- Install on the iPhone: `BRAIN2_IOS_TEAM_ID=25YWDVDMKT npm run ios:reinstall -- --force` (unsandboxed).
- Then update `components/Bim/readme/iphone-bim-chat-pass.md` ("Hardware pass").
