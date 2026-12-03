import { describe, expect, it } from "vitest"
import type { List, Task } from "@/lib/types"
import { applyDone, applyFile, applyMerge, applySplit, mergePlan } from "./apply"
import { buildPool, exactMatches, rarityOf, sharedRare, shortlist } from "./context"
import { cleanHelp, helpTask, nextSteps, tidyMatches } from "./suggest"

const at = new Date("2026-11-01T12:00:00Z")
const task = (id: string, extra: Partial<Task>): Task =>
  ({ id, description: "", stage: "list", createdAt: at, completed: false, lists: [], ...extra }) as Task

const lists: List[] = [
  { id: "recipes", name: "Recipes", color: "", createdAt: at },
  { id: "house", name: "House projects", color: "", createdAt: at },
]
const tasks: Task[] = [
  task("t1", { title: "Retile the kitchen backsplash", lists: ["house"] }),
  task("t2", { title: "Miso salmon", lists: ["recipes"] }),
  task("a", { title: "Buy backsplash tile", stage: "inbox" }),
  task("b", { title: "buy backsplash tile!", stage: "inbox" }),
]

describe("Inbox Helper BIMBY", () => {
  it("finds an exact title repeat without a model", () => {
    const m = exactMatches(tasks[2]!, tasks)
    expect(m.map((x) => x.id)).toEqual(["b"])
    expect(m[0]!.where).toBe("inbox")
  })

  it("refs inbox ideas S, filed items I, lists L", () => {
    const top = shortlist(buildPool(tasks[2]!, tasks, lists, "buy backsplash tile"))
    expect(top.find((c) => c.id === "b")?.ref).toBe("S1")
    expect(top.find((c) => c.id === "t1")?.ref).toBe("I1")
    expect(top.find((c) => c.id === "house")?.ref).toMatch(/^L/)
  })

  it("keeps only shortlist refs and drops lists already on the idea", () => {
    const idea = task("n", { title: "tile", stage: "inbox", lists: ["house"] })
    const cands = shortlist(buildPool(idea, tasks, lists, "tile"))
    const house = cands.find((c) => c.id === "house")!.ref
    const out = cleanHelp(
      { files: [{ ref: house, why: "x", sure: 1 }, { ref: "L99", why: "y", sure: 1 }], matches: [{ ref: "I1", relation: "duplicate", why: "I1 is it", sure: 0.8 }], questions: ["What room?"] },
      cands,
      idea,
    )
    expect(out.files).toEqual([])
    expect(out.matches[0]).toMatchObject({ id: "t1", relation: "duplicate" })
    expect(out.matches[0]!.why).toContain("Retile")
    expect(out.questions).toEqual(["What room?"])
  })

  it("answers by rules when no model is there, with the exact repeat first", async () => {
    const r = await helpTask({ task: tasks[2]!, tasks, lists, call: null, ladder: [] })
    expect(r.by).toBe("rules")
    expect(r.matches[0]?.id).toBe("b")
  })

  it("files to a list and leaves the Inbox", () => {
    const next = applyFile(tasks, "a", "house")
    const a = next.find((t) => t.id === "a")!
    expect(a.lists).toEqual(["house"])
    expect(a.stage).not.toBe("inbox")
  })

  it("merges the idea into the item it matches", () => {
    const plan = mergePlan(tasks, lists, "a", "t1")!
    expect(plan.survivorId).toBe("t1")
    expect(plan.discardedIds).toEqual(["a"])
    const next = applyMerge(tasks, plan)
    expect(next.some((t) => t.id === "a")).toBe(false)
    expect(next.some((t) => t.id === "t1")).toBe(true)
  })
})

describe("Inbox Helper BIMBY: better word guesses", () => {
  const at2 = new Date("2026-11-01T12:00:00Z")
  const t = (id: string, extra: Partial<Task>): Task => ({ id, description: "", stage: "list", createdAt: at2, completed: false, lists: [], ...extra }) as Task
  // Many names share "need" and "new"; only one shares "lovelace".
  const commonLists: List[] = [
    ...Array.from({ length: 40 }, (_, i) => ({ id: `n${i}`, name: `need new thing ${i}`, color: "", createdAt: at2 }) as List),
    { id: "ada", name: "Ada Lovelace notes", color: "", createdAt: at2 },
    { id: "step", name: "Brush the tops with milk and bake until the crust is golden and firm", color: "", createdAt: at2 },
  ]

  it("rare words lead and common words are never a reason", () => {
    const idea = t("x", { title: "need new Lovelace letters", stage: "inbox" })
    const pool = buildPool(idea, [idea], commonLists, "need new Lovelace letters")
    const top = shortlist(pool).filter((c) => c.kind === "list")[0]!
    expect(top.id).toBe("ada")
    const r = rarityOf([idea], commonLists)
    expect(sharedRare("need new Lovelace letters", top.name, r)).toEqual(["lovelace"])
    expect(r.common("need")).toBe(true)
  })

  it("leaves lists named with a whole sentence out", () => {
    const idea = t("y", { title: "bake with milk", stage: "inbox" })
    expect(buildPool(idea, [idea], commonLists, "bake with milk").lists.some((c) => c.id === "step")).toBe(false)
  })

  it("folds same-title copies into one line", () => {
    const all = [t("a1", { title: "Call Carl Jung", stage: "inbox" }), t("a2", { title: "call carl jung", stage: "inbox" }), t("a3", { title: "Call Carl Jung!", stage: "list" })]
    const m = exactMatches(all[0]!, all)
    expect(m).toHaveLength(1)
    expect(m[0]!.id).toBe("a3")
    expect(m[0]!.copies).toEqual(["a2"])
  })

  it("a list and an item with one name show once, as File", () => {
    const out = tidyMatches(
      [{ id: "i1", name: "Marilyn Monroe films", where: "vault", relation: "similar", why: "", sure: 0.5 }],
      [{ listId: "l1", name: "Marilyn Monroe films", why: "", sure: 0.5 }],
    )
    expect(out).toEqual([])
  })

  it("offers Split for a capture of several tasks, and Done for a passed reminder", () => {
    const now = new Date("2026-12-02T10:00:00")
    const many = t("s", { title: "order paper, call Ada Lovelace, pack the bag and book the train", stage: "inbox" })
    expect(nextSteps(many, now).find((n) => n.kind === "split")).toMatchObject({ parts: ["order paper", "call Ada Lovelace", "pack the bag", "book the train"] })
    const old = t("r", { title: "Reminder: full moon tonight", stage: "inbox", createdAt: new Date("2026-11-20T09:00:00") })
    expect(nextSteps(old, now).some((n) => n.kind === "done")).toBe(true)
    expect(nextSteps(t("q", { title: "periods of history europe", stage: "inbox" }), now)).toEqual([])
  })

  it("Split keeps the capture as the first part; Done leaves the Inbox finished", () => {
    const src = t("s", { title: "a, b c, d e", stage: "inbox", monkeyBrain: true })
    let n = 0
    const next = applySplit([src], "s", ["one", "two", "three"], () => `new${n++}`)
    expect(next.map((x) => x.title)).toEqual(["one", "two", "three"])
    expect(next[0]!.id).toBe("s")
    expect(next[2]).toMatchObject({ stage: "inbox", monkeyBrain: true })
    const done = applyDone([src], "s", new Date())[0]!
    expect(done.completed).toBe(true)
    expect(done.stage).not.toBe("inbox")
  })

  it("Merge folds every copy", () => {
    const all = [t("a1", { title: "Call Carl Jung", stage: "inbox" }), t("a2", { title: "call carl jung", stage: "inbox" }), t("a3", { title: "Call Carl Jung", stage: "list" })]
    const plan = mergePlan(all, [], "a1", "a3", ["a2"])!
    expect(plan.survivorId).toBe("a3")
    expect([...plan.discardedIds].sort()).toEqual(["a1", "a2"])
  })
})
