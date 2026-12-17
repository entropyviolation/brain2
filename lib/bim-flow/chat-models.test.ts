import { describe, expect, it, vi } from "vitest"
import { crewFor, PROSE_MODEL } from "./crew"
import { residentCrew } from "./chat-models"
import { BIG_IDLE_KEY, keepAliveFor, RESIDENT_MODEL } from "./ollama"

describe("the chat crew stays resident", () => {
  const retired = "qwen2.5:14b-instruct"
  const all = [RESIDENT_MODEL, retired, PROSE_MODEL]

  it("uses the 4B for every schema job and leaves the 30B and the retired 14B unloaded", () => {
    const crew = residentCrew(crewFor(all))!
    for (const role of ["route", "gate", "pick", "extract", "prose", "check", "critic"] as const) {
      expect(crew[role]).toEqual([RESIDENT_MODEL])
      expect(crew[role]).not.toContain(PROSE_MODEL)
      expect(crew[role]).not.toContain(retired)
    }
    expect(crew.main).toBe(RESIDENT_MODEL)
  })

  it("keeps the 30B when it is the only model, and does not let a saved 30B evict the resident", () => {
    expect(residentCrew(crewFor(all, PROSE_MODEL))!.main).toBe(RESIDENT_MODEL)
    expect(residentCrew(crewFor(all, PROSE_MODEL))!.prose).toEqual([RESIDENT_MODEL])
    expect(residentCrew(crewFor([PROSE_MODEL]))!.prose).toEqual([PROSE_MODEL])
    expect(residentCrew(crewFor([PROSE_MODEL]))!.route).toEqual([PROSE_MODEL])
    expect(residentCrew(crewFor([PROSE_MODEL]))!.main).toBe(PROSE_MODEL)
  })

  it("keeps the resident loaded for good, and unloads everything else after 5 idle minutes", () => {
    expect(keepAliveFor(RESIDENT_MODEL)).toBe(-1)
    expect(keepAliveFor(PROSE_MODEL)).toBe("5m")
    expect(keepAliveFor(retired)).toBe("5m")
    expect(keepAliveFor("qwen2.5:3b-instruct")).toBe("5m")
  })

  it("lets a roomier machine pin the big models or pick another idle time", () => {
    const store = new Map<string, string>()
    const fake = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
    vi.stubGlobal("localStorage", fake)
    try {
      store.set(BIG_IDLE_KEY, "-1")
      expect(keepAliveFor(PROSE_MODEL)).toBe(-1)
      store.set(BIG_IDLE_KEY, "15m")
      expect(keepAliveFor(PROSE_MODEL)).toBe("15m")
      store.set(BIG_IDLE_KEY, "soon")
      expect(keepAliveFor(retired)).toBe("5m")
      expect(keepAliveFor(RESIDENT_MODEL)).toBe(-1)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
