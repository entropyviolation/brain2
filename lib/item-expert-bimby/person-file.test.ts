import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { allRelations } from "@/lib/relation-registry"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { applyProposals } from "./apply"
import { codeProposals } from "./propose"
import { askItemExpert } from "./run"
import { personFileProposals } from "./person-file"
import { linkProposals, relateFrom } from "./relate"

const NOW = new Date("2026-12-16T15:00:00")

// The shape of a biography told on a person's page: several times together, a job, a new person, and where he lives.
const SAID =
  "I've known her loosely since high school but New York in May was my first time really hanging out with her (at tao and then the nightclub and i think.2 nights in a row ? ) then she was there at 4th of July and I saw her again in nyc at the foxtide show. she lives in nyc and works as an ai recruiter. Her boyfriend is named will and lives in Greenwich"

const ada = {
  id: "ada",
  title: "Ada Lovelace",
  description: "Ada Lovelace",
  type: "person",
  stage: "list",
  createdAt: new Date("2026-01-01"),
  completed: false,
  lists: [],
} as Task

describe("a biography filed on a person", () => {
  it("keeps the note, and files each sighting, the job, and how long known", () => {
    const filed = personFileProposals(SAID, NOW)
    const seen = filed.filter((p) => p.kind === "seen")
    expect(seen.map((p) => ({ text: p.text, on: p.on, loose: p.loose ?? false }))).toEqual([
      { text: "Hung out in New York (at Tao, then the nightclub)", on: "2026-05-01", loose: true },
      { text: "There on 4th of July", on: "2026-07-04", loose: false },
      { text: "Saw them again at the Foxtide show in NYC", on: undefined, loose: false },
    ])
    expect(filed.filter((p) => p.kind === "fact").map((p) => p.text)).toEqual([
      "Works as an AI Recruiter",
      "Known loosely since high school",
    ])
  })

  beforeEach(() => resetAllStores())

  it("offers all of that on the card, and does not date the whole note to one of the days", async () => {
    const line = await askItemExpert({
      item: ada,
      thread: [],
      said: SAID,
      facts: [],
      when: null,
      now: NOW,
      model: { call: null, ladder: [] },
    })
    expect(line.by).toBe("code")
    expect(line.cites).toEqual([])
    expect(line.text).toContain("Nothing is saved until you press Apply")
    expect(line.text).toContain("Will")
    expect(line.text).toContain("NYC")
    expect(line.text).toContain("Foxtide")
    const note = line.proposals?.find((p) => p.kind === "note")
    expect(note?.on).toBeUndefined()
    expect(note?.text).toContain("ai recruiter")
    const links = line.proposals?.filter((p) => p.kind === "link") ?? []
    expect(links.map((p) => [p.ref, p.text, p.holder ?? ""])).toEqual([
      ["lives-in", "NYC", ""],
      ["partner-of", "Will", ""],
      ["lives-in", "Greenwich", "Will"],
    ])
  })

  it("writes the note, the dated sightings, the standing notes, Will, and where Will lives", () => {
    useTaskStore.getState().addTask(ada, { surface: "item-detail" })
    const who = relateFrom(ada)
    const picks = [...codeProposals(SAID), ...personFileProposals(SAID, NOW), ...linkProposals(SAID, who, [who], allRelations())]
    const res = applyProposals("ada", picks, { now: NOW })
    expect(res.ok).toBe(true)
    expect(res.message).toContain("Will")
    expect(res.message).toMatch(/no day/i)
    const tasks = useTaskStore.getState().tasks
    const page = tasks.find((t) => t.id === "ada")
    expect(page?.noteLog?.[0]).toMatchObject({ date: "2026-12-16" })
    expect(page?.noteLog?.[0]?.text).toContain("foxtide")
    expect(page?.personProfile?.interactions?.map((r) => [r.date, r.text, r.saw])).toEqual([
      ["2026-05-01", "Hung out in New York (at Tao, then the nightclub)", true],
      ["2026-07-04", "There on 4th of July", true],
    ])
    expect(page?.attributes?.notes).toBe("Works as an AI Recruiter\nKnown loosely since high school")
    const will = tasks.find((t) => t.title === "Will")
    const nyc = tasks.find((t) => t.title === "NYC")
    const greenwich = tasks.find((t) => t.title === "Greenwich")
    expect(will?.type).toBe("person")
    expect(nyc?.type).toBe("location")
    expect(greenwich?.type).toBe("location")
    expect(page?.links).toEqual([
      expect.objectContaining({ relation: "lives-in", targetId: nyc!.id }),
      expect.objectContaining({ relation: "partner-of", targetId: will!.id }),
    ])
    expect(will?.links).toEqual([expect.objectContaining({ relation: "lives-in", targetId: greenwich!.id })])
  })
})
