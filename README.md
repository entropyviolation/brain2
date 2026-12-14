# Brain2

A personal second brain that **keeps a picture of you** — wants, intentions,
values, plans, and open loops — so you can ask it, correct it, and plan from
it. You say a few words a day, or none. Chat, texts, places, spend, listening,
calendar, and the rooms you already use say the rest. Cheap code sorts that
into dated claims with reasons; small models propose wording and answers.
Lists, Plan, Tracking, Habits, Docs and Data stay as rooms on one graph: views
of that picture you can still edit by hand.

**BIM** (Brain Interface Manager) is the talk door — Telegram and in-app chat.
A **BIMBY** does one job (file a grocery line, ask a question about you,
correct a belief). The product is not a better filing clerk. It is an
externalized Self-image that works for the next person with no one life in the
code (`docs/PEOPLE_AND_KEYS.md`). Full shape and build order:
`docs/BRAIN_MODEL_PLAN.md`.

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
