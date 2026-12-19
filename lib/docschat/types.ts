/**
 * lib/docschat/types.ts — Shapes for DocsChat: chat with one uploaded document
 *
 * A document is uploaded as Markdown or PDF, read into pages, chunked by
 * `lib/doc-retrieval`, and answered from its passages. This folder holds the
 * shapes the view and the store share. The document and its chat history live
 * in `store.ts` (the module's private store); chunks and the vector index are
 * rebuilt in memory from the text, never persisted.
 */
import type { DocPage } from "@/lib/doc-retrieval/types"

export type DocKind = "markdown" | "pdf"

/** One uploaded document. `pages` keeps PDF page boundaries so a citation can name a page. */
export interface DocRecord {
  id: string
  /** Original file name. */
  name: string
  kind: DocKind
  pages: DocPage[]
  uploadedAt: string
}

/** A passage the answer leaned on, resolved from a model citation number. */
export interface Citation {
  /** `<docId>#<n>`, the chunk id in `lib/doc-retrieval`. */
  chunkId: string
  page: number
  heading: string
  text: string
}

/** One line of the conversation. */
export interface ChatTurn {
  id: string
  role: "user" | "assistant"
  text: string
  /** Passages the assistant cited, empty for a user turn. */
  citations: Citation[]
  at: string
  /** A failed call keeps its text here and nothing else. */
  error?: string
}

/** The parsed reply from the model. `citations` are 1-based passage numbers. */
export interface DocsAnswer {
  answer: string
  citations: number[]
}

/** Largest extracted document text this module keeps, in characters. */
export const MAX_DOCSCHAT_CHARS = 2_000_000
