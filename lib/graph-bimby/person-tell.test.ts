import { describe, expect, it } from "vitest"
import { readPassing } from "@/lib/passing-bimby/parse"
import { namedPeople } from "@/lib/ingest/bim-texts"
import { findPersonTold, isTwinOf, peopleNamed, twinsOf, type PersonName } from "./person-tell"
import { buildGraphPlan } from "./plan"

const NOW = new Date(2026, 11, 1, 0, 14)

// The vault as it was on 2026-12-01: the real profile, a bare "Carl" stub, and Hugh whose middle name is Carl.
const PEOPLE: PersonName[] = [
  { id: "egc", title: "Carl Jung", names: ["Carl Jung", "Carl Jung", "Carl", "Mongoose"] },
  { id: "stub", title: "Carl", names: ["Carl"] },
  { id: "hugh", title: "Hugh Carl Friend", names: ["Hugh Carl Friend"] },
  { id: "marilyn", title: "Marilyn Monroe", names: ["Marilyn Monroe", "Marilyn"] },
  { id: "person-self", title: "self", names: ["self"] },
]

const SAID =
  "there is only one Carl, Carl Jung, my boyfriend who i met on June 6th 2021 and have been dating ever since, we were moved in together by the 4th of July that year. And we live together currently. He is the lead singer in a band called Foxtide."

describe("person-tell: a plain statement about someone you know", () => {
  it("finds Carl Jung, folds the stub, and reads every part", () => {
    const told = findPersonTold(SAID, PEOPLE, NOW)
    expect(told?.person.id).toBe("egc")
    const kinds = told!.reads.map((r) => r.kind)
    expect(kinds).toEqual(expect.arrayContaining(["relation", "met", "same", "fact"]))
    const met = told!.reads.find((r) => r.kind === "met")
    expect(met).toMatchObject({ date: "2021-06-06", estimated: false, since: true })
    const facts = told!.reads.filter((r) => r.kind === "fact").map((r) => (r as { text: string }).text)
    expect(facts).toEqual([
      "You and Carl moved in together by July 4, 2021",
      "You and Carl live together currently",
      "Carl is the lead singer in a band called Foxtide",
    ])
  })

  it("builds one card: note, date met, facts and a merge of the stub; the known relation is not proposed again", () => {
    const { plan } = buildGraphPlan(SAID, NOW, {
      subject: { id: "egc", name: "Carl Jung", person: true, names: PEOPLE[0]!.names },
      people: PEOPLE.map((p) => ({ id: p.id, name: p.title })),
      tasks: [],
      known: { relation: "boyfriend", dateMet: "2021-06-06", dateMetEstimated: true, linkedIds: [] },
      twins: [{ id: "stub", name: "Carl", detail: "1 note" }],
    })
    const kinds = plan.effects.map((e) => e.kind)
    expect(kinds).toEqual(["item-note", "met", "fact", "fact", "fact", "merge"])
    const met = plan.effects.find((e) => e.kind === "met")!
    expect(met.fields.find((f) => f.key === "estimated")?.value).toBe("no")
    const merge = plan.effects.find((e) => e.kind === "merge")!
    expect(merge.about).toEqual(["egc", "stub"])
    expect(merge.reasoning[0]).toBe("You said there is only one Carl.")
  })

  it("proposes the relation when it is new", () => {
    const { plan } = buildGraphPlan("Marilyn Monroe, my best friend, works at the bakery.", NOW, {
      subject: { id: "marilyn", name: "Marilyn Monroe", person: true, names: PEOPLE[3]!.names },
      people: [],
      tasks: [],
      known: { linkedIds: [] },
    })
    const rel = plan.effects.find((e) => e.kind === "relation")
    expect(rel?.fields.find((f) => f.key === "relation")?.value).toBe("best friend")
  })

  it("leaves questions, plans with a clock, and lines about nobody to other lanes", () => {
    expect(findPersonTold("who is the other carl? describe both of them", PEOPLE, NOW)).toBeNull()
    expect(findPersonTold("Carl is coming home at 5pm", PEOPLE, NOW)).toBeNull()
    expect(findPersonTold("Saw Carl at the show yesterday", PEOPLE, NOW)).toBeNull()
    expect(findPersonTold("I need to buy Carl birkenstocks", PEOPLE, NOW)).toBeNull()
    expect(findPersonTold("my boyfriend is the best", PEOPLE, NOW)).toBeNull()
  })

  it("twins: the stub is Carl's twin; Hugh Carl Friend and self are not", () => {
    expect(isTwinOf(PEOPLE[1]!, PEOPLE[0]!)).toBe(true)
    expect(isTwinOf(PEOPLE[0]!, PEOPLE[1]!)).toBe(false)
    expect(twinsOf(PEOPLE[0]!, PEOPLE).map((p) => p.id)).toEqual(["stub"])
    expect(peopleNamed("what was carl texting me about", PEOPLE).map((p) => p.id)).toEqual(["egc"])
  })
})

describe("retrieval after the fix", () => {
  it("the Texts BIMBY no longer asks which Carl", () => {
    const people = PEOPLE.map((p) => ({ ...p, handles: p.id === "egc" ? ["+16192515621"] : [] }))
    expect(namedPeople(people, "what was carl texting me about today").map((p) => p.id)).toEqual(["egc"])
  })

  it("the Passing BIMBY no longer reads the 'ah' of Carl as an hour", () => {
    expect(readPassing(SAID, NOW).filter((n) => n.kind === "activity")).toEqual([])
  })
})

describe("the person page the chat lane reads", () => {
  it("says who they are to you, when you met, and the standing facts", async () => {
    const { personPage } = await import("@/lib/bim-flow/store-snapshot")
    const page = personPage({
      id: "egc",
      title: "Carl Jung",
      personProfile: { fullName: "Carl Gustav Jung", nicknames: ["Carl"], relation: "boyfriend", dateMet: "2021-06-06" },
      attributes: { notes: "You and Carl live together currently\nCarl is the lead singer in a band called Foxtide" },
    } as never)
    expect(page).toEqual([
      "Carl Jung is your boyfriend.",
      "Full name: Carl Gustav Jung.",
      "Also called: Carl.",
      "You met on 2021-06-06.",
      "You and Carl live together currently",
      "Carl is the lead singer in a band called Foxtide",
    ])
  })
})
