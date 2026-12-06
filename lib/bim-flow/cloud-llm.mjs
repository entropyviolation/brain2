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

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..")

export const CLOUD_PROVIDERS = {
  groq: { base: "https://api.groq.com/openai/v1", key: "GROQ_API_KEY", label: "Groq" },
  cerebras: { base: "https://api.cerebras.ai/v1", key: "CEREBRAS_API_KEY", label: "Cerebras" },
  openrouter: { base: "https://openrouter.ai/api/v1", key: "OPENROUTER_API_KEY", label: "OpenRouter" },
}

/** One pick per provider when nothing else is named. Live ids come from `listCloudModels`. */
export const CLOUD_DEFAULTS = {
  groq: "groq/openai/gpt-oss-120b",
  cerebras: "cerebras/gpt-oss-120b",
  openrouter: "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free",
}

/** `groq/llama-3.3-70b-versatile` → `{ provider: "groq", id: "llama-3.3-70b-versatile" }`, or null. */
export function splitCloudModel(name) {
  const m = /^(groq|cerebras|openrouter)\/(.+)$/.exec(String(name ?? ""))
  return m ? { provider: m[1], id: m[2] } : null
}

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

/** The first JSON object in a reply: plain, fenced, or after some words. */
export function readJsonReply(text) {
  const t = String(text ?? "").trim()
  try {
    return JSON.parse(t)
  } catch {}
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(t)
  if (fenced) {
    try {
      return JSON.parse(fenced[1].trim())
    } catch {}
  }
  const a = t.indexOf("{")
  const b = t.lastIndexOf("}")
  if (a >= 0 && b > a) {
    try {
      return JSON.parse(t.slice(a, b + 1))
    } catch {}
  }
  return undefined
}

export class CloudError extends Error {
  constructor(message, status) {
    super(message)
    this.name = "CloudError"
    this.status = status
  }
}

/**
 * One structured call. Answers `{ parsed, model, ms, usage }` or throws `CloudError` (status 429 on a free-tier
 * limit, 400 for an unknown model or a provider with no key).
 */
export async function cloudChat({ model, system, user, schema, maxTokens = 400, temperature = 0 }, { fetchImpl = fetch, env = process.env, root = ROOT, timeoutMs = 60_000 } = {}) {
  const named = splitCloudModel(model)
  if (!named) throw new CloudError(`not a cloud model: ${model}`, 400)
  const spec = CLOUD_PROVIDERS[named.provider]
  const key = cloudKey(named.provider, env, root)
  if (!key) throw new CloudError(`no ${spec.key} in .env.local`, 400)
  const shape = schema ? `\n\nAnswer with one JSON object only, no other words. It must match this JSON Schema:\n${JSON.stringify(schema)}` : ""
  // Reasoning models (gpt-oss, qwen3, deepseek-r1) spend tokens thinking before the answer, so the local cap is too small.
  const max_tokens = Math.min(8192, Math.max(1024, maxTokens * 3))
  const base = { model: named.id, temperature, max_tokens, messages: [{ role: "system", content: `${system}${shape}` }, { role: "user", content: user }] }
  const t0 = Date.now()
  const post = (body) =>
    fetchImpl(`${spec.base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}`, ...(named.provider === "openrouter" ? { "X-Title": "Brain2" } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
  let res = await post(schema ? { ...base, response_format: { type: "json_object" } } : base)
  // A free tier can cap output tokens per minute below our ask ("Limit 1000, Requested 1200"): ask once at its limit.
  if (res.status === 413 || res.status === 429 || res.status === 400) {
    const said = await res.clone().text()
    // What is left this minute: the limit less what was used ("Limit 1000, Used 20, Requested 1000" → 980).
    const cap = /reduce max_tokens|Requested \d+/i.test(said) ? Number(/Limit (\d+)/.exec(said)?.[1]) - Number(/Used (\d+)/.exec(said)?.[1] ?? 0) : 0
    if (cap > 0 && cap < max_tokens) {
      base.max_tokens = cap
      res = await post(schema ? { ...base, response_format: { type: "json_object" } } : base)
    }
  }
  // Some models refuse JSON mode: ask once more without it and read the object out of the words.
  if (res.status === 400 && schema) res = await post(base)
  const text = await res.text()
  if (!res.ok) {
    let why = text.slice(0, 200)
    try {
      why = JSON.parse(text)?.error?.message ?? why
    } catch {}
    // OpenRouter's "Provider returned error" is the free model's host being busy, not your daily limit.
    const busy = res.status === 429 && /provider returned error/i.test(why)
    throw new CloudError(busy ? `${spec.label}: ${named.id} is busy upstream, try again later` : res.status === 429 ? `${spec.label} free limit reached: ${why}` : `${spec.label} ${res.status}: ${why}`, res.status)
  }
  let body
  try {
    body = JSON.parse(text)
  } catch {
    throw new CloudError(`${spec.label} gave no JSON body`, 502)
  }
  const content = body?.choices?.[0]?.message?.content ?? ""
  const parsed = schema ? readJsonReply(content) : content
  if (parsed === undefined) throw new CloudError(`${model} gave no JSON object${body?.choices?.[0]?.finish_reason === "length" ? " (hit the token cap)" : ""}`, 502)
  return { parsed, model, ms: Date.now() - t0, usage: body?.usage ?? null }
}
