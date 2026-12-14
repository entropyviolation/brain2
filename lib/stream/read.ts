/**
 * lib/stream/read.ts — Read the live stores into a `StreamVault`, then `streamOf(day)`
 *
 * The one place the Stream touches stores. `stream.ts` stays pure and tested. Secrets stay out: chat lines come
 * through `allBimLines()`, which strips `\secret` spans.
 */
import { allItemActivity } from "@/lib/item-activity"
import { allBimLines } from "@/lib/ingest/bim-chat"
import { useBudgetStore } from "@/lib/budget-store"
import { useEventStore } from "@/lib/event-store"
import { useIngestStore } from "@/lib/ingest/ingest-store"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { useStreamSourcesStore } from "./sources-store"
import { streamOf, streamRange, type StreamRow, type StreamVault } from "./stream"

export function readStreamVault(): StreamVault {
  const time = useTimeTrackingStore.getState()
  return {
    chat: allBimLines(),
    ingest: useIngestStore.getState().events,
    activity: allItemActivity(),
    entries: time.entries,
    scopes: time.scopes,
    items: useTaskStore.getState().tasks,
    statements: useBudgetStore.getState().statements,
    // Per person, off until turned on (§22).
    calendar: useStreamSourcesStore.getState().calendar ? useEventStore.getState().events : undefined,
  }
}

/** Today's (or any day's) stream from the live stores. */
export function liveStreamOf(day: string): StreamRow[] {
  return streamOf(day, readStreamVault())
}

/** Every day from `from` to `to` from the live stores, read in one pass. */
export function liveStreamRange(from: string, to: string): Map<string, StreamRow[]> {
  return streamRange(from, to, readStreamVault())
}
