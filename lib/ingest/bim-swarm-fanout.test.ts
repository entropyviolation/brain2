/**
 * The swarm's fan-out hook (`swarmFanout`): off unless a caller supplies `nominateLanes`, and a nomination of one lane
 * leaves the line whole for the ladder. Example names are from the approved list.
 */
import { describe, expect, it, vi } from "vitest"
import { swarmFanout } from "./bim-chat-lane-bodies"
import type { LaneCtx } from "./bim-chat-line"

const LINE = "remind me at five to call Ada Lovelace, and also the kitchen sink is leaking again so I should look at that tonight"
const ctx = (opts: LaneCtx["opts"]): LaneCtx => ({ text: LINE, now: new Date("2026-12-07T10:00:00"), opts })

describe("swarm fan-out hook", () => {
  it("does nothing without a nominator", async () => {
    expect(await swarmFanout(ctx({}))).toBeNull()
  })
  it("leaves a one-lane nomination whole", async () => {
    const nominateLanes = vi.fn(async () => ({ picked: ["remind"], fanOut: false }))
    expect(await swarmFanout(ctx({ nominateLanes }))).toBeNull()
    expect(nominateLanes).toHaveBeenCalledOnce()
  })
  it("ignores a nominator that throws, unknown lanes, and a part of a fan-out", async () => {
    expect(await swarmFanout(ctx({ nominateLanes: async () => { throw new Error("down") } }))).toBeNull()
    expect(await swarmFanout(ctx({ nominateLanes: async () => ({ picked: ["nope", "fanout"], fanOut: true }) }))).toBeNull()
    const nominateLanes = vi.fn(async () => ({ picked: ["a", "b"], fanOut: true }))
    expect(await swarmFanout(ctx({ nominateLanes, inFanout: true }))).toBeNull()
    expect(nominateLanes).not.toHaveBeenCalled()
  })
  it("does not ask the swarm about a short line", async () => {
    const nominateLanes = vi.fn(async () => ({ picked: ["remind", "kitchen"], fanOut: true }))
    expect(await swarmFanout({ ...ctx({ nominateLanes }), text: "milk and eggs" })).toBeNull()
    expect(nominateLanes).not.toHaveBeenCalled()
  })
})
