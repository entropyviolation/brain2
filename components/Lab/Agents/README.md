# components/Lab/Agents

Shared agent UI. Reads Blueprints from `lib/agents/`; runs and saves nothing.

- `AgentRail.tsx` — one chip per agent. Used by the BIM, Tracking, Habit and Lists labs.
- `agent-href.ts` — which lab page a chip opens. BIM flows have none (null).
- `AgentsDesk.tsx` — the **Agents** Go tab (`agents` in `lib/app-navigation.ts`, wired in `app/page.tsx`). One opaque board in the swarm vote family (`agents-desk.css`): a header strip (pixel title **Agent lab**, keys to the **Agent bench** and **Swarm vote**), the agents numbered 01… in a rail with a lamp each (seafoam built, cornflower only planned, grey no lab page), and on the right the picked agent's name on the dark plate, its purpose, its named pipelines as cards (lamp, built or planned badge, tool name, stage chain), and **Open lab**. The desk is an app tab, so it has no back key or Esc of its own. It does not use `AgentRail`; the rail's chip styles only apply inside `.bf-lab`.
- `CopyReportButton.tsx` + `run-report.ts` — clipboard key in the upper right of the Tracking and Habits **Try it** wells. Copies a labeled step-by-step report (input, summary, each stage's prompt and output, result) to paste to a coding agent. Disabled until a run exists.
- `agent-href.ts` also opens `/lab/overcome` for the Overcome BIMBY (_2026-11-02_).
- `AgentsDesk.tsx` also shows **Open popup** for the Overcome BIMBY (`../OvercomeBimby/OvercomeBimbyPopup.tsx`) (_2026-11-03_).
- `agent-rail.css` — rail styles.
- `agents-desk.css` — the Agents desk tab styles.
- `AgentBench.tsx` + `agent-bench.css` — the **Agent bench** at `/lab/agents` (`app/lab/agents/page.tsx`; the Agents desk links to it). It draws on `../LabFrame.tsx`: 01 models, 02 variants and Run, 03 lines in the rail; the best kept run on the dark plate, then scorecards and compare. The back key and Esc return to `/`, where the app reopens on the Agents desk. Pick variants, run them on the same labelled lines, read a scorecard (pass rate with n, per-tag, ms/line, declined, errors, right-when-sure, the mix-ups), and compare any two kept runs to see which lines were gained or lost. Variants: a free code keyword baseline, one run per picked Ollama model, and a swarm of all voters (plain, and "clear only", which declines on a split). Add your own lines (kept in this browser, `brain2:agent-bench:cases:v1`); the last five runs per variant are kept (`brain2:agent-bench:cards:v1`). Today the question is the Lists BIMBY's: which tool does this line mean? Engine and cases: `lib/agents/bench*.ts`.

_2026-12-01:_ The desk's top keys also open **Test runs** (`/lab/bim-tests`, `../BimTests/`): every BIM chat scorecard, line by line and neuron by neuron.

**Planned:** the rest of the `/lab/agents` rooms (Blueprint form, Theater; the bench is the first slice of Evals) from `docs/AGENT_LAB_PLAN.md`. The desk tab then becomes their door.

_Last mapped: 2026-12-01_

**Bench Planned:** more closed-list questions than the Lists BIMBY's (a `ClosedList` is all a new one needs); variants for paraphrase stability, logprob confidence and a critic pass (`docs/BIMBY_IDEAS.md` §2, §3, §4); a per-stage verdict (§5); cases built from the person's chat corrections; a sweep over voter count.

_2026-11-11:_ The Financial BIMBY has a lab page (`/lab/finance-bimby`, `components/Lab/FinanceBimby/`). Unlike the dry-run pages it is the BIMBY's real chat: lines and receipts sent there are filed. It also lists debts, purchases with receipt thumbnails and verdict keys, discounts waiting and open cues.

_2026-11-07:_ Lab pages now exist for the Critic (`/lab/critic-bimby`), Link (`/lab/link-bimby`), Inbox (`/lab/inbox-bimby`) BIMBIES and the Skills evolver (`/lab/skills-evolve`); `agent-href.ts` opens each, so the desk's **Open lab** works for every agent except Flight and Report. Each page is a dry run that writes nothing (components in `components/Lab/{CriticBimby,LinkBimby,InboxBimby,SkillsEvolve}/`, drawn on `components/Lab/LabFrame.tsx` since 2026-12-01; `bimby-lab.css` is gone). Link and Inbox read your real tasks and lists; the Critic page also runs the gold bench and can qualify a critic model (the one thing it stores, as the plan panel does). The Skills evolver shows proposals only and does not save them.

_2026-12-01:_ the desk and the bench were redrawn to match `/lab/swarm-vote` (the user found the lab pages hard to read and impossible to leave). The shared frame and which page uses it: `../README.md`.

_2026-12-01:_ Every Agent bench scorecard also goes to the test store (`lib/test-runs/`, archive kind `test-run`),
with each line's exact wording, pick, time and models; cards kept on the device before then are sent once
(`brain2:agent-bench:sent:v1`). The desk and the bench header open **All tests** (`/lab/tests`,
`../TestRuns/`), every stored test from every source. _Last mapped: 2026-12-01_
