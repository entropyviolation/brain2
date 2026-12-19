import { describe, expect, it } from "vitest"
import { applyItemEditPatch } from "@/lib/commit-item-edit"
import { withAttributeLog } from "@/lib/attribute-log"
import { newlyChecked } from "@/lib/check-prompt"
import { getBuiltinItemTypes, mergeTypeRegistry } from "@/lib/item-types"
import type { List, Task } from "@/lib/types"
import { applyPlan, undoPlan } from "./apply"
import { fieldShape, splitFields } from "./lifecycle"
import { parseIntent } from "./parse"
import { runTool } from "./tools"
import type { Port, World } from "./types"

const types = mergeTypeRegistry(getBuiltinItemTypes())
const item = (id: string, title: string, lists: string[], extra: Partial<Task> = {}): Task => ({ id, description: title, title, lists, stage: "list", completed: false, createdAt: new Date(2026, 0, 1), ...extra })

const SETUP = [
  'Add a checkbox attribute called "Obtained".',
  "When an item is checked, set Obtained to yes.",
  "Once obtained, pop up asking where I got it, when I got it, how much it cost, and my satisfaction with the purchase.",
  "Satisfaction should be a log.",
  "Let me mark that it ran out.",
  'Once obtained, add it to list "Obtained".',
].join("\n")

function world() {
  const st = {
    tasks: [item("a", "Shampoo", ["shop"]), item("b", "Salt", ["shop"], { completed: true }), item("g", "Eggs", ["groc"])],
    lists: [{ id: "shop", name: "shopping list", color: "#111", createdAt: new Date() } as List, { id: "groc", name: "Groceries", color: "#222", createdAt: new Date() } as List],
  }
  const port: Port = {
    world: (): World => ({ tasks: st.tasks, lists: st.lists, types, folders: [] }),
    now: () => new Date(2026, 11, 18),
    commit: () => {},
    commitMany: (cs) => {
      const by = new Map(cs.map((c) => [c.id, c.patch]))
      let n = 0
      st.tasks = st.tasks.map((t) => {
        const p = by.get(t.id)
        if (!p) return t
        n++
        return applyItemEditPatch(t, p)
      })
      return n
    },
    replaceTasks: () => {},
    addItem: () => {},
    addList: (l) => { st.lists = [...st.lists, l] },
    removeItem: () => {},
    updateList: (l) => { st.lists = st.lists.map((x) => (x.id === l.id ? l : x)) },
    removeList: (id) => { st.lists = st.lists.filter((l) => l.id !== id) },
    addListLink: (a, b) => { st.lists = st.lists.map((l) => (l.id === a ? { ...l, linkedTargetListIds: [...(l.linkedTargetListIds ?? []), b] } : l)) },
    removeListLink: (a, b) => { st.lists = st.lists.map((l) => (l.id === a ? { ...l, linkedTargetListIds: (l.linkedTargetListIds ?? []).filter((x) => x !== b) } : l)) },
    addFolder: () => {}, removeFolder: () => {}, fileList: () => {}, addType: () => {}, removeType: () => {},
    untombstone: () => {}, isDismissed: () => false, dismiss: () => {},
  }
  return { st, port }
}

function run(port: Port, text: string, listId = "shop") {
  const intent = parseIntent(port.world(), text, { listId, now: port.now() })
  if (intent.kind !== "tool") throw new Error(`not a tool: ${JSON.stringify(intent)}`)
  const res = runTool(port.world(), intent.call, { now: port.now() })
  return { intent, res }
}

describe("field words", () => {
  it("reads each phrase into a column", () => {
    expect(splitFields("where I got it, when I got it, how much it cost, and my satisfaction with the purchase")).toHaveLength(4)
    expect(fieldShape("where they ended up getting the item from").name).toBe("Where from")
    expect(fieldShape("when I got it", "Obtained")).toMatchObject({ name: "Obtained on", type: "datetime" })
    expect(fieldShape("how much it cost")).toMatchObject({ name: "Cost", type: "number" })
    expect(fieldShape("maybe even satisfaction with purchase")).toMatchObject({ name: "Satisfaction", type: "number" })
  })
})

describe("obtained lifecycle", () => {
  it("reads the setup, applies it, and undoes it", () => {
    const { st, port } = world()
    const { intent, res } = run(port, SETUP)
    expect(intent.kind === "tool" && intent.call.tool).toBe("list-setup")
    if (intent.kind !== "tool" || intent.call.tool !== "list-setup") return
    expect(intent.call.listId).toBe("shop")
    expect(intent.call.ops.map((o) => o.op)).toEqual(["attribute", "check-sets", "check-prompt", "log", "event", "auto-list"])
    expect(intent.notes ?? []).toEqual([])
    expect(res.kind).toBe("plan")
    if (res.kind !== "plan") return
    const out = applyPlan(port, intent.call, res.plan)
    expect(out.ok ? "ok" : (out as { reason: string }).reason).toBe("ok")
    if (!out.ok) return
    const shop = st.lists.find((l) => l.id === "shop")!
    const names = (shop.itemAttributes ?? []).map((d) => d.name)
    expect(names).toEqual(["Obtained", "Where from", "Obtained on", "Cost", "Satisfaction", "Ran out"])
    const id = (n: string) => shop.itemAttributes!.find((d) => d.name === n)!.id
    expect(shop.rules?.[0]?.action).toMatchObject({ kind: "setAttribute", field: id("Obtained"), value: true })
    expect(shop.checkPrompt?.attributeIds).toEqual([id("Where from"), id("Obtained on"), id("Cost"), id("Satisfaction")])
    expect(shop.itemAttributes!.find((d) => d.name === "Satisfaction")!.keepLog).toBe(true)
    expect(shop.itemAttributes!.find((d) => d.name === "Ran out")!.keepLog).toBe(true)
    expect(shop.lasts).toEqual({ startAttributeId: id("Obtained on"), endAttributeId: id("Ran out") })
    const obtained = st.lists.find((l) => l.name === "Obtained")!
    expect(obtained.membershipRules?.[0]?.conditions).toEqual([
      { kind: "onLists", listIds: ["shop"], mode: "any" },
      { kind: "attribute", attributeId: id("Obtained"), op: "is", value: true },
    ])
    expect((obtained.itemAttributes ?? []).map((d) => d.name)).toEqual(names)
    // Salt was already checked, so it is Obtained now.
    expect(st.tasks.find((t) => t.id === "b")!.attributes?.[id("Obtained")]).toBe(true)
    undoPlan(port, out.undo)
    expect(st.lists.find((l) => l.name === "Obtained")).toBeUndefined()
    expect(st.lists.find((l) => l.id === "shop")!.checkPrompt).toBeUndefined()
  })

  it("reads the original long wording too", () => {
    const { port } = world()
    const text =
      'all items in this list should have a binary attribute "Obtained". when an item is checked, set obtained to yes. once obtained = true there should be a popup which the user should be able to optionally input where they ended up getting the item from, when, how much it cost, and maybe even satisfaction with purchase immediately following purchase.'
    const { intent } = run(port, text)
    if (intent.kind !== "tool" || intent.call.tool !== "list-setup") throw new Error("no setup")
    const prompt = intent.call.ops.find((o) => o.op === "check-prompt")
    expect(prompt && prompt.op === "check-prompt" && prompt.fields.map((f) => fieldShape(f, "Obtained").name)).toEqual(["Where from", "Obtained on", "Cost", "Satisfaction"])
  })

  it("answers how long a thing lasts, and marks it ran out", () => {
    const { st, port } = world()
    const { intent, res } = run(port, SETUP)
    if (intent.kind !== "tool" || res.kind !== "plan") throw new Error("no plan")
    applyPlan(port, intent.call, res.plan)
    const shop = st.lists.find((l) => l.id === "shop")!
    const id = (n: string) => shop.itemAttributes!.find((d) => d.name === n)!.id
    // Two bottles: Jan 1 → Feb 10 (40 days), Feb 12 → Apr 3 (50 days); a third started Apr 5.
    st.tasks = st.tasks.map((t) =>
      t.id === "a"
        ? {
            ...t,
            completed: true,
            attributes: { ...t.attributes, [id("Obtained on")]: "2026-04-05", [id("Ran out")]: "2026-04-03" },
            attributeLog: {
              [id("Obtained on")]: [{ at: "x", value: "2026-01-01" }, { at: "x", value: "2026-02-12" }, { at: "x", value: "2026-04-05" }],
              [id("Ran out")]: [{ at: "x", value: "2026-02-10" }, { at: "x", value: "2026-04-03" }],
            },
          }
        : t,
    )
    const ask = run(port, "how long does a bottle of shampoo usually last me?")
    expect(ask.res.kind).toBe("answer")
    if (ask.res.kind !== "answer") return
    expect(ask.res.text).toMatch(/on average 45 days/)
    expect(ask.res.text).toMatch(/runs out around May 20, 2026/)
    const mark = run(port, "shampoo ran out yesterday")
    expect(mark.intent.kind === "tool" && mark.intent.call).toMatchObject({ tool: "log-event", itemId: "a", date: "2026-12-17" })
    if (mark.res.kind !== "plan" || mark.intent.kind !== "tool") throw new Error("no plan")
    const done = applyPlan(port, mark.intent.call, mark.res.plan)
    expect(done.ok).toBe(true)
    expect(st.tasks.find((t) => t.id === "a")!.attributeLog?.[id("Ran out")]?.map((e) => e.value)).toEqual(["2026-02-10", "2026-04-03", "2026-12-17"])
  })
})

describe("attribute log and check window", () => {
  const lists = [{ id: "shop", name: "s", color: "", createdAt: new Date(), itemAttributes: [{ id: "sat", name: "Satisfaction", type: "number", keepLog: true }], checkPrompt: { attributeIds: ["sat"] } } as List]
  it("appends each change and keeps the value it replaced", () => {
    const a = item("a", "Shampoo", ["shop"], { attributes: { sat: 6 }, modifiedAt: "2026-01-01T00:00:00.000Z" })
    const b = withAttributeLog(a, { ...a, attributes: { sat: 9 } }, lists, new Date("2026-02-01T00:00:00Z"))
    expect(b.attributeLog?.sat).toEqual([{ at: "2026-01-01T00:00:00.000Z", value: 6 }, { at: "2026-02-01T00:00:00.000Z", value: 9 }])
    expect(withAttributeLog(b, { ...b, title: "x" }, lists, new Date())).toEqual({ ...b, title: "x" })
  })
  it("asks for a just-checked item, never for a bulk change or an old one", () => {
    const now = new Date()
    const open = [item("a", "A", ["shop"]), item("b", "B", ["other"])]
    const done = open.map((t) => ({ ...t, completed: true, completedDate: now }))
    expect(newlyChecked(open, done, lists, now).map((x) => x.taskId)).toEqual(["a"])
    expect(newlyChecked(open, done.map((t) => ({ ...t, completedDate: new Date(2020, 0, 1) })), lists, now)).toEqual([])
    const many = Array.from({ length: 6 }, (_, i) => item(`m${i}`, "M", ["shop"]))
    expect(newlyChecked(many, many.map((t) => ({ ...t, completed: true, completedDate: now })), lists, now)).toEqual([])
  })
})

describe("list-link", () => {
  const LINE = 'All items added to "Groceries" should be added to this list as well.'
  it("asks now, future, or both when the line does not say", () => {
    const { port } = world()
    const i = parseIntent(port.world(), LINE, { listId: "shop" })
    expect(i.kind).toBe("error")
    expect(i.kind === "error" && i.suggest?.map((s) => s.label)).toEqual(["Now and future", "Only future ones", "Just the ones now"])
  })
  it("future only: links, and keeps today's items off", () => {
    const { st, port } = world()
    const { intent, res } = run(port, `${LINE} Only future items.`)
    expect(intent.kind === "tool" && intent.call).toMatchObject({ tool: "list-link", sourceListId: "groc", targetListId: "shop", when: "future" })
    if (intent.kind !== "tool" || res.kind !== "plan") throw new Error("no plan")
    const out = applyPlan(port, intent.call, res.plan)
    expect(out.ok).toBe(true)
    expect(st.lists.find((l) => l.id === "groc")!.linkedTargetListIds).toEqual(["shop"])
    expect(st.tasks.find((t) => t.id === "g")!.listMembershipExclusions).toEqual(["shop"])
    if (out.ok) undoPlan(port, out.undo)
    expect(st.lists.find((l) => l.id === "groc")!.linkedTargetListIds).toEqual([])
  })
  it("now only: copies today's items once, with no link", () => {
    const { st, port } = world()
    const { intent, res } = run(port, `${LINE} Just the items there now.`)
    if (intent.kind !== "tool" || res.kind !== "plan") throw new Error("no plan")
    expect(applyPlan(port, intent.call, res.plan).ok).toBe(true)
    expect(st.tasks.find((t) => t.id === "g")!.lists).toEqual(["groc", "shop"])
    expect(st.lists.find((l) => l.id === "groc")!.linkedTargetListIds).toBeUndefined()
  })
  it("both: one link", () => {
    const { port } = world()
    const { res } = run(port, `${LINE} Both now and future.`)
    expect(res.kind === "plan" && res.plan.links).toEqual([{ sourceListId: "groc", targetListId: "shop" }])
  })
})
