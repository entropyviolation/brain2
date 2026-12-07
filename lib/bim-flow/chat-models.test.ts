import { describe, expect, it, vi } from "vitest"
import { crewFor } from "./crew"
import { residentCrew } from "./chat-models"
import { BIG_IDLE_KEY, keepAliveFor } from "./ollama"

describe("the chat crew stays resident", () => {
  const all = ["qwen2.5:3b-instruct", "qwen2.5:14b-instruct", "qwen3:30b-a3b"]

  it("leaves the 30B out of every chat ladder, so it never pushes the 3B and 14B out", () => {
    const crew = residentCrew(crewFor(all))!
    for (const role of ["route", "gate", "pick", "extract", "prose", "check", "critic"] as const) expect(crew[role]).not.toContain("qwen3:30b-a3b")
    expect(crew.prose).toEqual(["qwen2.5:14b-instruct"])
    expect(crew.main).toBe("qwen2.5:14b-instruct")
  })

  it("keeps the 30B when it is the chosen main model or the only one", () => {
    expect(residentCrew(crewFor(all, "qwen3:30b-a3b"))!.prose).toContain("qwen3:30b-a3b")
    expect(residentCrew(crewFor(["qwen3:30b-a3b"]))!.prose).toEqual(["qwen3:30b-a3b"])
  })

  it("keeps the 3B router loaded for good, the rest for 5 idle minutes", () => {
    expect(keepAliveFor("qwen2.5:3b-instruct")).toBe(-1)
    expect(keepAliveFor("qwen2.5:14b-instruct")).toBe("5m")
    expect(keepAliveFor("qwen3:30b-a3b")).toBe("5m")
  })

  it("lets a roomier machine pin the big models or pick another idle time", () => {
    const store = new Map<string, string>()
    const fake = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
    vi.stubGlobal("localStorage", fake)
    try {
      store.set(BIG_IDLE_KEY, "-1")
      expect(keepAliveFor("qwen2.5:14b-instruct")).toBe(-1)
      store.set(BIG_IDLE_KEY, "15m")
      expect(keepAliveFor("qwen3:30b-a3b")).toBe("15m")
      store.set(BIG_IDLE_KEY, "soon")
      expect(keepAliveFor("qwen2.5:14b-instruct")).toBe("5m")
      expect(keepAliveFor("qwen2.5:3b-instruct")).toBe(-1)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
