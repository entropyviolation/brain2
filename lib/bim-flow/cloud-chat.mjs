/**
 * lib/bim-flow/cloud-chat.mjs — One structured call to a free-tier cloud model, with the key passed in
 *
 * No Node imports, so the Mac's server (`cloud-llm.mjs`, which finds the key in `.env.local`) and the iPhone app
 * (`phone-cloud.ts`, which holds a copy of the key for when the Mac is off) run the same request. All three
 * providers speak the OpenAI chat API and allow calls from a web view (CORS `*`, checked 2026-12-06).
 */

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
 * One structured call with the key in hand. Answers `{ parsed, model, ms, usage }` or throws `CloudError` (status
 * 429 on a free-tier limit, 400 for an unknown model or no key). `signal` is the caller's own abort.
 *
 * @param {{ model: string, system: string, user: string, schema?: Record<string, unknown>, maxTokens?: number, temperature?: number }} req
 * @param {{ key?: string, fetchImpl?: typeof fetch, timeoutMs?: number, signal?: AbortSignal }} [opts]
 */
export async function cloudChatWithKey({ model, system, user, schema, maxTokens = 400, temperature = 0 }, { key, fetchImpl = fetch, timeoutMs = 60_000, signal } = {}) {
  const named = splitCloudModel(model)
  if (!named) throw new CloudError(`not a cloud model: ${model}`, 400)
  const spec = CLOUD_PROVIDERS[named.provider]
  if (!key) throw new CloudError(`no ${spec.key}`, 400)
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
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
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
