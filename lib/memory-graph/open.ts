/**
 * lib/memory-graph/open.ts — Open BIM's GRAPH tab on any item, from anywhere
 *
 * `openBimGraph(itemId)` sets the graph's center and asks the BIM key to open the console on GRAPH.
 * The console reads `useBimGraphFocus`; `bim-key.tsx` hears the window event and opens.
 *
 * A page that is not the app itself (the BIM chat test page) has no BIM key to hear the event. There,
 * `requestBimGraph(itemId)` leaves a one-shot request in storage and the person opens the app; the key takes the
 * request when it mounts and opens the console on GRAPH. The request goes stale after 30 s.
 */
import { create } from "zustand"

export const BIM_GRAPH_OPEN_EVENT = "brain2:bim-graph-open"

/** Where a page without a BIM key leaves a graph request for the app. */
const PENDING_KEY = "brain2-bim-graph-next"
const PENDING_MS = 30_000

type Focus = {
  /** An item id, or null for BIM's own memory (the hub). */
  centerId: string | null
  /** Bumped on every request, so the console switches to GRAPH even when the center is unchanged. */
  asked: number
  setCenter: (id: string | null) => void
}

export const useBimGraphFocus = create<Focus>((set) => ({
  centerId: null,
  asked: 0,
  setCenter: (centerId) => set({ centerId }),
}))

/** Open BIM chat on the GRAPH tab, centered on this item (null: BIM's memory). */
export function openBimGraph(itemId: string | null): void {
  useBimGraphFocus.setState((s) => ({ centerId: itemId, asked: s.asked + 1 }))
  if (typeof window !== "undefined") window.dispatchEvent(new Event(BIM_GRAPH_OPEN_EVENT))
}

/** A graph request for the app to take when it next loads: an item id, or null for BIM's memory. */
export function requestBimGraph(itemId: string | null): void {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify({ centerId: itemId, at: Date.now() }))
  } catch {
    /* without storage the graph still opens, on BIM's memory */
  }
}

/** The request, taken once and cleared. `undefined` when there is none (or it is older than 30 s). */
export function takeBimGraphRequest(): string | null | undefined {
  try {
    const raw = localStorage.getItem(PENDING_KEY)
    if (!raw) return undefined
    localStorage.removeItem(PENDING_KEY)
    const held = JSON.parse(raw) as { centerId?: unknown; at?: unknown }
    if (typeof held.at !== "number" || Date.now() - held.at > PENDING_MS) return undefined
    return typeof held.centerId === "string" ? held.centerId : null
  } catch {
    return undefined
  }
}
