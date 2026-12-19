import { beforeEach, describe, expect, it } from "vitest"
import { undoLastAction } from "@/lib/action-history"
import { useEventStore } from "@/lib/event-store"
import { deadlineItems } from "@/lib/operation-deadlines"
import { getParts, getPhases } from "@/lib/operations"
import { TASK_STATUS_ATTR } from "@/lib/ops-bimby/task-status"
import { useTaskStore } from "@/lib/task-store"
import { resetAllStores } from "@/tests/test-utils"
import type { Task } from "@/lib/types"
import { dropWriteClaims } from "./ask"
import { classifyPaste } from "./paste"
import { askOperationBimby } from "./run"
import { planStatusUpdate, readStatusUpdate, statusOf } from "./status-update"

const now = new Date(2026, 11, 18, 14, 0)

// Fiction: a lighthouse postcard shop. The shape of a long generated report: numbered sections, tables
// pasted as tabs with a header row, stable ids (DONE-, TODO-, DEC-, RISK-, IDEA-, LOG-), status words,
// a priority legend, day headings, and a flat list of facts.
const REPORT = `Lighthouse Reel — Full Project Status Report

1. Report generated: 2026-12-18, ~13:50 PST
Format note: items carry stable IDs. Status values are one of: done, in_progress, blocked, not_started, superseded, unknown.
1. Project identity
Field	Value
Project name	Lighthouse Reel
Live URL	https://lighthousereel.test
2. Executive summary
What exists: a quiz that turns a photo into an animated lighthouse postcard.
3. Product definition
3.1 Funnel
Quiz, upload, one preview, checkout.
4. How to run things
npm run gallery
Opens the local gallery.
5. Work completed
ID	Item	Date/time (PST)	Status
DONE-01	Domain bought: lighthousereel.test	Dec 17 11:23–11:49	done
DONE-02	Lamp glow tuning rounds	Dec 17 03:15	superseded (glow removed)
DONE-03	Song picker built	Dec 18 13:13–13:29	done (uncommitted)
6. Decisions log
ID	Decision	When	Why
DEC-01	Host on the shop's own Mac behind a tunnel	Dec 18 12:46	free
DEC-02	Sale price $9.99 down from $12.99	Dec 18 13:04	conversion
DEC-03	Block one region	Dec 17	privacy law
7. Work remaining (task list)
Priority: P0 = blocks taking real money, P1 = should do before ads.

ID	Task	Priority	Owner	Status	Notes / dependency
TODO-01	Move the project into a permanent folder	P0	Ada Lovelace	not_started	RISK-01. The live site runs from a temporary folder.
TODO-02	Stripe activation: business details, ID, bank	P0	Ada Lovelace	blocked	waiting on ID check
TODO-03	Pick the winning model	P1	Ada Lovelace	in_progress	—
TODO-04	Confirm the mail domain finished verifying	P1	Carl Jung	unknown	—
Not built yet (backlog)
SMS delivery (phone number already captured).
8. Risks & open issues
ID	Risk	Severity	Mitigation
RISK-01	The project folder is temporary. Deleting it takes the live site.	Critical	TODO-01 now
9. Ideas / future options
ID	Idea	Status	Notes
IDEA-01	Close-up intro shot per person with their name	analyzed	about $0.15 a person
IDEA-02	New Year version	built	auto switch Dec 24
IDEA-03	Ink-wash look	dropped	licence
10. Costs
10.1 Spent so far (known)
Item	Amount	Source
Domain lighthousereel.test	~$10–12 (check registrar receipt)	Dec 17
Hosting	$0 (own Mac)	—
10.2 Unit economics (estimates)
Item	Cost
Free preview	~$0.15
11. Timeline & plan targets
Date	Milestone	Status
Dec 16	Original plan written	done
Dec 19	Readout of real numbers	not_started
Dec 18–24	Solstice selling window	at risk until Stripe live
Dec 24, 6 pm	Copy switches to the New Year card	automatic
12. Activity log (all evidence found)
Dec 17, 2026
ID	Time	Activity	Evidence
LOG-01	01:27	Build begins	session
LOG-02	02:10–02:12	Video playback fix	session
13. Quick-reference facts
project_name: Lighthouse Reel
payments_mode: Stripe TEST`

// The short kind: a heading and a few marks, pasted with stray bullets and tabs.
const CHANGES = `changes to lighthouse reel: 

-make the previews actually videos (best of the best examples) 
-eventually aim the samples at different audiences for ads 

* let bad performers die. 

	•		⁃	add close-ups with names as an add-on
`

function todo(id: string, description: string): Task {
  return { id, description, stage: "list", createdAt: now, completed: false, lists: ["op-list-op1"] }
}

beforeEach(() => {
  resetAllStores()
  useTaskStore.setState({
    tasks: [
      { id: "op1", description: "Lighthouse Reel", type: "operation", stage: "clarified", createdAt: now, completed: false, lists: [], attributes: { stage: "planning", taskListId: "op-list-op1" } },
      todo("t-domain", "Domain bought"),
      todo("t-model", "Pick the winning model"),
    ],
    lists: [{ id: "op-list-op1", name: "Lighthouse Reel", createdAt: now } as never],
  })
})

const task = (id: string) => useTaskStore.getState().tasks.find((row) => row.id === id)!
const byTitle = (title: string) => useTaskStore.getState().tasks.find((row) => row.description === title)

describe("reading a long generated report", () => {
  it("reads numbered sections, table columns, ids, statuses and the legend", () => {
    expect(classifyPaste(REPORT)).toBe("status")
    const u = readStatusUpdate(REPORT, now)
    expect(u.name).toBe("Lighthouse Reel")
    expect(u.date).toBe("2026-12-18")
    expect(u.legend).toEqual({ P0: "blocks taking real money", P1: "should do before ads" })
    const roles = Object.fromEntries(u.sections.map((s) => [s.heading, s.role]))
    expect(roles).toMatchObject({ "Project identity": "info", "Work completed": "done", "Decisions log": "decisions", "Work remaining (task list)": "needed", "Not built yet (backlog)": "later", "Risks & open issues": "issues", "Timeline & plan targets": "timeline", "Dec 17, 2026": "log", "Funnel": "note" })
    // "npm run gallery" is a line, not a heading.
    expect(u.sections.some((s) => s.heading === "npm run gallery")).toBe(false)
    const todo2 = u.sections.flatMap((s) => s.lines).find((l) => l.id === "TODO-02")!
    expect(todo2).toMatchObject({ text: "Stripe activation: business details, ID, bank", status: "blocked", priority: "P0", owner: "Ada Lovelace" })
    expect(u.costs.map((c) => [c.name, c.kind, c.status])).toEqual([
      ["Domain lighthousereel.test", "spent", "check"],
      ["Hosting", "spent", "free"],
      ["Free preview", "per use", "estimate"],
    ])
    expect(statusOf("done (uncommitted)")).toBe("done")
    expect(statusOf("not_started")).toBe("open")
  })

  it("plans to-dos by priority, decisions, risks on their step, milestones and the dated log", () => {
    const plan = planStatusUpdate(readStatusUpdate(REPORT, now), [], { title: "Lighthouse Reel" })
    expect(plan.todos.map((t) => [t.title, t.phase])).toEqual([
      ["Move the project into a permanent folder", "P0: Blocks taking real money"],
      ["Stripe activation: business details, ID, bank", "P0: Blocks taking real money"],
      ["Pick the winning model", "P1: Should do before ads"],
      ["Confirm the mail domain finished verifying", "P1: Should do before ads"],
      ["SMS delivery (phone number already captured)", "Not built yet"],
      ["Close-up intro shot per person with their name", "Ideas / future options"],
    ])
    expect(plan.todos[0]!.extra[0]).toMatch(/^The project folder is temporary.*\(Critical\) Mitigation: TODO-01 now/)
    expect(plan.decisions[0]).toBe("Host on the shop's own Mac behind a tunnel (Dec 18 12:46). Why: free")
    expect(plan.doneLines).toEqual(["Domain bought: lighthousereel.test", "Song picker built"])
    expect(plan.doneDated[0]).toEqual({ line: "Domain bought: lighthousereel.test", date: "2026-12-17", min: 11 * 60 + 49 })
    expect(plan.milestones.map((m) => [m.name, m.date])).toEqual([["Readout of real numbers", "2026-12-19"], ["Solstice selling window", "2026-12-24"]])
    expect(plan.log.map((r) => [r.date, r.text])).toEqual([["2026-12-16", "Milestone: Original plan written"], ["2026-12-17", "01:27 · Build begins"], ["2026-12-17", "02:10–02:12 · Video playback fix"]])
    expect(plan.sectionNotes.map((g) => g.heading)).toEqual(expect.arrayContaining(["Product definition", "How to run things", "Ideas / future options"]))
  })
})

describe("filing a long generated report in the tab", () => {
  it("files it all in one undo step, and saying it again adds nothing", async () => {
    const reply = await askOperationBimby({ operationId: "op1", thread: [], said: REPORT, now, chat: [] })
    expect(reply.by).toBe("code")
    // A done row ticks its to-do at the time the row gives.
    expect(task("t-domain").completed).toBe(true)
    expect(new Date(task("t-domain").completedDate!)).toEqual(new Date(2026, 11, 17, 11, 49))
    // The in-progress row is the open to-do already there: it gets the note and the status.
    expect(task("t-model").attributes?.[TASK_STATUS_ATTR]).toBe("In progress")
    expect(byTitle("Stripe activation: business details, ID, bank")?.attributes?.[TASK_STATUS_ATTR]).toBe("Blocked")
    const phases = getPhases("op1", useTaskStore.getState().tasks)
    expect(phases.map((p) => p.description)).toEqual(["P0: Blocks taking real money", "P1: Should do before ads", "Not built yet", "Ideas / future options"])
    expect(getParts(phases[1]!.id, useTaskStore.getState().tasks).map((t) => t.id)).toContain("t-model")
    expect(deadlineItems(useTaskStore.getState().tasks, "op1").map((d) => d.description)).toEqual(["Readout of real numbers", "Solstice selling window"])
    expect(useEventStore.getState().events).toHaveLength(2)
    const op = task("op1")
    expect(op.attributes?.panels).toEqual(expect.arrayContaining(["deadlines", "phases", "tasks", "lists"]))
    expect((op.timeLogs ?? []).map((l) => l.date).sort()).toEqual(["2026-12-16", "2026-12-17", "2026-12-18"])
    expect(op.timeLogs?.find((l) => l.date === "2026-12-17")?.notes).toMatch(/01:27 · Build begins[\s\S]*Done 11:49: Domain bought/)
    expect(op.notes).toMatch(/Project name: Lighthouse Reel[\s\S]*Decisions[\s\S]*Links\n- Live URL: https:\/\/lighthousereel.test/)
    expect(op.attributes?.operationBrief).toMatch(/^Dec 18: 2 done\. 3 decisions\. Next: P0: Blocks taking real money \(2 steps\)/)
    expect((op.noteLog ?? []).some((n) => n.text.startsWith("How to run things (from the Dec 18 update)\n- npm run gallery"))).toBe(true)
    expect(reply.text).toMatch(/3 decisions kept[\s\S]*2 dated milestones are deadlines/)

    const again = await askOperationBimby({ operationId: "op1", thread: [], said: REPORT, now, chat: [] })
    expect(again.text).toMatch(/already filed/)

    undoLastAction()
    expect(task("t-domain").completed).toBe(false)
    expect(getPhases("op1", useTaskStore.getState().tasks)).toHaveLength(0)
    expect(deadlineItems(useTaskStore.getState().tasks, "op1")).toHaveLength(0)
    expect(useEventStore.getState().events).toHaveLength(0)
  })
})

describe("a short list of changes", () => {
  it("adds each line as a to-do, a later one under its own phase, and leaves the Brief and Info alone", async () => {
    useTaskStore.getState().updateTask({ ...task("op1"), notes: "Pinned info.", attributes: { ...task("op1").attributes, operationBrief: "Sell postcards." } })
    expect(classifyPaste(CHANGES)).toBe("status")
    const reply = await askOperationBimby({ operationId: "op1", thread: [], said: CHANGES, now, chat: [] })
    expect(reply.text).toMatch(/^I read this as a list of steps to add\. Added 4 to-dos/)
    const phases = getPhases("op1", useTaskStore.getState().tasks)
    expect(phases.map((p) => [p.description, getParts(p.id, useTaskStore.getState().tasks).map((t) => t.description)])).toEqual([
      ["Changes", ["Make the previews actually videos (best of the best examples)", "Let bad performers die", "Add close-ups with names as an add-on"]],
      ["Changes (later)", ["Aim the samples at different audiences for ads"]],
    ])
    expect(task("op1").notes).toBe("Pinned info.")
    expect(task("op1").attributes?.operationBrief).toBe("Sell postcards.")
    expect(task("op1").attributes?.stage).toBe("planning")
  })
})

describe("the model never claims a write", () => {
  it("drops sentences that say something changed", () => {
    expect(dropWriteClaims("Operation name changed to Lighthouse Reel. All phases and parts remain open. No work is finished.")).toEqual({
      text: "All phases and parts remain open. No work is finished.",
      dropped: ["Operation name changed to Lighthouse Reel."],
    })
    expect(dropWriteClaims("I've marked the drafts done.").text).toBe("")
    expect(dropWriteClaims("You are on the mockup phase. The deadline is set for Dec 19.").dropped).toEqual([])
  })
})
