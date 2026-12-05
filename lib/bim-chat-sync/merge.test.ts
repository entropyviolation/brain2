import { describe, expect, it } from "vitest"
import { emptyHub, mergePush, readSince, sortLines } from "./merge.mjs"

// Demo fiction only (famous-names list): no real chat text.
const you = (id: string, at: string, text: string, extra = {}) => ({ id, at, who: "you", text, ...extra })
const bim = (id: string, at: string, text: string, extra = {}) => ({ id, at, who: "bim", text, ...extra })
const T = (m: number) => `2026-12-02T10:${String(m).padStart(2, "0")}:00.000Z`

describe("bim chat merge", () => {
  it("joins chats by id and lines by id, in time order, from both devices", () => {
    const hub = emptyHub()
    mergePush(hub, { convos: [{ id: "c1", title: "", lines: [you("m1", T(1), "Ada Lovelace called"), bim("m2", T(2), "Noted.")] }] }, "mac")
    mergePush(hub, { convos: [{ id: "c1", title: "", lines: [you("p1", T(3), "Carl Jung at 4")] }] }, "iphone")
    mergePush(hub, { convos: [{ id: "c1", lines: [you("m1", T(1), "Ada Lovelace called")] }] }, "mac")
    const out = readSince(hub, 0).convos[0]
    expect(out.lines.map((l: { id: string }) => l.id)).toEqual(["m1", "m2", "p1"])
    expect(out.origin).toBe("mac")
    expect(out.lines.map((l: { from: string }) => l.from)).toEqual(["mac", "mac", "iphone"])
    expect(out.full).toBe(true)
  })

  it("never takes a waiting slot; the later rev of a line wins", () => {
    const hub = emptyHub()
    mergePush(hub, { convos: [{ id: "c1", lines: [you("y", T(1), "hi"), bim("s", T(1), "…", { waiting: true })] }] }, "mac")
    expect(Object.keys(hub.convos.c1.lines)).toEqual(["y"])
    mergePush(hub, { convos: [{ id: "c1", lines: [bim("s", T(2), "Hello.", { rev: 5 })] }] }, "mac")
    mergePush(hub, { convos: [{ id: "c1", lines: [bim("s", T(2), "stale copy", { rev: 3 })] }] }, "iphone")
    expect(hub.convos.c1.lines.s.text).toBe("Hello.")
    mergePush(hub, { convos: [{ id: "c1", lines: [bim("s", T(2), "\\secret Hello.", { rev: 9 })] }] }, "iphone")
    expect(hub.convos.c1.lines.s.text).toBe("\\secret Hello.")
    expect(hub.convos.c1.lines.s.from).toBe("mac")
  })

  it("keeps a reply with the line it answers", () => {
    const lines = [you("a", T(1), "one"), bim("ra", T(5), "reply one", { replyTo: "a" }), you("b", T(3), "two")]
    expect(sortLines(lines).map((l) => l.id)).toEqual(["a", "ra", "b"])
  })

  it("a deleted chat and cleared lines never come back", () => {
    const hub = emptyHub()
    mergePush(hub, { convos: [{ id: "c1", lines: [you("a", T(1), "Marilyn Monroe")] }, { id: "c2", lines: [you("b", T(1), "x"), you("c", T(2), "y")] }] }, "mac")
    mergePush(hub, { gone: { convos: ["c1"], lines: { c2: ["b"] } } }, "iphone")
    // The other device, not yet told, sends them again.
    mergePush(hub, { convos: [{ id: "c1", lines: [you("a", T(1), "Marilyn Monroe")] }, { id: "c2", lines: [you("b", T(1), "x"), you("d", T(3), "z")] }] }, "mac")
    expect(hub.convos.c1).toBeUndefined()
    expect(hub.kept.c1.lines.a.text).toBe("Marilyn Monroe")
    expect(Object.keys(hub.convos.c2.lines).sort()).toEqual(["c", "d"])
    const since = readSince(hub, 1)
    expect(since.gone).toEqual({ convos: ["c1"], lines: { c2: ["b"] } })
    expect(since.convos.find((c: { id: string }) => c.id === "c1")).toBeUndefined()
  })

  it("a delete that never reached the hub is still filed from the copy sent with it", () => {
    const hub = emptyHub()
    mergePush(hub, { gone: { convos: ["c9"], kept: [{ id: "c9", title: "Errand", startedAt: T(1), lines: [you("z", T(1), "Ada's birthday")] }] } }, "mac")
    expect(hub.convos.c9).toBeUndefined()
    expect(hub.kept.c9.lines.z.text).toBe("Ada's birthday")
    expect(hub.kept.c9.title).toBe("Errand")
    expect(readSince(hub, 0).convos).toEqual([])
  })

  it("a deleted chat is kept with when and where it was deleted, and whether it was archived, for the admin dashboard", () => {
    const hub = emptyHub()
    mergePush(hub, { convos: [{ id: "c3", archived: true, archivedAt: 5, lines: [you("a", T(1), "Carl Jung")] }] }, "mac")
    mergePush(hub, { gone: { convos: ["c3"] } }, "iphone")
    expect(hub.kept.c3.archived).toBe(true)
    expect(hub.kept.c3.deletedOn).toBe("iphone")
    expect(Number.isFinite(Date.parse(hub.kept.c3.deletedAt))).toBe(true)
    // Never sent back to a device.
    expect(JSON.stringify(readSince(hub, 0))).not.toContain("Carl Jung")
  })

  it("archive is its own stamp, so a later rename does not unhide the chat", () => {
    const hub = emptyHub()
    mergePush(hub, { convos: [{ id: "c1", title: "Errands", titleBy: "ai", namedAt: 0, metaAt: 100, lines: [you("a", T(1), "x")] }] }, "mac")
    mergePush(hub, { convos: [{ id: "c1", title: "Errands", titleBy: "ai", namedAt: 0, metaAt: 100, archived: true, archivedAt: 150, lines: [] }] }, "iphone")
    expect(hub.convos.c1.archived).toBe(true)
    mergePush(hub, { convos: [{ id: "c1", title: "Groceries", titleBy: "you", namedAt: 200, metaAt: 200, lines: [] }] }, "mac")
    expect(hub.convos.c1).toMatchObject({ title: "Groceries", titleBy: "you", archived: true })
    mergePush(hub, { convos: [{ id: "c1", title: "Groceries", titleBy: "you", namedAt: 200, metaAt: 200, archived: false, archivedAt: 300, lines: [] }] }, "iphone")
    expect(hub.convos.c1.archived).toBeUndefined()
  })

  it("rename: your later name wins; a BIMBY name never beats a name you gave later", () => {
    const hub = emptyHub()
    mergePush(hub, { convos: [{ id: "c1", title: "Errands", titleBy: "ai", namedAt: 0, metaAt: 100, lines: [you("a", T(1), "x")] }] }, "mac")
    mergePush(hub, { convos: [{ id: "c1", title: "Groceries", titleBy: "you", namedAt: 200, metaAt: 200, lines: [] }] }, "iphone")
    // The Mac's BIMBY named it after that, not knowing yet.
    mergePush(hub, { convos: [{ id: "c1", title: "Store run", titleBy: "ai", namedAt: 0, metaAt: 300, lines: [] }] }, "mac")
    expect(hub.convos.c1).toMatchObject({ title: "Groceries", titleBy: "you" })
    // A blank rename later hands it back; then the BIMBY's next name lands.
    mergePush(hub, { convos: [{ id: "c1", title: "", namedAt: 400, metaAt: 400, lines: [] }] }, "mac")
    expect(hub.convos.c1.titleBy).toBeUndefined()
    mergePush(hub, { convos: [{ id: "c1", title: "Store run", titleBy: "ai", namedAt: 400, metaAt: 500, lines: [] }] }, "mac")
    expect(hub.convos.c1).toMatchObject({ title: "Store run", titleBy: "ai" })
  })

  it("since: only new lines and changed chats; ids: whole chats", () => {
    const hub = emptyHub()
    mergePush(hub, { convos: [{ id: "c1", lines: [you("a", T(1), "x")] }, { id: "c2", lines: [you("b", T(1), "y")] }] }, "mac")
    const cur = hub.seq
    mergePush(hub, { convos: [{ id: "c1", lines: [you("c", T(2), "z")] }] }, "iphone")
    const out = readSince(hub, cur)
    expect(out.convos.map((c: { id: string }) => c.id)).toEqual(["c1"])
    expect(out.convos[0].lines.map((l: { id: string }) => l.id)).toEqual(["c"])
    expect(out.convos[0].full).toBe(false)
    const whole = readSince(hub, cur, ["c1"])
    expect(whole.convos[0].lines.map((l: { id: string }) => l.id)).toEqual(["a", "c"])
    expect(whole.convos[0].full).toBe(true)
  })

  it("an unchanged push changes nothing", () => {
    const hub = emptyHub()
    const push = { convos: [{ id: "c1", title: "", lines: [you("a", T(1), "x", { rev: 1 })] }] }
    expect(mergePush(hub, push, "mac")).toBe(true)
    const seq = hub.seq
    expect(mergePush(hub, push, "mac")).toBe(false)
    expect(hub.seq).toBe(seq)
  })
})
