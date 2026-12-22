/**
 * lib/idea-swarm/embed.ts — Text to vectors through the local Ollama daemon
 *
 * `/api/embed` on the same endpoint the chat calls use (the Mac's daemon, or the hub's proxy on the phone).
 * Results are cached per model and text for this page's life, so re-scoring a gold set costs nothing.
 */

import { embedPrefix, modelEndpoint, type EmbedTask } from "@/lib/bim-flow/ollama"
import type { Vec } from "./vec"

export type Embedder = (texts: string[]) => Promise<Vec[]>
export const DEFAULT_EMBED_MODEL = "nomic-embed-text"

/**
 * Names the vector space `ollamaEmbedder()` makes by default: model plus task prefix. A store that keeps
 * vectors across runs keys them with it, so vectors from before a prefix change are never mixed with new ones.
 */
export const EMBED_SPACE = "nomic-clustering-v1"

const cache = new Map<string, Vec>()

/**
 * `task` defaults to `clustering`: both users (the swarm's gold scores and thought-see's clusters) compare texts
 * with each other, not a question with passages. _2026-12-21_, soft parse plan S7; before, no prefix. On 30
 * short famous-name lines in six topics, a line's nearest neighbour was in its own topic 18 times with
 * `clustering: `, 12 with no prefix.
 */
export function ollamaEmbedder(model = DEFAULT_EMBED_MODEL, signal?: AbortSignal, task: EmbedTask = "clustering"): Embedder {
  const prefix = embedPrefix(model, task)
  return async (raw) => {
    const texts = raw.map((t) => prefix + t)
    const missing = [...new Set(texts.filter((t) => !cache.has(`${model}\n${t}`)))]
    for (let i = 0; i < missing.length; i += 32) {
      const batch = missing.slice(i, i + 32)
      const ep = modelEndpoint()
      const res = await fetch(`${ep.base}/api/embed`, { method: "POST", signal, headers: { "Content-Type": "application/json", ...ep.headers }, body: JSON.stringify({ model, input: batch.map((t) => t.slice(0, 2000)) }) })
      if (!res.ok) throw new Error(`Embedding ${res.status}: is ${model} installed? (ollama pull ${model})`)
      const body = (await res.json()) as { embeddings?: Vec[] }
      if (!body.embeddings || body.embeddings.length !== batch.length) throw new Error("The embedding model gave no vectors")
      batch.forEach((t, k) => cache.set(`${model}\n${t}`, body.embeddings![k]!))
    }
    return texts.map((t) => cache.get(`${model}\n${t}`)!)
  }
}
