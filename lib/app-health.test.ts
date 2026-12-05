import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { _queueForTests, flushAppHealth, noteError, noteScreen, resetAppHealthForTests } from "./app-health"

beforeEach(() => resetAppHealthForTests())
afterEach(() => vi.unstubAllGlobals())

describe("app-health", () => {
  it("sends a repeated error once, with a count", () => {
    noteError("TypeError: x is undefined", "app.js:1:2")
    noteError("TypeError: x is undefined", "app.js:1:2")
    noteError("RangeError: too deep", "app.js:9:9")
    const errs = _queueForTests().filter((e) => e.t === "error")
    expect(errs).toHaveLength(2)
    expect(errs[0]).toMatchObject({ msg: "TypeError: x is undefined", count: 2 })
  })

  it("records a screen only when it changes", () => {
    noteScreen("home/habits")
    noteScreen("home/habits")
    noteScreen("lists")
    expect(_queueForTests().map((e) => (e.t === "screen" ? e.screen : ""))).toEqual(["home/habits", "lists"])
  })

  it("posts the batch to the hub and stops after a 401", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 401 }))
    vi.stubGlobal("fetch", fetchMock)
    noteScreen("docs")
    await flushAppHealth()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toMatch(/\/api\/app-health$/)
    expect(JSON.parse(String(init.body)).events).toEqual([expect.objectContaining({ t: "screen", screen: "docs" })])
    noteScreen("lists")
    await flushAppHealth()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
