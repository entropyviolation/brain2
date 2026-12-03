import { describe, expect, it } from "vitest"
import { CHAT_LANES } from "@/lib/ingest/bim-lanes"
import { KIND_LANES, LANE_UNITS, laneCoverage, unitPaths } from "./coverage"

const lanes = [
  { id: "hello", cost: "code" },
  { id: "rename", cost: "code" },
  { id: "kitchen", cost: "code" },
  { id: "money", cost: "local-model" },
  { id: "keep", cost: "local-model" },
  { id: "grammar", cost: "code" },
]

describe("laneCoverage", () => {
  const board = laneCoverage({
    lanes,
    labelled: [
      { text: "spent $40 on takeout", expectedLane: "money" },
      { text: "spent $40 on takeout", expectedLane: "money" },
      { text: "add miso to grocery list", expectedLane: "shopping" },
      {
        text: "rename this chat to cooking",
        expectedLane: "chat",
        expectedChatLane: "rename",
      },
    ],
    unitTitles: {
      "lib/kitchen-bimby/parse.test.ts": ["files miso", "keeps a cooking idea"],
      "lib/kitchen-bimby/sync.test.ts": ["ticks"],
      "lib/kitchen-bimby-old/x.test.ts": ["not under the folder"],
      "lib/ingest/bim-chat.test.ts": ["renames the chat", "files a timed reminder"],
    },
    voteCases: [{ expected: "kitchen" }, { expected: "kitchen" }, { expected: "money" }],
    card: {
      byLane: { money: { n: 4, lane: 3 }, shopping: { n: 10, lane: 2 } },
      rows: [
        { expectedChatLane: "rename", laneRight: true },
        { expectedChatLane: "rename", laneRight: false },
      ],
    },
  })
  const row = (id: string) => board.rows.find((r) => r.id === id)!

  it("counts real lines by an exact kind or a named lane, once per wording", () => {
    expect(row("money").real).toBe(1)
    expect(row("rename").real).toBe(1)
    expect(row("kitchen")).toMatchObject({
      real: 0,
      via: 1,
      viaKinds: ["shopping"],
      red: true,
    })
    expect(row("grammar").via).toBe(1)
  })

  it("is red only where no real line names the lane", () => {
    expect(board.rows.filter((r) => r.red).map((r) => r.id)).toEqual(["hello", "kitchen", "keep", "grammar"])
    expect(board.totals).toMatchObject({
      lanes: 6,
      red: 4,
      redModel: 1,
      realLines: 3,
    })
  })

  it("counts unit titles under a folder, and only matching titles in a shared file", () => {
    expect(row("kitchen")).toMatchObject({
      unit: 3,
      unitFiles: ["lib/kitchen-bimby/parse.test.ts", "lib/kitchen-bimby/sync.test.ts"],
    })
    expect(row("rename").unit).toBe(1)
    expect(row("hello").unit).toBe(0)
  })

  it("counts vote cases and the lab link", () => {
    expect(row("kitchen").vote).toBe(2)
    expect(row("money")).toMatchObject({ vote: 1, lab: "/lab/finance-bimby" })
  })

  it("takes the pass rate from named rows, then own kinds, then shared kinds", () => {
    expect(row("rename").pass).toEqual({ right: 1, n: 2, from: "lane" })
    expect(row("money").pass).toEqual({ right: 3, n: 4, from: "kind" })
    expect(row("kitchen").pass).toEqual({ right: 2, n: 10, from: "via" })
    expect(row("keep").pass).toBeUndefined()
  })
})

describe("the coverage maps", () => {
  const ids = new Set(CHAT_LANES.map((l) => l.id))
  it("name only lanes that exist", () => {
    for (const id of Object.keys(LANE_UNITS)) expect(ids.has(id as never), id).toBe(true)
    for (const k of Object.values(KIND_LANES)) for (const id of k.lanes) expect(ids.has(id as never), id).toBe(true)
  })
  it("list each unit path once", () => {
    expect(new Set(unitPaths()).size).toBe(unitPaths().length)
  })
})
