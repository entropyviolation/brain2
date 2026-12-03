import { describe, expect, it, beforeEach } from "vitest"
import type { Goal, List, Task } from "@/lib/types"
import { keepChoices, keeperDraft, keeperOf, keepRole, keepsLine, keepsOf, withKeep, withoutKeep } from "./keeper"
import { areaItemIds, areaLines, readArea, type AreaVault } from "./read"
import { emptyBindings } from "./sanitize"
import { useGeniusesStore } from "./store"
import { starterGeniuses } from "./starters"
import type { Genius, GeniusTalk } from "./types"
import { checkVisit, lastTalkAt, newsSince, openingLine, scriptedVisit, visit, visitPrompt, VISIT_TURNS } from "./visit"
import { geniusContext } from "./run"

const NOW = new Date("2026-12-02T18:00:00Z")
const task = (id: string, extra: Partial<Task> = {}): Task => ({ id, title: id, lists: [], completed: false, stage: "list", ...extra }) as unknown as Task

/** An Operation with a phase, a part under the phase, a step on its own list, and an unrelated item. */
const tasks: Task[] = [
  task("kitchen", { title: "Kitchen remodel", type: "operation", attributes: { mission: "A kitchen we cook in", stage: "active" } } as Partial<Task>),
  task("phase", { title: "Demolition", links: [{ relation: "phase-of", targetId: "kitchen" }] } as Partial<Task>),
  task("tiles", { title: "Pick tiles", links: [{ relation: "part-of", targetId: "phase" }], createdAt: new Date("2026-12-01T10:00:00Z") } as Partial<Task>),
  task("quote", { title: "Call for a quote", lists: ["op-list-kitchen"], completed: true, completedDate: new Date("2026-12-01T12:00:00Z") } as Partial<Task>),
  task("album", { title: "Album" }),
  task("mix", { title: "Mix track 2", parentTaskId: "album" } as Partial<Task>),
  task("stray", { title: "Buy socks" }),
  task("hidden", { title: "Secret op", type: "operation", secret: true } as Partial<Task>),
]

const vault: AreaVault = {
  tasks,
  lists: [{ id: "reading", name: "Reading" } as List],
  habits: [{ id: "h1", name: "Water" }] as AreaVault["habits"],
  weeklyData: {},
  goals: [{ id: "g1", title: "Run 100 km", current: 3, target: 100, completed: false } as unknown as Goal],
  objectives: [],
  now: NOW,
}

const keeper = (b: Partial<Genius["bindings"]>, extra: Partial<Genius> = {}): Genius => ({
  id: "pip",
  name: "Pip",
  animalId: "pack-pip",
  area: "Kitchen remodel",
  charter: "",
  bindings: { ...emptyBindings(), ...b },
  notes: [],
  origin: "operation",
  status: "active",
  createdAt: NOW.toISOString(),
  ...extra,
})

describe("keepers", () => {
  it("lists what can be kept: operations, project items, lists, goals, habits; never secret or done", () => {
    const kinds = keepChoices(vault).map((c) => `${c.kind}:${c.id}`)
    expect(kinds).toEqual(["operation:kitchen", "item:album", "list:reading", "goal:g1", "habit:h1"])
    const withVirtual = keepChoices({ ...vault, lists: [...vault.lists, { id: "na-smart-completed", name: "Completed" } as List] })
    expect(withVirtual.some((c) => c.id === "na-smart-completed")).toBe(false)
  })
  it("an Operation's area is its parts (under phases too) and its to-do list, not the operation itself", () => {
    const g = keeper({ rootItemIds: ["kitchen"] })
    expect([...areaItemIds(g, tasks)].sort()).toEqual(["quote", "tiles"])
    const read = readArea(g, vault)
    expect(read.operations).toEqual([{ id: "kitchen", title: "Kitchen remodel", mission: "A kitchen we cook in", stage: "active" }])
    expect(areaLines(read)).toContain("OPERATION: Kitchen remodel (stage: active); mission: A kitchen we cook in")
  })
  it("names what it keeps, and says which kind of keeper it is", () => {
    const g = keeper({ rootItemIds: ["kitchen", "album"], listIds: ["reading"] })
    expect(keepsLine(keepsOf(g, vault))).toBe("You keep: the operation “Kitchen remodel”, the project “Album”, the list “Reading”.")
    expect(keepRole("operation")).toMatch(/week after week/)
    expect(keepRole("project")).toMatch(/finish line/)
  })
  it("a draft keeper is named after its card and its area after the thing; the charter is left to you", () => {
    const d = keeperDraft({ target: { kind: "item", id: "album" }, title: "Album", animalId: "pack-pip", faceName: "Pip the hyrax" })
    expect(d).toMatchObject({ name: "Pip the hyrax", area: "Album", charter: "", origin: "project" })
    expect(d.bindings.rootItemIds).toEqual(["album"])
  })
  it("adds and drops one keep without touching the others", () => {
    const b = withKeep(emptyBindings(), { kind: "habit", id: "h1" })
    expect(withKeep(b, { kind: "habit", id: "h1" })).toBe(b)
    expect(withoutKeep(withKeep(b, { kind: "list", id: "reading" }), { kind: "habit", id: "h1" })).toMatchObject({ habitIds: [], listIds: ["reading"] })
  })
  it("finds the keeper, active first; a retired one keeps nothing", () => {
    const a = keeper({ habitIds: ["h1"] }, { id: "a", status: "resting" })
    const b = keeper({ habitIds: ["h1"] }, { id: "b" })
    const c = keeper({ habitIds: ["h1"] }, { id: "c", status: "retired" })
    expect(keeperOf([a, b], { kind: "habit", id: "h1" })?.id).toBe("b")
    expect(keeperOf([c], { kind: "habit", id: "h1" })).toBeNull()
  })
})

describe("makeKeeper (store)", () => {
  beforeEach(() => useGeniusesStore.setState({ geniuses: starterGeniuses(NOW.toISOString()), talks: [], meetings: [] }))

  it("a card that is not a genius becomes a keeper; a second keep joins it; one keeper per thing", () => {
    const s = useGeniusesStore.getState()
    const first = s.makeKeeper({ animalId: "pack-pip", faceName: "Pip", target: { kind: "operation", id: "kitchen" }, title: "Kitchen remodel" })
    expect(first.created).toBe(true)
    const pip = useGeniusesStore.getState().geniuses.find((g) => g.id === first.geniusId)!
    expect(pip).toMatchObject({ name: "Pip", animalId: "pack-pip", area: "Kitchen remodel", origin: "operation" })
    const again = s.makeKeeper({ animalId: "pack-pip", faceName: "Pip", target: { kind: "list", id: "reading" }, title: "Reading" })
    expect(again).toMatchObject({ geniusId: first.geniusId, created: false })
    s.makeKeeper({ animalId: "pack-ola", faceName: "Ola", target: { kind: "list", id: "reading" }, title: "Reading" })
    const after = useGeniusesStore.getState().geniuses
    expect(after.find((g) => g.id === first.geniusId)!.bindings).toMatchObject({ rootItemIds: ["kitchen"], listIds: [] })
    expect(keeperOf(after, { kind: "list", id: "reading" })?.name).toBe("Ola")
  })
})

describe("visits", () => {
  const g = keeper({ rootItemIds: ["kitchen"] })
  const ctx = () => geniusContext({ genius: g, vault, talks: [], meetings: [], names: {}, faceName: "Little Rock Hyrax" })

  it("news since the last talk: done and added in the area only", () => {
    const n = newsSince(g, vault, "2026-11-30T00:00:00Z")
    expect(n).toMatchObject({ sinceDays: 2, done: ["Call for a quote"], added: ["Pick tiles"] })
    expect(newsSince(g, vault, "2026-12-02T00:00:00Z")).toMatchObject({ done: [], added: [] })
  })
  it("the last talk is the newest line with this genius, of either kind", () => {
    const talks = [
      { id: "a", geniusId: "pip", kind: "mission", startedAt: "2026-11-20T00:00:00Z", task: "x", taskId: null, outcome: "accepted", lines: [{ at: "2026-11-21T00:00:00Z", who: "you", text: "ok" }] },
      { id: "b", geniusId: "pip", kind: "visit", startedAt: "2026-11-25T00:00:00Z", task: "a visit", taskId: null, outcome: "ended", lines: [{ at: "2026-11-25T01:00:00Z", who: "you", text: "hi" }] },
      { id: "c", geniusId: "other", kind: "visit", startedAt: "2026-12-01T00:00:00Z", task: "a visit", taskId: null, outcome: "ended", lines: [{ at: "2026-12-01T00:00:00Z", who: "you", text: "hi" }] },
    ] as GeniusTalk[]
    expect(lastTalkAt("pip", talks)).toBe("2026-11-25T01:00:00Z")
    expect(lastTalkAt("pip", talks, "b")).toBe("2026-11-21T00:00:00Z")
  })
  it("opens with what was done, then what is new, from code", () => {
    const read = readArea(g, vault)
    expect(openingLine(g, read, newsSince(g, vault, "2026-11-30T00:00:00Z"))).toBe("One step done in Kitchen remodel since we last talked: “Call for a quote”. 1 still open.")
    expect(openingLine(g, read, { since: "x", sinceDays: 1, done: [], added: ["Pick tiles"] })).toBe("Something new in Kitchen remodel: “Pick tiles”. 1 still open.")
    expect(openingLine(keeper({}), readArea(keeper({}), vault), { since: null, sinceDays: null, done: [], added: [] })).toMatch(/keep nothing yet/)
  })
  it("the visit prompt carries what it keeps, its role and the news", () => {
    const p = visitPrompt(ctx(), newsSince(g, vault, null), { lines: [] }, "how is it going?")
    expect(p.system).toContain("You keep: the operation “Kitchen remodel”.")
    expect(p.system).toContain("week after week")
    expect(p.user).toContain("DONE SINCE: Call for a quote")
    expect(p.user).toContain('THEY SAY NOW: "how is it going?"')
    expect(p.system).not.toMatch(/\{\{\w+\}\}/)
    expect(p.user).not.toMatch(/\{\{\w+\}\}/)
  })
  it("keeps a suggestion only when it is an open step in the area; refuses shame", () => {
    const read = readArea(g, vault)
    const ok = checkVisit({ line: "Tiles are fun. Want to pick some?", suggest: "pick tiles" }, read)
    expect(ok).toEqual({ ok: true, value: { line: "Tiles are fun. Want to pick some?", suggest: "Pick tiles", suggestId: "tiles" } })
    expect(checkVisit({ line: "Sure.", suggest: "Buy socks" }, read)).toEqual({ ok: true, value: { line: "Sure." } })
    expect(checkVisit({ line: "You are lazy." }, read)).toEqual({ ok: false, why: "shame or pressure words" })
  })
  it("the script answers a question with the top open step, and says goodbye on the last turn", () => {
    const read = readArea(g, vault)
    expect(scriptedVisit({ turn: 1, said: "what should I do?", read, area: g.area })).toMatchObject({ suggestId: read.open[0]!.id })
    expect(scriptedVisit({ turn: VISIT_TURNS, said: "hm", read, area: g.area }).line).toMatch(/Come by again/)
    expect(scriptedVisit({ turn: 1, said: "tomorrow maybe", read, area: g.area }).line).toBe("Then I will look for you tomorrow.")
  })
  it("a model answer passes through; a bad one falls back to the script", async () => {
    const news = newsSince(g, vault, null)
    const good = await visit({ context: ctx(), news, talk: { lines: [] }, said: "hi", run: { call: async () => ({ line: "Hello! The quote call is done." }), ladder: ["m"] } as never })
    expect(good).toMatchObject({ by: "model", value: { line: "Hello! The quote call is done." } })
    const off = await visit({ context: ctx(), news, talk: { lines: [] }, said: "hi", run: { call: null, ladder: [] } })
    expect(off).toMatchObject({ by: "script", why: "model off" })
  })
})
