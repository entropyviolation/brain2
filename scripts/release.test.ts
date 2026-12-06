import { describe, expect, it } from "vitest"
import { kitExtras, pickHubUrl, releaseVersion, releasesToPrune } from "./release.mjs"

describe("npm run release helpers", () => {
  it("stamps 1.YYYYMMDD.HHMM in local time without leading zeros", () => {
    expect(releaseVersion(new Date(2026, 11, 6, 14, 35))).toBe("1.20261206.1435")
    expect(releaseVersion(new Date(2026, 0, 2, 9, 5))).toBe("1.20260102.905")
    expect(releaseVersion(new Date(2026, 0, 2, 0, 0))).toBe("1.20260102.0")
  })

  it("picks the hub address: flag, env, last release, then LAN", () => {
    expect(pickHubUrl({ flag: "hub.example.test:3000", env: "http://other:3000" })).toBe("http://hub.example.test:3000")
    expect(pickHubUrl({ env: "http://10.0.0.2:3000/", previous: "http://x:3000" })).toBe("http://10.0.0.2:3000")
    expect(pickHubUrl({ previous: "http://x:3000" })).toBe("http://x:3000")
    expect(pickHubUrl({ lan: "192.168.1.20" })).toBe("http://192.168.1.20:3000")
    expect(pickHubUrl({})).toBe("")
  })

  it("prunes all but the newest releases", () => {
    const names = ["1.20261206.905", "1.20261206.1435", "1.20261130.2359", "latest.json", "1.20261201.0"]
    expect(releasesToPrune(names, 2)).toEqual(["1.20261201.0", "1.20261130.2359"])
    expect(releasesToPrune(names, 10)).toEqual([])
  })

  it("keeps only the iPhone public files the web export does not have", () => {
    expect(kitExtras(["cordova.js", "index.html", "cordova_plugins.js"], ["index.html", "a.js"])).toEqual(["cordova.js", "cordova_plugins.js"])
  })
})
