import { describe, expect, it } from "vitest"
import { bundleIdFor, daysLeft, describeDevices, interestingBuildLine, parseTeams, patchBundleId, refreshDue } from "./iphone-install.js"

const DAY = 24 * 60 * 60 * 1000

function device(over: { tunnel?: string; pairing?: string; dev?: string; transport?: string } = {}) {
  return {
    identifier: "CCD3016B-0000",
    hardwareProperties: { platform: "iOS", udid: "00008150-000A", deviceType: "iPhone" },
    connectionProperties: { pairingState: over.pairing ?? "paired", tunnelState: over.tunnel ?? "disconnected", transportType: over.transport ?? "wired" },
    deviceProperties: { name: "Ada's iPhone", developerModeStatus: over.dev ?? "enabled" },
  }
}

describe("iPhone install", () => {
  it("reads Xcode's teams", () => {
    const json = { "B774": [{ teamID: "ABCDE12345", teamName: "Ada Lovelace (Personal Team)", isFreeProvisioningTeam: true }], "C1": [{ teamID: "ABCDE12345" }] }
    expect(parseTeams(json)).toEqual([{ id: "ABCDE12345", name: "Ada Lovelace (Personal Team)", free: true }])
    expect(parseTeams(null)).toEqual([])
  })

  it("says what a phone still needs, in order", () => {
    const list = (d: object) => describeDevices({ result: { devices: [d] } })[0]
    expect(list(device())).toMatchObject({ ready: true, udid: "00008150-000A", cable: true, need: "" })
    expect(list(device({ tunnel: "unavailable" })).need).toMatch(/Plug the iPhone in/)
    expect(list(device({ pairing: "unpaired" })).need).toMatch(/Trust/)
    expect(list(device({ dev: "disabled" })).need).toMatch(/Developer Mode/)
    expect(describeDevices({ result: { devices: [{ ...device(), hardwareProperties: { platform: "watchOS", deviceType: "appleWatch" } }] } })).toEqual([])
  })

  it("gives each Apple ID team its own bundle id, on the App target only", () => {
    expect(bundleIdFor("ABCDE12345")).toBe("com.cogs.mobile.tabcde12345")
    const pbx = "PRODUCT_BUNDLE_IDENTIFIER = com.cogs.mobile;\nPRODUCT_BUNDLE_IDENTIFIER = org.cocoapods.Capacitor;\nPRODUCT_BUNDLE_IDENTIFIER = com.cogs.mobile;"
    expect(patchBundleId(pbx, "com.cogs.mobile.tx")).toBe("PRODUCT_BUNDLE_IDENTIFIER = com.cogs.mobile.tx;\nPRODUCT_BUNDLE_IDENTIFIER = org.cocoapods.Capacitor;\nPRODUCT_BUNDLE_IDENTIFIER = com.cogs.mobile.tx;")
  })

  it("refreshes after 4 days or a desktop update, never before a first install", () => {
    const now = Date.parse("2026-12-06T12:00:00Z")
    const at = (days: number) => new Date(now - days * DAY).toISOString()
    expect(refreshDue({}, { now })).toBe(false)
    expect(refreshDue({ lastSuccessAt: at(1), version: "v1" }, { now, version: "v1" })).toBe(false)
    expect(refreshDue({ lastSuccessAt: at(4.1), version: "v1" }, { now, version: "v1" })).toBe(true)
    expect(refreshDue({ lastSuccessAt: at(1), version: "v1" }, { now, version: "v2" })).toBe(true)
    expect(daysLeft({ lastSuccessAt: at(2) }, now)).toBeCloseTo(5)
    expect(daysLeft({}, now)).toBeNull()
  })

  it("shows signing and error lines from xcodebuild", () => {
    expect(interestingBuildLine("/x/App.swift:3: error: cannot find 'x'")).toBe(true)
    expect(interestingBuildLine("** BUILD SUCCEEDED **")).toBe(true)
    expect(interestingBuildLine("CompileSwift normal arm64 /x/App.swift")).toBe(false)
  })
})
