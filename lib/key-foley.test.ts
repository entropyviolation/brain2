// @vitest-environment jsdom
import { describe, expect, it } from "vitest"
import { FOLEY_VOICES, foleyLevel, foleyVoice, setFoleyLevel, setFoleyVoice } from "./key-foley"

describe("key sound settings", () => {
  it("keeps the picked voice and level on this device; the defaults leave no key", () => {
    expect(foleyVoice()).toBe("thock")
    setFoleyVoice("click")
    setFoleyLevel("loud")
    expect(foleyVoice()).toBe("click")
    expect(foleyLevel()).toBe("loud")
    expect(localStorage.getItem("brain2-key-foley-voice")).toBe("click")
    expect(localStorage.getItem("brain2-key-foley-level")).toBe("loud")
    setFoleyVoice("thock")
    setFoleyLevel("normal")
    expect(localStorage.getItem("brain2-key-foley-voice")).toBeNull()
    expect(localStorage.getItem("brain2-key-foley-level")).toBeNull()
  })

  it("offers the current sound first, then other switches", () => {
    expect(FOLEY_VOICES[0].id).toBe("thock")
    expect(FOLEY_VOICES.length).toBeGreaterThanOrEqual(5)
  })
})
