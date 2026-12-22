/**
 * The 2026-12-14 review, as demo fiction: three exchanges that BIM chat got wrong, run through the real lanes.
 * Names and places are fiction (the approved list); the shapes of the lines are the ones that failed.
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { resetPhoneUndoForTests } from "@/lib/ingest/phone-undo"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { itemTitle } from "@/lib/item-utils"
import type { Task } from "@/lib/types"
import type { TimeEntry } from "@/lib/time-entries"
import { addOperationListTask, createOperation } from "@/components/Operations/operation-actions"
import { buildFlightItem } from "@/lib/flight-bimby/file"
import { resetOpsForTests } from "@/lib/ops-bimby/run"
import { resetOpsAskForTests } from "@/lib/ops-bimby/ask-run"
import { resetHeadListForTests } from "@/lib/head-list-bimby/run"
import { replyToLoop, resetLoopReplyForTests } from "./loop-reply"
import type { OpenLoop } from "@/lib/open-loops/loops"
import { CLAIM_TYPE_ID } from "@/lib/modas/claim-type"

const NOW = new Date(2026, 11, 13, 23, 0)
const later = (min: number) => new Date(NOW.getTime() + min * 60_000)

function todo(id: string, title: string, extra: Partial<Task> = {}): Task {
  return { id, description: title, title, type: "task", stage: "clarified", createdAt: new Date(2026, 11, 1), completed: false, lists: [], links: [], ...extra }
}
const block = (id: string, date: string, penId: string, startMin: number, endMin: number): TimeEntry => ({ id, date, scopeId: "activity", penId, startMin, endMin }) as TimeEntry
const find = (title: string) => useTaskStore.getState().tasks.find((t) => itemTitle(t) === title)

beforeEach(() => {
  resetAllStores()
  resetOpsForTests()
  resetOpsAskForTests()
  resetHeadListForTests()
  resetLoopReplyForTests()
  resetPhoneUndoForTests()
  useBimChatStore.setState({ lines: [], busy: false })
  useTaskStore.setState({ tasks: [] })
})

describe("a list under a head, its operations, and a goal with a day", () => {
  it("files one To Do per thing, links the operation you have, makes the rest, and dates them by the flight", async () => {
    createOperation("Lighthouse Film")
    const flight = buildFlightItem({ from: "SAN", to: "BOS", toCity: "Boston", departDate: "2026-12-23", departTime: "08:10", notes: [], missing: [] }, "flights", NOW)
    useTaskStore.setState((s) => ({ tasks: [...s.tasks, flight] }))

    const first = await sendToBim("apps to launch: lighthouse film, moth parade site, tide clock ios app", NOW, { llm: false })
    expect(first.text).toMatch(/On your To Do, 3 apps to launch/)
    expect(first.text).toMatch(/Launch lighthouse film → on Lighthouse Film/)
    expect(first.text).toMatch(/No operation yet for moth parade site, tide clock ios app/)
    expect(first.choices?.[0]?.text).toBe("make operations for those")
    for (const t of ["Launch lighthouse film", "Launch moth parade site", "Launch tide clock ios app"]) expect(find(t)).toBeTruthy()

    const ops = await sendToBim("make sure all of those have associated operations", later(1), { llm: false, lastBim: first.text })
    expect(ops.text).toMatch(/Made 2 operations/)
    const made = useTaskStore.getState().tasks.filter((t) => t.type === "operation").map(itemTitle)
    expect(made).toEqual(expect.arrayContaining(["Lighthouse Film", "Moth parade site", "Tide clock ios app"]))

    const goal = await sendToBim("goal: launch all apps before flight home for christmas", later(2), { llm: false, lastBim: ops.text })
    expect(goal.text).toMatch(/Wed, Dec 23/)
    const launch = find("Launch moth parade site")!
    expect(launch.deadline && new Date(launch.deadline).getDate()).toBe(23)
    const list = useTaskStore.getState().lists.find((l) => /^Before /.test(l.name))
    expect(list?.name).toBe("Before flight home for Christmas")
    expect(launch.lists).toContain(list!.id)
  })
})

describe("a reply to an open loop cue", () => {
  const loop = {
    id: "l1",
    key: "asked:send pay check stuff",
    kind: "asked",
    what: "send the pay check stuff asap",
    with: "Ada Lovelace",
    status: "open",
    mentions: [{ address: "text:1", at: "2026-12-10T12:00:00.000Z", day: "2026-12-10", text: "can you send the pay check stuff asap" }],
    days: 1,
    hedge: "will",
    soon: false,
    age: 3,
    quiet: 3,
    closeBy: {},
  } as unknown as OpenLoop
  const cue = "Open loop: Ada Lovelace asked you to send the pay check stuff asap (3 days ago)."

  it("closes the loop, merges the errand's to-dos into one, and checks it off yesterday", () => {
    useTaskStore.setState({
      tasks: [
        todo("a", "Paycheck documents"),
        todo("b", "Ada documents help", { noteLog: [{ id: "n1", date: "2026-12-09", text: "she needs two forms" }] }),
        todo("c", "Ada birthday gift"),
        { ...todo("claim", "Asked to: send the pay check stuff asap"), type: CLAIM_TYPE_ID },
      ],
    })
    const out = replyToLoop("sent it yesterday", cue, NOW, "done", [loop])!
    expect(out.text).toMatch(/^Done yesterday \(Sat, Dec 12\): Paycheck documents/)
    expect(out.text).toMatch(/Merged into it, the same errand: Ada documents help/)
    const tasks = useTaskStore.getState().tasks
    expect(tasks.find((t) => t.id === "b")).toBeUndefined()
    const done = tasks.find((t) => t.id === "a")!
    expect(done.completed).toBe(true)
    expect(new Date(done.completedDate!).getDate()).toBe(12)
    expect(done.noteLog?.map((n) => n.text)).toEqual(expect.arrayContaining(["she needs two forms", "sent it yesterday"]))
    expect(tasks.find((t) => t.id === "c")?.completed).toBe(false)
  })

  it("paints the app time said to be for it, from Screen Time, on the to-do just closed", async () => {
    useTaskStore.setState({ tasks: [todo("a", "Paycheck documents")] })
    const out = replyToLoop("sent it yesterday", cue, NOW, "done", [loop])!
    useTimeTrackingStore.setState({
      scopes: [
        { id: "activity", name: "Activity", pens: [] },
        { id: "screentime", name: "Screen Time", pens: [{ id: "st-app-ps", name: "Adobe Photoshop", color: "#111" }, { id: "st-app-ac", name: "Adobe Acrobat", color: "#222" }] },
      ],
      entries: [
        { id: "s1", date: "2026-12-12", scopeId: "screentime", penId: "st-app-ps", startMin: 600, endMin: 660 },
        { id: "s2", date: "2026-12-12", scopeId: "screentime", penId: "st-app-ac", startMin: 662, endMin: 720 },
      ],
    } as never)
    const line = await sendToBim(
      "the whole time I was on photoshop and acrobat yesterday I was working on that pretty much (I also said something like 'finally finished documents')",
      later(1),
      { llm: false, lastBim: out.text },
    )
    expect(line.text).toMatch(/^Painted 1 block on Activity → Paycheck documents \(a new pen\), Sat, Dec 12, for Paycheck documents:/)
    expect(line.text).toMatch(/10:00 AM–12:00 PM \(2 h, Adobe Photoshop \+ Adobe Acrobat\)/)
    const painted = useTimeTrackingStore.getState().entries.filter((e) => e.scopeId === "activity")
    expect(painted).toHaveLength(1)
    expect(painted[0]).toMatchObject({ date: "2026-12-12", startMin: 600, endMin: 720, taskId: "a" })
  })
})

describe("when did I last work on it, and the follow-ups", () => {
  it("answers from Tracking, then how long and what got done, and keeps what you tell it", async () => {
    const op = createOperation("Brain2")
    const shipped = addOperationListTask(op.id, "Ship the scorecard")!
    useTaskStore.getState().updateTask({ ...useTaskStore.getState().tasks.find((t) => t.id === shipped.id)!, completed: true, completedDate: new Date(2026, 11, 12, 15) })
    useTimeTrackingStore.setState({
      scopes: [{ id: "activity", name: "Activity", pens: [{ id: "pen-b2", name: "Brain2", color: "#111" }] }],
      entries: [block("e1", "2026-12-10", "pen-b2", 600, 660), block("e2", "2026-12-12", "pen-b2", 840, 960), block("e3", "2026-12-12", "pen-b2", 965, 1020)],
    } as never)

    const last = await sendToBim("when did I last work on brain2?", NOW, { llm: false })
    expect(last.text).toMatch(/^Brain2: last worked yesterday \(Sat, Dec 12\), 2:00 PM–5:00 PM \(3 h\)/)

    const long = await sendToBim("for how long?", later(1), { llm: false, lastBim: last.text })
    expect(long.text).toMatch(/3 h tracked on Brain2/)

    const got = await sendToBim("what did I get done?", later(2), { llm: false, lastBim: long.text })
    expect(got.text).toMatch(/✓ Ship the scorecard/)

    const told = await sendToBim("also wired the onboarding card", later(3), { llm: false, lastBim: got.text })
    expect(told.text).toMatch(/Kept on Brain2's Notes for yesterday/)
    const note = useTaskStore.getState().tasks.find((t) => t.id === op.id)!.noteLog?.at(-1)
    expect(note).toMatchObject({ date: "2026-12-12", text: "also wired the onboarding card" })
  })
})

describe("a person's house: asked, told, answered", () => {
  it("asks for the address, then keeps it on her card and answers the question that waited", async () => {
    const { setGeocodeForTests, setPlaceSearchForTests, clearPlaceWait, PLACE_RADIUS_M } = await import("@/lib/phone-sync/place-ask")
    const { useReportStore } = await import("@/lib/report-bimby/store")
    clearPlaceWait()
    setPlaceSearchForTests(async () => [])
    setGeocodeForTests(async () => ({ name: "12 Elm Drive", lat: 32.75, lng: -117.0, radiusM: PLACE_RADIUS_M }))
    useTimeTrackingStore.setState({
      scopes: [{ id: "location", name: "Location", pens: [{ id: "pen-arrived", name: "arrived", color: "#111" }] }],
      entries: [{ id: "v1", date: "2026-12-11", scopeId: "location", penId: "pen-arrived", startMin: 1080, endMin: 1200, generatedBy: { kind: "phone-sync", id: "location:visit:a:b:32.75001,-117.00002" } } as TimeEntry],
    } as never)

    const asked = await sendToBim("when did I last go to Marie's house?", NOW, { llm: false })
    expect(asked.text).toMatch(/I don't know where Marie's house is yet/)

    const told = await sendToBim("Marie's house is 12 Elm Drive Springfield (marie is irene's mom)", later(1), { llm: false, lastBim: asked.text })
    expect(told.text).toMatch(/^Last at Marie's house \(12 Elm Drive Springfield\): Fri, Dec 11/)
    expect(told.text).toMatch(/Added Marie to People I Know/)
    expect(told.reportId).toBeTruthy()
    const kinds = useReportStore.getState().plans[told.reportId!]!.effects.map((e) => e.kind)
    expect(kinds).toEqual(expect.arrayContaining(["place", "kin"]))
    setGeocodeForTests(null)
    setPlaceSearchForTests(null)
  })
})
