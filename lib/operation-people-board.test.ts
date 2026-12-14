import { describe, expect, it } from "vitest"
import { giftFacetRows, peopleOnOperation, personWithOperation } from "@/lib/operation-people-board"
import type { List, Task } from "@/lib/types"

const NOW = new Date("2026-12-13T12:00:00.000Z")

function person(id: string, title: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    title,
    description: title,
    type: "person",
    stage: "clarified",
    createdAt: NOW,
    completed: false,
    lists: ["people-i-know"],
    ...extra,
  }
}

describe("operation people board", () => {
  it("keeps People I Know rows and reads gift ideas for them", () => {
    const ada = person("ada", "Ada Lovelace", {
      attributes: { peopleBoardOps: ["op"] },
      personProfile: { giftIdeas: [{ id: "note", text: "A book of diagrams" }] },
    })
    const carl = person("carl", "Carl Jung")
    const marilyn = person("marilyn", "Marilyn Monroe", { attributes: { peopleBoardOps: ["other"] } })
    expect(peopleOnOperation([carl, ada, marilyn], "op").map((row) => row.title)).toEqual(["Ada Lovelace"])

    const on = personWithOperation(carl, "op", true)
    expect(peopleOnOperation([on], "op").map((row) => row.id)).toEqual(["carl"])
    expect(personWithOperation(on, "op", false).attributes?.peopleBoardOps).toBeUndefined()

    const lists = [{ id: "gift-ideas-for-ada", giftIdeasPersonId: "ada", name: "Gift ideas for Ada Lovelace" } as List]
    const listed = person("idea", "Silk scarf", { lists: ["gift-ideas-for-ada"] })
    const rows = giftFacetRows(ada, lists, [listed, ada])
    expect(rows.map((row) => row.text)).toEqual(["Silk scarf", "A book of diagrams"])
    expect(rows[0].source).toBe("list")
  })
})