/**
 * The Filing BIMBY on a morning line in the shape of a real one (the real line lives only in `data/private/`):
 * a said wake, who was there and until when, what you're on now, and what's next once someone is back.
 * Example people come from the famous-names list (Carl). The vault's names are passed in, never built in.
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { createOperation } from "@/components/Operations/operation-actions"
import { applyEffect } from "@/lib/report-bimby/apply"
import { useReportStore } from "@/lib/report-bimby/store"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { createListItem, itemTitle } from "@/lib/item-utils"
import { OPERATION_ATTR } from "@/lib/operation-types"
import { usePlannedActionStore } from "@/lib/planned-action-store"
import { createPerson, ensurePeopleIKnowList } from "@/lib/people-i-know"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { useWorkSessionStore } from "@/lib/work-session-store"
import { claims, readFiling } from "./read"
import { clearThread } from "./thread"
import type { FilingContext } from "./types"
import { wordsOf } from "./blocks"
import { clockSaid } from "./words"

const at = (h: number, m: number) => new Date(2026, 11, 6, h, m)

const LINE = "This morning, I woke up at about noon, carl woke me with a black coffee and an adderall, then we chatted until about 1:10, now i'm working on brain2 and when he gets back from his run i'll get the photos from him and finish submitting the zine."

function ctx(now: Date, more: Partial<FilingContext> = {}): FilingContext {
  return {
    now,
    people: ["Carl Jung"],
    items: [{ title: "Brain2" }],
    habits: [],
    thread: [],
    model: "off",
    operations: [{ title: "Zine Launch", stage: "planning" }, { title: "Garden", stage: "active" }],
    todos: ["Buy stamps", "Finish zine", "Zine cover design"],
    pens: { activity: ["Brain2", "Zine Launch"], company: ["Carl", "Alone"] },
    ...more,
  }
}

describe("words for blocks", () => {
  it("reads a clock said nearest the line", () => {
    expect(clockSaid("until about 1:10", at(13, 20))?.getHours()).toBe(13)
    expect(clockSaid("at about noon", at(13, 20))?.getHours()).toBe(12)
    expect(clockSaid("at 9:30", at(13, 20), "ahead")?.getHours()).toBe(21)
    expect(clockSaid("3 tablets", at(13, 20))).toBeNull()
  })

  it("folds plurals and spacing so a phrase finds a title", () => {
    expect(wordsOf("finish submitting the CDs")).toEqual(["finish", "submitting", "cd"])
    expect(wordsOf("Brain 2")).toEqual(["brain2"])
  })
})

describe("one morning line", () => {
  const r = readFiling(LINE, ctx(at(13, 20)))
  const of = (as: string) => r.filings.filter((f) => f.file?.as === as)

  it("is claimed, and keeps the wake as said", () => {
    expect(claims(LINE, r)).toBe(true)
    const wake = r.filings.find((f) => f.title.startsWith("Wake:"))!
    expect(wake.title).toBe("Wake: about 12:00 PM, as you said. Closes last night's sleep.")
    expect(wake.line).toBe("log: woke up at 12:00pm est")
  })

  it("times the pill at the wake, from the person who woke you", () => {
    const pill = r.filings.find((f) => f.title.startsWith("Substance:"))!
    expect(pill.title).toMatch(/given by Carl Jung, about 12:00 PM/)
  })

  it("proposes a Company block until the said clock, then Alone while they're out", () => {
    const blocks = of("block")
    expect(blocks.map((f) => [f.file!.view, f.file!.title, f.file!.from, f.file!.to])).toEqual([
      ["Company", "Carl", "12:00", "13:10"],
      ["Company", "Alone", "13:10", "13:20"],
    ])
    expect(r.filings.some((f) => f.line?.startsWith("switch: company"))).toBe(false)
  })

  it("starts what you're on now at the end of the last block, as time on an operation", () => {
    const [work] = of("work")
    expect(work!.lane).toBe("ops")
    expect(work!.file).toMatchObject({ title: "Brain2", from: "13:10", to: "", view: "Brain2" })
    expect(work!.title).toMatch(/Not an operation yet: accept makes "Brain2" one, on your Brain2 pen/)
  })

  it("plans what's next on the open to-do it names, about an hour after they left", () => {
    const [plan] = of("plan")
    expect(plan!.lane).toBe("plan")
    expect(plan!.file).toMatchObject({ title: "Finish zine", under: "Finish zine", from: "14:15", to: "15:15", links: ["Zine Launch"] })
    expect(plan!.file!.note).toBe("Get the photos from Carl. Finish submitting the zine.")
  })

  it("says the operation's status in the words of the plan", () => {
    const [status] = of("status")
    expect(status!.file).toMatchObject({ title: "Zine Launch", note: "Waiting on the photos from Carl, almost ready to submit." })
    expect(status!.title).toMatch(/stage planning → active/)
    expect(r.reply).toContain("Zine Launch: waiting on the photos from Carl, almost ready to submit.")
  })

  it("names an operation when one matches what you're on", () => {
    const again = readFiling("now i'm working on the garden", ctx(at(15, 0)))
    expect(again.filings.find((f) => f.file?.as === "work")?.file).toMatchObject({ title: "Garden", from: "15:00" })
  })

  it("leaves a wake said as 'ago' to the guess", () => {
    const ago = readFiling("got up 2 hours ago", ctx(at(13, 0)))
    expect(ago.filings[0]!.title).toMatch(/\(inferred\)/)
  })
})

describe("accepting the card", () => {
  beforeEach(() => {
    resetAllStores()
    clearThread()
    useBimChatStore.setState({ lines: [], busy: false, queued: 0 })
    const store = useTaskStore.getState()
    store.addTask(createPerson("Carl Jung", ensurePeopleIKnowList()))
    store.addTask({ ...createListItem("Finish zine", []), type: "task" } as never)
    const op = createOperation("Zine Launch")
    expect(op.attributes?.[OPERATION_ATTR.stage]).toBe("planning")
    useTimeTrackingStore.getState().addPen("activity", { name: "Brain2", color: "#333" })
  })

  it("writes each block where it belongs, one at a time", async () => {
    const line = await sendToBim(LINE, at(13, 20), { llm: false })
    expect(line.route).toMatch(/^FILING · /)
    expect(line.text).toMatch(/Carl until 1:10 PM, then on your own\./)
    const plan = useReportStore.getState().plans[line.reportId!]!
    const fx = (as: string) => plan.effects.filter((e) => e.fields.find((f) => f.key === "as")?.value === as)

    const company = useTimeTrackingStore.getState().scopes.find((s) => s.name === "Company")!
    for (const e of fx("block")) expect(applyEffect(e, at(13, 21)).ok, e.title).toBe(true)
    const rows = useTimeTrackingStore.getState().entries.filter((e) => e.scopeId === company.id && e.date === "2026-12-06")
    expect(rows.map((e) => [e.startMin, e.endMin])).toEqual(expect.arrayContaining([[720, 790], [790, 800]]))

    const work = applyEffect(fx("work")[0]!, at(13, 21))
    expect(work.ok, work.message).toBe(true)
    const brain2 = useTaskStore.getState().tasks.find((t) => itemTitle(t) === "Brain2")!
    const pen = useTimeTrackingStore.getState().scopes.find((s) => s.id === "activity")!.pens.find((p) => p.name === "Brain2")!
    expect(brain2.attributes?.[OPERATION_ATTR.trackingPenId]).toBe(pen.id)
    expect(useWorkSessionStore.getState().session).toMatchObject({ operationId: brain2.id, startedAt: at(13, 10).toISOString() })

    const planned = applyEffect(fx("plan")[0]!, at(13, 21))
    expect(planned.ok, planned.message).toBe(true)
    const todo = useTaskStore.getState().tasks.find((t) => itemTitle(t) === "Finish zine")!
    expect(usePlannedActionStore.getState().actions).toEqual([expect.objectContaining({ date: "2026-12-06", startTime: "14:15", endTime: "15:15", source: "todo", sourceId: todo.id })])

    const status = applyEffect(fx("status")[0]!, at(13, 21))
    expect(status.ok, status.message).toBe(true)
    const zine = useTaskStore.getState().tasks.find((t) => itemTitle(t) === "Zine Launch")!
    expect(zine.attributes?.[OPERATION_ATTR.stage]).toBe("active")
    expect(zine.noteLog?.at(-1)?.text).toBe("Status: Waiting on the photos from Carl, almost ready to submit.")
  })

  it("logs a finished span on the operation at once", () => {
    const op = useTaskStore.getState().tasks.find((t) => itemTitle(t) === "Zine Launch")!
    const effect = { id: "w", kind: "file" as const, title: "", reasoning: [], evidence: [], status: "pending" as const, fields: [
      { key: "as", label: "", type: "text" as const, value: "work" },
      { key: "title", label: "", type: "text" as const, value: "zine launch" },
      { key: "due", label: "", type: "text" as const, value: "2026-12-06" },
      { key: "from", label: "", type: "text" as const, value: "14:00" },
      { key: "to", label: "", type: "text" as const, value: "14:45" },
    ] }
    const res = applyEffect(effect, at(15, 0))
    expect(res.ok, res.message).toBe(true)
    const after = useTaskStore.getState().tasks.find((t) => t.id === op.id)!
    expect(after.timeLogs?.map((l) => l.durationMinutes)).toEqual([45])
    expect(useWorkSessionStore.getState().session).toBeNull()
  })
})
