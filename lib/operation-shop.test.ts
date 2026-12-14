import { describe, expect, it } from "vitest"
import { buildShopItem, readShopOption, shopOptions, shopVendorsWith } from "@/lib/operation-shop"

const NOW = new Date("2026-12-13T12:00:00.000Z")

describe("operation shop", () => {
  it("keeps vendor chips, a price band, who it is for, and bought", () => {
    const open = buildShopItem({
      id: "s1",
      operationId: "op",
      name: "Coat",
      vendors: ["Thrift", "thrift", "Atelier"],
      priceBand: "40–80",
      forWhom: "Ada Lovelace",
      now: NOW,
    })
    const bought = buildShopItem({
      id: "s2",
      operationId: "op",
      name: "Scarf",
      vendors: ["Atelier"],
      bought: true,
      forWhom: "Carl Jung",
      now: NOW,
    })
    expect(readShopOption(open)).toMatchObject({
      vendors: ["Thrift", "Atelier"],
      priceBand: "40–80",
      forWhom: "Ada Lovelace",
      bought: false,
    })
    expect(open.attributes?.shopFor).toBe("op")
    expect(shopVendorsWith(["Thrift"], "Market", true)).toEqual(["Thrift", "Market"])
    expect(shopOptions([bought, open], "op").map((row) => row.name)).toEqual(["Coat", "Scarf"])
  })
})
