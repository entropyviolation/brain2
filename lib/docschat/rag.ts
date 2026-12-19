/**
 * lib/docschat/rag.ts — Build a searchable index over one document and retrieve
 *
 * Thin orchestration over `lib/doc-retrieval/`: chunk the pages, hold a
 * `VectorStore`, embed the chunks when a model answers, and search with hybrid
 * retrieval (BM25 + vectors). When no embedding model answers, retrieval falls
 * back to keyword, so a stopped Ollama never means no results.
 */
import { chunkDocument, type ChunkOptions } from "@/lib/doc-retrieval/chunk"
import { VectorStore } from "@/lib/doc-retrieval/vector-store"
import { embedTexts, indexDocument, storeRanker } from "@/lib/doc-retrieval/index-document"
import { retrieveChunks, type RetrieveOptions } from "@/lib/doc-retrieval/retrieve"
import type { DocChunk, DocPage, Hit } from "@/lib/doc-retrieval/types"

export interface DocIndex {
  docId: string
  chunks: DocChunk[]
  store: VectorStore
}

export const DOCSCHAT_K = 6

/** Chunk + an empty vector store. Embedding is a separate step, so the caller can show progress. */
export function indexPages(docId: string, pages: readonly DocPage[], opts?: ChunkOptions): DocIndex {
  return { docId, chunks: chunkDocument(docId, pages, opts), store: new VectorStore() }
}

/** Embed every chunk and upsert it. Returns the count, or null when no embedding model answered. */
export async function embedIndex(index: DocIndex): Promise<number | null> {
  if (!index.chunks.length) return 0
  return indexDocument(index.store, index.chunks, embedTexts, index.docId)
}

/** Top passages for a question. `vector`/`hybrid` degrade to keyword when the index is empty. */
export async function retrieve(index: DocIndex, query: string, opts: RetrieveOptions = {}): Promise<Hit[]> {
  return retrieveChunks(query, index.chunks, {
    mode: "hybrid",
    k: DOCSCHAT_K,
    rank: index.chunks.length ? storeRanker(index.store, index.chunks, embedTexts, { namespace: index.docId }) : undefined,
    ...opts,
  })
}

/** The `#n` ordinal out of a chunk id (`docId#7` → 7). */
export function chunkOrdinal(chunkId: string): number {
  const at = chunkId.lastIndexOf("#")
  if (at < 0) return 0
  const n = Number(chunkId.slice(at + 1))
  return Number.isInteger(n) && n >= 0 ? n : 0
}
