/**
 * components/Bim/console/suggestion-run.ts — the Suggestions pass, outside the tab
 *
 * The week pass used to live in the Suggestions view, so leaving that tab or closing BIM
 * unmounted it and aborted the run. The pass lives here instead. Stop is the only thing
 * that aborts it. The view subscribes and paints whatever has been found so far.
 */
"use client"

import { useSyncExternalStore } from "react"
import { useHabitsStore } from "@/lib/habits-store"
import { useTelegramFeedStore } from "@/lib/ingest/telegram-feed-store"
import { saveButtonRun } from "@/lib/bim-flow/run-history"
import { decidedIds, loadVerdicts } from "@/lib/bim-flow/suggestion-verdicts"
import { loadFileEvents } from "@/lib/bim-flow/file-activity-client"
import { FLOWS, flowDef, type FlowId } from "@/lib/bim-flow/flows"
import { DEFAULT_MODEL, listOllamaModels, ollamaCall } from "@/lib/bim-flow/ollama"
import { loadHubVault, snapshotFromStores } from "@/lib/bim-flow/store-snapshot"
import { suggestWeek, type Suggestion } from "@/lib/bim-flow/suggestions"
import { loadTexts } from "@/lib/bim-flow/texts-client"
import type { Flow, MessageRun, ModelPlan } from "@/lib/bim-flow/types"

const FLOW_ID: FlowId = "log-routed"
const CACHE_KEY = "bim-llm-suggestions-v1"

type Cached = { suggestions: Suggestion[]; runId?: string; at: string }

export type SuggestionPhase = "idle" | "loading" | "running" | "done" | "no-ollama"

export type SuggestionRunSnap = {
  phase: SuggestionPhase
  suggestions: Suggestion[]
  progress: string
  runId?: string
}

const EMPTY: SuggestionRunSnap = { phase: "idle", suggestions: [], progress: "" }

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function loadLogFlow(): Flow {
  const saved = readJson<Flow>(`bimflow-graph-v2:${FLOW_ID}`)
  return saved?.nodes?.length ? saved : flowDef(FLOW_ID).build()
}

function loadCached(decided: Set<string>): Cached | null {
  const c = readJson<Cached>(CACHE_KEY)
  if (!c || !Array.isArray(c.suggestions)) return null
  const suggestions = c.suggestions.filter((s) => !decided.has(s.id))
  return suggestions.length ? { ...c, suggestions } : null
}

function saveCached(c: Cached) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(c))
  } catch {
    /* storage full or blocked: the pass still shows, it just is not kept */
  }
}

let snap: SuggestionRunSnap = EMPTY
let latest: Suggestion[] = []
let ctl: AbortController | null = null
let generation = 0
const listeners = new Set<() => void>()

function emit(next: SuggestionRunSnap) {
  snap = next
  for (const l of listeners) l()
}

function patch(p: Partial<SuggestionRunSnap>) {
  emit({ ...snap, ...p })
}

export function getSuggestionRun(): SuggestionRunSnap {
  return snap
}

export function subscribeSuggestionRun(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

export function useSuggestionRun(): SuggestionRunSnap {
  return useSyncExternalStore(subscribeSuggestionRun, getSuggestionRun, () => EMPTY)
}

/** Drop a pass and its screen state. Tests use this between cases. */
export function resetSuggestionRun() {
  generation += 1
  ctl?.abort()
  ctl = null
  latest = []
  emit({ ...EMPTY, suggestions: [] })
}

/** The last pass, when nothing is running and the screen has not already caught up. */
export function hydrateSuggestionRun() {
  if (typeof window === "undefined") return
  if (snap.phase === "loading" || snap.phase === "running") return
  if (snap.suggestions.length) return
  const cached = loadCached(decidedIds(loadVerdicts()))
  if (!cached) return
  latest = cached.suggestions
  emit({
    phase: "done",
    suggestions: cached.suggestions,
    runId: cached.runId,
    progress: `Kept from the last pass (${new Date(cached.at).toLocaleString()}). Run again to look for more.`,
  })
}

export function stopSuggestionRun() {
  if (snap.phase !== "loading" && snap.phase !== "running") return
  ctl?.abort()
  patch({ phase: "done", progress: "Stopped" })
}

/** Read the week. Leaving the tab, or closing BIM, does not stop it. */
export async function startSuggestionRun(): Promise<void> {
  ctl?.abort()
  const abort = new AbortController()
  ctl = abort
  const gen = ++generation
  const mine = () => gen === generation
  // The list already on screen stays until this pass reports. An abort before that must not wipe the cache.
  let touched = false
  patch({ phase: "loading", progress: "Looking for Ollama…" })
  const startedAt = new Date()
  const id = `bimsuggest-${startedAt.getTime()}`
  const ran: MessageRun[] = []
  let cachedCount = 0
  let model = DEFAULT_MODEL
  let flow: Flow | null = null
  const keep = () => {
    if (!ran.length || !flow) return
    saveButtonRun({
      id,
      flowId: FLOW_ID,
      flowName: flowDef(FLOW_ID).name,
      at: startedAt.toISOString(),
      model,
      inputLabel: `${ran.length} new message${ran.length === 1 ? "" : "s"} · ${cachedCount} already read · BIM Suggestions tab`,
      flow,
      origin: "brain2-button",
      suggestions: latest,
      run: {
        model,
        startedAt: startedAt.toISOString(),
        ms: Date.now() - startedAt.getTime(),
        messages: ran,
        blocks: latest.filter((x) => x.kind === "timeblock" && x.end).map((x) => ({ activity: x.title, start: x.at, end: x.end!, estimated: !!x.estimated, why: x.why, evidence: x.evidence })),
      },
    })
    patch({ runId: id })
  }
  const cache = () => saveCached({ suggestions: latest, runId: ran.length ? id : snap.runId, at: new Date().toISOString() })
  try {
    const models = await listOllamaModels()
    if (!mine()) return
    if (abort.signal.aborted) return
    if (!models) {
      patch({ phase: "no-ollama", progress: "" })
      return
    }
    const saved = readJson<string>("bimflow-model")
    model = typeof saved === "string" && models.includes(saved) ? saved : models.includes(DEFAULT_MODEL) ? DEFAULT_MODEL : models[0]!
    const plan = readJson<ModelPlan>("bimflow-model-plan") ?? undefined
    patch({ progress: "Reading the week…" })
    const feed = useTelegramFeedStore.getState().rows
    const stores = snapshotFromStores()
    const hub = stores.items.length === 0 || feed.length === 0 ? await loadHubVault() : null
    if (!mine() || abort.signal.aborted) return
    const base = stores.items.length === 0 && hub ? hub.snap : stores
    const rows = feed.length > 0 ? feed : hub?.feed ?? []
    const [texts, files] = await Promise.all([loadTexts({ days: 8, people: base.people, hideHandles: base.secretHandles }), loadFileEvents(8)])
    if (!mine() || abort.signal.aborted) return
    const weekSnap = { ...base, texts: texts ?? [], files: files ?? [] }
    const weekly = useHabitsStore.getState().weeklyData
    const habitDone = (habitId: string, date: string) => {
      const cell = weekly[date]?.[habitId]
      return !!cell && (cell.completed === true || (cell.value ?? 0) > 0 || !!cell.text)
    }
    flow = loadLogFlow()
    patch({ phase: "running" })
    await suggestWeek({
      snap: weekSnap,
      feed: rows,
      texts: texts ?? [],
      files: files ?? [],
      now: new Date(),
      habitDone,
      flow,
      call: ollamaCall(model, abort.signal),
      models: plan,
      signal: abort.signal,
      getFlow: (flowId) => (FLOWS.some((f) => f.id === flowId) ? flowDef(flowId as FlowId).build() : undefined),
      onSuggestions: (all) => {
        if (!mine()) return
        touched = true
        latest = all
        patch({ suggestions: all })
        if (all.length) cache()
      },
      onMessageRun: (r) => ran.push(r),
      onProgress: (done, total, cached) => {
        if (!mine()) return
        cachedCount = cached
        patch({ progress: total === 0 ? `All ${cached} messages already read` : `${done}/${total} new messages · ${cached} already read · ${model}` })
      },
    })
    if (!mine()) return
    if (!abort.signal.aborted) patch({ phase: "done" })
  } catch (err) {
    if (!mine()) return
    patch({ phase: "done", progress: abort.signal.aborted ? "Stopped" : `Failed: ${err instanceof Error ? err.message : String(err)}` })
  } finally {
    if (!mine()) return
    keep()
    if (touched) cache()
  }
}
