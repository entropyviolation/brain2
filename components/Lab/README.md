# components/Lab

The Agent lab rooms. One folder per room; the routes are `app/lab/*`. The door is the **Agents** desk tab in the app (`Agents/AgentsDesk.tsx`).

- `LabFrame.tsx` + `lab-frame.css` — the shared frame, in the family of `/lab/swarm-vote`. One opaque cool-paper board over the app backdrop. A header strip holds the back key (with an `esc` cap), the pixel title, a one-line note and optional tabs. `LabCols` puts a numbered setup rail (`RailStep`: 01, 02…) left and results right. `Plate` is the dark verdict plate, `Lamp` the indicator (seafoam on, cornflower split or planned, grey off, blinking wait), `Sheet` a result card. Pixel face for the title, the step numbers and plate words; Karla for the rest.
- `useLabEscape(href)` — Esc leaves for `href` (default `/lab/agents`). A focused field lets go first, an open dialog keeps the key, and a page's own Esc wins when it calls `preventDefault` (the decision waits one tick for that). `LabBack` is the back key alone; `useLabLeave` routes with the app router when one is mounted and loads the page otherwise (tests).
- `LabFrame.test.tsx` — every frame page has its title, a back key and Esc to leave.
- Buttons on the frame carry `data-no95`, or the app's Win95 skin (`app/win95.css`) repaints them.

Which page uses what:

| Route | Look | Back |
| --- | --- | --- |
| `/lab/swarm-vote` | its own board (`SwarmVote/`), the reference | Agent lab |
| `/lab/agents` (Agent bench) | `LabFrame` | Agents desk (`/`) |
| `/lab/critic-bimby`, `/lab/link-bimby`, `/lab/inbox-bimby`, `/lab/skills-evolve`, `/lab/finance-bimby` | `LabFrame` with rail and plate | Agent lab |
| `/lab/geniuses` | `LabFrame`, tabs in the header | Agent lab |
| `/lab/overcome`, `/lab/plan-bimby` | `LabFrame` hosting the shared panel as is (the popup, dialog and phone use the same panel) | Agent lab |
| `/lab/bim-flow`, `/lab/tracking-helper`, `/lab/habit-helper`, `/lab/lists-helper` | the milled bay and CRT wells (`BimFlow/bim-flow.css`) | Agent lab cap + Esc |
| `/lab/idea-swarm` | its own dark node workbench | `LabBack` + Esc |
| `/lab/node-detail` | a design lab for the task card, not an agent room | unchanged (`/`) |

_2026-12-01:_ the plain labs used to share `bimby-lab.css`, an unstyled column that sat over the app backdrop with only a text link back. It is gone; those pages and the bench now draw on `LabFrame`.

**Planned:** the BIM flow family and the Idea Lab keep their own instruments; only their exit changed. A move onto the frame would be its own redesign.

_Last mapped: 2026-12-01_
