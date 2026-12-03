import { describe, expect, it } from "vitest"
import { diffNeurons, diffSnapshots, formatWriteExpect, gradeDiff, parseWriteExpect, presentCounts, type StoreSnapshot } from "./snapshot"

const before: StoreSnapshot = {
  lists: [{ id: "a", label: "Eggs", where: "grocery list" }],
  chats: [{ id: "c1", label: "" }],
  timers: [],
}

describe("store diff", () => {
  it("reads the short form", () => {
    expect(parseWriteExpect("lists +1 grocery 'miso'")).toEqual({ store: "lists", op: "+", min: 1, max: 1, where: "grocery", label: "miso" })
    expect(parseWriteExpect("timers +0-1")).toEqual({ store: "timers", op: "+", min: 0, max: 1 })
    expect(parseWriteExpect('chats ~1 "grocery and cooking"')).toMatchObject({ store: "chats", op: "~", label: "grocery and cooking" })
    expect(parseWriteExpect("none")).toEqual({ store: "*", op: "+", min: 0, max: 0 })
    expect(formatWriteExpect(parseWriteExpect("lists +4 grocery"))).toBe("lists +4 grocery")
    expect(() => parseWriteExpect("lists one")).toThrow()
  })

  it("finds added, removed and changed records, per store", () => {
    const after: StoreSnapshot = {
      lists: [
        { id: "a", label: "Eggs", where: "grocery list", done: true },
        { id: "b", label: "Miso", where: "grocery list" },
      ],
      chats: [{ id: "c1", label: "grocery and cooking" }],
      timers: [],
    }
    const d = diffSnapshots(before, after)
    expect(Object.keys(d).sort()).toEqual(["chats", "lists"])
    expect(d.lists!.added.map((r) => r.label)).toEqual(["Miso"])
    expect(d.lists!.changed.map((r) => r.label)).toEqual(["Eggs"])
    expect(gradeDiff(d, [parseWriteExpect("lists +1 grocery 'miso'"), parseWriteExpect("chats ~1 'grocery'")]).ok).toBe(true)
    expect(gradeDiff(d, [parseWriteExpect("lists +2 grocery")]).checks[0]).toEqual({ expect: "lists +2 grocery", got: 1, ok: false })
    expect(gradeDiff(d, [parseWriteExpect("none")]).ok).toBe(false)
    expect(gradeDiff({}, [parseWriteExpect("none")]).ok).toBe(true)
  })

  it("leaves out a store read on one side only", () => {
    expect(diffSnapshots({ lists: [] }, { lists: [], kitchen: [{ id: "x", label: "Rice" }] })).toEqual({})
  })

  it("counts no removal from the capped ingest log", () => {
    const d = diffSnapshots({ log: [{ id: "old", label: "Saved link", where: "link" }] }, { log: [{ id: "new", label: "Event", where: "event-log" }] })
    expect(d.log).toEqual({ added: [{ id: "new", label: "Event", where: "event-log" }], removed: [], changed: [] })
  })

  it("grades `=` on what is there after the turn, new or not", () => {
    const want = parseWriteExpect("lists =1-9 cooking 'scallops'")
    expect(want).toMatchObject({ op: "=", min: 1, max: 9 })
    const after: StoreSnapshot = { lists: [{ id: "s", label: "Scallops", where: "cooking" }] }
    const present = presentCounts(after, [want])
    expect(present).toEqual({ "lists =1-9 cooking \"scallops\"": 1 })
    expect(gradeDiff({}, [want], present).ok).toBe(true)
    expect(gradeDiff({}, [want]).ok).toBe(false)
  })

  it("makes one check neuron per changed or expected store", () => {
    const d = diffSnapshots(before, { ...before, lists: [...before.lists!, { id: "b", label: "Miso", where: "grocery list" }] })
    const n = diffNeurons(d, [parseWriteExpect("lists +1 grocery 'miso'"), parseWriteExpect("timers +1")], 40)
    expect(n.map((x) => [x.actor, x.kind, x.status])).toEqual([
      ["store · lists", "check", "ok"],
      ["store · timers", "check", "fail"],
    ])
    expect(n[0]!.t0).toBe(40)
    expect(n[1]!.note).toContain("timers +1 (got 0)")
  })
})
