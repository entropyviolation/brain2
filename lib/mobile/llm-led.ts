/**
 * lib/mobile/llm-led.ts — The iPhone's llm lamp in BIM Chat (`useLlmLamp`): is the Mac's Ollama up, and is a model call running?
 *
 * The phone has no model of its own. It asks the Mac it syncs with, through
 * `GET /api/ollama/status` (`scripts/persist-api.mjs`) and the hub token. That
 * route says whether the daemon answers and how many calls are in flight on the
 * Mac (the phone's own, through the proxy, and the Mac's own BIM work). A call
 * from this phone also shows at once through `watchModelActivity`.
 *
 * `llmLedState` is pure and has the tests. `watchLlmLed` polls: every 5 s, and
 * every 1.2 s while a call runs, so the blink starts and stops close to the call.
 */
import { modelActivity, watchModelActivity } from "@/lib/bim-flow/ollama"

/** off: the Mac did not answer. down: the Mac answered, Ollama did not. idle: up, nothing running. busy: a call is running. */
export type LlmLedState = "off" | "down" | "idle" | "busy"

export interface LlmStatus {
  /** The Mac answered the status route. */
  reachable: boolean
  /** Ollama answered the Mac. */
  up: boolean
  /** Calls in flight on the Mac. */
  busy: number
  /** Since a call last started or ended on the Mac; null when none has. */
  idleMs: number | null
  /** Calls in flight from this phone. */
  localBusy: number
  /** Since this phone's last call started or ended; null when none has. */
  localIdleMs: number | null
  models?: number
  error?: string
}

/** A call shorter than this still blinks for this long, so a quick router call is seen. */
export const BLINK_HOLD_MS = 1500

export function llmLedState(s: LlmStatus): LlmLedState {
  const recent = (ms: number | null) => ms !== null && ms < BLINK_HOLD_MS
  // A call from this phone is running, even if the last poll is old.
  if (s.localBusy > 0 || recent(s.localIdleMs)) return "busy"
  if (!s.reachable) return "off"
  if (s.busy > 0 || recent(s.idleMs)) return "busy"
  return s.up ? "idle" : "down"
}

/** `macOff` is the cloud model chat uses from the phone while the Mac is off (`lib/bim-flow/phone-cloud.ts`), if any. */
export function llmLedWords(state: LlmLedState, s?: Pick<LlmStatus, "models" | "error">, macOff?: string | null): string {
  if (macOff && (state === "off" || state === "down")) return `LLM: the Mac's models are not answering; BIM asks ${macOff} from this phone`
  if (state === "busy") return "LLM: a model call is running on the Mac"
  if (state === "idle") return `LLM: Ollama is up on the Mac${s?.models ? ` (${s.models} models)` : ""}, idle`
  if (state === "down") return `LLM: the Mac answered, Ollama is not running${s?.error ? ` (${s.error})` : ""}`
  return "LLM: the Mac did not answer"
}

const POLL_MS = 5000
const POLL_BUSY_MS = 1200

/**
 * Poll the Mac and call `onChange` with each new status. Returns a stop function and a `now()` to check at once
 * (the LED's tap). Pauses while the app is in the background.
 */
export function watchLlmLed(onChange: (s: LlmStatus) => void): { stop: () => void; now: () => void } {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let remote = { reachable: false, up: false, busy: 0, idleMs: null as number | null, models: 0, error: "" }

  const local = () => {
    const a = modelActivity()
    return { localBusy: a.inFlight, localIdleMs: a.lastAt ? Date.now() - a.lastAt : null }
  }
  const emit = () => onChange({ ...remote, ...local() })

  const schedule = () => {
    if (stopped) return
    clearTimeout(timer)
    const s = { ...remote, ...local() }
    const wait = llmLedState(s) === "busy" ? POLL_BUSY_MS : POLL_MS
    timer = setTimeout(() => void poll(), wait)
  }

  const poll = async () => {
    if (stopped) return
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return schedule()
    try {
      const { phoneHubRoute } = await import("@/lib/phone-window")
      const hub = await phoneHubRoute()
      if (!hub.url) throw new Error("no Mac address yet")
      const res = await fetch(`${hub.url}/api/ollama/status`, {
        headers: { Accept: "application/json", ...hub.headers },
        signal: AbortSignal.timeout(8000),
      })
      const body = (await res.json().catch(() => ({}))) as Partial<{ up: boolean; busy: number; idleMs: number | null; models: number; error: string }>
      remote = res.ok
        ? { reachable: true, up: body.up === true, busy: Number(body.busy) || 0, idleMs: typeof body.idleMs === "number" ? body.idleMs : null, models: Number(body.models) || 0, error: body.error ?? "" }
        : { reachable: false, up: false, busy: 0, idleMs: null, models: 0, error: `Mac ${res.status}` }
    } catch (error) {
      remote = { reachable: false, up: false, busy: 0, idleMs: null, models: 0, error: error instanceof Error ? error.message : String(error) }
    }
    if (stopped) return
    emit()
    schedule()
  }

  // The phone's own call: blink now, and poll soon after it ends so the Mac's count catches up.
  const offLocal = watchModelActivity(() => {
    emit()
    schedule()
  })
  const onVisible = () => {
    if (document.visibilityState === "visible") void poll()
  }
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisible)
  void poll()

  return {
    stop: () => {
      stopped = true
      clearTimeout(timer)
      offLocal()
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisible)
    },
    now: () => void poll(),
  }
}
