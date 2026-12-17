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

/**
 * The vault a line from `user` replays on: that person's own copy (`data/users/<user>/shared-persist.json`) when
 * the hub keeps one, else the hub's. Before 2026-12-16 every line replayed on the hub's vault, so a test account's
 * line about its own operation ("for the fall hours poster …", user 3) could never pass.
 */
export function vaultFileFor(user: string | undefined, fallback = VAULT): string {
  if (!user || user === "1") return fallback
  const own = `data/users/${user}/shared-persist.json`
  return fs.existsSync(own) ? own : fallback
}

/**
 * Loads the hub's vault copy into the stores once, and returns a reset that puts every store back to it. A reset
 * given a line with a `user` puts that person's vault in instead (loaded once, then kept), so each line is read
 * against the data of the person who sent it. `BIM_SCORECARD_VAULT_FILE` names another vault, and
 * `BIM_SCORECARD_VAULT_PIN=1` keeps every line on that file (the G10 test-account pass).
 */
export async function vaultReset(useVault: boolean, file = process.env.BIM_SCORECARD_VAULT_FILE || VAULT): Promise<{ reset: (line?: { user?: string }) => void | Promise<void>; loaded: boolean }> {
  const plain = () => {
    resetAllStores()
    useBimChatStore.getState().clear()
  }
  const pin = process.env.BIM_SCORECARD_VAULT_PIN === "1"
  if (!useVault || !fs.existsSync(file)) return { reset: plain, loaded: false }
  const stores = await vaultStores()
  const saved = new Map<string, object[]>()
  let current = ""
  const load = async (vault: string) => {
    plain()
    localStorage.clear()
    const items = (JSON.parse(fs.readFileSync(vault, "utf8")) as { items?: Record<string, unknown> }).items ?? {}
    for (const [k, v] of Object.entries(items)) if (typeof v === "string") localStorage.setItem(k, v)
    for (const s of stores) await s.persist?.rehydrate()
    saved.set(vault, stores.map((s) => s.getState()))
    current = vault
  }
  await load(file)
  return {
    loaded: true,
    reset: async (line) => {
      const vault = !pin && line ? vaultFileFor(line.user, file) : file
      // Another person's vault: their own browser storage too, since some stores read it lazily.
      if (vault !== current) await load(vault)
      stores.forEach((s, i) => s.setState(saved.get(vault)![i]!, true))
      useBimChatStore.getState().clear()
    },
  }
}
