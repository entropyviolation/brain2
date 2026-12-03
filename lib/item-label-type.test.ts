import { describe, expect, it } from "vitest"
import { getItemLabel } from "@/lib/item-utils"
import { getPhotoTypeDefinition } from "@/lib/photo-types"
import type { List } from "@/lib/types"

describe("getItemLabel follows the list's default item type", () => {
  const types = [getPhotoTypeDefinition()]
  it("names rows after the default type", () => {
    const list = { id: "l1", name: "Pics", itemTypeId: "photo" } as unknown as List
    expect(getItemLabel(list, [], "l1", types)).toBe("photo")
  })
  it("keeps the list's own label first", () => {
    const list = { id: "l1", name: "Pics", itemTypeId: "photo", itemLabel: "shot" } as unknown as List
    expect(getItemLabel(list, [], "l1", types)).toBe("shot")
  })
  it("falls back to item", () => {
    const list = { id: "l1", name: "Pics" } as unknown as List
    expect(getItemLabel(list, [], "l1", types)).toBe("item")
  })
})

import { listTakesFiles } from "@/lib/media-ingest"
import { getDocumentTypeDefinition } from "@/lib/document-types"

describe("listTakesFiles", () => {
  const types = [getPhotoTypeDefinition(), getDocumentTypeDefinition(), { id: "item", name: "Item", attributes: [] } as never]
  it("takes files for Photo or Document lists", () => {
    expect(listTakesFiles({ itemTypeId: "photo" }, types)).toBe(true)
    expect(listTakesFiles({ itemTypeId: "item", itemTypeIds: ["item", "document"] }, types)).toBe(true)
  })
  it("refuses a plain list", () => {
    expect(listTakesFiles({ itemTypeId: "item" }, types)).toBe(false)
    expect(listTakesFiles({}, types)).toBe(false)
  })
})
