import { describe, expect, it } from "vitest"
import { buildEntityIndex, describeLinks, linkEntities, linkText, normalizeWord } from "./entity-link"
import type { VaultSnapshot } from "./vault-search"

const snap: VaultSnapshot = {
  items: [
    { id: "i1", title: "Garlic confit", listIds: ["cook"] },
    { id: "i2", title: "Macbook charger brick", listIds: ["needed"] },
    { id: "i3", title: "garlic fan account", listIds: ["ig"] },
    { id: "p1", title: "Carl Jung", type: "person", listIds: ["cook"] },
    { id: "p2", title: "Carl Sagan", type: "person", listIds: [] },
    { id: "p3", title: "Hedy Reed", type: "person", listIds: [] },
  ],
  lists: [
    { id: "cook", name: "cook" },
    { id: "needed", name: "Needed" },
    { id: "ig", name: "People who follow me on Instagram" },
  ],
  habits: [{ id: "h1", title: "Go outside" }],
  scopes: [{ id: "activity", name: "Activity", pens: [{ id: "a1", name: "cooking" }, { id: "a2", name: "walking" }] }],
  skipListIds: new Set(["ig"]),
  people: [
    { id: "p1", title: "Carl Jung", names: ["Carl Jung", "Carl J"] },
    { id: "p2", title: "Carl Sagan", names: ["Carl Sagan"] },
    { id: "p3", title: "Hedy Reed", names: ["Hedy Reed", "Lex"] },
  ],
}

describe("entity linking", () => {
  it("folds plurals and possessives", () => {
    expect(normalizeWord("Carl's")).toBe("carl")
    expect(normalizeWord("pens")).toBe("pen")
    expect(normalizeWord("glass")).toBe("glass")
  })

  it("links a topic by its longest name, and a person by a nickname", () => {
    const out = linkText(snap, "made garlic confit with Lex")
    const confit = out.find((m) => m.text === "garlic confit")!
    expect(confit.status).toBe("linked")
    expect(confit.best?.label).toBe("Garlic confit")
    expect(confit.kind).toBe("topic")
    const lex = out.find((m) => m.text === "Lex")!
    expect(lex.best?.label).toBe("Hedy Reed")
    expect(lex.kind).toBe("person")
  })

  it("links a pen and a habit as topics", () => {
    const out = linkText(snap, "cooking now, then go outside")
    expect(out.map((m) => m.best?.sub)).toEqual(["pen", "habit"])
  })

  it("returns both people when one first name fits two", () => {
    const out = linkText(snap, "called Carl")
    expect(out).toHaveLength(1)
    expect(out[0]!.status).toBe("ambiguous")
    expect(out[0]!.candidates.map((c) => c.label).sort()).toEqual(["Carl Jung", "Carl Sagan"])
  })

  it("lets a full name beat a shared first name", () => {
    const out = linkText(snap, "dinner with Carl Sagan")
    expect(out[0]!.status).toBe("linked")
    expect(out[0]!.best?.label).toBe("Carl Sagan")
  })

  it("uses a shared list to break a tie between people", () => {
    const out = linkText(snap, "garlic confit at Carl's")
    const eli = out.find((m) => m.text.startsWith("Carl"))!
    expect(eli.best?.label).toBe("Carl Jung")
  })

  it("marks a name the vault lacks as NIL", () => {
    const out = linkText(snap, "walking with Hypatia")
    const priya = out.find((m) => m.text === "Hypatia")!
    expect(priya.status).toBe("nil")
    expect(priya.best).toBeUndefined()
  })

  it("does not link the first capital of a sentence or stopwords", () => {
    expect(linkText(snap, "Then the walk")).toEqual([])
  })

  it("catches a one-letter typo", () => {
    const out = linkText(snap, "garlik confit done")
    expect(out[0]!.best?.label).toBe("Garlic confit")
  })

  it("skips items that only sit on a noisy list", () => {
    const ix = buildEntityIndex(snap)
    expect([...ix.entities.keys()]).not.toContain("item:i3")
    expect(linkEntities(ix, "garlic fan account")[0]?.best?.label).not.toBe("garlic fan account")
  })

  it("describes links in plain lines", () => {
    const lines = describeLinks(linkText(snap, "called Carl, then Hypatia"))
    expect(lines[0]).toContain("could be")
    expect(lines[1]).toContain("not in the vault")
  })
})
