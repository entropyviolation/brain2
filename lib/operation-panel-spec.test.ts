/**
 * lib/operation-panel-spec.test.ts — Panel spec resolution and pack specs
 */
import { describe, expect, it } from "vitest"
import { tasksNextUp, tasksWaitingOn } from "@/lib/operations"
import { OPERATION_PANEL_IDS } from "@/lib/operation-types"
import {
  extraOperationPanels,
  houseOperationPanelSpec,
  housePanelForSpec,
  operationInstrumentId,
  operationPackPanelIds,
  operationPackSpecs,
  parseOperationPanelSpec,
  resolveOperationPanelSpecs,
} from "@/lib/operation-panel-spec"
import type { Task } from "@/lib/types"

const HOUSE_INSTRUMENT = {
  home: "brief",
  tasks: "bound-list",
  phases: "bound-list",
  parts: "board",
  timeline: "days",
  locations: "places",
  plan: "prose",
  resources: "library",
  docs: "docs",
  log: "clock",
  bimby: "chat",
  queue: "queue",
} as const

function task(partial: Partial<Task> & Pick<Task, "id">): Task {
  return {
    description: partial.description ?? partial.id,
    stage: "clarified",
    createdAt: new Date("2026-06-01T12:00:00"),
    completed: false,
    lists: [],
    ...partial,
  }
}

describe("operation panel specs", () => {
  it("resolves each house panel to its fixed instrument", () => {
    for (const id of OPERATION_PANEL_IDS) {
      const spec = houseOperationPanelSpec(id)
      expect(spec.instrument).toBe(HOUSE_INSTRUMENT[id])
      expect(spec.panelId).toBe(id)
      expect(housePanelForSpec(spec)).toBe(id)
    }
    expect(houseOperationPanelSpec("tasks").binding).toEqual({ grouping: "tasks", itemType: "task" })
    expect(houseOperationPanelSpec("parts").binding.stageOrder).toBe("ordered")
    expect(resolveOperationPanelSpecs({ attributes: { panels: ["tasks", "log"] } }).map((spec) => spec.instrument)).toEqual([
      "brief",
      "bound-list",
      "docs",
      "clock",
      "chat",
    ])
  })

  it("accepts a closed-set instrument and drops an unknown one", () => {
    expect(operationInstrumentId("Shop")).toBe("shop")
    expect(operationInstrumentId("desk")).toBeNull()
    expect(parseOperationPanelSpec("activities")?.instrument).toBe("places")
    expect(parseOperationPanelSpec("ghost")).toBeNull()
    expect(parseOperationPanelSpec({ instrument: "no-such-panel", title: "Demos" })).toBeNull()
    expect(parseOperationPanelSpec({ instrument: "shop", title: " Booths ", binding: { gifts: "yes" } })).toEqual({
      instrument: "shop",
      title: "Booths",
      binding: {},
    })
    expect(housePanelForSpec(parseOperationPanelSpec({ instrument: "people", binding: { gifts: true } })!)).toBeNull()
    expect(parseOperationPanelSpec({ panelId: "home", instrument: "shop", title: "Shop" })?.instrument).toBe("brief")
  })

  it("reads Library, Deadlines, People, and Shop from the extra module", () => {
    const extras = extraOperationPanels()
    expect(extras.map((spec) => spec.instrument)).toEqual(["library", "deadlines", "people", "shop"])
    expect(extras.every((spec) => spec.panelId == null)).toBe(true)
    expect(extras.every((spec) => operationInstrumentId(spec.instrument))).toBe(true)
  })
})

describe("operation pack specs", () => {
  it("names the gift, trip, rooms, and blank instruments", () => {
    const gift = operationPackSpecs("gift-run")!
    expect(gift.map((spec) => spec.instrument)).toEqual([
      "brief",
      "bound-list",
      "docs",
      "clock",
      "chat",
      "queue",
      "people",
      "shop",
      "deadlines",
    ])
    expect(gift.find((spec) => spec.instrument === "people")?.binding.gifts).toBe(true)
    expect(gift.filter((spec) => spec.instrument === "people").every((spec) => spec.panelId == null)).toBe(true)

    const trip = operationPackSpecs("trip")!
    expect(trip.some((spec) => spec.panelId === "timeline" && spec.instrument === "days")).toBe(true)
    expect(trip.some((spec) => spec.panelId === "locations")).toBe(true)
    expect(trip.some((spec) => spec.title === "Packing" && spec.binding.grouping === "packing")).toBe(true)

    const rooms = operationPackSpecs("rooms")!
    expect(rooms.find((spec) => spec.instrument === "board")?.binding.stageOrder).toBe("none")
    expect(rooms.some((spec) => spec.title === "Photos" && spec.binding.fileKind === "image")).toBe(true)

    const blank = operationPackSpecs("blank")!
    expect(blank.map((spec) => spec.instrument)).toEqual(["brief", "docs", "chat"])

    expect(operationPackSpecs("project")!.some((spec) => spec.panelId === "phases")).toBe(true)
    expect(operationPackSpecs("job")!.some((spec) => spec.instrument === "deadlines")).toBe(true)
    expect(operationPackSpecs("job")!.some((spec) => spec.instrument === "library")).toBe(true)
    expect(operationPackSpecs("software")!.some((spec) => spec.instrument === "people")).toBe(false)
    expect(operationPackSpecs("nope")).toBeNull()
  })

  it("writes library, deadlines, people, and shop, and drops unknown ids", () => {
    const extras = (id: string) => operationPackPanelIds(id)!.filter((panel) =>
      panel === "library" || panel === "deadlines" || panel === "people" || panel === "shop",
    )
    expect(extras("gift-run")).toEqual(["deadlines", "people", "shop"])
    expect(extras("bureaucracy")).toEqual(["library"])
    expect(extras("release")).toEqual(["library", "deadlines", "people"])
    expect(extras("software")).toEqual([])
    expect(extras("project")).toEqual([])
    expect(extras("trip")).toEqual(["people"])
    expect(extras("merch")).toEqual(["library", "shop"])
    expect(extras("paid")).toEqual(["library", "deadlines", "people"])
    expect(extras("job")).toEqual(["library", "deadlines", "people"])
    expect(extras("rooms")).toEqual(["library"])
    expect(extras("blank")).toEqual([])
    expect(extras("standard")).toEqual([])

    expect(operationPackPanelIds("bureaucracy")).not.toContain("waiting")
    expect(operationPackPanelIds("bureaucracy")).not.toContain("deadlines")
    expect(operationPackPanelIds("bureaucracy")).toContain("tasks")
    expect(operationPackPanelIds("trip")).toContain("tasks")
    expect(operationPackPanelIds("trip")).not.toContain("waiting")
    expect(operationPackPanelIds("blank")).toEqual(["home", "docs", "bimby"])
    expect(operationPackPanelIds("nope")).toBeNull()

    const kept = operationPackPanelIds("blank", ["home", "shop", "nope", "candidates"])
    expect(kept).toEqual(["home", "docs", "bimby", "shop"])
    expect(operationPackPanelIds("gift-run", ["library", "ghost"])).toEqual([
      "home",
      "tasks",
      "docs",
      "log",
      "bimby",
      "queue",
      "library",
      "deadlines",
      "people",
      "shop",
    ])
  })
})

describe("brief next and waiting", () => {
  it("puts a blocked row in waiting and an open row in next", () => {
    const rows = [
      task({ id: "mix", description: "Mix the glaze" }),
      task({ id: "shelf", description: "Kiln shelf", dependencies: ["mix"] }),
      task({ id: "done", description: "Order cones", completed: true }),
    ]
    expect(tasksNextUp(rows).map((row) => row.id)).toEqual(["mix"])
    expect(tasksWaitingOn(rows).map((row) => row.id)).toEqual(["shelf"])
  })
})
