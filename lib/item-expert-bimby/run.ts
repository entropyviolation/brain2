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
}): Promise<ExpertLine> {
  const started = Date.now()
  const title = itemTitle(input.item) || "this item"
  const facts = input.facts ?? liveFacts(input.item)
  const at = () => new Date().toISOString()
  const fromCode = codeProposals(input.said, (input.item.watchedFolders ?? []).map((w) => w.path))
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
