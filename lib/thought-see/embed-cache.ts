/**
 * lib/thought-see/embed-cache.ts — Local vectors, remembered by line id
 *
 * The embedder is injected (`Embedder` from `lib/idea-swarm/embed.ts`). The cache key is the
 * line id, never the text. A failed call stores nothing: no invented vector, no rented GPU.
 */

import type { Embedder } from "@/lib/idea-swarm/embed"
import type { Vec } from "@/lib/idea-swarm/vec"

export interface VecCache {
  get(id: string): Promise<Vec | undefined>
  put(id: string, vec: Vec): Promise<void>
}

export function memoryVecCache(seed: Record<string, Vec> = {}): VecCache {
  const rows = new Map<string, Vec>(Object.entries(seed))
  return {
    async get(id) {
      return rows.get(id)
    },
    async put(id, vec) {
      rows.set(id, vec.slice())
    },
  }
}

export type EmbedPass = { embedded: number; skipped?: string }

/**
 * Embed only the ids missing from the cache. One throw skips the whole missing batch
 * and leaves the cache as it was.
 */
export async function embedMissing(
  lines: readonly { id: string; text: string }[],
  embedder: Embedder,
  cache: VecCache,
): Promise<EmbedPass> {
  const missing: { id: string; text: string }[] = []
  const seen = new Set<string>()
  for (const line of lines) {
    if (seen.has(line.id)) continue
    seen.add(line.id)
    const hit = await cache.get(line.id)
    if (hit?.length) continue
    missing.push(line)
  }
  if (!missing.length) return { embedded: 0 }
  let vecs: Vec[]
  try {
    vecs = await embedder(missing.map((l) => l.text))
  } catch (e) {
    return { embedded: 0, skipped: e instanceof Error ? e.message : "embed skipped" }
  }
  if (!vecs || vecs.length !== missing.length || vecs.some((v) => !v?.length)) {
    return { embedded: 0, skipped: "embed skipped: no vectors" }
  }
  for (let i = 0; i < missing.length; i++) await cache.put(missing[i]!.id, vecs[i]!)
  return { embedded: missing.length }
}
