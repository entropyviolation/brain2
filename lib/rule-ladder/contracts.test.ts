import { describe, expect, it } from "vitest"
import { arrowsOf, bimbyOf, checkContracts, formatArrows, handoffCycles, libModule, reachOf, scanFile, type BimbyArrow } from "./arrows"
import { BIMBY_ROOMS } from "./bimby-rooms"
import { bimbySources } from "./sources"

const file = (p: string, text: string) => ({ path: p, text })

describe("bimbyOf and libModule", () => {
  it("names the BIMBY of a lib path", () => {
    expect(bimbyOf("lib/report-bimby/apply.ts")).toBe("report-bimby")
    expect(bimbyOf("lib/texts-people-bimby.ts")).toBe("texts-people-bimby")
    expect(bimbyOf("lib/task-store.ts")).toBeNull()
  })

  it("resolves alias and relative imports under lib", () => {
    expect(libModule("@/lib/task-store", "lib/a-bimby/x.ts")).toBe("task-store")
    expect(libModule("./store", "lib/a-bimby/x.ts")).toBe("a-bimby/store")
    expect(libModule("../b-bimby/run", "lib/a-bimby/x.ts")).toBe("b-bimby/run")
    expect(libModule("zustand", "lib/a-bimby/x.ts")).toBeNull()
  })
})

describe("scanFile", () => {
  it("counts a method call on getState as a write and a property as a read", () => {
    const s = scanFile(
      file(
        "lib/a-bimby/apply.ts",
        `import { useTaskStore } from "@/lib/task-store"
         const open = useTaskStore.getState().tasks.filter((t) => !t.completed)
         useTaskStore.getState().addTask({ title: "x" })
         useTaskStore.getState().getTask("1")`,
      ),
    )
    expect([...s.writes.get("task-store")!]).toEqual(["addTask"])
    expect(s.reads.has("task-store")).toBe(true)
  })

  it("follows an alias and a destructured name, and ignores a value alias", () => {
    const s = scanFile(
      file(
        "lib/a-bimby/apply.ts",
        `import { useTaskStore as useT } from "@/lib/task-store"
         import { useEventStore } from "../event-store"
         const store = useT.getState()
         store.updateTask("1", {})
         const tasks = useT.getState().tasks
         tasks.filter(Boolean)
         const { addEvent: add, events } = useEventStore.getState()
         add({})
         useEventStore.setState({})`,
      ),
    )
    expect([...s.writes.get("task-store")!]).toEqual(["updateTask"])
    expect([...s.writes.get("event-store")!].sort()).toEqual(["addEvent", "setState"])
  })

  it("names another BIMBY it imports as a handoff, not itself, and skips type-only store imports", () => {
    const s = scanFile(
      file(
        "lib/a-bimby/run.ts",
        `import type { useTaskStore } from "@/lib/task-store"
         import { put } from "@/lib/report-bimby/store"
         import { x } from "./parse"
         import { y } from "@/lib/b-bimby"`,
      ),
    )
    expect([...s.uses].sort()).toEqual(["b-bimby", "report-bimby"])
    expect(s.reads.size).toBe(0)
  })
})

const arrow = (id: string, writes: Record<string, string[]>, handsTo: string[] = []): BimbyArrow => ({ id, files: 1, reads: Object.keys(writes), writes, handsTo })

describe("checkContracts", () => {
  it("finds writes outside the rooms, stale rooms, handoffs both ways, and rows on either side alone", () => {
    const got = checkContracts([arrow("a-bimby", { "task-store": ["addTask"], "event-store": ["addEvent"] }, ["b-bimby"]), arrow("c-bimby", {})], {
      "a-bimby": { writes: ["task-store", "habits-store"], handsTo: ["d-bimby"] },
      "z-bimby": { writes: [] },
    })
    expect(got.map((f) => `${f.bimby} ${f.kind}`)).toEqual([
      "a-bimby writes-outside",
      "a-bimby stale-room",
      "a-bimby undeclared-handoff",
      "a-bimby stale-handoff",
      "c-bimby undeclared-bimby",
      "z-bimby missing-bimby",
    ])
  })
})

describe("composition", () => {
  const arrows = [arrow("a-bimby", { "task-store": ["addTask"] }, ["b-bimby"]), arrow("b-bimby", { "event-store": ["addEvent"] }, ["c-bimby"]), arrow("c-bimby", { "kitchen-store": ["saveFood"] }, ["b-bimby"])]

  it("reaches every room through handoffs, transitively", () => {
    expect(reachOf(arrows).get("a-bimby")).toEqual(["event-store", "kitchen-store", "task-store"])
  })

  it("names each handoff cycle once", () => {
    expect(handoffCycles(arrows)).toEqual([["b-bimby", "c-bimby"]])
  })

  it("writes the arrows as markdown", () => {
    const md = formatArrows(arrows, [])
    expect(md).toContain("| a-bimby | task-store | event-store, kitchen-store | – | b-bimby |")
    expect(md).toContain("recorded as folder imports")
    expect(md).toContain("- b-bimby → c-bimby → b-bimby")
  })
})

describe("the real BIMBIES", () => {
  it("each writes only the rooms its row names and hands only where it says", () => {
    const arrows = arrowsOf(bimbySources())
    expect(arrows.length).toBeGreaterThan(40)
    expect(checkContracts(arrows, BIMBY_ROOMS)).toEqual([])
  })
})
