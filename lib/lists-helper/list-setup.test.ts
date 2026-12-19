import { describe, expect, it } from "vitest"
import { applyItemEditPatch } from "@/lib/commit-item-edit"
import { getBuiltinItemTypes, mergeTypeRegistry } from "@/lib/item-types"
import type { List, Task } from "@/lib/types"
import { applyPlan, undoPlan } from "./apply"
import { parseIntent } from "./parse"
import { runTool } from "./tools"
import type { Port, World } from "./types"

const types = mergeTypeRegistry(getBuiltinItemTypes())
const task = (id: string, title: string, extra: Partial<Task> = {}): Task => ({ id, description: title, title, lists: ["iso"], stage: "list", completed: false, createdAt: new Date(2026, 0, 1), ...extra })
const ISO = "Hi. for every item in iso, the primary toggle state should be looking for/found. Something added to iso (which stands for in search of) is something I am looking for. once it is found, it should be taken off the list. also this should be the checkbox value where check = found."

function setup() {
  const st = { tasks: [task("a", "Lamp"), task("b", "Chair", { completed: true })], lists: [{ id: "iso", name: "ISO", color: "#111", createdAt: new Date() } as List] }
  const port: Port = {
    world: (): World => ({ tasks: st.tasks, lists: st.lists, types, folders: [] }),
    now: () => new Date(2026, 11, 14),
    commit: () => {},
    commitMany: (cs) => { const by = new Map(cs.map((c) => [c.id, c.patch])); let n = 0; st.tasks = st.tasks.map((t) => { const p = by.get(t.id); if (!p) return t; n++; return applyItemEditPatch(t, p) }); return n },
    replaceTasks: () => {}, addItem: () => {}, addList: () => {}, removeItem: () => {},
    updateList: (l) => { st.lists = st.lists.map((x) => (x.id === l.id ? l : x)) },
    removeList: () => {}, addListLink: () => {}, removeListLink: () => {}, addFolder: () => {}, removeFolder: () => {}, fileList: () => {}, addType: () => {}, removeType: () => {},
    untombstone: () => {}, isDismissed: () => false, dismiss: () => {},
  }
  return { st, port }
}

describe("list-setup", () => {
  it("reads the ISO request, applies it and undoes it", () => {
    const { st, port } = setup()
    const intent = parseIntent(port.world(), ISO, { listId: "iso" })
    expect(intent.kind).toBe("tool")
    if (intent.kind !== "tool") return
    expect(intent.call.tool).toBe("list-setup")
    const res = runTool(port.world(), intent.call)
    expect(res.kind).toBe("plan")
    if (res.kind !== "plan") return
    const out = applyPlan(port, intent.call, res.plan)
    expect(out.ok ? "ok" : (out as { reason: string }).reason).toBe("ok")
    if (!out.ok) return
    const list = st.lists[0]!
    expect(list.description).toMatch(/looking for/)
    const def = list.itemAttributes![0]!
    expect(def.options).toEqual(["Looking for", "Found"])
    expect(list.defaultAttributeValues?.[def.id]).toBe("Looking for")
    expect(list.rules?.[0]?.action).toMatchObject({ kind: "setAttribute", field: def.id, value: "Found" })
    expect(list.defaultView?.features?.[0]?.label).toBe("Hide found")
    expect(st.tasks.find((t) => t.id === "a")!.attributes?.[def.id]).toBe("Looking for")
    expect(st.tasks.find((t) => t.id === "b")!.attributes?.[def.id]).toBe("Found")
    undoPlan(port, out.undo)
    expect(st.lists[0]!.itemAttributes).toBeUndefined()
    expect(st.lists[0]!.description).toBeUndefined()
    expect(st.lists[0]!.rules).toBeUndefined()
  })
  it("sets a description alone", () => {
    const { port } = setup()
    const i = parseIntent(port.world(), 'set the description to "Things I want"', { listId: "iso" })
    expect(i.kind === "tool" && i.call.tool === "list-setup").toBe(true)
  })
})

// Wordings of "give this list a yes/no attribute" (BIMBY soft-parse plan S1). None may become an item.
describe("new attribute wordings", () => {
  const ask = (t: string, listId?: string) => parseIntent(setup().port.world(), t, { listId, now: new Date(2026, 11, 19) })
  const ops = (t: string) => {
    const i = ask(t, "iso")
    return i.kind === "tool" && i.call.tool === "list-setup" ? i.call.ops : null
  }

  it("reads a binary attribute that is also the check-off value, and the plan applies", () => {
    const line = "to all items on this list add a binary attribute 'obtained' that should be the checklist attribute for items on this list"
    expect(ops(line)).toEqual([
      { op: "attribute", name: "obtained", type: "boolean", display: "checkbox" },
      { op: "check-sets", attribute: "obtained", value: "yes" },
    ])
    const { port } = setup()
    const intent = parseIntent(port.world(), line, { listId: "iso" })
    if (intent.kind !== "tool") throw new Error(intent.kind)
    const res = runTool(port.world(), intent.call)
    expect(res.kind).toBe("plan")
  })

  it.each([
    ["add a binary attribute called Obtained", "binary"],
    ["add a boolean field named Obtained", "boolean"],
    ["add a yes or no column called Obtained", "yes or no"],
    ['All items in this list should have a binary attribute "Obtained"', "binary"],
    ['add a checkbox attribute called "Obtained"', "checkbox"],
  ])("%s is a yes/no attribute", (line) => {
    expect(ops(line)?.[0]).toMatchObject({ op: "attribute", name: "Obtained", type: "boolean" })
  })

  it("never adds an item for an attribute it cannot read", () => {
    for (const line of ["add a binary attribute called Obtained", "add a new yes/no field to everything here", "add the checkbox column"]) {
      const i = ask(line, "iso")
      expect(i.kind === "tool" && i.call.tool === "add-items").toBe(false)
    }
    expect(ask("add a new yes/no field to everything here", "iso").kind).toBe("error")
  })

  it("still adds items whose titles merely mention a field", () => {
    const i = ask("add Field Notes, Dune", "iso")
    expect(i.kind === "tool" && i.call.tool).toBe("add-items")
  })

  it("asks which list when none is in focus", () => {
    expect(ask("add a binary attribute called Obtained").kind).toBe("error")
  })
})
