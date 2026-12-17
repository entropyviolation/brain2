/**
 * scripts/reviewer-claude.mjs — The Reviewer BIMBY's two server halves, on the Mac only
 *
 * 1. `reviewerJson(req)`: one Claude API call that must answer in JSON (structured outputs). The key never leaves
 *    the Mac: `ANTHROPIC_API_KEY` (or `BRAIN2_ANTHROPIC_API_KEY`) from the env or the gitignored `.env.local`, else
 *    the zero-arg client, which reads an `ant auth login` profile. Model: `BRAIN2_REVIEWER_MODEL`, default
 *    `claude-opus-5-5`. Adaptive thinking, streamed, server-side refusal fallbacks on.
 * 2. `readTextsDay(date)`: every text of one local day from the texts report's thread files
 *    (`$TEXTS_HOME/out/threads/*.js`, default `~/texts-analysis`). Only threads the report builds are there.
 *
 * The person chose the Claude API for this job on 2026-12-16 (`docs/RENTED_GPU.md` keeps real chat off rented
 * boxes; this is not one). Served by `scripts/persist-api.mjs` at `POST /api/reviewer/claude` and
 * `GET /api/reviewer/texts?date=YYYY-MM-DD`.
 */

import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import Anthropic from "@anthropic-ai/sdk"

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
export const DEFAULT_REVIEWER_MODEL = "claude-opus-5-5"
const EFFORTS = new Set(["low", "medium", "high", "xhigh", "max"])

function envValue(name, env = process.env, root = ROOT) {
  for (const key of [`BRAIN2_${name}`, name]) if (env[key]) return String(env[key]).trim()
  try {
    const text = fs.readFileSync(path.join(root, ".env.local"), "utf8")
    for (const key of [`BRAIN2_${name}=`, `${name}=`]) {
      const line = text.split(/\r?\n/).find((row) => row.startsWith(key))
      const value = line?.slice(key.length).trim().replace(/^["']|["']$/g, "")
      if (value) return value
    }
  } catch {
    /* no .env.local */
  }
  return ""
}

let cached = null
function client() {
  if (cached) return cached
  const apiKey = envValue("ANTHROPIC_API_KEY")
  cached = apiKey ? new Anthropic({ apiKey }) : new Anthropic()
  return cached
}

export const reviewerModel = () => envValue("REVIEWER_MODEL") || DEFAULT_REVIEWER_MODEL

/**
 * `{ system, context?, user, schema, effort?, maxTokens? }` → `{ json, model, usage }`.
 * `context` is the day's shared block (tracking ledger, open loops); it is cached, so the many per-conversation
 * calls of one night pay for it once.
 */
export async function reviewerJson(req) {
  const { system, context, user, schema } = req ?? {}
  if (typeof system !== "string" || typeof user !== "string" || !schema || typeof schema !== "object") {
    throw Object.assign(new Error("Expected { system, user, schema }"), { status: 400 })
  }
  const effort = EFFORTS.has(req.effort) ? req.effort : "high"
  const maxTokens = Math.min(Math.max(Number(req.maxTokens) || 32000, 1024), 64000)
  const systemBlocks = [{ type: "text", text: system }]
  if (typeof context === "string" && context.trim()) systemBlocks.push({ type: "text", text: context, cache_control: { type: "ephemeral" } })

  const stream = client().beta.messages.stream({
    model: reviewerModel(),
    max_tokens: maxTokens,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    thinking: { type: "adaptive" },
    output_config: { effort, format: { type: "json_schema", schema } },
    system: systemBlocks,
    messages: [{ role: "user", content: user }],
  })
  const msg = await stream.finalMessage()
  if (msg.stop_reason === "refusal") {
    throw Object.assign(new Error(`Claude declined (${msg.stop_details?.category ?? "no category"})`), { status: 422 })
  }
  if (msg.stop_reason === "max_tokens") throw Object.assign(new Error("Claude ran out of room before the JSON closed"), { status: 502 })
  const text = msg.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("")
  let json
  try {
    json = JSON.parse(text)
  } catch {
    throw Object.assign(new Error("Claude's answer was not JSON"), { status: 502 })
  }
  const u = msg.usage ?? {}
  return {
    json,
    model: msg.model,
    usage: {
      input: u.input_tokens ?? 0,
      output: u.output_tokens ?? 0,
      cacheRead: u.cache_read_input_tokens ?? 0,
      cacheWrite: u.cache_creation_input_tokens ?? 0,
    },
  }
}

// ---------------------------------------------------------------- texts of one day

export const textsHome = (env = process.env) => (env.TEXTS_HOME ? path.resolve(env.TEXTS_HOME) : path.join(os.homedir(), "texts-analysis"))

/** A thread file is `window.__thread&&window.__thread({ id, name, msgs })`; each msg is `[seconds, fromMe, who, text, id, …]`. */
export function parseThreadFile(raw) {
  const open = raw.indexOf("(")
  const close = raw.lastIndexOf(")")
  if (open < 0 || close <= open) return null
  try {
    const t = JSON.parse(raw.slice(open + 1, close))
    return t && Array.isArray(t.msgs) ? t : null
  } catch {
    return null
  }
}

const localDay = (ms) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

/** Pure: the threads' messages on `date`, one entry per thread that has any, in time order. */
export function textsOnDay(threads, date) {
  const out = []
  for (const t of threads) {
    const msgs = []
    for (const m of t.msgs) {
      const [secs, me, who, text, mid] = m
      if (typeof secs !== "number" || typeof text !== "string" || !text.trim()) continue
      const at = secs * 1000
      if (localDay(at) !== date) continue
      msgs.push({ at, me: !!me, who: typeof who === "string" ? who : "", text, id: String(mid ?? `${t.id}-${secs}`) })
    }
    if (msgs.length) out.push({ id: String(t.id), name: String(t.name ?? t.id), msgs: msgs.sort((a, b) => a.at - b.at) })
  }
  return out
}

export function readTextsDay(date, home = textsHome()) {
  const dir = path.join(home, "out", "threads")
  let files = []
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith(".js"))
  } catch {
    return { ok: false, threads: [], error: "No texts report on this Mac yet (Data → Texts → Refresh)." }
  }
  const threads = []
  for (const f of files) {
    const t = parseThreadFile(fs.readFileSync(path.join(dir, f), "utf8"))
    if (t) threads.push(t)
  }
  return { ok: true, threads: textsOnDay(threads, date) }
}
