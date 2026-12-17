import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import type { RelationDef } from "@/lib/links"
import { allRelations } from "@/lib/relation-registry"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { applyProposals, proposalPatch } from "./apply"
import { askItemExpert } from "./run"
import { honestAnswer } from "./propose"
import { linkProposals, relateFrom, type RelateItem } from "./relate"

const defs = allRelations()
const cooked: RelationDef = {
  id: "cooked-for",
  label: "cooked for",
  inverse: "cooked-for",
  inverseLabel: "cooked for",
  fromTypes: ["person"],
  toTypes: ["person"],
}

const who = (id: string, title: string, type = "person", extra: Partial<RelateItem> = {}): RelateItem => ({
  id,
  title,
  type,
  names: extra.names ?? [title],
  person: type === "person",
  ...extra,
})

const ada = who("ada", "Ada Lovelace", "person", { names: ["Ada Lovelace", "Ada"] })
const task = (over: Partial<Task> & Pick<Task, "id" | "title">): Task =>
  ({ description: over.title, stage: "list", type: "item", createdAt: new Date("2026-01-01"), completed: false, lists: [], ...over }) as Task

describe("stated relationships", () => {
  it("offers a new person for a dating line, in either case", () => {
    const ps = linkProposals("Ada Lovelace is dating Carl Jung", ada, [ada], defs)
    expect(ps).toMatchObject([{ kind: "link", ref: "dating", text: "Carl Jung", label: "is dating", makeType: "person" }])
    const lower = linkProposals("ada lovelace is dating carl jung", ada, [ada], defs)
    expect(lower[0]).toMatchObject({ ref: "dating", text: "Carl Jung", makeType: "person" })
  })

  it("uses a person who is already there, and stays quiet when the link is already kept", () => {
    const carl = who("carl", "Carl Jung")
    const known = linkProposals("She is dating Carl Jung", ada, [ada, carl], defs)[0]
    expect(known?.otherId).toBe("carl")
    expect(known?.makeType).toBeUndefined()
    const linked = who("ada", "Ada Lovelace", "person", { names: ["Ada Lovelace", "Ada"], links: [{ relation: "dating", targetId: "carl" }] })
    expect(linkProposals("Ada Lovelace is dating Carl Jung", linked, [linked, carl], defs)).toEqual([])
    const back = who("carl", "Carl Jung", "person", { links: [{ relation: "dating", targetId: "ada" }] })
    expect(linkProposals("Ada is dating Carl Jung", ada, [ada, back], defs)).toEqual([])
  })

  it("stores the link on this item when the sentence names them second", () => {
    const ps = linkProposals("Carl Jung is the child of Ada Lovelace", ada, [ada], defs)
    expect(ps[0]).toMatchObject({ ref: "parent-of", text: "Carl Jung", makeType: "person" })
    expect(linkProposals("Carl Jung is dating her", ada, [ada], defs)[0]).toMatchObject({ ref: "dating", text: "Carl Jung" })
  })

  it("reads a place, a part, a photo, and a custom relation", () => {
    const lives = linkProposals("She lives in Vienna and was born in London", ada, [ada], defs)
    expect(lives.map((p) => [p.ref, p.text, p.makeType])).toEqual([
      ["lives-in", "Vienna", "location"],
      ["born-in", "London", "location"],
    ])
    const cds = who("cds", "Finish CDs", "item", { person: false })
    expect(linkProposals("Finish CDs is part of the Studio notes", cds, [cds], defs)[0]).toMatchObject({
      ref: "part-of",
      text: "Studio notes",
      makeType: "item",
    })
    const photo = who("pic", "Doorway", "photo", { person: false })
    expect(linkProposals("This shows Ada Lovelace", photo, [photo, ada], defs)[0]).toMatchObject({ ref: "depicts", otherId: "ada" })
    expect(linkProposals("Ada Lovelace cooked for Carl Jung", ada, [ada], [...defs, cooked])[0]).toMatchObject({
      ref: "cooked-for",
      text: "Carl Jung",
      makeType: "person",
    })
  })

  it("reads a boyfriend named in passing, and where he lives, and a place code", () => {
    const said = "She lives in nyc. Her boyfriend is named will and lives in Greenwich"
    const ps = linkProposals(said, ada, [ada], defs)
    expect(ps.map((p) => ({ ref: p.ref, text: p.text, makeType: p.makeType, holder: p.holder }))).toEqual([
      { ref: "lives-in", text: "NYC", makeType: "location", holder: undefined },
      { ref: "partner-of", text: "Will", makeType: "person", holder: undefined },
      { ref: "lives-in", text: "Greenwich", makeType: "location", holder: "Will" },
    ])
    expect(ps[2]?.holderKey).toBe(ps[1]?.id)
  })

  it("reads a role word from either side", () => {
    expect(linkProposals("Ada's boyfriend is Carl Jung", ada, [ada], defs)[0]).toMatchObject({ ref: "partner-of", text: "Carl Jung" })
    expect(linkProposals("Ada Lovelace is Lynn Margulis's mom", ada, [ada], defs)[0]).toMatchObject({ ref: "mother-of", text: "Lynn Margulis" })
    expect(linkProposals("Ada's mom is Lynn Margulis", ada, [ada], defs)[0]).toMatchObject({ ref: "child-of", text: "Lynn Margulis" })
  })

  it("leaves questions, negations, other people's news, and the wrong type alone", () => {
    expect(linkProposals("who is Ada Lovelace dating?", ada, [ada], defs)).toEqual([])
    expect(linkProposals("Ada Lovelace is not dating Carl Jung", ada, [ada], defs)).toEqual([])
    expect(linkProposals("Carl Jung is dating Lynn Margulis", ada, [ada], defs)).toEqual([])
    const book = who("emma", "Emma", "book", { person: false })
    expect(linkProposals("Emma is dating Carl Jung", book, [book], defs)).toEqual([])
    expect(linkProposals("Finish CDs is part of it", who("cds", "Finish CDs", "item", { person: false }), [], defs)).toEqual([])
  })

  it("does not guess when two items share the name", () => {
    const a = who("c1", "Carl Jung")
    const b = who("c2", "Carl Jung")
    expect(linkProposals("Ada is dating Carl Jung", ada, [ada, a, b], defs)).toEqual([])
  })

  it("writes the link onto the item once the other id is known", () => {
    const item = task({ id: "ada", title: "Ada Lovelace", type: "person" })
    const patch = proposalPatch(item, [{ id: "l", kind: "link", text: "Carl Jung", ref: "dating", otherId: "carl" }])
    expect(patch.links).toEqual([expect.objectContaining({ relation: "dating", targetId: "carl" })])
  })

  it("tells the person the card has not linked anyone yet", () => {
    const link = { id: "l", kind: "link" as const, text: "Carl Jung", ref: "dating", label: "is dating", makeType: "person", state: "open" as const }
    const r = honestAnswer("Ada Lovelace is dating Carl Jung", "I've created Carl Jung and linked them.", [link])
    expect(r.fixed).toBe(true)
    expect(r.text).toContain("Link · is dating · new person: Carl Jung")
    expect(r.text).not.toContain("I've created")
  })
})

describe("applying a stated relationship", () => {
  beforeEach(() => resetAllStores())

  it("makes the person and the link, and the next time only links", () => {
    useTaskStore.getState().addTask(task({ id: "ada", title: "Ada Lovelace", type: "person" }), { surface: "item-detail" })
    const first = applyProposals("ada", [
      { id: "l", kind: "link", text: "Carl Jung", ref: "dating", label: "is dating", makeType: "person", state: "open" },
    ])
    expect(first.ok).toBe(true)
    expect(first.message).toMatch(/link/i)
    expect(first.message).toContain("Carl Jung")
    const tasks = useTaskStore.getState().tasks
    const carl = tasks.find((t) => t.title === "Carl Jung")
    expect(carl?.type).toBe("person")
    expect(tasks.find((t) => t.id === "ada")?.links).toEqual([expect.objectContaining({ relation: "dating", targetId: carl!.id })])

    const again = applyProposals("ada", [
      { id: "l2", kind: "link", text: "Carl Jung", ref: "dating", label: "is dating", makeType: "person", state: "open" },
    ])
    expect(again.ok).toBe(false)
    expect(useTaskStore.getState().tasks.filter((t) => t.title === "Carl Jung")).toHaveLength(1)
  })

  it("makes a place for lives-in", () => {
    useTaskStore.getState().addTask(task({ id: "ada", title: "Ada Lovelace", type: "person" }), { surface: "item-detail" })
    const res = applyProposals("ada", [{ id: "l", kind: "link", text: "vienna", ref: "lives-in", makeType: "location", state: "open" }])
    expect(res.ok).toBe(true)
    const place = useTaskStore.getState().tasks.find((t) => t.title === "Vienna")
    expect(place?.type).toBe("location")
    expect(useTaskStore.getState().tasks.find((t) => t.id === "ada")?.links?.[0]).toMatchObject({ relation: "lives-in", targetId: place!.id })
  })

  it("the expert offers the link when the model is off", async () => {
    const item = task({ id: "ada", title: "Ada Lovelace", type: "person" })
    const line = await askItemExpert({ item, thread: [], said: "Ada Lovelace is dating Carl Jung", facts: [], model: { call: null, ladder: [] } })
    expect(line.proposals?.map((p) => p.kind)).toContain("link")
    expect(line.text).toContain("Carl Jung")
    expect(line.text).toContain("Apply")
  })

  it("keeps the link card when the model claims it already linked them", async () => {
    const item = task({ id: "ada", title: "Ada Lovelace", type: "person" })
    const line = await askItemExpert({
      item,
      thread: [],
      said: "Ada Lovelace is dating Carl Jung",
      facts: [],
      model: { call: async () => ({ thought: "t", answer: "I've created Carl Jung and linked them.", cites: [] }), ladder: ["m"] },
    })
    expect(line.by).toBe("model")
    expect(line.proposals?.some((p) => p.kind === "link" && p.ref === "dating" && p.makeType === "person")).toBe(true)
    expect(line.text).toContain("Nothing is saved until you press Apply")
    expect(line.text).not.toContain("I've created")
  })
})
