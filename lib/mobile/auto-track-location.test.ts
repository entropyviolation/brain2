/**
 * lib/mobile/auto-track-location.test.ts — the phone paints its journal even
 * when an upload relay is set.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const calls = vi.hoisted(() => ({ applied: 0, events: 0 }))

vi.mock("./location-bridge", () => ({
  isLocationPluginAvailable: () => true,
  getLocationStatus: async () => ({ available: true, configured: true }),
  readLocationJournal: async () => ({
    events: [{ type: "point", at: Date.UTC(2026, 10, 30, 12), lat: 1, lon: 2 }],
    lastSeq: 7,
  }),
  readLocationQueue: async () => [{ type: "point", at: Date.UTC(2026, 9, 30, 12), lat: 3, lon: 4 }],
}))
vi.mock("./health-bridge", () => ({
  isHealthPluginAvailable: () => false,
  syncHealthSince: async () => ({ status: "synced", written: {} }),
}))
vi.mock("@/lib/phone-sync/location", () => ({
  parseLocationBatch: (raw: unknown) => raw,
  applyLocationBatch: (batch: { events: unknown[] }) => {
    calls.applied++
    calls.events = batch.events.length
    return { read: 1, written: 1, skipped: 0 }
  },
}))

import { getAutoTrack, resetAutoTrackForTests, runAutoTrack } from "./auto-track"

describe("location journal", () => {
  beforeEach(() => {
    resetAutoTrackForTests()
    calls.applied = 0
  })

  it("lands with a relay set", async () => {
    const last = await runAutoTrack({ force: true })
    expect(calls.applied).toBe(1)
    expect(last?.placed).toBe(1)
    expect(getAutoTrack().locationSeq).toBe(7)
  })

  it("backfills from the unsent upload queue with the journal", async () => {
    await runAutoTrack({ force: true })
    expect(calls.events).toBe(2)
  })
})
