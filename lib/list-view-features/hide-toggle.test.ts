import { describe, expect, it } from "vitest"
import { sanitizeViewFeatures } from "./catalog"
import { hidePairs, readHideButton, rowMatchesHide, valueHits } from "./hide-toggle"

const LINE = 'add a button to default view "hide built" which hides items with status = built (toggle hide built/show built)'

describe("hide button sentences", () => {
  it("reads the two legends and the attribute value", () => {
    expect(readHideButton(LINE)).toEqual({
      hideLabel: "hide built",
      showLabel: "show built",
      pairs: [{ attr: "status", value: "built" }],
    })
  })

  it("reads several attributes, quoted or not, and builds nothing from a search line", () => {
    expect(hidePairs('status = built and owner = "Ada Lovelace"')).toEqual([
      { attr: "status", value: "built" },
      { attr: "owner", value: "Ada Lovelace" },
    ])
    expect(hidePairs('the status attribute = "In progress", priority = 1')).toEqual([
      { attr: "status", value: "In progress" },
      { attr: "priority", value: "1" },
    ])
    const read = readHideButton('add a button called "hide done" which hides items where status is built and owner = Ada')
    expect(read).toMatchObject({
      hideLabel: "hide done",
      pairs: [
        { attr: "status", value: "built" },
        { attr: "owner", value: "Ada" },
      ],
    })
    expect(readHideButton('i want to add a search labeled "Semantic Subject Search" that semantically searches books')).toBeNull()
    expect(readHideButton('add a button to default view')).toMatchObject({ error: expect.stringContaining("status = built") })
  })
})

describe("hide matching", () => {
  it("matches case, any entry, yes/no, and numbers, and requires every attribute", () => {
    expect(valueHits("Built", "built")).toBe(true)
    expect(valueHits(["Partial", "Built"], "built")).toBe(true)
    expect(valueHits("unbuilt", "built")).toBe(false)
    expect(valueHits(true, "yes")).toBe(true)
    expect(valueHits(1000, "1,000")).toBe(true)
    const matches = [
      { attributeId: "attr_status", value: "Built" },
      { attributeId: "attr_owner", value: "Ada Lovelace" },
    ]
    expect(rowMatchesHide({ attr_status: "Built", attr_owner: "Ada Lovelace" }, matches)).toBe(true)
    expect(rowMatchesHide({ attr_status: "Built", attr_owner: "Alan Turing" }, matches)).toBe(false)
    expect(rowMatchesHide({ attr_status: "Partial", attr_owner: "Ada Lovelace" }, matches)).toBe(false)
  })

  it("keeps a hide button's matches and drops one with none", () => {
    const features = sanitizeViewFeatures([
      { id: "hide-built", kind: "hide-toggle", label: "hide built", showLabel: "show built", matches: [{ attributeId: "attr_status", value: "Built" }] },
      { id: "bare", kind: "hide-toggle", label: "bare", attributeId: "attr_status" },
      { id: "s", kind: "semantic-search", label: "Subject", attributeId: "subj" },
    ])
    expect(features).toEqual([
      { id: "hide-built", kind: "hide-toggle", label: "hide built", showLabel: "show built", attributeId: "attr_status", matches: [{ attributeId: "attr_status", value: "Built" }] },
      { id: "s", kind: "semantic-search", label: "Subject", attributeId: "subj" },
    ])
  })
})
