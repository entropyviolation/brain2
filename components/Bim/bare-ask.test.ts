import { describe, expect, it } from "vitest"
import { isBareAsk } from "./use-bim-chat"

describe("isBareAsk", () => {
  it("holds the graph's Ask prefix when nothing follows it", () => {
    expect(isBareAsk('About what I said earlier ("pull up the cybernetics demo item"): ')).toBe(true)
    expect(isBareAsk('About what I said earlier ("pull up the cybernetics demo item"):')).toBe(true)
  })
  it("sends it once a question follows", () => {
    expect(isBareAsk('About what I said earlier ("pull up the cybernetics demo item"): why did it miss?')).toBe(false)
    expect(isBareAsk("coffee at 9")).toBe(false)
  })
})
