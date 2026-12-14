import { describe, expect, it } from "vitest"
import { OPERATION_ATTR, resolveOperationPanels } from "@/lib/operation-types"
import {
  EXTRA_OPERATION_PANELS,
  panelsAttributeWithExtras,
  readExtraPanelIds,
  workspacePanelLabel,
  workspacePanels,
} from "@/lib/operation-extra-panels"

describe("extra operation panels", () => {
  it("names Library, Deadlines, People, Shop, and Lists", () => {
    expect(EXTRA_OPERATION_PANELS.map((panel) => [panel.id, panel.label])).toEqual([
      ["library", "Library"],
      ["deadlines", "Deadlines"],
      ["people", "People"],
      ["shop", "Shop"],
      ["lists", "Lists"],
    ])
    expect(EXTRA_OPERATION_PANELS.every((panel) => panel.description.length > 0)).toBe(true)
    expect(workspacePanelLabel("shop")).toBe("Shop")
    expect(workspacePanelLabel("home")).toBe("Home")
  })

  it("keeps extra ids the canonical reader drops, and drops unknown ids", () => {
    const stored = ["home", "library", "nope", "shop", "library"]
    expect(readExtraPanelIds(stored)).toEqual(["library", "shop"])
    const operation = { attributes: { [OPERATION_ATTR.panels]: stored } }
    const canonical = resolveOperationPanels(operation)
    expect(canonical).not.toContain("library")
    expect(workspacePanels(operation).filter((id) => id === "library" || id === "shop")).toEqual(["library", "shop"])
    expect(panelsAttributeWithExtras(stored, canonical)).toEqual([...canonical, "library", "shop"])
  })
})
