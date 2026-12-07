/**
 * lib/bim-flow/phone-cloud.ts — BIM chat on the iPhone when the Mac is off: a free cloud model, called from the phone
 *
 * The iPhone app has no model of its own. With the Mac up, every call goes through the Mac (`/api/ollama`, and
 * `/api/cloud-llm/chat` for a cloud model). With the Mac off, asleep or out of reach, chat used to say it could
 * not reach the models. Now, when the phone holds a key, every step of the turn runs on one cloud model, called
 * straight from the phone (`cloudChatWithKey`, `lib/bim-flow/cloud-chat.mjs`).
 *
 * The keys are the Mac's own (`GROQ_API_KEY` …, `.env.local`). The phone copies them from the Mac while the Mac
 * answers (`GET /api/cloud-llm/keys`, owner only, hub token) and keeps them in its own `localStorage`, outside the
 * vault. The **MAC OFF** switch in BIM's side panel turns the fallback off; it is on by default, and with no keys
 * copied it does nothing.
 *
 * Secrets are cut before any cloud call (`ollamaCall`). Background jobs never use it (`cloud.ts`).
 */

import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"
import { cloudChatWithKey, CLOUD_DEFAULTS, splitCloudModel } from "./cloud-chat.mjs"
import { useCloudModels } from "./cloud"

export type CloudProvider = "groq" | "cerebras" | "openrouter"
export type CloudKeys = Partial<Record<CloudProvider, string>>

/** Which provider is tried first when the BIG model's provider has no key here. Groq and Cerebras before OpenRouter's free hosts. */
const PROVIDER_ORDER: CloudProvider[] = ["groq", "cerebras", "openrouter"]

interface PhoneCloudState {
  /** MAC OFF: use a cloud model when the Mac does not answer. */
  on: boolean
  keys: CloudKeys
  /** When the keys were last copied from the Mac. */
  copiedAt: number | null
  setOn: (on: boolean) => void
  setKeys: (keys: CloudKeys) => void
}

export const usePhoneCloud = create<PhoneCloudState>()(
  persist(
    (set) => ({
      on: true,
      keys: {},
      copiedAt: null,
      setOn: (on) => set({ on }),
      setKeys: (keys) => set({ keys, copiedAt: Date.now() }),
    }),
    { name: "bim-phone-cloud", storage: createJSONStorage(() => localStorage) },
  ),
)

/**
 * The model chat runs on while the Mac is off, or null. The BIG model when its provider is keyed here, else the
 * first keyed provider's default.
 */
export function macOffModel(state: Pick<PhoneCloudState, "on" | "keys"> = usePhoneCloud.getState(), big: string = useCloudModels.getState().model): string | null {
  if (!state.on) return null
  const named = splitCloudModel(big)
  if (named && state.keys[named.provider as CloudProvider]) return big
  const provider = PROVIDER_ORDER.find((p) => state.keys[p])
  return provider ? CLOUD_DEFAULTS[provider] : null
}

// ---------------------------------------------------------------- direct calls

let direct = false

/** True while chat runs on the phone's own cloud key (the Mac did not answer the last check). */
export const directCloud = (): boolean => direct

export function setDirectCloud(on: boolean): void {
  direct = on
}

/** One structured call from this phone, with its own copy of the key. */
export async function askCloudDirect(
  req: { model: string; system: string; user: string; schema: Record<string, unknown>; maxTokens: number; temperature: number },
  signal?: AbortSignal,
): Promise<unknown> {
  const named = splitCloudModel(req.model)
  const key = named ? usePhoneCloud.getState().keys[named.provider as CloudProvider] : undefined
  const out = await cloudChatWithKey(req, { key, timeoutMs: 90_000, signal })
  return out.parsed
}

// ---------------------------------------------------------------- copy from the Mac

const COPY_EVERY_MS = 6 * 60 * 60_000
let copying: Promise<void> | null = null

/**
 * Copy the Mac's cloud keys to this phone, at most every 6 hours. Quiet on failure: an older copy stays. A Mac
 * with no keys clears the copy, so a key removed there stops working here too.
 */
export function copyKeysFromMac(hub: { url: string; headers: Record<string, string> }, now = Date.now()): Promise<void> {
  const { copiedAt } = usePhoneCloud.getState()
  if (copying || (copiedAt && now - copiedAt < COPY_EVERY_MS)) return copying ?? Promise.resolve()
  copying = (async () => {
    try {
      const res = await fetch(`${hub.url}/api/cloud-llm/keys`, { headers: hub.headers, signal: AbortSignal.timeout(10_000) })
      if (!res.ok) return
      const body = (await res.json()) as { ok?: boolean; keys?: Record<string, unknown> }
      if (!body.ok || !body.keys) return
      const keys: CloudKeys = {}
      for (const p of PROVIDER_ORDER) if (typeof body.keys[p] === "string" && body.keys[p]) keys[p] = body.keys[p] as string
      usePhoneCloud.getState().setKeys(keys)
    } catch {
      /* the Mac went away mid-copy; the old copy stays */
    } finally {
      copying = null
    }
  })()
  return copying
}
