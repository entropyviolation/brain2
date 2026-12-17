/**
 * lib/graph-integrity/graph-integrity.test.ts — G3 probation, G4 reversals, G8 integrity check (pure). Demo fiction.
 */
import { describe, expect, it } from "vitest"
import { gardenerRates, type GardenerVerdictRow } from "@/lib/bim-scorecard/gardener"
import { gardenerJobOf, writerRates } from "@/lib/bim-scorecard/reversals"
import { unlinkings } from "@/lib/gardener/link"
import { runMessage } from "@/lib/bim-flow/run-flow"
import { SCENARIO_VAULT } from "@/lib/bim-flow/scenarios"
import type { Flow, FlowNode } from "@/lib/bim-flow/types"
import type { VaultSnapshot as Snap } from "@/lib/bim-flow/vault-search"
import type { ItemActivityEntry } from "@/lib/item-activity"
import type { ItemWriteAttribution } from "@/lib/item-write-source"
import { integrityWorseLine } from "@/lib/sleep/run"
import type { SleepRun } from "@/lib/sleep/types"
import type { List, Task } from "@/lib/types"
import { integrityCheck, integrityCounts, worseCounts, worseLine } from "./check"
import { factStanding, itemStandings, liveDaysFromLedger, UNCONFIRMED_LABEL, unconfirmedListIds, type ProbationOptions } from "./probation"
import { deleteReversal, machineWrites, reversalsFor } from "./reversal"

const BIMBY: ItemWriteAttribution = { surface: "agent", name: "Lists BIMBY", actor: "machine", runId: "run-1" }
const PERSON: ItemWriteAttribution = { surface: "item-detail", actor: "person" }

let seq = 0
const row = (over: Partial<ItemActivityEntry> & Pick<ItemActivityEntry, "at">): ItemActivityEntry => ({
  id: `r${++seq}`,
  itemId: "book",
  summary: "",
  changes: [],
  ...over,
})
const listsChange = (added: string[], removed: string[] = []) => ({ field: "lists", label: "Lists", from: "", to: "", added, removed })

const made = row({ at: "2026-12-01T10:00:00", create: true, attribution: BIMBY, structure: { lists: ["reading"], type: "book" } })
const item = { id: "book", lists: ["reading"], type: "book", links: [] } as unknown as Task

const days = (...d: number[]) => new Set(d.map((n) => `2026-12-${String(n).padStart(2, "0")}`))
const opts = (over: Partial<ProbationOptions> = {}): ProbationOptions => ({ liveDays: new Set(), today: "2026-12-16", probationDays: 7, ...over })

describe("G3 probation", () => {
  it("a list a BIMBY filed is unconfirmed until kept through enough live days", () => {
    const fact = { kind: "list" as const, itemId: "book", target: "reading" }
    expect(factStanding([made], fact, opts())).toMatchObject({ confirmed: false, why: "probation", liveDaysKept: 0 })
    // Days away do not count: only logged days do.
    expect(factStanding([made], fact, opts({ liveDays: days(3, 5, 9, 12, 14, 15) })).confirmed).toBe(false)
    expect(factStanding([made], fact, opts({ liveDays: days(1, 3, 5, 9, 12, 14, 15, 16) }))).toMatchObject({ confirmed: true, why: "kept", liveDaysKept: 7 })
  })

  it("a person edit of the same field, or a yes, confirms it; a person filing was never on probation", () => {
    const fact = { kind: "list" as const, itemId: "book", target: "reading" }
    const edit = row({ at: "2026-12-02T09:00:00", attribution: PERSON, changes: [listsChange(["favorites"])] })
    expect(factStanding([made, edit], fact, opts()).why).toBe("edited")
    const gardener = row({ at: "2026-12-01T10:00:00", attribution: { surface: "agent", name: "Gardener" }, derivedFrom: ["gardener:file:book:reading"], changes: [listsChange(["reading"])] })
    expect(factStanding([gardener], fact, opts({ accepted: new Set(["gardener:file:book:reading"]) })).why).toBe("accepted")
    const mine = row({ at: "2026-12-01T10:00:00", create: true, attribution: PERSON, structure: { lists: ["reading"] } })
    expect(factStanding([mine], fact, opts()).why).toBe("person")
    expect(factStanding([], fact, opts()).why).toBe("legacy")
  })

  it("the last write that placed a fact decides: a BIMBY re-filing after the person starts probation again", () => {
    const fact = { kind: "list" as const, itemId: "book", target: "reading" }
    const personAdd = row({ at: "2026-12-01T09:00:00", attribution: PERSON, changes: [listsChange(["reading"])] })
    const personOff = row({ at: "2026-12-02T09:00:00", attribution: PERSON, changes: [listsChange([], ["reading"])] })
    const bimbyAgain = row({ at: "2026-12-10T09:00:00", attribution: BIMBY, changes: [listsChange(["reading"])] })
    expect(factStanding([personAdd, personOff, bimbyAgain], fact, opts()).why).toBe("probation")
  })

  it("covers lists, links and type, and lists only the open list ids per item", () => {
    expect(itemStandings(item, [made], opts()).map((s) => `${s.fact.kind}:${s.confirmed}`)).toEqual(["list:false", "type:false"])
    expect(unconfirmedListIds([item], { book: [made] }, opts())).toEqual(new Map([["book", ["reading"]]]))
    expect(liveDaysFromLedger({ book: [made, row({ at: "2026-12-05T08:00:00", attribution: PERSON })] })).toEqual(days(5))
  })

  it("the Which list prompt shows the label next to an unconfirmed membership, and still shows the item", async () => {
    const snap: Snap = {
      ...SCENARIO_VAULT,
      items: [
        { id: "a", title: "Dune paperback", type: "book", listIds: ["reading"], unconfirmedListIds: ["reading"], unconfirmedType: true, unconfirmedLinkIds: ["ada"] },
        { id: "ada", title: "Ada Lovelace", listIds: [] },
        { id: "b", title: "Dune audiobook", listIds: ["listening"] },
      ],
      lists: [
        { id: "reading", name: "Reading" },
        { id: "listening", name: "Listening" },
      ],
      skipListIds: new Set(),
    }
    const node = (id: string, kind: FlowNode["kind"], config: FlowNode["config"] = {}): FlowNode => ({ id, kind, label: id, x: 0, y: 0, config })
    const flow: Flow = {
      version: 1,
      nodes: [node("m", "message"), node("s", "search", { source: "items", limit: 5 }), node("c", "choose", { fromNodeId: "s", max: 1, question: "Which list?" })],
      edges: [
        { id: "1", from: "m", to: "s", port: "out" },
        { id: "2", from: "s", to: "c", port: "out" },
      ],
    }
    const run = await runMessage(flow, { id: "x", text: "dune hardcover", at: "2026-12-16T10:00:00", prior: [] }, async () => ({ picks: [] }), snap)
    const prompt = run.steps.find((s) => s.nodeId === "c")?.prompt ?? ""
    expect(prompt).toContain(`- Dune paperback (on: Reading [${UNCONFIRMED_LABEL}]; type: book [${UNCONFIRMED_LABEL}]; links: Ada Lovelace [${UNCONFIRMED_LABEL}])`)
    expect(prompt).toContain("- Dune audiobook (on: Listening)")
  })
})

describe("G4 reversals", () => {
  const filed = row({ at: "2026-12-01T10:00:00", attribution: BIMBY, changes: [listsChange(["reading"])] })

  it("moving a BIMBY-filed item inside the window is that BIMBY's No", () => {
    const move = row({ at: "2026-12-04T10:00:00", attribution: PERSON, changes: [listsChange(["favorites"], ["reading"])] })
    expect(reversalsFor([filed], move)).toEqual([
      expect.objectContaining({ verdict: "reverted", writer: "Lists BIMBY", runId: "run-1", kind: "list", target: "reading", how: "moved", placedRowId: filed.id }),
    ])
  })

  it("never opening it, a late move, or a machine undoing a machine records nothing", () => {
    const late = row({ at: "2026-12-20T10:00:00", attribution: PERSON, changes: [listsChange([], ["reading"])] })
    expect(reversalsFor([filed], late)).toEqual([])
    const machine = row({ at: "2026-12-02T10:00:00", attribution: { surface: "agent", name: "Gardener" }, changes: [listsChange([], ["reading"])] })
    expect(reversalsFor([filed], machine)).toEqual([])
    const unrelated = row({ at: "2026-12-02T10:00:00", attribution: PERSON, changes: [{ field: "notes", label: "Notes", from: "", to: "x" }] })
    expect(reversalsFor([filed], unrelated)).toEqual([])
  })

  it("unlinking, retyping, and deleting a machine-made item count; a machine frame on the delete does not", () => {
    const linked = row({ at: "2026-12-01T10:00:00", attribution: BIMBY, changes: [{ field: "links", label: "Link added", from: "", to: "", added: ["ada"] }] })
    const unlink = row({ at: "2026-12-02T10:00:00", attribution: PERSON, changes: [{ field: "links", label: "Link removed", from: "", to: "", removed: ["ada"] }] })
    expect(reversalsFor([linked], unlink)[0]).toMatchObject({ kind: "link", how: "unlinked" })
    const retype = row({ at: "2026-12-02T10:00:00", attribution: PERSON, changes: [{ field: "type", label: "Type", from: "book", to: "note", added: ["note"], removed: ["book"] }] })
    expect(reversalsFor([made], retype)[0]).toMatchObject({ kind: "type", how: "retyped" })
    expect(deleteReversal([made], "book", "2026-12-03T10:00:00", undefined)).toMatchObject({ kind: "item", how: "deleted", writer: "Lists BIMBY" })
    expect(deleteReversal([made], "book", "2026-12-03T10:00:00", "machine")).toBeNull()
    expect(deleteReversal([made], "book", "2026-12-30T10:00:00", "person")).toBeNull()
  })

  it("a reverted Gardener write lowers that job's rate; the writer table counts writes and reverts", () => {
    const rows: GardenerVerdictRow[] = [
      { at: "2026-12-01", job: "file", tidyUpId: "file:a:x", verdict: "accept" },
      { at: "2026-12-01", job: "file", tidyUpId: "file:b:x", verdict: "accept" },
    ]
    expect(gardenerRates(rows).find((r) => r.job === "file")!.rate).toBe(1)
    const after = gardenerRates([...rows, { at: "2026-12-03", job: "file", tidyUpId: "file:a:x", verdict: "reverted" }]).find((r) => r.job === "file")!
    expect(after).toMatchObject({ accepted: 1, reverted: 1, rate: 0.5 })
    expect(gardenerJobOf("unlink:a:l1", [])).toBe("link")
    const written = machineWrites({ book: [made, filed] })
    expect(written.get("Lists BIMBY")).toBe(2)
    const move = row({ at: "2026-12-04T10:00:00", attribution: PERSON, changes: [listsChange(["favorites"], ["reading"])] })
    expect(writerRates(written, reversalsFor([filed], move))).toEqual([{ writer: "Lists BIMBY", written: 2, reverted: 1, rate: 0.5 }])
  })
})

describe("G8 integrity check", () => {
  const t = (over: Partial<Task> & Pick<Task, "id">): Task => ({ description: over.id, stage: "list", createdAt: new Date("2026-12-01"), completed: false, lists: [], ...over }) as Task
  const lists = [
    { id: "books", name: "Books", itemTypeIds: ["book"] },
    { id: "a", name: "A", parentListId: "b" },
    { id: "b", name: "B", parentListId: "a" },
  ] as unknown as List[]
  const tasks = [
    t({ id: "x", description: "Dune", type: "book", lists: ["books"], links: [{ id: "l1", relation: "about", targetId: "gone" }] }),
    t({ id: "y", description: "dune", type: "book", lists: ["books"], links: [{ id: "l2", relation: "related", targetId: "y" }] }),
    t({ id: "z", description: "Groceries", type: "task", lists: ["books"] }),
    t({ id: "p", description: "Parent", parentTaskId: "q" }),
    t({ id: "q", description: "Child", parentTaskId: "p" }),
    t({ id: "o", description: "Orphan" }),
  ]
  const history = { o: [row({ itemId: "o", at: "2026-12-01T10:00:00", create: true, attribution: BIMBY })] }

  it("finds broken and self links, loops, duplicates, type misfits, and machine orphans", () => {
    const r = integrityCheck({ tasks, lists, history })
    expect(r.brokenLinks.map((x) => x.targetId)).toEqual(["gone"])
    expect(r.selfLinks.map((x) => x.itemId)).toEqual(["y"])
    expect(r.parentLoops.map((x) => x.id).sort()).toEqual(["loop:item:p", "loop:list:a"])
    expect(r.duplicates).toHaveLength(1)
    expect(r.typeMisfits.map((x) => x.itemId)).toEqual(["z"])
    expect(r.machineOrphans.map((x) => x.itemId)).toEqual(["o"])
    expect(integrityCounts(r)).toMatchObject({ brokenLinks: 1, selfLinks: 1, parentLoops: 2, duplicates: 1, typeMisfits: 1, machineOrphans: 1 })
  })

  it("the safe fixes go out as Gardener unlink tidy-ups, and a No is remembered", () => {
    const ups = unlinkings(tasks, new Set())
    expect(ups.map((u) => u.id)).toEqual(["unlink:x:l1", "unlink:y:l2"])
    expect(unlinkings(tasks, new Set(["unlink:x:l1"])).map((u) => u.id)).toEqual(["unlink:y:l2"])
  })

  it("names only counts that got worse, against zero on a first night", () => {
    expect(worseLine(worseCounts({ brokenLinks: 1, parentLoops: 1, duplicates: 0 }))).toBe("Graph got worse: 1 link to a missing item (was 0), 1 parent loop (was 0)")
    expect(worseLine(worseCounts({ brokenLinks: 1 }, { brokenLinks: 1 }))).toBeNull()
    expect(worseLine(worseCounts({ brokenLinks: 1 }, { brokenLinks: 3 }))).toBeNull()
  })

  it("the morning line compares last night's clean counts with the night before", () => {
    const run = (night: string, counts: Record<string, number>): SleepRun => ({
      night,
      by: "nightly-loop",
      startedAt: "",
      endedAt: "",
      stages: [{ stage: "clean", startedAt: "", endedAt: "", status: "ran", jobs: [], rowsRead: 0, claimsWritten: 0, modelCalls: 0, costEstimate: 0, counts }],
    })
    const a = run("2026-12-14", { brokenLinks: 0, parentLoops: 0 })
    const b = run("2026-12-15", { brokenLinks: 1, parentLoops: 1 })
    expect(integrityWorseLine(b, [a, b])).toContain("1 link to a missing item (was 0)")
    expect(integrityWorseLine(a, [a])).toBeNull()
  })
})
