/**
 * lib/bim-flow/ollama.ts — Structured calls to the local Ollama daemon
 *
 * `OLLAMA_URL`: this Mac's daemon (`127.0.0.1:11434`) unless `BRAIN2_OLLAMA_URL`
 * (server code) or `NEXT_PUBLIC_BRAIN2_OLLAMA_URL` (the window) names another,
 * such as a tailnet box (`deploy/oracle/install-ollama.sh`). Every call sends a JSON schema in `format`, so the
 * model can only answer in that shape. Arrays carry `maxItems`: a small model
 * under a grammar will otherwise repeat items until it runs out of tokens.
 * `num_ctx` stays fixed, because a new value reloads the model (about 25s).
 * `BRAIN2_PROMPT_HEAD=1` puts one stable head in front of every system prompt (`prompt-head.ts`). Unset, the prompt is unchanged.
 * `BRAIN2_INTENT_CACHE=1` answers a paraphrase from a second map (`intent-cache.ts`) when the caller passes gate features and resolved ids. Unset, only the exact prompt cache answers.
 *
 * Every request goes through `modelFetch`: a time cap per try, retries on a
 * refused connection or a 5xx, and a circuit breaker. After `BREAK_AFTER` calls
 * in a row fail, the breaker opens for `COOL_MS` and every call throws
 * `ModelDownError` at once. `chatCrew()` then answers null, so BIM chat runs in
 * ROUTER mode (the grammar ladder) until one trial call gets through.
 */

import { archive } from "./archive"
import { RESIDENT_MODEL } from "./crew"
import { promptHeadOn, splitPrompt } from "./prompt-head"
import { intentCacheKey, intentCacheOn, type IntentKey } from "./intent-cache"
import { hasSecretSpans, stripSecretSpans } from "@/lib/secrets"
import { currentKeptLocalTexts, isOnDevice, scrubKeptLocal } from "@/lib/keep-local"
import { askCloud, isCloudModel } from "./cloud"
import { askCloudDirect, directCloud } from "./phone-cloud"

export { RESIDENT_MODEL }

/** This Mac's own daemon: the default, and what the Mac-side setup scripts check. */
export const LOCAL_OLLAMA_URL = "http://127.0.0.1:11434"

/** Where Ollama is. Set `BRAIN2_OLLAMA_URL` in `.env.local` (and `NEXT_PUBLIC_BRAIN2_OLLAMA_URL` for the window). */
export const OLLAMA_URL = (
  process.env.NEXT_PUBLIC_BRAIN2_OLLAMA_URL ||
  (typeof window === "undefined" ? process.env.BRAIN2_OLLAMA_URL : "") ||
  LOCAL_OLLAMA_URL
).replace(/\/+$/, "")

/**
 * Where model calls go. The Mac asks its own daemon. The iPhone app has no
 * daemon, so BIM chat points this at the Mac's `/api/ollama` proxy
 * (`scripts/persist-api.mjs`) with the hub token (`lib/bim-flow/chat-models.ts`).
 */
export interface ModelEndpoint {
  base: string
  headers?: Record<string, string>
}

let endpoint: ModelEndpoint = { base: OLLAMA_URL }

export function setModelEndpoint(next: ModelEndpoint | null): void {
  endpoint = next ?? { base: OLLAMA_URL }
}
/** Where calls go now (the Mac's daemon, or the hub's proxy on the phone). */
export const modelEndpoint = (): ModelEndpoint => endpoint

/** Where cloud calls go: this window's own `/api` on the Mac, the hub on the phone. */
function cloudHub(): { hub: string; headers?: Record<string, string> } {
  const hub = endpoint.base.endsWith("/api/ollama") ? endpoint.base.slice(0, -"/api/ollama".length) : ""
  return { hub, ...(endpoint.headers ? { headers: endpoint.headers } : {}) }
}

// ---------------------------------------------------------------- resilience

/** One try's cap when the caller sets none. A cold 30B load is about 25s; a long answer on it can take a minute more. */
export const CALL_TIMEOUT_MS = 120_000
/** Retries after the first try, for a refused connection, a 5xx or a 429. A timeout is not retried: the daemon is busy. */
export const RETRIES = 2
const BACKOFF_MS = 250
/** Failed calls in a row that open the breaker. */
export const BREAK_AFTER = 3
/** How long the breaker stays open before one trial call is let through. */
export const COOL_MS = 30_000

/** Thrown at once while the breaker is open: the local models are treated as down. */
export class ModelDownError extends Error {
  constructor(public readonly until: number) {
    super(`local models down (retry after ${new Date(until).toLocaleTimeString()})`)
    this.name = "ModelDownError"
  }
}

const circuit = { fails: 0, openUntil: 0, trial: false, lastError: "" }

/** True while the breaker is open. Once `COOL_MS` has passed it is false again, and the next call is the trial. */
export const modelDown = (now = Date.now()): boolean => circuit.openUntil > now

/** The breaker as plain data, for a status chip or a test. */
export function circuitState(now = Date.now()): { state: "closed" | "open" | "half-open"; fails: number; openUntil: number; lastError: string } {
  const state = circuit.openUntil > now ? "open" : circuit.openUntil ? "half-open" : "closed"
  return { state, fails: circuit.fails, openUntil: circuit.openUntil, lastError: circuit.lastError }
}

export function resetCircuit(): void {
  Object.assign(circuit, { fails: 0, openUntil: 0, trial: false, lastError: "" })
}

function succeeded(): void {
  Object.assign(circuit, { fails: 0, openUntil: 0, trial: false })
}

function failed(why: string, now = Date.now()): void {
  circuit.lastError = why.slice(0, 120)
  circuit.fails += 1
  // A failed trial reopens at once; a closed breaker opens on the `BREAK_AFTER`th failure in a row.
  if (circuit.trial || circuit.fails >= BREAK_AFTER) circuit.openUntil = now + COOL_MS
  circuit.trial = false
}

// ---------------------------------------------------------------- activity

/**
 * Model calls in flight in this process, and when one last started or ended. Kept on `globalThis` under one key, so
 * the Mac's server (`scripts/persist-api.mjs`, plain JS) reads the same count for `GET /api/ollama/status`, and the
 * llm lamp in BIM Chat (`useLlmLamp`, `components/Bim/console/bim-console.tsx`) flickers the moment its own call leaves.
 */
export interface ModelActivity {
  inFlight: number
  lastAt: number
}

const ACTIVITY_KEY = "__brain2ModelActivity"
const activityWatchers = new Set<() => void>()

function activity(): ModelActivity {
  const g = globalThis as unknown as Record<string, ModelActivity | undefined>
  return (g[ACTIVITY_KEY] ??= { inFlight: 0, lastAt: 0 })
}

/** A copy of the count, for the LED or a test. */
export const modelActivity = (): ModelActivity => ({ ...activity() })

/** Hear each call start and end, until the returned function is called. */
export function watchModelActivity(fn: () => void): () => void {
  activityWatchers.add(fn)
  return () => void activityWatchers.delete(fn)
}

function markModelBusy(delta: 1 | -1): void {
  const a = activity()
  a.inFlight = Math.max(0, a.inFlight + delta)
  a.lastAt = Date.now()
  for (const fn of activityWatchers)
    try {
      fn()
    } catch {}
}

const isTimeout = (e: unknown) => e instanceof Error && e.name === "TimeoutError"
const reasonOf = (signal?: AbortSignal) => (signal?.aborted ? signal.reason : undefined)

/** Both signals in one: aborted when either is. */
function either(a: AbortSignal | undefined, b: AbortSignal): AbortSignal {
  if (!a) return b
  if (typeof AbortSignal.any === "function") return AbortSignal.any([a, b])
  const c = new AbortController()
  const stop = (s: AbortSignal) => () => c.abort(s.reason)
  if (a.aborted) c.abort(a.reason)
  else if (b.aborted) c.abort(b.reason)
  else {
    a.addEventListener("abort", stop(a), { once: true })
    b.addEventListener("abort", stop(b), { once: true })
  }
  return c.signal
}

const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((done, fail) => {
    if (signal?.aborted) return fail(signal.reason)
    const t = setTimeout(done, ms)
    signal?.addEventListener("abort", () => (clearTimeout(t), fail(signal.reason)), { once: true })
  })

/**
 * `fetch` to the model daemon, with the cap, the retries and the breaker. A caller's own abort (a person
 * cancelling) is passed on and never counts against the daemon; a caller's timeout does. A 4xx is the
 * request's fault, not the daemon's: it is returned as is and counts as an answer.
 */
export async function modelFetch(url: string, init: RequestInit & { signal?: AbortSignal }, opts: { timeoutMs?: number; retries?: number } = {}): Promise<Response> {
  if (modelDown()) throw new ModelDownError(circuit.openUntil)
  markModelBusy(1)
  try {
    return await fetchWithRetries(url, init, opts)
  } finally {
    markModelBusy(-1)
  }
}

async function fetchWithRetries(url: string, init: RequestInit & { signal?: AbortSignal }, opts: { timeoutMs?: number; retries?: number }): Promise<Response> {
  const now = Date.now()
  if (modelDown(now)) throw new ModelDownError(circuit.openUntil)
  if (circuit.openUntil) circuit.trial = true
  const { timeoutMs = CALL_TIMEOUT_MS, retries = circuit.trial ? 0 : RETRIES } = opts
  const caller = init.signal ?? undefined
  let why = ""
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt) {
      try {
        await pause(BACKOFF_MS * 2 ** (attempt - 1), caller)
      } catch (e) {
        throw e
      }
    }
    try {
      const res = await fetch(url, { ...init, signal: either(caller, AbortSignal.timeout(timeoutMs)) })
      if (res.status >= 500 || res.status === 429) {
        why = `Ollama ${res.status}`
        continue
      }
      succeeded()
      return res
    } catch (error) {
      const callerReason = reasonOf(caller)
      if (callerReason !== undefined && !isTimeout(callerReason)) throw error // cancelled by a person: not the daemon's fault
      why = isTimeout(callerReason) || isTimeout(error) || isTimeout(reasonOf(AbortSignal.timeout(0))) ? "timed out" : error instanceof Error ? error.message : String(error)
      if (/timed out|timeout/i.test(why) || callerReason !== undefined) {
        why = "timed out"
        break
      }
    }
  }
  failed(why)
  throw new Error(`Ollama ${why}`)
}

/** Labs and live checks call this. It is the resident, so a bench does not load a second model. */
export const DEFAULT_MODEL = RESIDENT_MODEL
const NUM_CTX = 4096

export type ModelCall = (req: {
  /** An Ollama model for this call alone; omitted = the model the call was bound to. */
  model?: string
  system: string
  user: string
  schema: Record<string, unknown>
  maxTokens?: number
  /** Default 0 (same prompt, same answer). Conversation raises it so two reads of a book do not sound alike. */
  temperature?: number
  /**
   * C3. Set when the lane already has gate features and resolved ids. Used only when
   * `BRAIN2_INTENT_CACHE=1`. The raw line is not part of this key.
   */
  intent?: IntentKey
}) => Promise<unknown>

/** Exact prompt cache: model, system, user, schema, temperature. Process lifetime. */
const cache = new Map<string, unknown>()
/** Intent cache: hash of model, schema name, gate features, resolved ids. Process lifetime. Same value shape. */
const intentCache = new Map<string, unknown>()

/** Tests. Drops both prompt caches in this process. */
export function clearPromptCaches(): void {
  cache.clear()
  intentCache.clear()
}

/**
 * One finished (or failed) model call, as seen by `ollamaCall`. `loadMs`, `promptMs` and `evalMs` are Ollama's own
 * `load_duration`, `prompt_eval_duration` and `eval_duration`: a large `loadMs` means the model was cold or swapped
 * in. A cached answer has `cached: true` and no daemon time. Used by the BIM chat Trace and the scorecard.
 */
export interface ModelCallSeen {
  model: string
  /** The first words of the system prompt: which job asked. */
  task: string
  startedAt: number
  ms: number
  ok: boolean
  cached?: boolean
  /** Which cache answered, when `cached` is set. `exact` is the whole prompt. `intent` is the feature hash. */
  cache?: "exact" | "intent"
  error?: string
  loadMs?: number
  promptMs?: number
  evalMs?: number
  /** Ollama's own `prompt_eval_count` and `eval_count`: tokens read and written. Absent on a cached or cloud call. */
  tokensIn?: number
  tokensOut?: number
  /** The prompt and the reply, for the turn's Trace (the Thought popup). Clipped where they are kept. */
  system?: string
  user?: string
  output?: unknown
}

const watchers = new Set<(call: ModelCallSeen) => void>()

/** Hear every model call made through `ollamaCall`, until the returned function is called. A throwing watcher is ignored. */
export function watchModelCalls(fn: (call: ModelCallSeen) => void): () => void {
  watchers.add(fn)
  return () => void watchers.delete(fn)
}

function tell(call: ModelCallSeen): void {
  for (const fn of watchers)
    try {
      fn(call)
    } catch {}
}

// ---------------------------------------------------------------- live

/**
 * A foreground call while it runs: `text` is what the model has written so far (empty until the first token, and
 * only filled when the call streams). Background calls are never told, so a waiting chat line shows its own call.
 */
export interface ModelLive {
  model: string
  task: string
  startedAt: number
  text: string
}

const liveWatchers = new Set<(live: ModelLive) => void>()

/** Hear foreground model calls as they run, until the returned function is called. */
export function watchModelLive(fn: (live: ModelLive) => void): () => void {
  liveWatchers.add(fn)
  return () => void liveWatchers.delete(fn)
}

function tellLive(live: ModelLive): void {
  for (const fn of liveWatchers)
    try {
      fn(live)
    } catch {}
}

export const STREAM_KEY = "bimflow-stream"

/**
 * Stream a call's tokens? Yes when Ollama is on another machine (`BRAIN2_OLLAMA_URL`, a slow CPU box): the
 * waiting line can show words as they come. `localStorage["bimflow-stream"]` "on" or "off" overrides. The hub's
 * `/api/ollama` proxy answers whole, so a phone call never streams (`askOllama` reads either shape).
 */
export function streamWanted(base = endpoint.base): boolean {
  try {
    const set = typeof localStorage === "undefined" ? null : localStorage.getItem(STREAM_KEY)
    if (set === "on") return true
    if (set === "off") return false
  } catch {}
  if (base.endsWith("/api/ollama")) return false
  try {
    return !/^(?:127\.|localhost$|\[::1\]$)/.test(new URL(base).hostname)
  } catch {
    return false
  }
}

/**
 * The readable part of a partial JSON reply: each string field so far as `key: value`, joined by " · ". A reply
 * is mostly structure (`{"lane":"lists","why":"…`); this shows the words. Never throws.
 */
export function liveText(partial: string): string {
  const out: string[] = []
  const re = /"([A-Za-z_][\w-]*)"\s*:\s*"((?:[^"\\]|\\.)*)("?)/g
  for (const m of partial.matchAll(re)) {
    const value = m[2]!.replace(/\\n/g, " ").replace(/\\(.)/g, "$1").trim()
    if (value) out.push(`${m[1]}: ${value}`)
  }
  return out.join(" · ")
}

/**
 * How long Ollama keeps a model loaded after a call. The resident (`qwen3.5:4b`, about 6 GB) stays for good (-1):
 * every schema step uses it, and loading anything else beside it is the swap that made the next turn cold.
 * Every other model unloads after `bigModelIdle()`, 5 minutes by default.
 *
 * 2026-12-06: the 14B had been pinned too (2026-12-04). On a 32 GB Mac that kept about 11 GB of shared memory off
 * limits to every other app, and macOS swapped hard. The 14B rung is retired (2026-12-16). A machine with memory
 * to spare sets `localStorage["bimflow-big-idle"]` to "-1" to pin a bigger model, or to any Ollama duration ("15m", "1h").
 */
export const BIG_IDLE_KEY = "bimflow-big-idle"
export const BIG_IDLE_DEFAULT = "5m"

export function bigModelIdle(): string | number {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(BIG_IDLE_KEY)?.trim()
    if (raw === "-1") return -1
    if (raw && /^\d+(s|m|h)$/.test(raw)) return raw
  } catch {}
  return BIG_IDLE_DEFAULT
}

export function keepAliveFor(model: string): string | number {
  return model === RESIDENT_MODEL ? -1 : bigModelIdle()
}

const nsToMs = (ns: unknown) => (typeof ns === "number" && ns > 0 ? Math.round(ns / 1e6) : undefined)
const taskOf = (system: string) => system.replace(/\s+/g, " ").trim().slice(0, 60)

// ---------------------------------------------------------------- chat first

/**
 * Ollama answers one call at a time per model. A background job (the Day Log BIMBY writes for 100 s on the 14B) left
 * BIM chat queued behind it: on 2026-11-24 "what is my name?" spent its whole 30 s Ask budget waiting for one plan call
 * that needed under 2 s. So chat goes first: a foreground call aborts every running background call, and new background
 * calls wait until chat has been quiet for `CHAT_HOLD_MS`, then go again from the start. Every desktop window runs the
 * Day Log BIMBY, so the windows tell each other over a `BroadcastChannel`.
 */
export const CHAT_HOLD_MS = 20_000
/** The longest another window's chat call can hold this window's background work, in case it closed mid-call. */
const REMOTE_HOLD_MS = 120_000
let holdMs = CHAT_HOLD_MS
let foregroundLive = 0
let quietAt = 0
const backgroundLive = new Set<AbortController>()

/** Tests only: a shorter hold. */
export function setChatHoldMs(ms: number): void {
  holdMs = ms
}

/** The reason a background call was cut: chat needed the model. Not the daemon's fault. */
export class YieldedToChat extends Error {
  constructor() {
    super("yielded to chat")
    this.name = "YieldedToChat"
  }
}

function yieldBackground(): void {
  for (const c of backgroundLive) c.abort(new YieldedToChat())
}

const lane: BroadcastChannel | null = (() => {
  try {
    return typeof BroadcastChannel === "function" ? new BroadcastChannel("brain2-model-lane") : null
  } catch {
    return null
  }
})()
lane?.addEventListener("message", (e: MessageEvent) => {
  const until = Date.now() + (e.data === "chat-start" ? REMOTE_HOLD_MS : e.data === "chat-end" ? holdMs : 0)
  if (e.data === "chat-start") yieldBackground()
  // An end replaces the start's long hold.
  if (until > Date.now()) quietAt = e.data === "chat-end" ? until : Math.max(quietAt, until)
})

/** True while a chat call runs here or in another window, or ended less than `CHAT_HOLD_MS` ago. */
export function chatBusy(now = Date.now()): boolean {
  return foregroundLive > 0 || now < quietAt
}

async function asForeground<T>(run: () => Promise<T>): Promise<T> {
  foregroundLive++
  yieldBackground()
  try {
    lane?.postMessage("chat-start")
  } catch {}
  try {
    return await run()
  } finally {
    foregroundLive--
    quietAt = Math.max(quietAt, Date.now() + holdMs)
    try {
      lane?.postMessage("chat-end")
    } catch {}
  }
}

/**
 * One background call at a time, across every window. _2026-11-24:_ two windows each ran the Day Log and Week Log
 * BIMBIES, so four long calls sat in Ollama's queue at once. Cutting the running one did not help: chat still
 * queued behind the other three and every ask ran out its 45 s. With one in flight, chat waits for nothing once it
 * is cut. `navigator.locks` spans same-origin windows; a chain in this module is the fallback (tests, Node).
 */
const BG_LOCK = "brain2-model-background"
let bgChain: Promise<unknown> = Promise.resolve()
function oneBackground<T>(run: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== "undefined" ? (navigator as Navigator & { locks?: LockManager }).locks : undefined
  if (locks?.request) return locks.request(BG_LOCK, run) as Promise<T>
  const next = bgChain.then(run, run)
  bgChain = next.catch(() => {})
  return next
}

async function asBackground<T>(run: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
  for (;;) {
    while (chatBusy()) await pause(Math.min(1000, holdMs), signal)
    const own = new AbortController()
    const out = await oneBackground<{ value: T } | { again: true }>(async () => {
      // Chat may have started while this waited for the lock.
      if (chatBusy() || signal?.aborted) return { again: true as const }
      backgroundLive.add(own)
      try {
        const value: T = await run(either(signal, own.signal))
        return { value }
      } catch (error) {
        if (!(own.signal.reason instanceof YieldedToChat) || signal?.aborted) throw error
        return { again: true as const } // Cut for chat: wait for quiet and start over.
      } finally {
        backgroundLive.delete(own)
      }
    })
    if (signal?.aborted) throw signal.reason
    if ("value" in out) return out.value
  }
}

/**
 * A `ModelCall` bound to one Ollama model. Identical prompts are answered from memory, unless `fresh` (a test run: real timings, every call archived). `fresh` also skips the intent cache.
 * `background` marks a job no one is waiting on (the Day Log BIMBY, the Coach BIMBY's quiet read): it yields to chat (see `CHAT_HOLD_MS`).
 *
 * Secrets: every `\secret … \secret` span is cut from the system and user text before the model sees it, the
 * cache keys it, the trace shows it, or the archive keeps it. Only `secrets: "included"` keeps them, and only a
 * line that EXPLICITLY said "secrets included" passes that (`secretsAskedFor`, `docs/SECRETS.md`). This is the
 * one gate every model call goes through, so a new caller is secret-free until it opts in.
 *
 * Kept local: when the call leaves this device (a cloud model, or a base that is not this Mac), the words of every
 * `keepLocal` or secret item are replaced with a mark first (`lib/keep-local.ts`). Local calls see them as stored.
 */
export function ollamaCall(bound: string, signal?: AbortSignal, opts: { fresh?: boolean; background?: boolean; secrets?: "included" } = {}): ModelCall {
  return async ({ model: only, system: rawSystem, user: rawUser, schema, maxTokens = 200, temperature = 0, intent }) => {
    const model = only || bound
    const cloud = isCloudModel(model)
    // A cloud model, a rented GPU, or a tailnet box is off this device (`lib/keep-local.ts`).
    const offDevice = cloud || !isOnDevice(endpoint.base)
    // Secrets never leave this device, even on a line that unlocked them.
    const keep = opts.secrets === "included" && !opts.background && !offDevice
    const stripped = { system: keep ? rawSystem : stripSecretSpans(rawSystem), user: keep ? rawUser : stripSecretSpans(rawUser) }
    // Kept-local items (idea 42): local models read them; any other machine gets the mark instead.
    const scrub = offDevice ? currentKeptLocalTexts() : []
    const scrubbed = scrubKeptLocal(stripped.system, scrub)
    const user = scrubKeptLocal(stripped.user, scrub)
    // The head is off unless BRAIN2_PROMPT_HEAD=1. The exact cache key is the whole prompt either way.
    const parts = splitPrompt(scrubbed, promptHeadOn())
    const system = parts.system
    const task = taskOf(parts.suffix || system)
    const key = JSON.stringify([model, system, user, schema, temperature])
    // A secret span skips the intent cache even when this call is allowed to keep secrets.
    // The key is a hash of features and ids. It never includes the line.
    const secretLine = hasSecretSpans(rawSystem) || hasSecretSpans(rawUser)
    const intentOk = !!intent?.schema && !!intent.features && intentCacheOn() && !secretLine
    const iKey = intent && intentOk ? intentCacheKey(model, intent) : ""
    const startedAt = Date.now()
    if (!opts.fresh && cache.has(key)) {
      tell({ model, task, startedAt, ms: 0, ok: true, cached: true, cache: "exact", system, user, output: cache.get(key) })
      return cache.get(key)
    }
    if (!opts.fresh && intentOk && intentCache.has(iKey)) {
      tell({ model, task, startedAt, ms: 0, ok: true, cached: true, cache: "intent", system, user, output: intentCache.get(iKey) })
      return intentCache.get(iKey)
    }
    try {
      // A cloud model (`lib/bim-flow/cloud.ts`) skips Ollama's one-at-a-time lanes, and never runs a background job.
      if (cloud && opts.background) throw new Error("cloud models only answer the line you are waiting on")
      const onText = opts.background ? undefined : (text: string) => tellLive({ model, task, startedAt, text })
      onText?.("")
      const ask = (s?: AbortSignal) => askOllama(model, system, user, schema, maxTokens, temperature, s, onText)
      const { parsed, times } = cloud
        ? { parsed: directCloud() ? await askCloudDirect({ model, system, user, schema, maxTokens, temperature }, signal) : await askCloud({ model, system, user, schema, maxTokens, temperature }, cloudHub(), signal), times: {} }
        : opts.background
          ? await asBackground(ask, signal)
          : await asForeground(() => ask(signal))
      cache.set(key, parsed)
      // `fresh` skips the intent map both ways, so a timing run does not replace a paraphrase hit.
      if (intentOk && !opts.fresh) intentCache.set(iKey, parsed)
      const ms = Date.now() - startedAt
      tell({ model, task, startedAt, ms, ok: true, ...times, system, user, output: parsed })
      archive("model-call", { model, system, user, schema, maxTokens, output: parsed, ms, ...times })
      return parsed
    } catch (error) {
      tell({ model, task, startedAt, ms: Date.now() - startedAt, ok: false, error: error instanceof Error ? error.message : String(error), system, user })
      throw error
    }
  }
}

async function askOllama(
  model: string,
  system: string,
  user: string,
  schema: Record<string, unknown>,
  maxTokens: number,
  temperature: number,
  signal?: AbortSignal,
  onText?: (text: string) => void,
): Promise<{ parsed: unknown; times: Pick<ModelCallSeen, "loadMs" | "promptMs" | "evalMs" | "tokensIn" | "tokensOut"> }> {
  const stream = !!onText && streamWanted()
  const res = await modelFetch(`${endpoint.base}/api/chat`, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json", ...endpoint.headers },
    body: JSON.stringify({
      model,
      stream,
      format: schema,
      // Qwen 3 and 3.5 think by default. Left on, the JSON lands in the thinking channel and `content` comes back empty.
      // This flag is what makes the resident usable. Do not drop it when the model name changes. Others ignore it.
      think: false,
      keep_alive: keepAliveFor(model),
      options: { temperature, num_ctx: NUM_CTX, num_predict: maxTokens },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  })
  if (!res.ok) throw new Error(`Ollama ${res.status}`)
  const body = stream && res.body && /ndjson/.test(res.headers.get("content-type") ?? "") ? await readStream(res.body, onText!) : ((await res.json()) as OllamaReply)
  const count = (n: unknown) => (typeof n === "number" && n >= 0 ? n : undefined)
  const times = { loadMs: nsToMs(body.load_duration), promptMs: nsToMs(body.prompt_eval_duration), evalMs: nsToMs(body.eval_duration), tokensIn: count(body.prompt_eval_count), tokensOut: count(body.eval_count) }
  const content = body.message?.content?.trim() ?? ""
  if (!content) throw new Error(`${model} gave no JSON${body.done_reason === "length" ? " (hit the token cap)" : ""}`)
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch {
    throw new Error(`${model} gave cut-off JSON${body.done_reason === "length" ? " (hit the token cap)" : ""}`)
  }
  return { parsed, times }
}

type OllamaReply = { message?: { content?: string }; done_reason?: string; load_duration?: number; prompt_eval_duration?: number; eval_duration?: number; prompt_eval_count?: number; eval_count?: number }

/**
 * Reads Ollama's streamed reply (one JSON object per line), tells `onText` the readable words at most every
 * `LIVE_EVERY_MS`, and returns the last line with the whole content, the shape a non-streamed reply has.
 */
const LIVE_EVERY_MS = 120
export async function readStream(stream: ReadableStream<Uint8Array>, onText: (text: string) => void): Promise<OllamaReply> {
  const reader = stream.getReader()
  const decode = new TextDecoder()
  let pending = ""
  let content = ""
  let last: OllamaReply = {}
  let toldAt = 0
  let told = ""
  const take = (line: string) => {
    if (!line.trim()) return
    const chunk = JSON.parse(line) as OllamaReply & { error?: string }
    if (chunk.error) throw new Error(`Ollama: ${chunk.error}`)
    content += chunk.message?.content ?? ""
    last = chunk
  }
  for (;;) {
    const { done, value } = await reader.read()
    if (value) pending += decode.decode(value, { stream: true })
    const lines = pending.split("\n")
    pending = done ? "" : lines.pop()!
    for (const line of lines) take(line)
    const now = Date.now()
    if (done || now - toldAt >= LIVE_EVERY_MS) {
      const text = liveText(content)
      if (text !== told) onText((told = text))
      toldAt = now
    }
    if (done) break
  }
  return { ...last, message: { content } }
}

/** Installed model names, or `null` when the daemon does not answer. */
export async function listOllamaModels(): Promise<string[] | null> {
  try {
    const res = await modelFetch(`${endpoint.base}/api/tags`, { headers: endpoint.headers }, { timeoutMs: 5000, retries: 0 })
    if (!res.ok) return null
    const body = (await res.json()) as { models?: { name: string }[] }
    return (body.models ?? []).map((m) => m.name)
  } catch {
    return null
  }
}

export const EMBED_MODEL = "nomic-embed-text"
const vectors = new Map<string, number[]>()

/**
 * What an embedded text is for. nomic-embed-text was trained with a task prefix on every text and ranks worse
 * without one on long passages: a question is `search_query`, what it is matched against is `search_document`,
 * texts grouped or compared with each other are `clustering`. On short lines it can hurt: see `embedScores`.
 */
export type EmbedTask = "search_query" | "search_document" | "clustering" | "classification"

/** The prefix a model wants for a task; empty for a model that takes none. */
export const embedPrefix = (model: string, task: EmbedTask): string => (model.startsWith("nomic-embed") ? `${task}: ` : "")

/**
 * Cosine scores of `texts` against `query`, or null when the embedding model
 * is not installed or the daemon does not answer. Never pulls a model.
 * No task prefix, on purpose: measured 2026-12-21 (soft parse plan S7) on short queries against short item
 * titles, `search_query`/`search_document` lowered MRR from 0.82 to 0.70 and recall@3 from 0.66 to 0.62, and
 * matched fewer lines to the right Lists tool (21 of 47 against 25). Long passages (`lib/doc-retrieval/`) keep them.
 */
export async function embedScores(query: string, texts: string[], signal?: AbortSignal): Promise<number[] | null> {
  try {
    const need = [query, ...texts].filter((t, i, a) => !vectors.has(t) && a.indexOf(t) === i)
    for (let i = 0; i < need.length; i += 64) {
      const batch = need.slice(i, i + 64)
      const res = await modelFetch(
        `${endpoint.base}/api/embed`,
        {
          method: "POST",
          signal,
          headers: { "Content-Type": "application/json", ...endpoint.headers },
          body: JSON.stringify({ model: EMBED_MODEL, input: batch.map((t) => stripSecretSpans(t).slice(0, 400)) }),
        },
        { timeoutMs: 60_000 },
      )
      if (!res.ok) return null
      const body = (await res.json()) as { embeddings?: number[][] }
      batch.forEach((t, j) => body.embeddings?.[j] && vectors.set(t, body.embeddings[j]!))
    }
    const q = vectors.get(query)
    if (!q) return null
    const norm = (v: number[]) => Math.sqrt(v.reduce((a, x) => a + x * x, 0)) || 1
    const qn = norm(q)
    return texts.map((t) => {
      const v = vectors.get(t)
      return v ? v.reduce((a, x, i) => a + x * q[i]!, 0) / (norm(v) * qn) : 0
    })
  } catch {
    return null
  }
}
