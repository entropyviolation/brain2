/**
 * lib/operation-model.test.ts — Operation configuration model
 *
 * Covers the two attributes that decide what an individual operation *is*:
 * its panel selection (with the legacy `activities`/`itinerary` renames) and its
 * free-form categories.
 */
import { describe, expect, it } from "vitest"
import {
  DEFAULT_OPERATION_PANELS,
  OPERATION_ATTR,
  OPERATION_PANELS,
  OPERATION_PRESETS,
  canonicalOperationPanelId,
  getOperationCategories,
  getOperationPanel,
  getOperationPreset,
  readOperationBrief,
  isOperationPanelEnabled,
  isWideOperationPanel,
  normalizeOperationCategories,
  normalizeOperationPanelIds,
  operationCategoriesAttribute,
  operationPanelsAttribute,
  resolveOperationPanels,
  sortOperationPanelIds,
  toggleOperationPanelIds,
  withOperationCategory,
  withoutOperationCategory,
  getOperationTypeDefinition,
  getOperationTrackingTagIds,
  operationTrackingTagIdsAttribute,
} from "@/lib/operation-types"
import { operationPackPanelIds } from "@/lib/operation-panel-spec"

function op(attributes: Record<string, unknown> = {}) {
  return { attributes }
}

describe("operation panels", () => {
  it("defaults to the standard panel set when unconfigured", () => {
    expect(resolveOperationPanels(op())).toEqual(sortOperationPanelIds(DEFAULT_OPERATION_PANELS))
    expect(resolveOperationPanels(null)).toContain("home")
    // Trip-only panels are off by default — an operation is not a trip.
    expect(resolveOperationPanels(op())).not.toContain("locations")
    expect(resolveOperationPanels(op())).not.toContain("timeline")
    expect(resolveOperationPanels(op())).toContain("parts")
    expect(getOperationPanel("tasks")?.label).toBe("To do")
    expect(getOperationPanel("parts")?.label).toBe("Parts")
  })

  it("reads the stored selection and keeps registry order", () => {
    const stored = op({ [OPERATION_ATTR.panels]: ["log", "tasks", "home"] })
    expect(resolveOperationPanels(stored)).toEqual(["home", "tasks", "docs", "log", "bimby"])
    expect(isOperationPanelEnabled(stored, "tasks")).toBe(true)
    expect(isOperationPanelEnabled(stored, "phases")).toBe(false)
  })

  it("migrates the trip-flavored panel names", () => {
    expect(canonicalOperationPanelId("activities")).toBe("locations")
    expect(canonicalOperationPanelId("itinerary")).toBe("timeline")
    expect(canonicalOperationPanelId("Activities")).toBe("locations")
    expect(canonicalOperationPanelId("nope")).toBeNull()
    expect(resolveOperationPanels(op({ [OPERATION_ATTR.panels]: ["activities", "itinerary"] }))).toEqual([
      "home",
      "timeline",
      "locations",
      "docs",
      "bimby",
    ])
  })

  it("parses comma strings, drops unknown ids, and forces Home on", () => {
    expect(normalizeOperationPanelIds("tasks, log")).toEqual(["home", "tasks", "docs", "log", "bimby"])
    expect(normalizeOperationPanelIds(["ghost"])).toBeNull()
    expect(normalizeOperationPanelIds([])).toBeNull()
    expect(normalizeOperationPanelIds(undefined)).toBeNull()
  })

  it("toggles panels without ever removing Home", () => {
    const withPhases = toggleOperationPanelIds(["home", "log"], "phases", true)
    expect(withPhases).toEqual(["home", "phases", "docs", "log", "bimby"])
    expect(toggleOperationPanelIds(withPhases, "phases", false)).toEqual(["home", "docs", "log", "bimby"])
    expect(toggleOperationPanelIds(["home"], "home", false)).toEqual(["home", "docs", "bimby"])
    expect(toggleOperationPanelIds(["home", "bimby"], "bimby", false)).toEqual(["home", "docs", "bimby"])
  })

  it("marks the field-plan panels as full-width", () => {
    expect(isWideOperationPanel("timeline")).toBe(true)
    expect(isWideOperationPanel("locations")).toBe(true)
    expect(isWideOperationPanel("plan")).toBe(true)
    expect(isWideOperationPanel("tasks")).toBe(false)
  })

  it("has exactly one rail panel, and Home, Docs and the BIMBY are locked", () => {
    expect(OPERATION_PANELS.filter((p) => p.surface === "rail").map((p) => p.id)).toEqual(["queue"])
    expect(OPERATION_PANELS.filter((p) => p.locked).map((p) => p.id)).toEqual(["home", "docs", "bimby"])
  })

  it("writes a serializable attribute patch", () => {
    expect(operationPanelsAttribute(["log", "home"])).toEqual({
      [OPERATION_ATTR.panels]: ["home", "docs", "log", "bimby"],
    })
  })
})

describe("operation presets", () => {
  it("gives the trip preset the field-plan panels and the project preset phases", () => {
    const trip = getOperationPreset("trip")!
    expect(trip.panels).toContain("timeline")
    expect(trip.panels).toContain("locations")
    expect(trip.categories).toEqual(["trip"])

    const project = getOperationPreset("project")!
    expect(project.panels).toContain("phases")
    expect(project.panels).toContain("parts")
    expect(project.panels).not.toContain("locations")
  })

  it("keeps Blank to the locked panels and resolves unknown ids to undefined", () => {
    expect(getOperationPreset("blank")!.panels).toEqual(["home", "docs", "bimby"])
    expect(getOperationPreset("nope")).toBeUndefined()
    expect(OPERATION_PRESETS.every((p) => p.panels.includes("home"))).toBe(true)
    expect(OPERATION_PRESETS.map((pack) => pack.id)).toEqual([
      "gift-run",
      "bureaucracy",
      "release",
      "software",
      "trip",
      "merch",
      "paid",
      "rooms",
      "blank",
    ])
  })

  it("maps the old preset ids onto packs", () => {
    expect(getOperationPreset("project")!.id).toBe("software")
    expect(getOperationPreset("project")!.categories).toEqual(["computer work"])
    expect(getOperationPreset("Project")!.panels).not.toContain("locations")

    expect(getOperationPreset("job")!.id).toBe("paid")
    expect(getOperationPreset("job")!.categories).toEqual(["paid"])
    expect(getOperationPreset("job")!.panels).toContain("resources")

    expect(getOperationPreset("standard")!.id).toBe("standard")
    expect(getOperationPreset("standard")!.panels).toContain("parts")
    expect(getOperationPreset("standard")!.panels).not.toContain("locations")
    expect(OPERATION_PRESETS.some((pack) => pack.id === "standard")).toBe(false)

    expect(getOperationPreset("trip")!.id).toBe("trip")
    expect(getOperationPreset("blank")!.id).toBe("blank")
  })

  it("stores the extra panel ids a pack names and keeps locked panels", () => {
    expect(operationPackPanelIds("gift-run")).toEqual([
      ...sortOperationPanelIds(getOperationPreset("gift-run")!.panels),
      "deadlines",
      "people",
      "shop",
    ])
    expect(operationPackPanelIds("bureaucracy")).toEqual([
      ...sortOperationPanelIds(getOperationPreset("bureaucracy")!.panels),
      "library",
    ])
    expect(operationPackPanelIds("release")).toEqual([
      ...sortOperationPanelIds(getOperationPreset("release")!.panels),
      "library",
      "deadlines",
      "people",
    ])
    expect(operationPackPanelIds("software")).toEqual(sortOperationPanelIds(getOperationPreset("software")!.panels))
    expect(operationPackPanelIds("project")).toEqual(operationPackPanelIds("software"))
    expect(operationPackPanelIds("trip")).toEqual([
      ...sortOperationPanelIds(getOperationPreset("trip")!.panels),
      "people",
    ])
    expect(operationPackPanelIds("merch")).toEqual([
      ...sortOperationPanelIds(getOperationPreset("merch")!.panels),
      "library",
      "shop",
    ])
    expect(operationPackPanelIds("paid")).toEqual([
      ...sortOperationPanelIds(getOperationPreset("paid")!.panels),
      "library",
      "deadlines",
      "people",
    ])
    expect(operationPackPanelIds("job")).toEqual(operationPackPanelIds("paid"))
    expect(operationPackPanelIds("rooms")).toEqual([
      ...sortOperationPanelIds(getOperationPreset("rooms")!.panels),
      "library",
    ])
    expect(operationPackPanelIds("blank")).toEqual(["home", "docs", "bimby"])
    expect(operationPackPanelIds("standard")).toEqual(sortOperationPanelIds(getOperationPreset("standard")!.panels))
    expect(operationPackPanelIds("blank", ["library", "not-a-panel"])).toEqual([
      "home",
      "docs",
      "bimby",
      "library",
    ])
    for (const id of ["gift-run", "bureaucracy", "release", "software", "trip", "merch", "paid", "rooms", "blank"]) {
      const panels = operationPackPanelIds(id)!
      expect(panels.slice(0, 1)).toEqual(["home"])
      expect(panels).toEqual(expect.arrayContaining(["home", "docs", "bimby"]))
    }
  })
})

describe("operation brief", () => {
  it("reads the living status paragraph and ignores anything else", () => {
    expect(readOperationBrief(op({ [OPERATION_ATTR.operationBrief]: "  Still planning the glaze.  " }))).toBe(
      "Still planning the glaze.",
    )
    expect(readOperationBrief(op({ [OPERATION_ATTR.operationBrief]: "   " }))).toBe("")
    expect(readOperationBrief(op({ [OPERATION_ATTR.operationBrief]: 4 }))).toBe("")
    expect(readOperationBrief(op())).toBe("")
    expect(readOperationBrief(null)).toBe("")
    expect(OPERATION_ATTR.operationBrief).toBe("operationBrief")
  })
})

describe("operation categories", () => {
  it("trims, drops blanks, and de-duplicates case-insensitively", () => {
    expect(normalizeOperationCategories([" trip ", "Trip", "", "paid"])).toEqual(["trip", "paid"])
    expect(normalizeOperationCategories("paid, foxtide job")).toEqual(["paid", "foxtide job"])
    expect(normalizeOperationCategories(42)).toEqual([])
  })

  it("reads many categories off one operation", () => {
    const paidJob = op({ [OPERATION_ATTR.categories]: ["paid", "foxtide job"] })
    expect(getOperationCategories(paidJob)).toEqual(["paid", "foxtide job"])
    expect(getOperationCategories(op())).toEqual([])
  })

  it("adds and removes ignoring case", () => {
    expect(withOperationCategory(["paid"], "Foxtide Job")).toEqual(["paid", "Foxtide Job"])
    expect(withOperationCategory(["paid"], "PAID")).toEqual(["paid"])
    expect(withoutOperationCategory(["paid", "trip"], "TRIP")).toEqual(["paid"])
  })

  it("writes a serializable attribute patch", () => {
    expect(operationCategoriesAttribute([" trip ", "trip"])).toEqual({
      [OPERATION_ATTR.categories]: ["trip"],
    })
  })
})

describe("operation tracking tags", () => {
  it("reads unique trimmed tag ids off the operation", () => {
    expect(getOperationTrackingTagIds(op({ [OPERATION_ATTR.trackingTagIds]: ["tag-work", " tag-work ", "", "tag-rest"] }))).toEqual([
      "tag-work",
      "tag-rest",
    ])
    expect(getOperationTrackingTagIds(op())).toEqual([])
  })

  it("writes a serializable attribute patch", () => {
    expect(operationTrackingTagIdsAttribute([" tag-work ", "tag-work", "tag-rest"])).toEqual({
      [OPERATION_ATTR.trackingTagIds]: ["tag-work", "tag-rest"],
    })
  })
})

describe("operation item type", () => {
  it("declares categories on the schema and shows them in the item detail", () => {
    const def = getOperationTypeDefinition()
    expect(def.attributes?.map((a) => a.id)).toContain(OPERATION_ATTR.categories)
    expect(def.attributes?.find((a) => a.id === OPERATION_ATTR.categories)?.type).toBe("multistring")
    expect(def.displayedAttributes).toContain(OPERATION_ATTR.categories)
  })
})
