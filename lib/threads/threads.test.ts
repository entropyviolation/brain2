import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { resetPhoneUndoForTests } from "@/lib/ingest/phone-undo"
import { useTaskStore } from "@/lib/task-store"
import { useMeStore } from "@/lib/coach-bimby/me-store"
import { undoLastAction } from "@/lib/action-history"
import { OPERATION_ATTR } from "@/lib/operation-types"
import type { Task } from "@/lib/types"
import { addOperationListTask, createOperation } from "@/components/Operations/operation-actions"
import { declaredGroups, declaredIn, readMemberships, roleIn } from "./group"
import { readThreadAsk, readWhoIs } from "./answer"
import { threadNames, threadOf } from "./thread"
import { personFor, tryThreadAsk } from "./run"

const now = new Date(2026, 11, 13, 20, 42)

function item(id: string, title: string, extra: Partial<Task> = {}): Task {
  return { id, description: title, title, type: "task", stage: "clarified", createdAt: new Date(2026, 9, 1), completed: false, lists: [], links: [], ...extra }
}
const person = (id: string, title: string, profile: Task["personProfile"], extra: Partial<Task> = {}) =>
  item(id, title, { type: "person", lists: ["people-i-know"], personProfile: profile, ...extra })

/** A band said in passing on two people's pages, four operations named for it, a list, a loose to-do. */
function seed() {
  useTaskStore.setState({
    tasks: [
      person("carl", "Carl Jung", { fullName: "Carl Gustav Jung", nicknames: ["Carl"], relation: "boyfriend", dateMet: "2021-06-06", close: true }, {
        attributes: { notes: "Carl is the lead singer in a band called Moth Parade\nYou and Carl live together currently" },
        noteLog: [{ id: "n1", date: "2026-12-01", text: "there is only one Carl, my boyfriend. He is the lead singer in a band called Moth Parade." }],
      }),
      person("ada", "Ada Lovelace", { nicknames: ["Ada"], relation: "friend", close: true }, { attributes: { notes: "in moth parade also, i can find her bday" } }),
      person("hugh", "Hugh Carl Friend", {}),
      person("marilyn", "Marilyn Monroe", { relation: "friend" }, { attributes: { notes: "Marilyn plays drums" } }),
      item("stuff-1", "order new moths and supplies", { lists: ["l-stuff"] }),
      item("stuff-2", "edit bot", { lists: ["l-stuff"], completed: true }),
      item("van", "book the van for the next moth parade show"),
      item("other", "water plants"),
    ],
    lists: [{ id: "l-stuff", name: "moth parade stuff", color: "#333", createdAt: new Date(2026, 5, 1) }] as never,
  })
  const cds = createOperation("Moth Parade CDs")
  for (const t of ["scan the lighter for the insert", "send files to the printer"]) addOperationListTask(cds.id, t)
  const merch = createOperation("Moth Parade Merch")
  addOperationListTask(merch.id, "finish the merch menu site")
  const tour = createOperation("Moth Parade Tour 2025")
  useTaskStore.setState((s) => ({
    tasks: s.tasks.map((t) =>
      t.id === tour.id
        ? { ...t, attributes: { ...t.attributes, [OPERATION_ATTR.stage]: "done" }, noteLog: [{ id: "tn", date: "2025-11-20", text: "Tour done: 9 shows, sold out the last two." }] }
        : t,
    ),
  }))
}

const world = () => ({ tasks: useTaskStore.getState().tasks, lists: useTaskStore.getState().lists, now })
const last = () => useBimChatStore.getState().lines.at(-1)!

beforeEach(() => {
  resetAllStores()
  resetPhoneUndoForTests()
  useBimChatStore.setState({ lines: [], busy: false })
  seed()
})

describe("reading groups from people's pages", () => {
  it("finds a group said by name, and its kind", () => {
    expect(declaredIn("He is the lead singer in a band called Moth Parade.")).toEqual([{ name: "Moth Parade", kind: "band" }])
    expect(declaredIn("Moth Parade is my boyfriend's band")).toEqual([{ name: "Moth Parade", kind: "band" }])
    expect(declaredIn("plays in a crew named Night Shift and we skate")).toEqual([{ name: "Night Shift", kind: "crew" }])
    expect(declaredIn("we went to the band practice")).toEqual([])
  })

  it("reads roles as a class of words", () => {
    expect(roleIn("is the lead singer in")).toBe("lead singer")
    expect(roleIn("plays bass in")).toBe("bass")
    expect(roleIn("is the drummer of")).toBe("drums")
    expect(roleIn("is in")).toBeUndefined()
  })

  it("compiles who is in the group, with the role and the words it stands on", () => {
    const groups = declaredGroups(useTaskStore.getState().tasks)
    expect(groups.map((g) => [g.name, g.kind])).toEqual([["Moth Parade", "band"]])
    const m = readMemberships(useTaskStore.getState().tasks, groups)
    const carl = m.find((x) => x.personId === "carl")!
    expect(carl).toMatchObject({ group: "Moth Parade", role: "lead singer", current: true, date: "2026-12-01", where: "note-log" })
    expect(m.find((x) => x.personId === "ada")).toMatchObject({ current: true, where: "notes" })
    // "Marilyn plays drums" names no group: not a member of anything.
    expect(m.some((x) => x.personId === "marilyn")).toBe(false)
  })

  it("a later dated line that says they left ends the membership", () => {
    useTaskStore.setState((s) => ({
      tasks: s.tasks.map((t) => (t.id === "ada" ? { ...t, noteLog: [{ id: "x", date: "2026-12-10", text: "Ada left Moth Parade" }] } : t)),
    }))
    const th = threadOf("Moth Parade", world())
    expect(th.members.map((m) => m.person.id)).toEqual(["carl"])
    expect(th.past.map((m) => m.person.id)).toEqual(["ada"])
  })
})

describe("one Thread from every room", () => {
  it("is a group, or a capitalized word two operations share", () => {
    expect(threadNames(world())).toEqual(["Moth Parade"])
  })

  it("gathers members, projects now and past, lists and loose to-dos", () => {
    const th = threadOf("moth parade", world())
    expect(th.kind).toBe("band")
    expect(th.members.map((m) => [m.person.id, m.relation, m.membership.role])).toEqual([
      ["carl", "boyfriend", "lead singer"],
      ["ada", "friend", undefined],
    ])
    expect(th.projects.map((p) => [p.title, p.when, p.open.length])).toEqual([
      ["Moth Parade CDs", "now", 2],
      ["Moth Parade Merch", "now", 1],
      ["Moth Parade Tour 2025", "past", 0],
    ])
    expect(th.lists.map((l) => [l.name, l.open.length, l.done])).toEqual([["moth parade stuff", 1, 1]])
    expect(th.loose.map((t) => t.id)).toEqual(["van"])
  })

  it("reads which question, only about the Thread named", () => {
    expect(readThreadAsk("what all do i need to do for moth parade right now?", "Moth Parade")).toBe("todo")
    expect(readThreadAsk("what all do i need to do for moth parade", "Moth Parade")).toBe("todo")
    expect(readThreadAsk("What is moth parade", "Moth Parade")).toBe("what")
    expect(readThreadAsk("tell me about moth parade", "Moth Parade")).toBe("what")
    expect(readThreadAsk("who's in moth parade?", "Moth Parade")).toBe("members")
    expect(readThreadAsk("who plays drums in moth parade?", "Moth Parade")).toBe("members")
    expect(readThreadAsk("what projects am i doing with moth parade?", "Moth Parade")).toBe("projects")
    expect(readThreadAsk("what is the date of the moth parade show?", "Moth Parade")).toBeNull()
    expect(readThreadAsk("worked on moth parade for 2 hours", "Moth Parade")).toBeNull()
  })

  it("reads who is, and picks the person a first name means", () => {
    expect(readWhoIs("who is Carl?")).toBe("Carl")
    expect(readWhoIs("who's that?")).toBeNull()
    // "Carl" is Carl Jung's nickname; "Hugh Carl Friend" only has it in the middle.
    const hit = personFor("Carl", useTaskStore.getState().tasks)!
    expect(hit.person.id).toBe("carl")
    expect(hit.others.map((p) => p.id)).toEqual(["hugh"])
  })
})

describe("in BIM chat: the 2026-12-13 questions", () => {
  it("“what all do i need to do for <band> right now?” lists every open to-do, not one day's", async () => {
    await sendToBim("what all do i need to do for moth parade right now?", now)
    const line = last()
    expect(line.route).toBe("THREADS · todo · code")
    expect(line.text).toContain("■ TO DO · MOTH PARADE")
    for (const t of ["scan the lighter for the insert", "send files to the printer", "finish the merch menu site", "order new moths and supplies", "book the van"]) expect(line.text).toContain(t)
    expect(line.text).not.toContain("edit bot")
    expect(line.listShow?.itemIds).toHaveLength(5)
  })

  it("“what is <band>” says what it is, who is in it and the projects, not one list", async () => {
    await sendToBim("What is moth parade", now)
    const line = last()
    expect(line.route).toBe("THREADS · what · code")
    expect(line.text).toContain("A band.")
    expect(line.text).toContain("Carl Jung (your boyfriend): lead singer")
    expect(line.text).toContain("Ada Lovelace (your friend)")
    expect(line.text).toMatch(/Projects with it now \(2\)/)
    expect(line.text).toMatch(/Past projects \(1\):\n· Moth Parade Tour 2025, done\..*sold out the last two/)
    expect(line.text).toContain("Not known yet: what Ada plays")
    expect(line.evidence?.[0]).toMatch(/^Called a band: “/)
    expect(line.choices?.map((c) => c.text)).toContain("keep Moth Parade as a band")
  })

  it("“who is <boyfriend>?” says who they are to you and their band, before any coffee note", async () => {
    useMeStore.setState({ notes: [{ id: "m1", text: "Carl made coffee for you", at: now.getTime(), source: "learned" }] } as never)
    await sendToBim("who is Carl?", now)
    const line = last()
    expect(line.route).toBe("THREADS · person · code")
    expect(line.text.split("\n").slice(0, 3)).toEqual(["■ CARL JUNG", "Your boyfriend; you met 2021-06-06.", "Lead singer in Moth Parade (band)."])
    expect(line.text).toContain("From chat: Carl made coffee for you")
    expect(line.text).toContain("Also in People I Know: Hugh Carl Friend.")
  })

  it("a told role goes on that person's page, dated, and the next answer has it; one undo takes it back", async () => {
    await sendToBim("Ada plays bass in Moth Parade", now)
    expect(last().route).toBe("THREADS · member · code")
    expect(last().text).toContain("Ada Lovelace: bass in Moth Parade.")
    expect(useTaskStore.getState().tasks.find((t) => t.id === "ada")!.noteLog?.at(-1)?.text).toBe("Ada plays bass in Moth Parade")
    expect(tryThreadAsk("who plays bass in moth parade?", now)!.text).toContain("bass: Ada Lovelace (your friend)")
    undoLastAction()
    expect(useTaskStore.getState().tasks.find((t) => t.id === "ada")!.noteLog ?? []).toHaveLength(0)
  })

  it("“keep <band> as a band” makes the Group item and a member-of link from each member", async () => {
    await sendToBim("keep Moth Parade as a band", now)
    const tasks = useTaskStore.getState().tasks
    const group = tasks.find((t) => t.type === "group")!
    expect(group.title).toBe("Moth Parade")
    expect(group.attributes?.groupKind).toBe("band")
    for (const id of ["carl", "ada"]) expect(tasks.find((t) => t.id === id)!.links?.some((l) => l.relation === "member-of" && l.targetId === group.id)).toBe(true)
    // Leaving drops the link too.
    tryThreadAsk("Ada left Moth Parade", now)
    expect(useTaskStore.getState().tasks.find((t) => t.id === "ada")!.links?.some((l) => l.relation === "member-of")).toBe(false)
    expect(threadOf("Moth Parade", world()).past.map((m) => m.person.id)).toEqual(["ada"])
  })

  it("leaves a line that names no Thread or person to the other lanes", () => {
    expect(tryThreadAsk("what all do i need to do today?", now)).toBeNull()
    expect(tryThreadAsk("who is the president of France?", now)).toBeNull()
    expect(tryThreadAsk("moth parade show was great", now)).toBeNull()
  })
})
