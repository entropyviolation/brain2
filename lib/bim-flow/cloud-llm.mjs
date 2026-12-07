/**
 * lib/bim-flow/cloud-llm.mjs — Free-tier cloud models (Groq, Cerebras, OpenRouter), on the Mac's server only
 *
 * The keys stay on the Mac: the app sends `POST /api/cloud-llm/chat` (`scripts/persist-api.mjs`) and this module
 * calls the provider. All three speak the OpenAI chat API. A model is named `provider/id`, such as
 * `groq/llama-3.3-70b-versatile` or `openrouter/nvidia/nemotron-3-ultra-550b-a55b:free`, so it can sit on a crew
 * ladder beside the Ollama names (`lib/bim-flow/cloud.ts`).
 *
 * Keys: `GROQ_API_KEY`, `CEREBRAS_API_KEY`, `OPENROUTER_API_KEY` (or the same with `BRAIN2_` in front), from the
 * env or the gitignored `.env.local`. A provider with no key is not offered.
 *
 * Structured answers: the JSON Schema goes in the system prompt and `response_format` asks for a JSON object.
 * A model that refuses JSON mode is asked once more without it, and the first `{…}` in its reply is read.
 */

import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { CLOUD_DEFAULTS, CLOUD_PROVIDERS, CloudError, cloudChatWithKey, readJsonReply, splitCloudModel } from "./cloud-chat.mjs"

export { CLOUD_DEFAULTS, CLOUD_PROVIDERS, CloudError, cloudChatWithKey, readJsonReply, splitCloudModel }

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..")

function envLine(text, name) {
  for (const key of [`BRAIN2_${name}=`, `${name}=`]) {
    const line = String(text)
      .split(/\r?\n/)
      .find((row) => row.startsWith(key))
    const value = line?.slice(key.length).trim().replace(/^["']|["']$/g, "")
    if (value) return value
  }
  return ""
}

/** The provider's key, or "". */
export function cloudKey(provider, env = process.env, root = ROOT) {
  const spec = CLOUD_PROVIDERS[provider]
  if (!spec) return ""
  const fromEnv = env[`BRAIN2_${spec.key}`] || env[spec.key]
  if (fromEnv && String(fromEnv).trim()) return String(fromEnv).trim()
  for (const file of [".env.local", ".env"]) {
    try {
      const v = envLine(fs.readFileSync(path.join(root, file), "utf8"), spec.key)
      if (v) return v
    } catch {
      /* no file */
    }
  }
  return ""
}

/** Providers that have a key. */
export const cloudProviders = (env = process.env, root = ROOT) => Object.keys(CLOUD_PROVIDERS).filter((p) => cloudKey(p, env, root))

/** Not chat models: speech, guards, embeddings. */
const NOT_CHAT = /whisper|tts|guard|playai|embed|distil|orpheus|prompt-guard|compound/i

let listed = { at: 0, models: /** @type {{ name: string, provider: string }[]} */ ([]) }

/** Chat models each keyed provider offers now; OpenRouter only its `:free` ones. Kept 10 minutes. */
export async function listCloudModels({ fetchImpl = fetch, env = process.env, root = ROOT, fresh = false } = {}) {
  if (!fresh && Date.now() - listed.at < 600_000 && listed.models.length) return listed.models
  const out = []
  for (const provider of cloudProviders(env, root)) {
    const spec = CLOUD_PROVIDERS[provider]
    try {
      const res = await fetchImpl(`${spec.base}/models`, { headers: { Authorization: `Bearer ${cloudKey(provider, env, root)}` }, signal: AbortSignal.timeout(10_000) })
      if (!res.ok) throw new Error(`${spec.label} ${res.status}`)
      const body = await res.json()
      const ids = (Array.isArray(body?.data) ? body.data : []).map((m) => String(m?.id ?? "")).filter(Boolean)
      const keep = ids.filter((id) => !NOT_CHAT.test(id) && (provider !== "openrouter" || id.endsWith(":free")))
      for (const id of keep.sort()) out.push({ name: `${provider}/${id}`, provider })
    } catch {
      // A provider that does not answer still offers its default, so a pick can be tried.
      out.push({ name: CLOUD_DEFAULTS[provider], provider })
    }
  }
  listed = { at: Date.now(), models: out }
  return out
}

/**
 * One structured call with this Mac's key. Answers `{ parsed, model, ms, usage }` or throws `CloudError` (status
 * 429 on a free-tier limit, 400 for an unknown model or a provider with no key).
 */
export async function cloudChat(req, { fetchImpl = fetch, env = process.env, root = ROOT, timeoutMs = 60_000 } = {}) {
  const named = splitCloudModel(req?.model)
  if (!named) throw new CloudError(`not a cloud model: ${req?.model}`, 400)
  const key = cloudKey(named.provider, env, root)
  if (!key) throw new CloudError(`no ${CLOUD_PROVIDERS[named.provider].key} in .env.local`, 400)
  return cloudChatWithKey(req, { key, fetchImpl, timeoutMs })
}

/** Every keyed provider's key, for the iPhone app to hold while the Mac is off (`GET /api/cloud-llm/keys`). */
export function cloudKeys(env = process.env, root = ROOT) {
  return Object.fromEntries(cloudProviders(env, root).map((p) => [p, cloudKey(p, env, root)]))
}
