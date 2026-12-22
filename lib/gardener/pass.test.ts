import { describe, expect, it } from "vitest"
import type { List, Task } from "@/lib/types"
import { gardenerRates, formatGardenerRates } from "@/lib/bim-scorecard/gardener"
import { filings } from "./file"
import { itemMerges, listMerges } from "./merge"
import { headlineOf, runGardener, withoutTidyUps } from "./pass"
import { retirements } from "./retire"

const NOW = new Date("2026-12-13T09:00:00")
const OLD = new Date("2026-05-01T09:00:00")
const WEEK_AGO = new Date("2026-12-06T09:00:00")

let n = 0
function item(title: string, extra: Partial<Task> = {}): Task {
  n += 1
  return { id: `t${n}`, title, description: title, stage: "list", createdAt: WEEK_AGO, completed: false, lists: [], ...extra } as Task
}

function list(id: string, name: string, extra: Partial<List> = {}): List {
  return { id, name, color: "#666", createdAt: OLD, ...extra } as List
}

const none = new Set<string>()

describe("Merge job", () => {
  it("proposes one merge for open items of one type with the same title, survivor the richer one", () => {
    const a = item("Ada Lovelace", { type: "person" })
    const b = item("ada lovelace.", { type: "person", lists: ["people"], notes: "met at the talk" })
    const c = item("Carl Jung", { type: "person" })
    const [m, ...rest] = itemMerges([a, b, c], none)
    expect(rest).toHaveLength(0)
    expect(m!.survivorId).toBe(b.id)
    expect(m!.discardedIds).toEqual([a.id])
    expect(m!.reason).toMatch(/Same title/)
  })

  it("leaves same-title items with different dates, done items, and repeats apart", () => {
    const a = item("Call the bank", { scheduledDate: new Date("2026-12-01") })
    const b = item("Call the bank", { scheduledDate: new Date("2026-12-08") })
    const c = item("Water plants", { completed: true })
    const d = item("Water plants")
    const e = item("Stretch", { isRepeated: true })
    const f = item("Stretch")
    expect(itemMerges([a, b, c, d, e, f], none)).toEqual([])
  })

  it("does not merge separate instances of the same action title or tracking log rows", () => {
    const day1 = new Date("2026-10-11T10:00:00")
    const day2 = new Date("2026-10-12T10:00:00")
    const smokeA = item("Smoked weed", { createdAt: day1 })
    const smokeB = item("Smoked weed", { createdAt: day2 })
    const dishesA = item("Do dishes", { createdAt: day1, actualDuration: 20 })
    const dishesB = item("Do dishes", { createdAt: day2, actualDuration: 35 })
    const logA = item("Smoked weed", { id: "tracking-entry-a", type: "log", createdAt: day1, attributes: { trackingEntryId: "a", trackingWhen: "2026-10-11 · 10:00" } })
    const logB = item("Smoked weed", { id: "tracking-entry-b", type: "log", createdAt: day2, attributes: { trackingEntryId: "b", trackingWhen: "2026-10-12 · 10:00" } })
    expect(itemMerges([smokeA, smokeB, dishesA, dishesB, logA, logB], none)).toEqual([])
  })

  it("still merges bare duplicate captures created close together", () => {
    const t0 = new Date("2026-12-01T18:00:00")
    const t1 = new Date("2026-12-01T18:05:00")
    const a = item("Party on Saturday", { createdAt: t0, lists: ["l1"] })
    const b = item("party on saturday", { createdAt: t1, lists: ["l1"] })
    const [m] = itemMerges([a, b], none)
    expect(m).toMatchObject({ survivorId: expect.any(String), discardedIds: [expect.any(String)] })
    expect([m!.survivorId, ...m!.discardedIds].sort()).toEqual([a.id, b.id].sort())
  })

  it("links separate logs of one activity name instead of merging them", async () => {
    const { sameNameLinkings } = await import("./link")
    const day1 = new Date("2026-10-11T10:00:00")
    const day2 = new Date("2026-10-12T22:00:00")
    const day3 = new Date("2026-10-13T08:00:00")
    const a = item("Smoked weed", { createdAt: day1, loggedAction: true, completed: true })
    const b = item("Smoked weed", { createdAt: day2, loggedAction: true, completed: true, actualDuration: 20 })
    const c = item("Smoked weed", { createdAt: day3, loggedAction: true, completed: true, actualDuration: 40 })
    const nearA = item("Party on Saturday", { createdAt: new Date("2026-12-01T18:00:00") })
    const nearB = item("Party on Saturday", { createdAt: new Date("2026-12-01T18:04:00") })
    const [link] = sameNameLinkings([a, b, c, nearA, nearB], none)
    expect(link).toMatchObject({
      kind: "link-group",
      hubId: a.id,
      relation: "related",
      memberIds: [b.id, c.id],
    })
    expect(link!.line).toBe('Link 3 "Smoked weed" as the same activity')
    expect(sameNameLinkings([a, b, c], new Set([link!.id]))).toEqual([])
  })

  it("does not ask again once dismissed", () => {
    const a = item("Marilyn Monroe biography")
    const b = item("Marilyn Monroe Biography")
    const [m] = itemMerges([a, b], none)
    expect(itemMerges([a, b], new Set([m!.id]))).toEqual([])
  })

  it("merges two of your lists with one name into the bigger one", () => {
    const lists = [list("l1", "Reading"), list("l2", "reading"), list("l3", "Films")]
    const tasks = [item("Dune", { lists: ["l2"] }), item("Emma", { lists: ["l2"] }), item("Ulysses", { lists: ["l1"] })]
    const [m] = listMerges(lists, tasks, none)
    expect(m!.survivorId).toBe("l2")
    expect(m!.discardedIds).toEqual(["l1"])
  })
})

describe("File job", () => {
  const lists = [list("bk", "Books"), list("fm", "Films")]
  const placed = [
    item("Jung memoir Memories", { lists: ["bk"] }),
    item("Jung Red Book", { lists: ["bk"] }),
    item("Jung documentary", { lists: ["fm"] }),
  ]

  it("files a loose item where items sharing its words already are, with the examples as the reason", () => {
    const loose = item("Jung letters volume", { stage: "inbox" })
    const [f] = filings({ tasks: [...placed, loose], lists, now: NOW, dismissed: none })
    expect(f).toMatchObject({ itemId: loose.id, listId: "bk" })
    expect(f!.reason).toMatch(/items like it are on Books/)
  })

  it("prefers what you told BIM for these exact words", () => {
    const loose = item("Jung letters volume", { stage: "inbox" })
    const verdicts = [{ text: "jung letters volume", where: { to: "list" as const, listId: "fm", listName: "Films" }, at: "2026-12-01" }]
    const [f] = filings({ tasks: [...placed, loose], lists, whereVerdicts: verdicts, now: NOW, dismissed: none })
    expect(f).toMatchObject({ listId: "fm" })
    expect(f!.reason).toMatch(/in BIM before/)
  })

  it("leaves fresh items, items already on a list, and items with no clear lead alone", () => {
    const fresh = item("Jung letters volume", { createdAt: NOW })
    const filed = item("Jung letters", { lists: ["fm"] })
    const unclear = item("Something new entirely")
    expect(filings({ tasks: [...placed, fresh, filed, unclear], lists, now: NOW, dismissed: none })).toEqual([])
  })
})

describe("Retire job", () => {
  it("asks about a list whose items are all quiet for months and a live project untouched that long", () => {
    const lists = [list("old", "Garden plans"), list("live", "Errands")]
    const tasks = [
      item("Tulips", { lists: ["old"], createdAt: OLD }),
      item("Stamps", { lists: ["live"], createdAt: WEEK_AGO }),
      item("Kiln build", { type: "operation", createdAt: OLD }),
      item("Paused thing", { type: "operation", createdAt: OLD, attributes: { stage: "paused" } }),
    ]
    const out = retirements({ tasks, lists, now: NOW, dismissed: none, retireDays: 120 })
    expect(out.map((r) => r.kind).sort()).toEqual(["retire-list", "retire-project"])
    expect(out.find((r) => r.kind === "retire-list")).toMatchObject({ listId: "old", lastTouched: "2026-05-01" })
  })
})

describe("runGardener", () => {
  it("leaves one card with a grouped headline and never asks two things of one item", () => {
    const lists = [list("bk", "Books"), list("dup1", "Wishlist"), list("dup2", "wishlist"), list("old", "Garden plans")]
    const a = item("Jung letters volume", { stage: "inbox" })
    const b = item("Jung letters volume", { stage: "inbox" })
    const tasks = [
      item("Jung memoir", { lists: ["bk"] }),
      item("Jung Red Book", { lists: ["bk"] }),
      a,
      b,
      item("Lamp", { lists: ["dup1"] }),
      item("Tulips", { lists: ["old"], createdAt: OLD }),
    ]
    const card = runGardener({ tasks, lists, now: NOW })
    expect(card.counts.merge).toBe(2)
    expect(card.counts.file).toBe(0)
    expect(card.counts.retire).toBe(1)
    expect(card.headline).toBe("3 tidy-ups: 2 merges, 1 archive")
    expect(card.day).toBe("2026-12-13")
    const after = withoutTidyUps(card, new Set([card.tidyUps[0]!.id]))
    expect(after.headline).toBe("2 tidy-ups: 1 merge, 1 archive")
  })

  it("runs only the jobs asked for", () => {
    const tasks = [item("Same"), item("same")]
    expect(runGardener({ tasks, lists: [], now: NOW }, { jobs: ["retire"] }).tidyUps).toEqual([])
  })

  it("says so when there is nothing to tidy", () => {
    expect(headlineOf({ merge: 0, date: 0, project: 0, file: 0, link: 0, retire: 0 })).toBe("Nothing to tidy.")
  })
})

describe("Gardener accept rates", () => {
  it("counts accepts over decided per job and leaves auto rows out of the rate", () => {
    const rates = gardenerRates([
      { at: "2026-12-13", job: "merge", tidyUpId: "a", verdict: "accept" },
      { at: "2026-12-13", job: "merge", tidyUpId: "b", verdict: "accept" },
      { at: "2026-12-13", job: "merge", tidyUpId: "c", verdict: "dismiss" },
      { at: "2026-12-13", job: "merge", tidyUpId: "d", verdict: "auto" },
    ])
    expect(rates.find((r) => r.job === "merge")).toMatchObject({ accepted: 2, dismissed: 1, auto: 1 })
    expect(rates.find((r) => r.job === "merge")!.rate).toBeCloseTo(2 / 3)
    expect(rates.find((r) => r.job === "file")!.rate).toBeNull()
    expect(formatGardenerRates(rates)).toContain("merge: 67% of 3, 1 auto")
  })
})

describe("Link job", () => {
  it("proposes a link for items on different lists sharing rare tags and a word, with the densify reason, once per pair", async () => {
    const { linkings } = await import("./link")
    const a = item("Analytical engine notes", { lists: ["l1"], tags: ["babbage", "brass"] })
    const b = item("Difference engine drawings", { lists: ["l2"], tags: ["babbage", "brass"] })
    const c = item("Unrelated", { lists: ["l3"] })
    expect(linkings([{ ...a, lists: ["l1"] }, { ...b, lists: ["l1"] }, c], none, 5)).toEqual([])
    const out = linkings([a, b, c], none, 5)
    expect(out).toHaveLength(1)
    expect([out[0]!.sourceId, out[0]!.targetId].sort()).toEqual([a.id, b.id].sort())
    expect(out[0]!.reason.length).toBeGreaterThan(0)
    expect(linkings([a, b, c], new Set([out[0]!.id]), 5).filter((x) => x.sourceId === out[0]!.sourceId)).toEqual([])
  })
})
