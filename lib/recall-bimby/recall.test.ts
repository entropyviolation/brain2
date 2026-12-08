import { describe, expect, it } from "vitest"
import type { Task } from "@/lib/types"
import { readRecallAsk } from "./parse"
import { gatherRecall, sentences, type RecallSource } from "./gather"
import { RECALL_KINDS } from "./kinds"
import { chatSources, taskSources, tryRecall } from "./run"
import { readKitchen } from "@/lib/kitchen-bimby/parse"

const merch = RECALL_KINDS.find((k) => k.id === "merch")!
const now = new Date("2026-12-07T20:00:00")

const src = (id: string, text: string, at: string, extra: Partial<RecallSource> = {}): RecallSource => ({
  id,
  where: "log",
  at: new Date(at),
  text,
  ...extra,
})

const task = (id: string, title: string, at: string, extra: Partial<Task> = {}): Task =>
  ({ id, title, description: title, createdAt: new Date(at), lists: [], type: "item", completed: false, stage: "list", ...extra }) as unknown as Task

describe("readRecallAsk", () => {
  it("reads the kind and the topic", () => {
    const a = readRecallAsk("what were all the merch pieces I was ever thinking about making for moth parade?")
    expect(a?.kind.id).toBe("merch")
    expect(a?.topic).toBe("moth parade")
    expect(readRecallAsk("what are all my Ada merch ideas?")?.topic).toBe("Ada")
    expect(readRecallAsk("list every merch idea")?.topic).toBeNull()
  })

  it("leaves other lines alone", () => {
    expect(readRecallAsk("what was I thinking of cooking?")).toBeNull()
    expect(readRecallAsk("merch items needed: lighter, hoodies")).toBeNull()
    expect(readRecallAsk("been working on merch for a while")).toBeNull()
    expect(readRecallAsk("what are big expensive things i want?")).toBeNull()
  })

  it("the kitchen still reads cooking recall, which the recall lane leaves to it", () => {
    expect(readKitchen("what was I thinking of making?")?.kind).toBe("recall")
  })
})

describe("sentences", () => {
  it("does not split inside a price", () => {
    expect(sentences("plush base 3.75. they charge 20")).toEqual(["plush base 3.75.", "they charge 20"])
  })
})

describe("gatherRecall", () => {
  it("takes every part of a list said after the kind, known or not", () => {
    const r = gatherRecall(merch, "Moth Parade", [src("a", "New merch designs (moonface, other shirts, hoodie, tote, etc etc lighter)", "2026-10-06T12:00")])
    const names = r.pieces.map((p) => p.name)
    expect(names).toEqual(expect.arrayContaining(["T-shirts", "Hoodies", "Tote bags", "Lighters", "Moonface"]))
    expect(r.pieces.find((p) => p.name === "Moonface")?.group).toBe("Named in a merch list")
  })

  it("reads the sentence on each side of a merch sentence, and the topic's sure words close to its name", () => {
    const r = gatherRecall(merch, "Moth Parade", [
      src("b", "Ada wants the merch design menu today. Need to ask about custom bandana cost. Also fed the cat. " + "Then a long walk to the park and back, slow, with a stop for coffee on the corner. ".repeat(4) + "Bought a lighter for the stove.", "2026-11-30T12:00"),
      src("c", "Moth Parade poster (old, big fun)", "2026-10-23T12:00", { where: "item" }),
      src("d", "hang back up postcards and photos, clean up the record console, hang up moth parade stuff", "2026-11-24T12:00", { where: "to-do" }),
    ])
    const names = r.pieces.map((p) => p.name)
    expect(names).toContain("Bandanas")
    expect(names).toContain("Posters")
    // Not near the merch sentence, and a weak word alone.
    expect(names).not.toContain("Lighters")
    // "postcards" is far from the topic's name in a cleaning to-do.
    expect(names).not.toContain("Postcards")
  })

  it("an item on a list named for the kind counts whole", () => {
    const r = gatherRecall(merch, "Moth Parade", [src("e", "beanie, scarf, disposable camera", "2026-12-07T12:00", { where: "item", lists: ["merch items needed"] })])
    expect(r.pieces.map((p) => p.name)).toEqual(expect.arrayContaining(["Beanies", "Scarves", "Disposable cameras"]))
  })

  it("the same words in two places are one mention, and a paste gives no pieces but its list", () => {
    const r = gatherRecall(merch, null, [
      src("f", "merch items needed: hoodies, tech deck", "2026-12-07T12:00", { where: "BIM chat" }),
      src("g", "hoodies, tech deck", "2026-12-07T12:00", { where: "item" }),
      src("h", "The band argues for hours over a new shirt design at the merch table.", "2026-12-05T12:00", { pasted: true }),
    ])
    expect(r.pieces.find((p) => p.name === "Hoodies")?.mentions).toHaveLength(1)
    expect(r.pieces.map((p) => p.name)).not.toContain("T-shirts")
    expect(r.notes).toHaveLength(0)
  })

  it("keeps merch lines that name no piece as notes, but not questions or shell lines", () => {
    const r = gatherRecall(merch, null, [
      src("i", "making a merch menu site now to show the designs", "2026-12-07T12:00"),
      src("j", "how do i run the merch menu", "2026-12-07T12:00"),
      src("k", "cd ~/merch-menu && npm start", "2026-12-07T12:00"),
    ])
    expect(r.notes.map((n) => n.quote)).toEqual(["making a merch menu site now to show the designs"])
  })

  it("does not read the shell's cd as a CD", () => {
    const r = gatherRecall(merch, "Moth Parade", [src("l", "cd /Users/ada/moth-parade-merch && npm start", "2026-12-07T12:00")])
    expect(r.pieces).toHaveLength(0)
  })
})

describe("tryRecall", () => {
  const tasks = [
    task("t1", "New merch designs (moonface, other shirts, hoodie, tote)", "2026-10-06T12:00", { type: "task" }),
    task("t2", "Moth Parade poster (old, big fun)", "2026-10-23T12:00"),
    task("t3", "lighter, beanie, babytees", "2026-12-07T12:00", { lists: ["l1"] }),
    task("doc_daylog_2026-12-07", "DAY LOG", "2026-12-07T12:00", { type: "note", body: "<p>merch items needed: jersey</p>" }),
    task("t4", "Carl Jung book", "2026-10-01T12:00"),
  ]
  const deps = {
    tasks: () => tasks,
    lists: () => [{ id: "l1", name: "merch items needed" }],
    chat: () => [
      { id: "c1", at: "2026-12-05T08:00:00Z", text: "Add to that *help Ada with pr boxes *merch menu *make postcards *make tour book", who: "you" },
      { id: "c2", at: "2026-12-07T08:00:00Z", text: "what were all the merch pieces I was ever thinking about making for moth parade?", who: "you" },
    ],
  }

  it("answers from items, lists and chat, grouped, with numbered sources", () => {
    const r = tryRecall("what were all the merch pieces I was ever thinking about making for moth parade?", deps, now)!
    expect(r.route).toMatch(/^RECALL · merch · \d+ · code$/)
    expect(r.text).toMatch(/^Moth parade merch you have thought about making: \d+ pieces/)
    for (const name of ["Hoodies", "Tote bags", "Posters", "Baby tees", "Beanies", "Lighters", "Postcards", "Tour book", "PR boxes", "Moonface"]) expect(r.text).toContain(`• ${name} ·`)
    expect(r.text).toContain("APPAREL")
    expect(r.text).toContain("WHERE YOU SAID IT")
    expect(r.text).toMatch(/\[1\] Oct 6 · to-do: “New merch designs/)
    // The Day Log only repeats the rest, and the question is not its own source.
    expect(r.text).not.toContain("Jerseys")
    expect(r.evidence.some((e) => e.includes("what were all"))).toBe(false)
    expect(r.evidence.length).toBeGreaterThan(5)
  })

  it("says so when nothing names the topic or the kind", () => {
    const r = tryRecall("list every merch idea for Lynn Margulis", { tasks: () => [tasks[4]!], lists: () => [], chat: () => [] }, now)!
    expect(r.text).toMatch(/found nothing that names Lynn Margulis or merch/)
  })

  it("is null for a line that is not a recall question", () => {
    expect(tryRecall("hoodie mockups done", deps, now)).toBeNull()
  })
})

describe("sources", () => {
  it("reads notes, dated notes, doc bodies and list names; marks Notes BIMBY pages as pasted", () => {
    const [s] = taskSources([task("x", "Ada", "2026-10-01T12:00", { notes: "merch idea: koozie", noteLog: [{ id: "n", date: "2026-10-02", text: "also stickers" }] } as Partial<Task>)], [])
    expect(s!.text).toContain("koozie")
    expect(s!.text).toContain("stickers")
    const [p] = taskSources([task("doc_note_abc", "Pasted", "2026-10-01T12:00", { type: "note", body: "<p>merch</p>" } as Partial<Task>)], [])
    expect(p!.pasted).toBe(true)
    expect(chatSources([{ id: "q", at: "2026-12-07", text: "list every merch idea" }])).toHaveLength(0)
  })
})
