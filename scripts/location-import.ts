/**
 * scripts/location-import.ts — Land an iPhone location journal in the Mac vault
 *
 *   npm run location:import -- brain2-location-journal.json [--dry]
 *
 * The file is the app's journal (`[{ seq, event }]`, copied off the phone with
 * `xcrun devicectl device copy from --domain-type appDataContainer
 * --domain-identifier com.cogs.mobile --source "Library/Application Support"`)
 * or a plain event list. It goes through `applyLocationBatch`, the same door
 * the phone and the hub use, so ids already landed or deleted are skipped and
 * transit legs are painted. Only the time grid key is written back.
 *
 * For when the phone cannot reach the Mac and its own sync never runs.
 */
import { readFileSync } from "node:fs"
import { dumpLocalStorage, fillLocalStorage } from "./phone-hub-polyfill.mjs"
import { mergeSharedPersistItems, readSharedPersist } from "./persist-api.mjs"
import { flushScheduledPersist } from "../lib/persist-storage"

const TRACKING_KEY = "brain2-timegrid-store"

export async function main(args: string[]) {
  const file = args.find((a) => !a.startsWith("--"))
  const dry = args.includes("--dry")
  if (!file) throw new Error("usage: location:import <journal.json> [--dry]")
  const raw = JSON.parse(readFileSync(file, "utf8")) as unknown
  const list = Array.isArray(raw) ? raw : ((raw as { events?: unknown[] }).events ?? [])
  const events = list.map((row) => (row && typeof row === "object" && "event" in row ? (row as { event: unknown }).event : row))

  fillLocalStorage(readSharedPersist().items)
  const { useTimeTrackingStore } = await import("../lib/time-tracking-store")
  await useTimeTrackingStore.persist?.rehydrate?.()
  const { applyLocationBatch, parseLocationBatch } = await import("../lib/phone-sync/location")
  const batch = parseLocationBatch({ kind: "location", events })
  if (!batch) throw new Error("not a location journal")
  const before = useTimeTrackingStore.getState().entries.length
  const result = applyLocationBatch(batch)
  const added = useTimeTrackingStore.getState().entries.length - before
  console.log(`[location-import] read ${result.read}, skipped ${result.skipped}, rows added ${added}${dry ? " (dry run, nothing saved)" : ""}`)
  if (dry || added === 0) return
  flushScheduledPersist()
  const items = dumpLocalStorage() as Record<string, string>
  if (!(TRACKING_KEY in items)) throw new Error("time grid did not serialize")
  mergeSharedPersistItems({ [TRACKING_KEY]: items[TRACKING_KEY] }, "location-import")
  console.log("[location-import] saved to the vault")
}
