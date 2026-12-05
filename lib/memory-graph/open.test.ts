/**
 * lib/memory-graph/open.test.ts — The one-shot graph request a page without a BIM key leaves behind
 *
 * A page such as the BIM chat test has no BIM key to hear `BIM_GRAPH_OPEN_EVENT`, so it leaves a request in
 * storage and opens the app; the key takes it when it mounts. Made-up ids only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { requestBimGraph, takeBimGraphRequest, useBimGraphFocus } from "./open"

const KEY = "brain2-bim-graph-next"

beforeEach(() => {
  localStorage.clear()
  useBimGraphFocus.setState({ centerId: null, asked: 0 })
  vi.useRealTimers()
})

afterEach(() => {
  localStorage.clear()
})

describe("graph requests across pages", () => {
  it("leaves an item id for the app, and takes it once", () => {
    requestBimGraph("item-1")
    expect(takeBimGraphRequest()).toBe("item-1")
    expect(takeBimGraphRequest()).toBeUndefined()
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it("keeps null as BIM's memory", () => {
    requestBimGraph(null)
    expect(takeBimGraphRequest()).toBeNull()
  })

  it("drops a stale request", () => {
    vi.useFakeTimers()
    requestBimGraph("item-1")
    vi.advanceTimersByTime(31_000)
    expect(takeBimGraphRequest()).toBeUndefined()
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it("still opens the console on GRAPH in the same page", () => {
    const heard = vi.fn()
    window.addEventListener("brain2:bim-graph-open", heard)
    requestBimGraph("item-2")
    useBimGraphFocus.setState((s) => ({ centerId: "item-2", asked: s.asked + 1 }))
    window.dispatchEvent(new Event("brain2:bim-graph-open"))
    expect(useBimGraphFocus.getState().centerId).toBe("item-2")
    expect(heard).toHaveBeenCalledTimes(1)
    window.removeEventListener("brain2:bim-graph-open", heard)
  })
})
