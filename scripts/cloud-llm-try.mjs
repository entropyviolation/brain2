#!/usr/bin/env node
/**
 * scripts/cloud-llm-try.mjs — Try the free cloud models from the terminal, side by side
 *
 *   npm run cloud:try                         list keyed providers and their chat models
 *   npm run cloud:try -- "your prompt"        one default model per keyed provider
 *   npm run cloud:try -- "prompt" groq/llama-3.3-70b-versatile cerebras/gpt-oss-120b
 *
 * Each model gets the same prompt and a tiny `{ answer }` schema, the same shape BIM's calls use.
 * Keys come from `.env.local` (`lib/bim-flow/cloud-llm.mjs`). Nothing is saved.
 */

import { CLOUD_DEFAULTS, cloudChat, cloudProviders, listCloudModels } from "../lib/bim-flow/cloud-llm.mjs"

const [prompt, ...named] = process.argv.slice(2)
const keyed = cloudProviders()

if (!keyed.length) {
  console.log("No cloud keys yet. Add one or more to .env.local:\n  GROQ_API_KEY=…        (console.groq.com/keys)\n  CEREBRAS_API_KEY=…    (cloud.cerebras.ai)\n  OPENROUTER_API_KEY=…  (openrouter.ai/keys)")
  process.exit(1)
}

if (!prompt) {
  const models = await listCloudModels({ fresh: true })
  console.log(`Keyed: ${keyed.join(", ")}\n`)
  for (const m of models) console.log(`  ${m.name}`)
  console.log(`\nTry: npm run cloud:try -- "what should I name a grey cat?" ${models[0]?.name ?? ""}`)
  process.exit(0)
}

const models = named.length ? named : keyed.map((p) => CLOUD_DEFAULTS[p])
const schema = { type: "object", properties: { answer: { type: "string" } }, required: ["answer"] }
await Promise.all(
  models.map(async (model) => {
    try {
      const out = await cloudChat({ model, system: "Answer the user plainly and briefly.", user: prompt, schema, maxTokens: 400 })
      const tokens = out.usage?.total_tokens ? ` · ${out.usage.total_tokens} tokens` : ""
      console.log(`\n── ${model} · ${out.ms} ms${tokens}\n${out.parsed?.answer ?? JSON.stringify(out.parsed)}`)
    } catch (error) {
      console.log(`\n── ${model} · failed\n${error instanceof Error ? error.message : String(error)}`)
    }
  }),
)
