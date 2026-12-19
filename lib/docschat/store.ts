/**
 * lib/docschat/store.ts — Uploaded documents and their chat for DocsChat
 *
 * The document and the conversation are the module's own content, like an
 * uploaded HTML page (`lib/module-html-store.ts`), so they live here and not
 * on `module.config` or Items. The chunk index is rebuilt in memory from the
 * text; it is never persisted. Storage is localStorage via zustand `persist`,
 * its own key so a large document does not rewrite the modules blob.
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { registerPhoneWindowStore } from "@/lib/phone-window"
import { MAX_DOCSCHAT_CHARS, type ChatTurn, type DocRecord } from "@/lib/docschat/types"
import type { DocPage } from "@/lib/doc-retrieval/types"

interface DocsChatState {
  docs: Record<string, DocRecord>
  turns: Record<string, ChatTurn[]>
  addDoc: (name: string, kind: DocRecord["kind"], pages: DocPage[]) => { id: string; error?: string }
  removeDoc: (id: string) => void
  appendTurn: (docId: string, turn: ChatTurn) => void
  clearTurns: (docId: string) => void
}

let counter = 0
function nextId(): string {
  counter += 1
  return `dc-${Date.now().toString(36)}-${counter.toString(36)}`
}

function totalChars(pages: DocPage[]): number {
  return pages.reduce((n, p) => n + p.text.length, 0)
}

export const useDocsChatStore = create<DocsChatState>()(
  persist(
    (set) => ({
      docs: {},
      turns: {},
      addDoc: (name, kind, pages) => {
        if (totalChars(pages) > MAX_DOCSCHAT_CHARS) {
          return { id: "", error: "This document is too large to keep. Save a shorter copy and try again." }
        }
        const text = pages.reduce((n, p) => n + p.text.trim().length, 0)
        if (text === 0) return { id: "", error: "No text could be read from this file. It may be image-only." }
        const id = nextId()
        set((s) => ({
          docs: { ...s.docs, [id]: { id, name, kind, pages, uploadedAt: new Date().toISOString() } },
        }))
        return { id }
      },
      removeDoc: (id) =>
        set((s) => {
          if (!s.docs[id]) return s
          const docs = { ...s.docs }
          delete docs[id]
          const turns = { ...s.turns }
          delete turns[id]
          return { docs, turns }
        }),
      appendTurn: (docId, turn) =>
        set((s) => ({
          turns: { ...s.turns, [docId]: [...(s.turns[docId] ?? []), turn] },
        })),
      clearTurns: (docId) =>
        set((s) => {
          if (!s.turns[docId]) return s
          const turns = { ...s.turns }
          delete turns[docId]
          return { turns }
        }),
    }),
    { name: persistKey("docschat"), version: 1, storage: createCogsJSONStorage() },
  ),
)

registerPhoneWindowStore(useDocsChatStore)
