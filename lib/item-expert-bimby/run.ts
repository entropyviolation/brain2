/**
 * lib/item-expert-bimby/run.ts — One turn with the Item Expert, and its saved threads
 *
 * Reads the item and its neighbors from the stores (read only), builds the fact
 * sheet, and asks the local model the way BIM chat finds it (`chatCrew`). When
 * no model answers, the code answer stands in. Threads are kept per item in
 * localStorage (`brain2-item-expert-threads`), 40 lines each.
 */

import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall, type ModelCall } from "@/lib/bim-flow/ollama"
import { formatHistoryLine, listItemActivity } from "@/lib/item-activity"
import { useItemTypeStore } from "@/lib/item-type-store"
import { itemTitle } from "@/lib/item-utils"
import { isSecret, withoutSecrets } from "@/lib/secrets"
import { secretsShown } from "@/lib/secrets-store"
import { persistKey } from "@/lib/storage-keys"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { checkReply, EXPERT_SCHEMA, expertPrompt, scriptAnswer, type ExpertLine } from "./ask"
import { itemFacts, type ItemFact } from "./facts"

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
    history: listItemActivity(item.id).slice(0, 15).map(formatHistoryLine),
  })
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
  const code = (why: string): ExpertLine => {
    const r = scriptAnswer(title, facts, input.said)
    return { who: "expert", text: r.answer, cites: r.cites, thought: `${why} ${r.thought}`.trim(), by: "code", ms: Date.now() - started, at: at() }
  }
  if (isSecret(input.item) && !secretsShown("chat")) return code("This item is secret and chat secrets are off, so no model saw it.")
  const model = input.model ?? (await liveModel())
  if (!model.call || !model.ladder.length) return code("")
  const prompt = expertPrompt(title, facts, input.thread, input.said)
  let why = ""
  for (const name of model.ladder) {
    try {
      const raw = await model.call({ model: name, ...prompt, schema: EXPERT_SCHEMA, maxTokens: 500, temperature: 0.3 })
      const c = checkReply(raw, facts)
      if (c.ok) return { who: "expert", text: c.value.answer, cites: c.value.cites, thought: c.value.thought, by: "model", model: name, ms: Date.now() - started, at: at() }
      why = `${name}: ${c.why}.`
    } catch (error) {
      why = `${name}: ${error instanceof Error ? error.message : String(error)}.`
    }
  }
  return code(why)
}

// ---------------------------------------------------------------- threads

function readAll(): Record<string, ExpertLine[]> {
  try {
    const raw = localStorage.getItem(THREADS_KEY)
    const v = raw ? JSON.parse(raw) : null
    return v && typeof v === "object" ? v : {}
  } catch {
    return {}
  }
}

export function loadThread(itemId: string): ExpertLine[] {
  const lines = readAll()[itemId]
  return Array.isArray(lines) ? lines : []
}

export function saveThread(itemId: string, lines: readonly ExpertLine[]): void {
  try {
    const all = readAll()
    if (lines.length) all[itemId] = lines.slice(-MAX_THREAD)
    else delete all[itemId]
    localStorage.setItem(THREADS_KEY, JSON.stringify(all))
  } catch {
    // Storage full or off: the thread lives only while the panel is open.
  }
}
