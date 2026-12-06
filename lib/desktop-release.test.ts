import { describe, expect, it } from "vitest"
import { sizeLabel, updateKeyLabel } from "@/lib/desktop-release"
import { isPublicPage } from "@/components/Auth/AuthGate"

describe("desktop release words", () => {
  it("shows a key only while there is something to press or wait for", () => {
    expect(updateKeyLabel(null)).toBeNull()
    expect(updateKeyLabel({ phase: "current" })).toBeNull()
    expect(updateKeyLabel({ phase: "available" })).toBe("Update")
    expect(updateKeyLabel({ phase: "downloading", progress: { received: 50, total: 200 } })).toBe("Updating 25%")
    expect(updateKeyLabel({ phase: "installing" })).toBe("Restarting")
  })

  it("sizes", () => {
    expect(sizeLabel(412_000_000)).toBe("412 MB")
    expect(sizeLabel(1_400_000_000)).toBe("1.4 GB")
    expect(sizeLabel(0)).toBe("")
  })

  it("lets only the download page through without a session", () => {
    expect(isPublicPage("/get")).toBe(true)
    expect(isPublicPage("/get/")).toBe(true)
    expect(isPublicPage("/")).toBe(false)
    expect(isPublicPage("/getaway")).toBe(false)
  })
})
