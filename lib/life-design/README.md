# `lib/life-design/` — Life Design (Designing Your Life)

_Last mapped: 2026-12-03_

Tools from *Designing Your Life* (Burnett and Evans), fitted to brain2. Plan
and what is still to come: [`docs/LIFE_DESIGN_PLAN.md`](../../docs/LIFE_DESIGN_PLAN.md).
A compass, never a score: nothing here sums into one number.

| File | Purpose |
|------|---------|
| `good-time.ts` | Good Time Journal. `GoodTimeEntry` (activity, engaged 1–5, energy −2..+2, flow, AEIOU answers, note). `parseGoodTimeLine` reads a `gt:` line (energy needs a sign or a word, so `read 2 chapters` keeps its 2). `isVagueEntry` and `sharpenQuestion` pick one AEIOU question. `reflectGoodTime` is the weekly read: top engaging, top draining, flow, mixed (same activity both gave and drained), vague. `energyLean` is one activity's mean energy over at least three rows (for a Planned To Do hint). Pure |
| `dashboard.ts` | Health / Work / Play / Love gauges, 0–4 in quarter steps, one sentence and a `design` / `gravity` cause per area. `redLights` (at 1 or lower, or fell by 1 since the last dashboard of that period type), `previousDashboard`, `gaugeHistory`, `CAUSE_FOLLOW_UP`. No total. Pure |
| `store.ts` | `useLifeDesignStore`, persist key `brain2-life-design`: `goodTime` and `dashboards`. Registered with backup, the vault guard (curated arrays), and the phone window |
| `life-design.test.ts` | Parser, vague check, reflection, gauges, and the `gt:` verb end to end |

Writers: `lib/ingest/apply-good-time.ts` (`gt:`), `components/Reviews/end/GoodTimeStep.tsx`, `components/Reviews/end/LifeDashboardStep.tsx`.
