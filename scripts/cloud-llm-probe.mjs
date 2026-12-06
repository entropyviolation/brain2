#!/usr/bin/env node
/**
 * scripts/cloud-llm-probe.mjs — A small, budgeted test of every free cloud chat model
 *
 *   npm run cloud:probe                       plan only: which models, how many requests, no calls
 *   npm run cloud:probe -- --run              run it and write data/cloud-probe/<date>.json
 *   npm run cloud:probe -- --run --or-cap 20  spend at most 20 OpenRouter requests (default 24)
 *   npm run cloud:probe -- --run --only qwen  only models whose name holds "qwen"; merged into today's file
 *
 * Four short cases, all demo fiction. Each one is a structured `{…}` call through `cloudChat`, the same path BIM
 * uses. Groq and Cerebras have big daily limits, so every model gets every case. OpenRouter's free tier allows
 * about 50 requests a day across all models, so it runs in two passes: every model gets case 1 once, then only
 * the models that passed it get the other cases, until `--or-cap` real requests are spent. A model that fails
 * with a provider error is not tried again. Every real HTTP request is counted, retries included.
 *
 * Listing models (`/models`) and reading the OpenRouter key (`/key`) do not use any chat quota.
 */

import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { CLOUD_PROVIDERS, cloudChat, cloudKey, cloudProviders } from "../lib/bim-flow/cloud-llm.mjs"

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const args = process.argv.slice(2)
const RUN = args.includes("--run")
const OR_CAP = Number(args[args.indexOf("--or-cap") + 1]) || 24
const ONLY = args.includes("--only") ? args[args.indexOf("--only") + 1] : ""

/** Not chat models, or the same model under a second name. */
const SKIP = /whisper|orpheus|guard|safeguard|embed|^~/i

const TODAY = "Saturday 5 December 2026"

export const CASES = [
  {
    id: "pending",
    title: "Reads a snoozed to-do",
    system: `Today is ${TODAY}. You answer questions about the user's to-dos from the facts given. Be exact about state.`,
    user: `To-do: "Call Ada Lovelace about the loom draft". Added Tuesday. Snoozed on Thursday until Monday 7 December. Not marked done. Not deleted.\n\nQuestion: did I finish the loom call or drop it?`,
    schema: { type: "object", properties: { state: { type: "string", enum: ["done", "dropped", "pending"] }, answer: { type: "string" } }, required: ["state", "answer"] },
    score: (o) => o?.state === "pending",
  },
  {
    id: "split",
    title: "Files a two-part line",
    system: "You file one chat line. Split it into parts. A part is tracking (a measured fact about the user's day: sleep, mood, exercise, money) or list (something to do or buy). Name the list for list parts. For tracking give a metric and a number.",
    user: "slept 7.5 hours and need to buy oat milk",
    schema: {
      type: "object",
      properties: { parts: { type: "array", items: { type: "object", properties: { text: { type: "string" }, goes: { type: "string", enum: ["tracking", "list"] }, list: { type: "string" }, metric: { type: "string" }, value: { type: "number" } }, required: ["text", "goes"] } } },
      required: ["parts"],
    },
    score: (o) => {
      const parts = Array.isArray(o?.parts) ? o.parts : []
      const sleep = parts.find((p) => p.goes === "tracking" && /sleep/i.test(`${p.metric} ${p.text}`) && Number(p.value) === 7.5)
      const milk = parts.find((p) => p.goes === "list" && /oat milk/i.test(p.text) && /shop|grocer|buy/i.test(String(p.list ?? "")))
      return parts.length === 2 && Boolean(sleep && milk)
    },
  },
  {
    id: "math",
    title: "Adds and divides",
    system: "You pull numbers out of a workout line and compute. Round to one decimal.",
    user: "ran 5 km in 27 minutes this morning, then walked 2.5 km home. Total distance, and my running pace in minutes per km?",
    schema: { type: "object", properties: { total_km: { type: "number" }, run_pace_min_per_km: { type: "number" } }, required: ["total_km", "run_pace_min_per_km"] },
    score: (o) => Number(o?.total_km) === 7.5 && Math.abs(Number(o?.run_pace_min_per_km) - 5.4) < 0.051,
  },
  {
    id: "ask",
    title: "Asks when a line is bare",
    system: "You file one chat line into Lists, Tracking or Inbox. If you cannot tell what the user wants done with it, do not guess: ask one short question and give two to four short answer choices.",
    user: "Carl Jung",
    schema: { type: "object", properties: { action: { type: "string", enum: ["file", "ask"] }, goes: { type: "string" }, question: { type: "string" }, choices: { type: "array", items: { type: "string" } } }, required: ["action"] },
    score: (o) => o?.action === "ask" && typeof o?.question === "string" && o.question.length > 3,
  },
]

// ------------------------------------------------------------------ count every request, keep rate-limit headers

const spent = { groq: 0, cerebras: 0, openrouter: 0 }
let lastHeaders = {}
const countingFetch = async (url, init) => {
  const provider = Object.keys(CLOUD_PROVIDERS).find((p) => String(url).startsWith(CLOUD_PROVIDERS[p].base))
  if (provider && init?.method === "POST") spent[provider]++
  const res = await fetch(url, init)
  const h = {}
  for (const [k, v] of res.headers) if (/ratelimit|retry-after/i.test(k)) h[k] = v
  if (Object.keys(h).length) lastHeaders[provider] = h
  return res
}

async function listChat(provider) {
  const spec = CLOUD_PROVIDERS[provider]
  const res = await fetch(`${spec.base}/models`, { headers: { Authorization: `Bearer ${cloudKey(provider)}` } })
  const body = await res.json()
  return (body.data ?? [])
    .filter((m) => !SKIP.test(m.id))
    .filter((m) => provider !== "openrouter" || String(m.id).endsWith(":free"))
    .map((m) => ({
      name: `${provider}/${m.id}`,
      provider,
      context: m.context_length ?? m.context_window ?? null,
      inputs: m.architecture?.input_modalities ?? ["text"],
      label: m.name ?? m.id,
    }))
}

async function orKey() {
  try {
    const res = await fetch("https://openrouter.ai/api/v1/key", { headers: { Authorization: `Bearer ${cloudKey("openrouter")}` } })
    const d = (await res.json()).data ?? {}
    return { usage_daily: d.usage_daily, limit: d.limit, is_free_tier: d.is_free_tier }
  } catch {
    return null
  }
}

async function one(model, c) {
  const t0 = Date.now()
  const before = { ...spent }
  try {
    const out = await cloudChat({ model: model.name, system: c.system, user: c.user, schema: c.schema, maxTokens: 300 }, { fetchImpl: countingFetch, timeoutMs: 60_000 })
    return { model: model.name, case: c.id, ok: true, pass: Boolean(c.score(out.parsed)), ms: out.ms, usage: out.usage, parsed: out.parsed, requests: spent[model.provider] - before[model.provider] }
  } catch (e) {
    return { model: model.name, case: c.id, ok: false, pass: false, ms: Date.now() - t0, status: e?.status ?? null, error: String(e?.message ?? e).slice(0, 240), requests: spent[model.provider] - before[model.provider] }
  }
}

const providers = cloudProviders()
const models = (await Promise.all(providers.map(listChat))).flat().filter((m) => !ONLY || m.name.includes(ONLY))
const plan = { groq: 0, cerebras: 0, openrouter: 0 }
for (const m of models) plan[m.provider] += m.provider === "openrouter" ? 1 : CASES.length
console.log(`Models: ${models.length} (${providers.map((p) => `${p} ${models.filter((m) => m.provider === p).length}`).join(", ")})`)
console.log(`Planned requests (first tries): groq ${plan.groq}, cerebras ${plan.cerebras}, openrouter ${plan.openrouter} + up to ${OR_CAP - plan.openrouter} more (cap ${OR_CAP})`)
const keyBefore = await orKey()
console.log(`OpenRouter key before: ${JSON.stringify(keyBefore)}`)
if (!RUN) {
  for (const m of models) console.log(`  ${m.name}`)
  console.log("\nAdd --run to spend them.")
  process.exit(0)
}

const results = []
const log = (r) => console.log(`${r.pass ? "PASS" : r.ok ? "miss" : "FAIL"}  ${String(r.ms).padStart(6)} ms  ${r.case.padEnd(8)} ${r.model}${r.ok ? "" : `  ${r.error}`}`)

// Groq and Cerebras: every case, one model at a time per provider, providers side by side.
await Promise.all(
  ["groq", "cerebras"].map(async (p) => {
    for (const m of models.filter((x) => x.provider === p))
      for (const c of CASES) {
        const r = await one(m, c)
        results.push(r)
        log(r)
      }
  }),
)

// OpenRouter pass 1: case 1 for every model, one at a time (its free tier also caps about 20 a minute).
const orModels = models.filter((m) => m.provider === "openrouter")
const passed = []
for (const m of orModels) {
  if (spent.openrouter >= OR_CAP) break
  const r = await one(m, CASES[0])
  results.push(r)
  log(r)
  if (r.ok) passed.push({ m, ms: r.ms })
}
// Pass 2: the rest of the cases for models that answered, fastest first, until the cap.
passed.sort((a, b) => a.ms - b.ms)
for (const c of CASES.slice(1))
  for (const { m } of passed) {
    if (spent.openrouter + 2 > OR_CAP) break
    const r = await one(m, c)
    results.push(r)
    log(r)
  }

const keyAfter = await orKey()
const out = {
  at: new Date().toISOString(),
  cases: CASES.map(({ id, title, system, user }) => ({ id, title, system, user })),
  models,
  results,
  spent,
  orCap: OR_CAP,
  openrouterKey: { before: keyBefore, after: keyAfter },
  rateLimitHeaders: lastHeaders,
}
const dir = path.join(ROOT, "data", "cloud-probe")
fs.mkdirSync(dir, { recursive: true })
const file = path.join(dir, `${out.at.slice(0, 10)}.json`)
if (ONLY && fs.existsSync(file)) {
  // A partial rerun replaces only its own models' rows in today's file.
  const old = JSON.parse(fs.readFileSync(file, "utf8"))
  const mine = new Set(models.map((m) => m.name))
  out.models = [...old.models.filter((m) => !mine.has(m.name)), ...models]
  out.results = [...old.results.filter((r) => !mine.has(r.model)), ...results]
  out.spent = Object.fromEntries(Object.keys(spent).map((p) => [p, (old.spent?.[p] ?? 0) + spent[p]]))
  out.rateLimitHeaders = { ...old.rateLimitHeaders, ...lastHeaders }
  out.openrouterKey = { before: old.openrouterKey?.before, after: keyAfter }
}
fs.writeFileSync(file, JSON.stringify(out, null, 2))
console.log(`\nRequests spent: ${JSON.stringify(spent)}\nWrote ${path.relative(ROOT, file)}`)
