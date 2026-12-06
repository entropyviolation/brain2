import { describe, expect, it } from "vitest"
import { bestLanAddress, lanAddresses } from "@/scripts/lan-address.mjs"

const v4 = (address: string, internal = false) => ({ family: "IPv4", address, internal })

describe("lanAddresses", () => {
  it("puts the Wi-Fi address before a VPN tunnel, whatever order the OS lists them", () => {
    const nets = { utun4: [v4("100.66.1.2")], lo0: [v4("127.0.0.1", true)], en0: [v4("192.168.0.20")] }
    expect(lanAddresses(nets)).toEqual(["192.168.0.20", "100.66.1.2"])
    expect(bestLanAddress(nets)).toBe("192.168.0.20")
  })

  it("prefers a home address on a wired or Wi-Fi port over one on a bridge", () => {
    const nets = { bridge100: [v4("10.0.0.1")], en1: [v4("172.20.1.5")] }
    expect(lanAddresses(nets)).toEqual(["172.20.1.5", "10.0.0.1"])
  })

  it("leaves out loopback, link-local and IPv6", () => {
    const nets = { lo0: [v4("127.0.0.1", true)], en5: [v4("169.254.3.4"), { family: "IPv6", address: "fe80::1", internal: false }] }
    expect(lanAddresses(nets)).toEqual([])
    expect(bestLanAddress(nets)).toBeNull()
  })

  it("still offers a VPN address when it is the only one", () => {
    expect(bestLanAddress({ utun2: [v4("100.70.0.9")] })).toBe("100.70.0.9")
  })
})
