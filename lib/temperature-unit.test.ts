import { describe, expect, it } from "vitest"
import { temperatureUnitForLocale } from "@/lib/temperature-unit"

describe("temperature unit default", () => {
  it("follows the region", () => {
    expect(temperatureUnitForLocale("en-US")).toBe("f")
    expect(temperatureUnitForLocale("en")).toBe("f")
    expect(temperatureUnitForLocale("en-GB")).toBe("c")
    expect(temperatureUnitForLocale("pt-PT")).toBe("c")
    expect(temperatureUnitForLocale("not a locale!!")).toBe("c")
  })
})
