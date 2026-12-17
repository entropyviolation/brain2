import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { resetPhoneUndoForTests } from "@/lib/ingest/phone-undo"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { itemTitle } from "@/lib/item-utils"
import type { Task } from "@/lib/types"
import type { TimeEntry } from "@/lib/time-entries"
import { addOperationListTask, addPhase, createOperation } from "@/components/Operations/operation-actions"
import { namedIn, readOpsQuestion, readOpsRanking, readOpsUpdate, splitTodos } from "./ask"
import { resetOpsForTests } from "./run"

const now = new Date(2026, 11, 6, 16, 40)
const later = (min: number) => new Date(now.getTime() + min * 60_000)

function item(id: string, title: string, extra: Partial<Task> = {}): Task {
  return { id, description: title, title, type: "task", stage: "clarified", createdAt: new Date(2026, 9, 1), completed: false, lists: [], links: [], ...extra }
}

function block(id: string, date: string, penId: string, startMin: number, endMin: number, extra: Partial<TimeEntry> = {}): TimeEntry {
  return { id, date, scopeId: "activity", penId, startMin, endMin, ...extra } as TimeEntry
}

/** Lighthouse Film: a part with stage to-dos, two other to-dos, a pen named for it with a variant, and a clocked item. */
function seed(): Task {
  useTaskStore.setState({
    tasks: [
      item("cut", "Finish the film cut", { penLinks: [{ scopeId: "activity", penId: "pen-film-work" }] }),
      item("other", "Water plants"),
    ],
  })
  const op = createOperation("Lighthouse Film")
  for (const t of ["Titles — drafted", "Titles — mockup", "Titles — upload", "Score — drafted"]) addOperationListTask(op.id, t)
  addPhase(op.id, "Edit")
  useTimeTrackingStore.setState({
    scopes: [
      {
        id: "activity",
        name: "Activity",
        pens: [
          { id: "pen-film-work", name: "Film work", color: "#111" },
          { id: "pen-edit", name: "Lighthouse Film edit", color: "#222", variants: [{ id: "v-a", name: "Act one", color: "#333", penId: "pen-act-one" }] },
          { id: "pen-act-one", name: "Act one", color: "#333", parentIds: ["pen-edit"] },
          { id: "pen-oils", name: "im planning oils but i should be finishing the lighthouse film", color: "#444" },
        ],
      },
    ],
    entries: [
      block("e1", "2026-12-01", "pen-edit", 600, 660),
      block("e2", "2026-12-02", "pen-act-one", 600, 630),
      // The clocked item, painted with the general pen: its own block counts, not every Film work block.
      block("e3", "2026-12-03", "pen-film-work", 600, 645, { taskId: "cut" }),
      // …clocked on the pen named for the operation once, which is what links the item to it.
      block("e6", "2026-12-03", "pen-edit", 700, 715, { taskId: "cut" }),
      block("e4", "2026-12-04", "pen-film-work", 600, 900),
      block("e5", "2026-12-04", "pen-oils", 900, 960),
    ],
  } as never)
  return useTaskStore.getState().tasks.find((t) => t.id === op.id)!
}

beforeEach(() => {
  resetAllStores()
  resetOpsForTests()
  resetPhoneUndoForTests()
  useBimChatStore.setState({ lines: [], busy: false })
  useTaskStore.setState({ tasks: [] })
})

describe("reading", () => {
  const ops = [{ t: "Lighthouse Film" }, { t: "Lighthouse" }, { t: "Film" }]
  it("finds the operation the line names, the longest name first", () => {
    expect(namedIn("how much time on the lighthouse films?", ops, (o) => o.t)?.op.t).toBe("Lighthouse Film")
    expect(namedIn("what about the lighthouse?", ops, (o) => o.t)?.op.t).toBe("Lighthouse")
    expect(namedIn("nothing here", ops, (o) => o.t)).toBeNull()
    const long = [{ t: "Print the fall hours poster" }, { t: "Spring hours poster" }]
    expect(namedIn("how long on the fall hours poster?", long, (o) => o.t)?.op.t).toBe("Print the fall hours poster")
    // "hours poster" is most of both names: no answer.
    expect(namedIn("where is the hours poster", [{ t: "Fall hours poster" }, { t: "Spring hours poster" }], (o) => o.t)).toBeNull()
  })

  it("reads a time question and a status question, and nothing else", () => {
    expect(readOpsQuestion("how much time have i spent total working on the lighthouse film?")).toBe("time")
    expect(readOpsQuestion("how many hours did i put into lighthouse film")).toBe("time")
    expect(readOpsQuestion("where am i with the lighthouse film?")).toBe("status")
    expect(readOpsQuestion("what's left on lighthouse film")).toBe("status")
    expect(readOpsQuestion("should I watch the lighthouse film tonight?")).toBeNull()
    expect(readOpsQuestion("worked on lighthouse film for 2 hours")).toBeNull()
  })

  it("reads a time question across every operation", () => {
    expect(readOpsRanking("what operation have I spent the most time on?")).toBe("most")
    expect(readOpsRanking("which projects did i work on the least")).toBe("least")
    expect(readOpsRanking("rank my operations by hours")).toBe("most")
    expect(readOpsRanking("how much time have i spent on each operation?")).toBe("all")
    expect(readOpsRanking("what operation should I do next?")).toBeNull()
    expect(readOpsRanking("spent most of the day on operations stuff")).toBeNull()
  })

  it("reads an update that leads with the name", () => {
    const line = "for the lighthouse film i need to redo the inside titles and add dedication, submit, and make invoice and everything else is done"
    const at = line.indexOf("lighthouse")
    expect(readOpsUpdate(line, at, at + "lighthouse film".length)).toEqual({
      todo: ["Redo the inside titles", "Add dedication", "Submit", "Make invoice"],
      restDone: true,
    })
    const ex = "Lighthouse Film: everything is done except submit and invoice"
    expect(readOpsUpdate(ex, 0, 15)).toEqual({ todo: ["Submit", "Invoice"], restDone: true })
    expect(readOpsUpdate("lighthouse film, still need to submit", 0, 15)).toEqual({ todo: ["Submit"], restDone: false })
  })

  it("leaves a line where the name is not the lead", () => {
    const line = "talked to Ada about lighthouse film and i need to call her back"
    const at = line.indexOf("lighthouse")
    expect(readOpsUpdate(line, at, at + 15)).toBeNull()
    expect(readOpsUpdate("i need to finish lighthouse film", 17, 32)).toBeNull()
  })

  it("splits a to-do list", () => {
    expect(splitTodos("redo the titles, add dedication; submit and then make invoice etc")).toEqual(["Redo the titles", "Add dedication", "Submit", "Make invoice"])
  })
})

describe("in BIM chat", () => {
  it("answers how much time, from the pens named for it, their variants, and the item clocked on them", async () => {
    seed()
    const r = await sendToBim("how much time have i spent total working on the lighthouse film?", now, { llm: false })
    expect(r.route).toBe("OPS · time · code")
    // 60 + 15 (edit) + 30 (act one, a variant) + 45 (the item's own block on Film work). Not the 300-minute Film
    // work block, not the sentence pen.
    expect(r.text).toContain("Lighthouse Film: 2h 30m in all, over 3 days, Dec 1 to Dec 3.")
    expect(r.text).toContain("Last worked 3 days ago.")
    expect(r.text).toContain("- Lighthouse Film edit (pen): 1h 15m")
    expect(r.text).toContain("- Finish the film cut (item clocked on it): 1h")
    // The question is not a thing you did today.
    expect(r.text).not.toContain("Noted on today's Tracking")
  })

  it("ranks every operation by time, and the question is not noted as a thing done", async () => {
    seed()
    createOperation("Harbor Zine")
    const r = await sendToBim("what operation have I spent the most time on?", now, { llm: false })
    expect(r.route).toBe("OPS · time · ranked · most · code")
    expect(r.text).toContain("Most time: Lighthouse Film, 2h 30m over 3 days, last 3 days ago.")
    expect(r.text).toContain("1. Lighthouse Film: 2h 30m, 3 days, last 3 days ago")
    expect(r.text).toContain("1 other operation has no time logged.")
    expect(r.text).not.toContain("Noted on today's Tracking")
  })

  it("answers where it stands", async () => {
    seed()
    const r = await sendToBim("where am i with the lighthouse film?", now, { llm: false })
    expect(r.route).toBe("OPS · status · code")
    expect(r.text).toContain("- Titles: drafted, mockup, upload")
    expect(r.text).toContain("- Score: drafted")
  })

  it("takes a status update: the to-dos added, the rest checked, one undo", async () => {
    const op = seed()
    const r = await sendToBim(
      "for the lighthouse film i need to redo the inside titles and add dedication, submit, and make invoice and everything else is done",
      now,
      { llm: false },
    )
    expect(r.route).toBe("OPS · status update · rest done · code")
    const tasks = useTaskStore.getState().tasks
    const open = tasks.filter((t) => t.lists?.some((l) => l.startsWith("op-list-")) && !t.completed).map(itemTitle)
    expect(open).toEqual(["Redo the inside titles", "Add dedication", "Submit", "Make invoice"])
    expect(tasks.filter((t) => itemTitle(t).startsWith("Titles —")).every((t) => t.completed)).toBe(true)
    expect(tasks.find((t) => itemTitle(t) === "Edit")?.completed).toBe(true)
    // The clocked item and an unrelated item are left alone.
    expect(tasks.find((t) => t.id === "cut")?.completed).toBe(false)
    expect(tasks.find((t) => t.id === "other")?.completed).toBe(false)
    expect(tasks.find((t) => t.id === op.id)?.noteLog?.at(-1)?.text).toMatch(/^Status: for the lighthouse film i need to/)
    expect(r.text).toContain("Checked off the rest (4 to-dos) and 1 phase:")

    const undone = await sendToBim("undo", later(1), { llm: false })
    expect(undone.text).toMatch(/^Undone/)
    const back = useTaskStore.getState().tasks
    expect(back.some((t) => itemTitle(t) === "Make invoice")).toBe(false)
    expect(back.filter((t) => itemTitle(t).startsWith("Titles —") && t.completed)).toHaveLength(0)
  })

  it("leaves a question about an event to the Before BIMBY, even with an operation named for it", async () => {
    seed()
    createOperation("before Carl gets back")
    for (const t of ["how many minutes until Carl gets back?", "what do i have to do before Carl gets home"]) {
      const r = await sendToBim(t, now, { llm: false })
      expect(r.route ?? "", t).not.toMatch(/^OPS/)
    }
    const spent = await sendToBim("how much time have i spent on before Carl gets back?", now, { llm: false })
    expect(spent.route ?? "").toMatch(/^OPS · time/)
  })

  it("leaves a line about something else", async () => {
    seed()
    const r = await sendToBim("talked to Ada about the lighthouse film and i need to call her back", now, { llm: false })
    expect(r.route ?? "").not.toMatch(/^OPS/)
  })
})
