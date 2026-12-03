/**
 * lib/bim-chat-sync/store.ts — What this device still owes the hub, and what it knows about each chat.
 *
 * Kept in `localStorage` key `bimchat-sync` (no `brain2-` prefix, so it stays out of the vault, like the
 * transcript `bimchat-transcript`). It imports nothing from the chat store, so `bim-chat.ts` can call
 * `noteChatGone` / `noteLinesGone` without a cycle.
 *
 * - `dirty`: line ids changed here and not yet answered by the hub, with the `rev` they go up with.
 *   A line the store has no `rev` for is also unsent (`sync.ts`); `dirty` covers edits of sent lines.
 * - `orphans`: a dirty or unsent line the chat store dropped (its 400-line cap, its 200-chat cap) before the
 *   hub answered. Its whole copy waits here, so a cap never loses a line.
 * - `gone`: chats you deleted and lines you cleared, until the hub has the tombstones.
 *   `kept` is the deleted chat itself, sent once with the tombstone. The hub files it and never sends it back.
 * - `chats`: per chat, where it began (`origin`), its name stamps (`namedAt`, `metaAt`), the meta last seen,
 *   and whether that meta is still unsent.
 * - `cursor`: the hub `seq` of the last pull, for the hub at `hub`.
 */
import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"
import type { BimLine } from "@/lib/ingest/bim-chat"

export type ChatOrigin = "mac" | "iphone"

/** A chat you deleted, held until the hub has filed its copy. Not shown again. */
export type KeptConvo = {
  id: string
  title: string
  titleBy?: "ai" | "line" | "you"
  titledAt?: number
  startedAt: string
  lines: BimLine[]
}

export type ChatStamp = {
  origin?: ChatOrigin
  /** Your last rename or clear (ms). The later one wins on both devices. */
  namedAt: number
  /** The last name change of any kind (ms): the Title BIMBY's too. */
  metaAt: number
  /** Hidden from the chats list, still on both devices and found by search. */
  archived?: boolean
  /** When `archived` last changed (ms). The later one wins, apart from the name. */
  archivedAt?: number
  /** The meta as last seen here: `title|titleBy|titledAt|startedAt`. */
  hash: string
  title: string
  titleBy?: "ai" | "line" | "you"
  titledAt?: number
  startedAt: string
  /** The meta changed here and the hub has not answered yet. */
  dirty?: boolean
}

type SyncState = {
  dirty: Record<string, number>
  orphans: Record<string, { convoId: string; line: BimLine }>
  gone: { convos: string[]; lines: Record<string, string[]>; kept: KeptConvo[] }
  chats: Record<string, ChatStamp>
  cursor: number
  hub: string
  noteChatGone: (id: string, record?: KeptConvo) => void
  noteLinesGone: (convoId: string, ids: string[]) => void
}

export const SYNC_KEY = "bimchat-sync"

export const useBimChatSyncStore = create<SyncState>()(
  persist(
    (set) => ({
      dirty: {},
      orphans: {},
      gone: { convos: [], lines: {}, kept: [] },
      chats: {},
      cursor: 0,
      hub: "",
      noteChatGone: (id, record) =>
        set((s) => {
          const orphans = Object.fromEntries(Object.entries(s.orphans).filter(([, o]) => o.convoId !== id))
          const { [id]: _lines, ...lines } = s.gone.lines
          const { [id]: _stamp, ...chats } = s.chats
          const kept = (s.gone.kept ?? []).filter((c) => c.id !== id)
          if (record?.lines.length) kept.push(record)
          return { orphans, gone: { convos: s.gone.convos.includes(id) ? s.gone.convos : [...s.gone.convos, id], lines, kept }, chats }
        }),
      noteLinesGone: (convoId, ids) =>
        set((s) => {
          if (!ids.length) return {}
          const drop = new Set(ids)
          const dirty = Object.fromEntries(Object.entries(s.dirty).filter(([id]) => !drop.has(id)))
          const orphans = Object.fromEntries(Object.entries(s.orphans).filter(([id]) => !drop.has(id)))
          const had = s.gone.lines[convoId] ?? []
          return { dirty, orphans, gone: { ...s.gone, lines: { ...s.gone.lines, [convoId]: [...new Set([...had, ...ids])] } } }
        }),
    }),
    {
      name: SYNC_KEY,
      storage: createJSONStorage(() => localStorage),
      // v1 (2026-12-02): the chat cap went from 30 to 200. Pull everything once so chats the old cap dropped come back from the hub.
      version: 1,
      migrate: (state, version) => (version < 1 ? { ...(state as object), cursor: 0 } : state) as never,
      partialize: (s) => ({ dirty: s.dirty, orphans: s.orphans, gone: s.gone, chats: s.chats, cursor: s.cursor, hub: s.hub }),
    },
  ),
)

/** Where chat `id` began, when known. */
export const useChatOrigin = (id: string): ChatOrigin | undefined => useBimChatSyncStore((s) => s.chats[id]?.origin)

export const originLabel = (o: ChatOrigin | undefined): string => (o === "iphone" ? "iPhone" : o === "mac" ? "Mac" : "")

/** You deleted chat `id`: the other device drops it too. `record` is the copy the hub keeps. Called by `useBimChatStore.dropConvo`. */
export const noteChatGone = (id: string, record?: KeptConvo): void => useBimChatSyncStore.getState().noteChatGone(id, record)
/** You cleared these lines of chat `convoId`, or deleted one (`dropLine`). Called by `useBimChatStore`. */
export const noteLinesGone = (convoId: string, ids: string[]): void => useBimChatSyncStore.getState().noteLinesGone(convoId, ids)
