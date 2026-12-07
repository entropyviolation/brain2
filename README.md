# Brain2

A personal second brain: capture an item once, then use it everywhere. Lists,
Plan, Tracking, Habits, Docs and Data are rooms on one graph. A Telegram
assistant (BIM) and small single-job helpers (BIMBIES) file what you say.

## Stack

Next.js 15 and React 19 as a static export, TypeScript, Tailwind, Radix
primitives, Zustand stores kept offline first. An Electron shell serves the
export on desktop; a Capacitor shell runs it on iPhone.

## Run it

```bash
npm install --legacy-peer-deps
npm run dev            # http://localhost:3000
npm test               # vitest, all three projects
npm run test:unit      # pure lib/, node, about 45 s
npm run test:ui        # components, hooks, jsdom lib tests
npm run test:integration
npm run test:prepush   # only tests touched since origin/main
npm run budget         # size gate on out/ (after npm run build)
npm run build          # static export to out/
npm run electron:dev   # dev server + Electron window
```

Every page asks for an account (`components/Auth/`). The hub keeps each
account's data on the machine that runs it, under the gitignored `data/`.

## What is not in this repo

The design docs, plans, screenshots and source art are private. Large image
libraries under `public/` are not tracked either, so a fresh clone builds and
tests but shows blank pictures.
