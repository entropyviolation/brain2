import { describe, expect, it } from "vitest"
import type { Task } from "@/lib/types"
import { checkReply, expertPrompt, scriptAnswer, starterQuestions } from "./ask"
import { factSheet, itemFacts } from "./facts"
import { askItemExpert } from "./run"

const book = {
  id: "book-1",
  title: "Cybernetics",
  description: "Cybernetics",
  type: "item",
  stage: "list",
  completed: false,
  createdAt: new Date("2026-11-01T10:00:00Z"),
  lists: ["l1"],
  tags: ["demo"],
  itemAttributeDefinitions: [
    { id: "author", name: "Author", type: "text" },
    { id: "price", name: "Price", type: "number" },
    { id: "lent", name: "Lent out", type: "boolean" },
  ],
  attributes: { author: "Norbert Wiener", price: 18.95, lent: false },
  noteLog: [
    { id: "n1", date: "2026-11-20", text: "Chapter on feedback loops, read twice." },
    { id: "n2", date: "2026-11-28", text: "Ada Lovelace would have liked the notation." },
  ],
  links: [{ id: "k1", relation: "related-to", targetId: "other" }],
} as unknown as Task

const other = { id: "other", title: "Control theory notes", description: "Control theory notes", lists: [], createdAt: new Date() } as unknown as Task

const src = { lists: [{ id: "l1", name: "Attribute Demo" }], types: [], tasks: [book, other], history: ["Nov 28 — Author set"] }

describe("item expert facts", () => {
  it("reads every tab into numbered facts", () => {
    const facts = itemFacts(book, src)
    const byId = Object.fromEntries(facts.map((f) => [f.id, f]))
    expect(byId.I1!.text).toBe("Cybernetics")
    expect(facts.find((f) => f.label === "Author")!.text).toBe("Norbert Wiener")
    expect(facts.find((f) => f.label === "Lent out")!.text).toBe("no")
    expect(facts.find((f) => f.section === "Lists")!.text).toBe("Attribute Demo")
    expect(facts.filter((f) => f.section === "Notes")[0]!.label).toBe("2026-11-28")
    expect(facts.some((f) => f.section === "Links" && f.text.includes("Control theory notes"))).toBe(true)
    expect(facts.some((f) => f.section === "History")).toBe(true)
  })

  it("cuts history before attributes when the sheet is too long", () => {
    const facts = itemFacts(book, { ...src, history: Array.from({ length: 50 }, (_, i) => `line ${i} `.repeat(10)) })
    const sheet = factSheet(facts, 900)
    expect(sheet.length).toBeLessThanOrEqual(900)
    expect(sheet).toContain("Norbert Wiener")
  })
})

const album = {
  id: "album-1",
  title: "Finish the demo album",
  description: "Finish the demo album",
  type: "task",
  stage: "scheduled",
  completed: false,
  createdAt: new Date("2026-10-04T12:00:00"),
  scheduledDate: new Date("2026-12-02T12:00:00"),
  lists: [],
  urgency: 4,
  why: "Marilyn Monroe asked for it",
  daysPushed: 3,
  priorityLog: [{ at: "2026-12-01T09:00:00Z", dayKey: "2026-12-01", kind: "set", reasoning: "it pays" }],
  dependencies: ["other"],
  estimatedDuration: 120,
  timeLogs: [{ id: "t1", date: "2026-11-30", startTime: "10:00", endTime: "10:45", durationMinutes: 45, stepId: "s3", notes: "carvings fixed" }],
  subtasks: [
    {
      id: "s1",
      description: "Cover design",
      completed: false,
      subtasks: [
        { id: "s2", description: "Insert", completed: false, subtasks: [{ id: "s3", description: "fix signature carvings", completed: true }, { id: "s4", description: "export and upload", completed: false, estimatedDuration: 30 }] },
      ],
    },
    { id: "s5", description: "Disc", completed: true },
  ],
  someNewField: { mood: "calm", ok: true },
} as unknown as Task

describe("item expert sees everything", () => {
  const facts = itemFacts(album, { lists: [], types: [], tasks: [album, other], history: [] })
  const text = facts.map((f) => `${f.section}|${f.label}|${f.text}`).join("\n")

  it("reads the step tree with paths and a summary", () => {
    expect(text).toContain("Steps|Cover design > Insert|[open] export and upload — estimate 30 min")
    expect(text).toContain("Steps|Cover design > Insert|[done] fix signature carvings")
    expect(facts.find((f) => f.label === "All steps")!.text).toContain("5 steps, 2 done, 3 open")
    expect(facts.find((f) => f.label === "All steps")!.text).toContain("export and upload")
  })

  it("reads plan, needs, time and unknown fields", () => {
    expect(text).toContain("Plan|urgency|4")
    expect(text).toContain("Plan|Pushed|pushed forward 3 days")
    expect(text).toContain("starred: it pays")
    expect(text).toContain("Item|Why|Marilyn Monroe asked for it")
    expect(text).toContain('Needs|Depends on|"Control theory notes"')
    expect(text).toContain('45 min — on step "fix signature carvings" · carvings fixed')
    expect(text).toContain("Other|some new field|mood: calm, ok: yes")
  })

  it("keeps the steps when the question is about steps and says what it left out", () => {
    const many = [...facts, ...Array.from({ length: 80 }, (_, i) => ({ id: `H${i + 1}`, section: "History" as const, label: "History", text: `line ${i} `.repeat(8) }))]
    const sheet = factSheet(many, 1800, "what are the steps")
    expect(sheet).toContain("export and upload")
    expect(sheet).toMatch(/more facts left out for space: \d+ history/)
    expect(sheet.length).toBeLessThanOrEqual(1800)
  })
})

describe("item expert answers", () => {
  const facts = itemFacts(book, src)

  it("keeps only cited ids it knows", () => {
    const authorId = facts.find((f) => f.label === "Author")!.id
    const c = checkReply({ thought: "t", answer: "Norbert Wiener.", cites: [authorId.toLowerCase(), "Z9"] }, facts)
    expect(c.ok && c.value.cites).toEqual([authorId])
    expect(checkReply({ answer: "" }, facts).ok).toBe(false)
  })

  it("answers from code by shared words when the model is off", async () => {
    const reply = await askItemExpert({ item: book, thread: [], said: "who is the author?", facts, model: { call: null, ladder: [] } })
    expect(reply.by).toBe("code")
    expect(reply.text).toContain("Norbert Wiener")
    expect(scriptAnswer("Cybernetics", facts, "zzz").answer).toContain("Here is what I have on Cybernetics")
  })

  it("uses the model reply and falls back when it is bad", async () => {
    const good = await askItemExpert({
      item: book,
      thread: [],
      said: "price?",
      facts,
      model: { call: async () => ({ thought: "Price attribute.", answer: "$18.95", cites: ["A2"] }), ladder: ["m"] },
    })
    expect(good).toMatchObject({ by: "model", text: "$18.95", cites: ["A2"], model: "m" })
    const bad = await askItemExpert({ item: book, thread: [], said: "price?", facts, model: { call: async () => ({}), ladder: ["m"] } })
    expect(bad.by).toBe("code")
    expect(bad.thought).toContain("m: empty answer")
  })

  it("puts the facts and the thread in the prompt", () => {
    const p = expertPrompt("Cybernetics", facts, [{ who: "you", text: "hi", at: "" }], "and the notes?")
    expect(p.user).toContain("Norbert Wiener")
    expect(p.user).toContain("Person: hi")
    expect(p.user.endsWith("Person: and the notes?")).toBe(true)
    expect(starterQuestions(facts)).toContain("What have I noted about it?")
  })
})

const BIO =
  "I've known her loosely since high school but New York in May was my first time really hanging out with her (at tao and then the nightclub and i think.2 nights in a row ? ) then she was there at 4th of July and I saw her again in nyc at the foxtide show. she lives in nyc and works as an ai recruiter. Her boyfriend is named will and lives in Greenwich"

const friend = {
  id: "ada",
  title: "Ada Lovelace",
  description: "Ada Lovelace",
  type: "person",
  stage: "list",
  createdAt: new Date("2026-01-01"),
  completed: false,
  lists: [],
  personProfile: {
    interactions: [
      { id: "pi-1", date: "2026-05-01", text: "Hung out in New York (at Tao, then the nightclub)", saw: true },
      { id: "pi-2", date: "2026-07-04", text: "There on 4th of July", saw: true },
    ],
  },
  noteLog: [
    { id: "n1", date: "2026-12-16", time: "23:50", text: BIO },
    { id: "n2", date: "2026-07-04", text: BIO },
  ],
} as unknown as Task

describe("how many times have we hung out", () => {
  const facts = itemFacts(friend, { lists: [], types: [], tasks: [friend], history: [] })
  const now = new Date("2026-12-16T23:50:00")

  it("keeps each saved sighting as its own line", () => {
    expect(facts.filter((f) => f.section === "Seen").map((f) => `${f.label}: ${f.text}`)).toEqual([
      "2026-05-01: Hung out in New York (at Tao, then the nightclub)",
      "2026-07-04: There on 4th of July",
    ])
  })

  it("counts the saved days and the undated show in the note, once", async () => {
    let called = false
    const reply = await askItemExpert({
      item: friend,
      thread: [],
      said: "how many times have we ever hung out?",
      facts,
      now,
      model: {
        call: async () => {
          called = true
          return { thought: "paste", answer: BIO, cites: ["N1"] }
        },
        ladder: ["m"],
      },
    })
    expect(called).toBe(false)
    expect(reply.by).toBe("code")
    expect(reply.text).toBe(
      [
        `You saw Ada Lovelace 3 times.`,
        "On May 1, 2026: Hung out in New York (at Tao, then the nightclub).",
        "On Jul 4, 2026: There on 4th of July.",
        "On a day not saved: Saw them again at the Foxtide show in NYC.",
      ].join("\n"),
    )
    expect(reply.text).not.toContain("boyfriend")
    expect(starterQuestions(facts)).toContain("How many times have we hung out?")
  })

  it("names the latest saved day", () => {
    const reply = scriptAnswer("Ada Lovelace", facts, "when did we last hang out?", { person: true, now })
    expect(reply.answer).toContain("The last time you saw Ada Lovelace was Jul 4, 2026: There on 4th of July.")
    expect(reply.answer).toContain("Also saved with no day: Saw them again at the Foxtide show in NYC.")
  })

  it("says who someone is, and their last text, in plain sentences (2026-12-21)", () => {
    const who = scriptAnswer("Ada Lovelace", facts, `who is Ada Lovelace?`, { person: true, now })
    expect(who.answer).toContain(`You last saw Ada Lovelace on Jul 4, 2026.`)
    expect(who.answer).not.toMatch(/^Title:|\nType:/m)
    const texts = [
      ...facts,
      { id: "M1", section: "Texts" as const, label: "Count", text: `In the last 365 days, Ada Lovelace texted you 4 times. You texted Ada Lovelace 2 times.` },
      { id: "M2", section: "Texts" as const, label: "Often", text: "Words that come up most in the direct texts: show (3)." },
      { id: "M3", section: "Texts" as const, label: `2026-12-01 from Ada Lovelace`, text: "see you at the show" },
      { id: "M4", section: "Texts" as const, label: "2026-12-10 from you", text: "running late" },
    ]
    expect(scriptAnswer("Ada Lovelace", texts, "what was the last text?").answer).toBe(`You sent the last text to Ada Lovelace, on Dec 10, 2026: "running late"`)
    expect(scriptAnswer("Ada Lovelace", texts, "how many times have they texted me?").answer).toBe(texts.find((f) => f.id === "M1")!.text)
  })
})
