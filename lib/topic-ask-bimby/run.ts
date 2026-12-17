/**
 * lib/topic-ask-bimby/run.ts — One turn with the Topic BIMBY, and its saved threads
 *
 * Asks the local model the way BIM chat finds it (`chatCrew`, `ollamaCall`),
 * temperature 0.3, like the Doc Ask BIMBY. No model, a model error, or a bad
 * reply gives the code answer, with the reason in the Trace. Paragraphs from a
 * secret page are left out of the prompt while chat secrets are off; when
 * nothing else is left, only the code answer runs.
 *
 * Threads are kept per focus on this device (localStorage
 * `brain2-topic-ask-threads`), 40 lines each, 60 threads in all, and a copy is posted to
 * `/api/bimby-threads` for the nightly loop.
 */
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall, type ModelCall } from "@/lib/bim-flow/ollama"
import { pushSideThread } from "@/lib/bimby-side-sync"
import { persistKey } from "@/lib/storage-keys"
import { checkReply, scriptAnswer, TOPIC_ASK_SCHEMA, topicAskPrompt, type TopicAskLine, type TopicFact, type TopicFocus } from "./ask"

export const TOPIC_ASK_THREADS_KEY = persistKey("topic-ask-threads")
export const MAX_TOPIC_THREAD = 40
const MAX_THREADS = 60

export interface TopicAskModel {
  call: ModelCall | null
  ladder: string[]
}

async function liveModel(): Promise<TopicAskModel> {
  const crew = await chatCrew().catch(() => null)
  return crew ? { call: ollamaCall(crew.main, undefined, { fresh: true }), ladder: [crew.main] } : { call: null, ladder: [] }
}

export const topicAskLineId = () => `ta-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

/** One answer. Never throws. */
export async function askTopic(input: {
  scope: string
  focus: TopicFocus
  graph: string
  facts: readonly TopicFact[]
  thread: readonly TopicAskLine[]
  said: string
  model?: TopicAskModel
}): Promise<TopicAskLine> {
  const started = Date.now()
  const at = () => new Date().toISOString()
  const pick = (ids: readonly string[]) => input.facts.filter((f) => ids.includes(f.id))
  const open = input.facts.filter((f) => !f.secret)
  const left = input.facts.length - open.length
  const code = (why: string): TopicAskLine => {
    const r = scriptAnswer(input.facts, input.focus)
    return { id: topicAskLineId(), who: "bimby", text: r.answer, cites: r.cites, citeFacts: pick(r.cites), ideas: [], thought: `${why} ${r.thought}`.trim(), by: "code", ms: Date.now() - started, at: at() }
  }
  if (!input.facts.length) return code("")
  if (!open.length) return code("Every paragraph here is from a secret page and chat secrets are off, so no model saw them.")
  const model = input.model ?? (await liveModel())
  if (!model.call || !model.ladder.length) return code("No local model answered.")
  const prompt = topicAskPrompt({ scope: input.scope, graph: input.graph, facts: open, thread: input.thread, said: input.said, kind: input.focus.kind })
  let why = ""
  for (const name of model.ladder) {
    try {
      const raw = await model.call({ model: name, ...prompt, schema: TOPIC_ASK_SCHEMA, maxTokens: 1100, temperature: 0.3 })
      const c = checkReply(raw, open)
      if (c.ok) {
        const note = left ? ` ${left} paragraph${left === 1 ? "" : "s"} from secret pages were kept from the model.` : ""
        return {
          id: topicAskLineId(),
          who: "bimby",
          text: c.value.answer,
          cites: c.value.cites,
          citeFacts: pick(c.value.cites),
          ideas: c.value.ideas,
          name: c.value.name || undefined,
          thought: `${c.value.thought}${note}`.trim(),
          by: "model",
          model: name,
          ms: Date.now() - started,
          at: at(),
        }
      }
      why = `${name}: ${c.why}.`
    } catch (error) {
      why = `${name}: ${error instanceof Error ? error.message : String(error)}.`
    }
  }
  return code(why)
}

// ---------------------------------------------------------------- threads

type Store = Record<string, { at: string; lines: TopicAskLine[] }>

function readAll(): Store {
  try {
    const raw = localStorage.getItem(TOPIC_ASK_THREADS_KEY)
    const v = raw ? JSON.parse(raw) : null
    return v && typeof v === "object" ? v : {}
  } catch {
    return {}
  }
}

export function loadTopicThread(key: string): TopicAskLine[] {
  const lines = readAll()[key]?.lines
  const kept = Array.isArray(lines) ? lines.filter((l) => l && typeof l.text === "string" && (l.who === "you" || l.who === "bimby")) : []
  if (kept.length) pushSideThread("topic-ask", key, kept)
  return kept
}

export function saveTopicThread(key: string, lines: readonly TopicAskLine[]): void {
  try {
    const all = readAll()
    if (lines.length) all[key] = { at: new Date().toISOString(), lines: lines.slice(-MAX_TOPIC_THREAD) }
    else delete all[key]
    // Keep the most recent threads only.
    const keys = Object.keys(all).sort((a, b) => (all[b]!.at < all[a]!.at ? -1 : 1))
    for (const k of keys.slice(MAX_THREADS)) {
      delete all[k]
      pushSideThread("topic-ask", k, [])
    }
    localStorage.setItem(TOPIC_ASK_THREADS_KEY, JSON.stringify(all))
  } catch {
    // Storage full or off: the thread lives while the panel is open.
  }
  pushSideThread("topic-ask", key, lines)
}
