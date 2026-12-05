/**
 * lib/bim-scorecard/vault.ts — The person's vault copy, loaded into the stores for a replay
 *
 * Moved out of `real-lines.live.test.ts` on 2026-12-05 so the learned gate's replay (`lib/bim-gate/`) loads the
 * same vault the same way. Runs in vitest (jsdom): it writes `localStorage` and rehydrates the stores.
 */

import fs from "node:fs"
import { resetAllStores } from "@/tests/test-utils"
import { useBimChatStore } from "@/lib/ingest/bim-chat"

/** The hub's vault copy (gitignored). */
export const VAULT = "data/shared-persist.json"

/** The stores the executor and the lanes read, as the phone hub loads them (`scripts/phone-hub.ts`). */
async function vaultStores() {
  const mods = await Promise.all([
    import("@/lib/task-store").then((m) => m.useTaskStore),
    import("@/lib/ingest/ingest-store").then((m) => m.useIngestStore),
    import("@/lib/habits-store").then((m) => m.useHabitsStore),
    import("@/lib/time-tracking-store").then((m) => m.useTimeTrackingStore),
    import("@/lib/sleep-store").then((m) => m.useSleepStore),
    import("@/lib/event-store").then((m) => m.useEventStore),
    import("@/lib/work-session-store").then((m) => m.useWorkSessionStore),
    import("@/lib/pen-color-session-store").then((m) => m.usePenColorSessionStore),
  ])
  return mods as unknown as { getState: () => object; setState: (s: object, replace?: boolean) => void; persist?: { rehydrate: () => Promise<void> | void } }[]
}

/** Loads the hub's vault copy into the stores once, and returns a reset that puts every store back to it. */
export async function vaultReset(useVault: boolean, file = VAULT): Promise<{ reset: () => void; loaded: boolean }> {
  const plain = () => {
    resetAllStores()
    useBimChatStore.getState().clear()
  }
  if (!useVault || !fs.existsSync(file)) return { reset: plain, loaded: false }
  plain()
  const items = (JSON.parse(fs.readFileSync(file, "utf8")) as { items?: Record<string, unknown> }).items ?? {}
  for (const [k, v] of Object.entries(items)) if (typeof v === "string") localStorage.setItem(k, v)
  const stores = await vaultStores()
  for (const s of stores) await s.persist?.rehydrate()
  const saved = stores.map((s) => s.getState())
  return {
    loaded: true,
    reset: () => {
      stores.forEach((s, i) => s.setState(saved[i]!, true))
      useBimChatStore.getState().clear()
    },
  }
}
