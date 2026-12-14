/**
 * lib/item-expert-bimby/run.ts — One turn with the Item Expert, and its saved threads
 *
 * Reads the item and its neighbors from the stores (read only), builds the fact
 * sheet, and asks the local model the way BIM chat finds it (`chatCrew`). When
 * no model answers, the code answer stands in. Every answer carries the
 * proposals code and the model made (`propose.ts`).
 *
 * Threads are kept per item in localStorage (`brain2-item-expert-threads`),
 * 40 lines each, and on the hub (`/api/item-expert`), so the Mac app and the
 * iPhone app show one thread. `syncThread` sends this device's copy and takes
 * back the merge (`thread-merge.mjs`); offline, the local copy stands and goes
 * up on the next sync.
 */

import { blockedReasonLabel } from "@/lib/blocked-reason"
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall, type ModelCall } from "@/lib/bim-flow/ollama"
import { formatHistoryLine, listItemActivity } from "@/lib/item-activity"
import { useItemTypeStore } from "@/lib/item-type-store"
import { itemTitle } from "@/lib/item-utils"
import { isSecret, withoutSecrets } from "@/lib/secrets"
import { secretsShown } from "@/lib/secrets-store"
import { isPhoneWebStorage } from "@/lib/phone-device"
import { useReviewsStore } from "@/lib/reviews-store"
import { persistKey } from "@/lib/storage-keys"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { checkReply, EXPERT_SCHEMA, expertPrompt, scriptAnswer, type ExpertLine } from "./ask"
import { itemFacts, type ItemFact } from "./facts"
import { lastFolderChange } from "./folder-watch"
import { checkProposals, codeProposals, honestAnswer, proposalId, type ExpertProposal } from "./propose"
import { lineId, mergeThread, normalizeThread, sameThread } from "./thread-merge.mjs"
import { checkWhen, guessWhen, timeHint, whenFacts, whenWhy, type WhenGuess } from "./when"

export const THREADS_KEY = persistKey("item-expert-threads")
export const MAX_THREAD = 40

/** The facts for `item` from the live stores. Secret neighbors stay out unless chat secrets are on. */
export function liveFacts(item: Task): ItemFact[] {
  const { tasks, lists } = useTaskStore.getState()
  return itemFacts(item, {
    lists,
    schemaLists: lists,
    types: useItemTypeStore.getState().types,
    tasks: withoutSecrets(tasks, secretsShown("chat")),
    history: listItemActivity(item.id).slice(0, 80).map(formatHistoryLine),
    now: new Date(),
    blockedReasons: blockedFor(item.id),
    folderChange: lastFolderChange(item),
  })
}

/** "Why was it blocked" answers from period reviews for this item, newest first. */
function blockedFor(itemId: string): { when: string; text: string }[] {
  try {
    return useReviewsStore
      .getState()
      .reviews.filter((r) => r.blockedReasons?.[itemId])
      .sort((a, b) => b.periodKey.localeCompare(a.periodKey))
      .map((r) => ({ when: `${r.period} ${r.periodKey}`, text: blockedReasonLabel(r.blockedReasons![itemId]) }))
      .filter((b) => b.text)
  } catch {
    return []
  }
}

/**
 * When the news happened, from the live stores: the Stream over the hint's window
 * (calendar, places, spends, texts, chat), trip itinerary days, Episodes and Day
 * Logs. Null when the words bound no time. Never throws.
 */
export async function liveWhen(item: Task, said: string, now = new Date()): Promise<WhenGuess | null> {
  try {
    const hint = timeHint(said, now)
    if (!hint) return null
    if (hint.exact) return guessWhen(said, hint, { rows: new Map() })
    const [{ liveStreamRange }, { useModulesStore }, { cityLabel }, { currentEpisodes }, scopes] = await Promise.all([
      import("@/lib/stream/read"),
      import("@/lib/modules-store"),
      import("@/lib/trip-itinerary"),
      import("@/lib/episodes/store"),
      import("@/lib/episodes/scopes"),
    ])
    const trips = useModulesStore
      .getState()
      .modules.flatMap((m) => (m.config?.tripItinerary?.days ?? []).map((d) => ({ day: d.date, city: cityLabel(d), trip: m.title })))
    const episodes = currentEpisodes()
      .filter(scopes.episodeCounts)
      .map((e) => ({ from: e.from, to: e.to, label: scopes.episodeLabel(e), kind: scopes.episodeKindOf(e) }))
    const tasks = withoutSecrets(useTaskStore.getState().tasks, secretsShown("chat"))
    const dayLogs = tasks.flatMap((t) => {
      const m = /^doc_daylog_(\d{4}-\d{2}-\d{2})$/.exec(t.id)
      if (!m || m[1]! < hint.from || m[1]! > hint.to) return []
      const body = typeof (t as { body?: unknown }).body === "string" ? ((t as { body: string }).body ?? "") : ""
      return [{ day: m[1]!, text: `${t.title ?? ""} ${body.replace(/<[^>]+>/g, " ")}` }]
    })
    const title = itemTitle(item)
    const names = [title, title.split(/\s+/)[0] ?? ""].filter((n) => n.length > 2)
    return guessWhen(said, hint, { rows: liveStreamRange(hint.from, hint.to), trips, episodes, dayLogs, names })
  } catch (error) {
    console.warn("[item-expert] when", error)
    return null
  }
}

/** Put the day on the note proposal: your words first, then a day the data clearly leads on, then the model's pick. */
function datedNote(proposals: ExpertProposal[], guess: WhenGuess | null, modelDay?: string): ExpertProposal[] {
  if (!guess) return proposals
  const day = guess.by === "said" || guess.by === "data" ? guess.on : modelDay
  const by = guess.by ?? (modelDay ? "model" : undefined)
  const why = whenWhy(guess, day)
  return proposals.map((p) => (p.kind === "note" ? { ...p, ...(day ? { on: day, onBy: by } : {}), ...(why.length ? { onWhy: why } : {}) } : p))
}

export interface ExpertModel {
  call: ModelCall | null
  ladder: string[]
}

async function liveModel(): Promise<ExpertModel> {
  const crew = await chatCrew().catch(() => null)
  return crew ? { call: ollamaCall(crew.main, undefined, { fresh: true }), ladder: [crew.main] } : { call: null, ladder: [] }
}

/** One answer. Never throws: a down model gives the code answer, with the reason in `thought`. */
export async function askItemExpert(input: {
  item: Task
  thread: readonly ExpertLine[]
  said: string
  facts?: readonly ItemFact[]
  model?: ExpertModel
  /** The when-guess to use instead of reading the live stores (tests). */
  when?: WhenGuess | null
}): Promise<ExpertLine> {
  const started = Date.now()
  const title = itemTitle(input.item) || "this item"
  const isNews = codeProposals(input.said).some((p) => p.kind === "note")
  const guess = isNews ? (input.when !== undefined ? input.when : await liveWhen(input.item, input.said)) : null
  const facts = [...(input.facts ?? liveFacts(input.item)), ...(guess ? whenFacts(guess) : [])]
  const at = () => new Date().toISOString()
  let fromCode = datedNote(codeProposals(input.said, (input.item.watchedFolders ?? []).map((w) => w.path)), guess)
  const withProposals = (line: ExpertLine, extra: ExpertProposal[] = []): ExpertLine => {
    const all = [...fromCode, ...extra]
    return { ...line, id: proposalId().replace("xp-", "e-"), ...(all.length ? { proposals: all } : {}) }
  }
  const code = (why: string): ExpertLine => {
    const r = scriptAnswer(title, facts, input.said)
    const text = fromCode.length && !r.cites.length ? "Here is what I can file from that." : r.answer
    return withProposals({ who: "expert", text, cites: r.cites, thought: `${why} ${r.thought}`.trim(), by: "code", ms: Date.now() - started, at: at() })
  }
  if (isSecret(input.item) && !secretsShown("chat")) return code("This item is secret and chat secrets are off, so no model saw it.")
  const model = input.model ?? (await liveModel())
  if (!model.call || !model.ladder.length) return code("")
  const prompt = expertPrompt(title, facts, input.thread, input.said)
  let why = ""
  for (const name of model.ladder) {
    try {
      const raw = await model.call({ model: name, ...prompt, schema: EXPERT_SCHEMA, maxTokens: 900, temperature: 0.3 })
      const c = checkReply(raw, facts)
      if (c.ok) {
        if (guess && !guess.by) fromCode = datedNote(fromCode.map((p) => (p.kind === "note" ? { ...p, on: undefined, onBy: undefined, onWhy: undefined } : p)), guess, checkWhen(c.value.when, guess))
        const placed = checkProposals(c.value.proposals, facts)
        // The reply may only describe writes that are on its card (touring review, 2026-12-03).
        const honest = honestAnswer(input.said, c.value.answer, [...fromCode, ...placed])
        const thought = honest.fixed ? `${c.value.thought} The reply said a change was made; the card does not make it, so that sentence was replaced.`.trim() : c.value.thought
        return withProposals(
          { who: "expert", text: honest.text, cites: c.value.cites, thought, by: "model", model: name, ms: Date.now() - started, at: at() },
          placed,
        )
      }
      why = `${name}: ${c.why}.`
    } catch (error) {
      why = `${name}: ${error instanceof Error ? error.message : String(error)}.`
    }
  }
  return code(why)
}

// ---------------------------------------------------------------- threads

export interface ExpertThread {
  lines: ExpertLine[]
  /** ISO time of the last Clear, so a clear on one device clears the other. */
  clearedAt: string
}

function readAll(): Record<string, unknown> {
  try {
    const raw = localStorage.getItem(THREADS_KEY)
    const v = raw ? JSON.parse(raw) : null
    return v && typeof v === "object" ? v : {}
  } catch {
    return {}
  }
}

/** This device's copy. Older copies were a bare array of lines; they read the same. */
export function loadExpertThread(itemId: string): ExpertThread {
  return normalizeThread(readAll()[itemId]) as ExpertThread
}

export function loadThread(itemId: string): ExpertLine[] {
  return loadExpertThread(itemId).lines
}

export function saveExpertThread(itemId: string, thread: ExpertThread): void {
  try {
    const all = readAll()
    if (thread.lines.length || thread.clearedAt) all[itemId] = { lines: thread.lines.slice(-MAX_THREAD), clearedAt: thread.clearedAt }
    else delete all[itemId]
    localStorage.setItem(THREADS_KEY, JSON.stringify(all))
  } catch {
    // Storage full or off: the thread lives on the hub and while the panel is open.
  }
}

/** Keep the lines, with the clear stamp this device already has. */
export function saveThread(itemId: string, lines: readonly ExpertLine[]): void {
  saveExpertThread(itemId, { lines: lines.map((l) => (l.id ? l : { ...l, id: lineId(l) })), clearedAt: loadExpertThread(itemId).clearedAt })
}

/** Clear on every device: the stamp goes with the next sync. */
export function clearThread(itemId: string, now = new Date()): ExpertThread {
  const thread = { lines: [], clearedAt: now.toISOString() }
  saveExpertThread(itemId, thread)
  return thread
}

type Hub = { base: string; headers: Record<string, string> } | null

async function hubRoute(): Promise<Hub> {
  // The Mac: this origin. The iPhone app: the Mac that last answered; none yet = offline.
  if (!isPhoneWebStorage()) return { base: "", headers: {} }
  const route = await import("@/lib/phone-window").then((m) => m.phoneHubRoute())
  return route.url ? { base: route.url.replace(/\/+$/, ""), headers: route.headers } : null
}

/**
 * Send this device's thread and keep the merge. Returns the merged thread, or
 * null when the hub did not answer (the local copy stands).
 */
export async function syncThread(itemId: string, deps: { fetch?: typeof fetch; hub?: () => Promise<Hub> } = {}): Promise<ExpertThread | null> {
  try {
    const hub = await (deps.hub ?? hubRoute)()
    if (!hub) return null
    const local = loadExpertThread(itemId)
    const res = await (deps.fetch ?? fetch)(`${hub.base}/api/item-expert`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", ...hub.headers },
      body: JSON.stringify({ item: itemId, lines: local.lines, clearedAt: local.clearedAt }),
    })
    if (!res.ok) return null
    const body = (await res.json()) as { ok?: boolean; thread?: unknown }
    if (!body.ok) return null
    // Lines added here while the request was out stay: merge with what is saved now.
    const merged = mergeThread(loadExpertThread(itemId), body.thread, MAX_THREAD) as ExpertThread
    if (!sameThread(merged, loadExpertThread(itemId))) saveExpertThread(itemId, merged)
    return merged
  } catch {
    return null
  }
}
