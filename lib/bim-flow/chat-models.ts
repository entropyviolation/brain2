/**
 * lib/bim-flow/chat-models.ts — Find the models BIM chat can use, on the Mac or the iPhone
 *
 * The Mac (Electron, a desktop tab) asks its own Ollama. The iPhone app asks the
 * Mac it syncs with, through `/api/ollama` (`scripts/persist-api.mjs`) and the
 * hub token, and runs the flow on its own copy of the vault. With the Mac off it runs
 * every step on a cloud model straight from the phone, when the phone holds a key
 * (`phone-cloud.ts`). No models at all means null: chat stays on the grammar ladder.
 */

import { isPhoneWebStorage } from "@/lib/phone-device"
import { cloudOnlyCrew, withCloudRung } from "./cloud"
import { crewFor, type Crew } from "./crew"
import { listOllamaModels, setModelEndpoint } from "./ollama"
import { copyKeysFromMac, macOffModel, setDirectCloud } from "./phone-cloud"

const TTL_MS = 60_000
let cached: { at: number; crew: Crew | null } | null = null

function savedMainModel(): string | undefined {
  try {
    const raw = localStorage.getItem("bimflow-model")
    const v = raw ? JSON.parse(raw) : null
    return typeof v === "string" ? v : undefined
  } catch {
    return undefined
  }
}

/**
 * Models too big to sit beside the 3B and the 14B on a 32 GB Mac. A call to one pushes the others out, and the
 * next chat turn pays a reload (a router call took the whole 45 s timeout after one: `docs/BIM_CHAT_USAGE.md` §9).
 * Chat and its BIMBIES leave them out of every ladder, unless one is the only model or the chosen main model.
 * A lab that wants one names it on the node or the run.
 */
export const NOT_RESIDENT = ["qwen3:30b-a3b"]

export function residentCrew(crew: Crew | null): Crew | null {
  if (!crew) return null
  const keep = (ladder: string[]) => {
    const cut = ladder.filter((m) => !NOT_RESIDENT.includes(m) || m === crew.main)
    return cut.length ? cut : ladder
  }
  const out = { ...crew }
  for (const role of Object.keys(crew) as (keyof Crew)[]) if (role !== "main") (out as Record<string, unknown>)[role] = keep(crew[role] as string[])
  return out
}

/**
 * The crew for this device, checked at most once a minute. The BIG setting's cloud rung is laid on each time
 * (`withCloudRung`, `lib/bim-flow/cloud.ts`), so a turn sent with `big:` gets it at once.
 */
export async function chatCrew(): Promise<Crew | null> {
  return withCloudRung(await localCrew())
}

async function localCrew(): Promise<Crew | null> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.crew
  const crew = isPhoneWebStorage() ? await phoneCrew() : await macCrew()
  cached = { at: Date.now(), crew }
  return crew
}

async function macCrew(): Promise<Crew | null> {
  const installed = await listOllamaModels()
  return installed ? residentCrew(crewFor(installed, savedMainModel())) : null
}

/**
 * The iPhone: the Mac's models through the hub while it answers (and a fresh copy of its cloud keys). With no
 * Mac, or no Ollama on it, every step runs on one cloud model called from the phone (`phone-cloud.ts`).
 */
async function phoneCrew(): Promise<Crew | null> {
  const { phoneHubRoute } = await import("@/lib/phone-window")
  const hub = await phoneHubRoute()
  if (hub.url) {
    setModelEndpoint({ base: `${hub.url}/api/ollama`, headers: hub.headers })
    const crew = await macCrew()
    if (crew) {
      setDirectCloud(false)
      void copyKeysFromMac(hub)
      return crew
    }
  }
  const model = macOffModel()
  setDirectCloud(!!model)
  return model ? cloudOnlyCrew(model) : null
}

/** Forget the last check, so the next line looks again (after the Mac comes back). */
export function forgetChatCrew(): void {
  cached = null
}
