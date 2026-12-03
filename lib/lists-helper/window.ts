/**
 * lib/lists-helper/window.ts — Where the Lists BIMBY window is: shut, open, or minimized on the dock
 *
 * One small store, so the toolbar key, the window host (`components/Lists/ListsBimbyHost.tsx`) and a BIM chat
 * handoff (`lib/lists-helper/handoff.ts`) agree. `chatId` is the saved chat on screen (`history.ts`). Minimized,
 * the chat waits on the same dock as a minimized item (`ItemDetailDock`), so you can move through lists and come
 * back to it. The key in another list opens that list's own chat instead.
 */

import { create } from "zustand"
import { latestChatFor, newChatId } from "./history"

export type BimbyWindow = "shut" | "open" | "minimized"

interface WindowState {
  state: BimbyWindow
  chatId?: string
  /** The list the open chat belongs to (its home), for a chat not saved yet. */
  home?: string
  shape: "bar" | "icon"
  /** A line handed in from outside (BIM chat), waiting to run once in its own new chat. */
  queued?: { chatId: string; line: string; from?: string }
  /** Starts a new chat with this line and leaves it on the dock, minimized, so the work it asked for waits there. */
  pass: (line: string, from: string) => string
  takeQueued: () => void
  /** Opens this list's latest chat, or a new one when it has none. */
  openFor: (home: string | undefined) => void
  /** Opens one saved chat by id (from the dock, the picker, or a handoff). */
  openChat: (id: string, home?: string, minimized?: boolean) => void
  /** A fresh chat for this home. */
  newChat: (home: string | undefined) => void
  minimize: () => void
  restore: () => void
  close: () => void
  setShape: (shape: "bar" | "icon") => void
}

export const useListsBimbyWindow = create<WindowState>((set) => ({
  state: "shut",
  shape: "bar",
  openFor: (home) => {
    const chat = latestChatFor(home)
    set({ state: "open", chatId: chat?.id ?? newChatId(), home })
  },
  openChat: (id, home, minimized) => set({ state: minimized ? "minimized" : "open", chatId: id, home }),
  newChat: (home) => set({ state: "open", chatId: newChatId(), home }),
  minimize: () => set((s) => (s.state === "open" ? { state: "minimized" } : s)),
  restore: () => set((s) => (s.chatId ? { state: "open" } : s)),
  close: () => set({ state: "shut" }),
  setShape: (shape) => set({ shape }),
  pass: (line, from) => {
    const chatId = newChatId()
    set({ state: "minimized", chatId, home: undefined, queued: { chatId, line, from } })
    return chatId
  },
  takeQueued: () => set({ queued: undefined }),
}))
