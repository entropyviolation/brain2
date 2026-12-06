import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { resetPhoneUndoForTests } from "@/lib/ingest/phone-undo"
import { useTaskStore } from "@/lib/task-store"
import { itemTitle } from "@/lib/item-utils"
import { getParts, getPhases } from "@/lib/operations"
import { getOperationCategories } from "@/lib/operation-types"
import { keptNotes, resetNotesForTests } from "@/lib/notes-bimby/run"
import { isDayStory } from "@/lib/recap-bimby/story"
import { looksLikePage, looksLikePaste, readNotesAsk } from "@/lib/notes-bimby/read"
import { briefTitle } from "@/lib/dump-bimby/parse"
import type { Task } from "@/lib/types"
import { readOpsAsk, readPlan } from "./read"
import { resetOpsForTests } from "./run"

const now = new Date(2026, 11, 5, 4, 59)
const later = (min: number) => new Date(now.getTime() + min * 60_000)

/** A pitch doc in the first person: numbered ideas, headings, and "then … after the meeting" in its prose. */
function pitchDoc(lead = ""): string {
  const ideas = Array.from({ length: 30 }, (_, i) =>
    `${i + 1}. THE ${["LIGHTHOUSE", "FERRY", "STORM", "KEEPER", "FOG"][i % 5]} SCENE\n\nThe crew argues about the lamp for an hour, then the fog rolls in. After the meeting they climb the stairs again. I think this one works because nobody admits the lamp was never lit.`,
  ).join("\n\n")
  return `${lead}LIGHTHOUSE FILM: THE SHOW\nI think there's a real film here. I'd shoot it like a prestige drama.\n\nACT I — THE ISLAND\n\n${ideas}\n\nACT II — THE MAINLAND\n\nThe running jokes\n\nThe recurring machinery`
}

const GOAL =
  "goal: brainstorm 50 scene ideas that i actually like, outline 10 scenes. then actually finish writing at least 1 scene, at least 3 scenes, etc etc etc then outline the whole film then write all scenes then edit pass on all for callbacks and improvements then start creating shot lists, pre-prod, planning locs, making shooting schedule, then for each scene, send the script (ideally approved by the cast by then) , do a table read, film the scenes (grouping shots by location not in order so it is easier to keep the improv flow. A lot of the scripts will be heavy on improv outlines."

function op(id: string, title: string, categories?: string[]): Task {
  return {
    id,
    description: title,
    type: "operation",
    stage: "clarified",
    createdAt: new Date(2026, 10, 1),
    completed: false,
    lists: [],
    attributes: { stage: "active", ...(categories ? { categories } : {}) },
    links: [],
  }
}

beforeEach(() => {
  resetAllStores()
  resetNotesForTests()
  resetOpsForTests()
  resetPhoneUndoForTests()
  useBimChatStore.setState({ lines: [], busy: false })
  useTaskStore.setState({ tasks: [op("op_studio", "Studio Work 2026", ["paid"]), op("op_house", "clean house")] })
})

describe("reading a line", () => {
  it("reads a create with where it goes, its name and the attach tail", () => {
    expect(readOpsAsk('create a project under studio work in operations called "Lighthouse Film" and add all this to it.')).toEqual({
      kind: "create",
      name: "Lighthouse Film",
      under: "studio work",
      attachRecent: true,
    })
    expect(readOpsAsk("make a new operation named Ferry Map")).toEqual({ kind: "create", name: "Ferry Map", attachRecent: false })
    expect(readOpsAsk("start a project")).toBeNull()
  })

  it("reads a goal and an operation prefix, and leaves BIM's own leads", () => {
    expect(readOpsAsk("goal: write it then film it")).toEqual({ kind: "plan", body: "write it then film it" })
    expect(readOpsAsk("lighthouse  film: write in the story about the broken lamp")).toEqual({ kind: "todo", prefix: "lighthouse film", what: "write in the story about the broken lamp" })
    expect(readOpsAsk("todo: buy milk")).toBeNull()
    expect(readOpsAsk("more ideas: a cameo")).toBeNull()
    expect(readOpsAsk("9:30: woke up")).toBeNull()
  })

  it("lays a then-chain out as phases with steps, and keeps a statement as a note", () => {
    const plan = readPlan(GOAL.slice("goal: ".length))
    expect(plan.phases.map((p) => p.title)).toEqual([
      "Brainstorm 50 scene ideas that I actually like",
      "Actually finish writing at least 1 scene",
      "Outline the whole film",
      "Write all scenes",
      "Edit pass on all for callbacks and improvements",
      "Start creating shot lists",
      "For each scene",
    ])
    expect(plan.phases[0]!.steps).toEqual(["Brainstorm 50 scene ideas that I actually like", "Outline 10 scenes"])
    expect(plan.phases[1]!.steps).toEqual(["Actually finish writing at least 1 scene", "At least 3 scenes"])
    expect(plan.phases[2]!.steps).toEqual([])
    expect(plan.phases[5]!.steps).toEqual(["Start creating shot lists", "Pre-prod", "Planning locs", "Making shooting schedule"])
    expect(plan.phases[6]!.steps).toEqual([
      "Send the script (ideally approved by the cast by then)",
      "Do a table read",
      "Film the scenes (grouping shots by location not in order so it is easier to keep the improv flow)",
    ])
    expect(plan.notes).toEqual(["A lot of the scripts will be heavy on improv outlines."])
  })
})

describe("a long pitch doc is a page, never a told day", () => {
  it("is a paste even when it says I more than you", () => {
    const doc = pitchDoc()
    expect(looksLikePage(doc)).toBe(true)
    expect(looksLikePaste(doc)).toBe(true)
    expect(isDayStory(doc)).toBe(false)
  })

  it("keeps a 'more ideas:' page with the lead taken off", () => {
    const ask = readNotesAsk(pitchDoc("more ideas: "))
    expect(ask?.kind).toBe("keep")
    if (ask?.kind === "keep") expect(ask.body.startsWith("LIGHTHOUSE FILM")).toBe(true)
  })

  it("still reads a short told day as a day", () => {
    expect(isDayStory("the meeting was 10 to 3, then after the meeting we walked to the pier and then got ice cream")).toBe(true)
  })
})

describe("Operations BIMBY in chat", () => {
  it("keeps both pastes, makes the operation under the parent, and puts the notes on it", async () => {
    const a = await sendToBim(pitchDoc(), now, { llm: false })
    expect(a.route).toMatch(/^NOTES · kept/)
    const b = await sendToBim(pitchDoc("more ideas: "), later(1), { llm: false })
    expect(b.route).toMatch(/^NOTES · kept/)
    expect(keptNotes()).toHaveLength(2)

    const c = await sendToBim('create a project under studio work in operations called "Lighthouse Film" and add all this to it.', later(4), { llm: false })
    expect(c.route).toBe("OPS · create · code")
    const tasks = useTaskStore.getState().tasks
    const film = tasks.find((t) => itemTitle(t) === "Lighthouse Film")!
    expect(film.type).toBe("operation")
    expect(getParts("op_studio", tasks).map((t) => t.id)).toContain(film.id)
    expect(getOperationCategories(film)).toEqual(["paid"])
    expect(film.noteLog).toHaveLength(2)
    expect(keptNotes().every((n) => n.links?.some((l) => l.targetId === film.id))).toBe(true)
    expect(c.text).toContain("Put 2 notes kept in this chat on its Notes")

    const d = await sendToBim(GOAL, later(8), { llm: false })
    expect(d.route).toBe("OPS · plan · code")
    const after = useTaskStore.getState().tasks
    const phases = getPhases(film.id, after)
    expect(phases.map(itemTitle)[0]).toBe("Brainstorm 50 scene ideas that I actually like")
    expect(phases).toHaveLength(7)
    expect(getParts(phases[5]!.id, after).map(itemTitle)).toEqual(["Start creating shot lists", "Pre-prod", "Planning locs", "Making shooting schedule"])
    expect(after.find((t) => t.id === film.id)!.noteLog?.at(-1)?.text).toBe(GOAL)

    // Saying it again adds no second set of phases.
    await sendToBim(GOAL, later(9), { llm: false })
    expect(getPhases(film.id, useTaskStore.getState().tasks)).toHaveLength(7)
  })

  it("undo right after a create takes the operation back", async () => {
    const made = await sendToBim('create a project under studio work in operations called "Lighthouse Film"', now, { llm: false })
    expect(made.route).toBe("OPS · create · code")
    expect(useTaskStore.getState().tasks.some((t) => itemTitle(t) === "Lighthouse Film")).toBe(true)
    const undone = await sendToBim("undo", later(1), { llm: false })
    expect(undone.text).toMatch(/^Undone/)
    expect(useTaskStore.getState().tasks.some((t) => itemTitle(t) === "Lighthouse Film")).toBe(false)
  })

  it("uses the operation you already have by that name", async () => {
    useTaskStore.setState({ tasks: [...useTaskStore.getState().tasks, op("op_film", "Lighthouse Film", ["computer work"])] })
    const c = await sendToBim("create a project under studio work called lighthouse film", now, { llm: false })
    expect(c.route).toBe("OPS · create · had it · code")
    const tasks = useTaskStore.getState().tasks
    expect(tasks.filter((t) => t.type === "operation" && itemTitle(t).toLowerCase() === "lighthouse film")).toHaveLength(1)
    expect(getParts("op_studio", tasks).map((t) => t.id)).toEqual(["op_film"])
  })

  it("files under a category when no operation has that name", async () => {
    await sendToBim("create a project in side quests called Ferry Map", now, { llm: false })
    const ferry = useTaskStore.getState().tasks.find((t) => itemTitle(t) === "Ferry Map")!
    expect(getOperationCategories(ferry)).toEqual(["side quests"])
  })

  it("puts a prefixed line on that operation's To do, and leaves names you don't have", async () => {
    useTaskStore.setState({ tasks: [...useTaskStore.getState().tasks, op("op_film", "Lighthouse Film")] })
    const t = await sendToBim("lighthouse  film: write in the story about the broken lamp", now, { llm: false })
    expect(t.route).toBe("OPS · todo · code")
    const tasks = useTaskStore.getState().tasks
    expect(getParts("op_film", tasks).map(itemTitle)).toEqual(["Write in the story about the broken lamp"])
    const miss = await sendToBim("ferry film: something", later(1), { llm: false })
    expect(miss.route ?? "").not.toMatch(/^OPS/)
  })

  it("leaves a goal with no operation just named to the other lanes", async () => {
    const g = await sendToBim("goal: write it then film it then cut it", now, { llm: false })
    expect(g.route ?? "").not.toMatch(/^OPS/)
  })
})

describe("a note line's brief title", () => {
  it("drops 'make a note that i want to' and cuts at the reason", () => {
    expect(briefTitle("also make a note that i want to implement that always on recording thing because this is the 2nd time today i wished i could search what a friend said")).toBe(
      "Implement that always on recording thing",
    )
  })
})
