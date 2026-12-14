/**
 * lib/lists-helper/history.ts — Keep the Lists BIMBY's chat between openings (this device only)
 *
 * The chat is saved as what was said, what was answered, the working list, and the undo stack. A waiting plan is
 * not kept: it was approved against data that may have moved, and its buttons would be dead. Big plans are
 * stripped to counts and sample rows so the save stays small. Reads and writes never throw.
 *
 * A merge's undo holds whole item rows. Their dates come back from JSON as strings, so on read the date fields the
 * task store revives (`lib/task-store.ts` DATE_KEYS) are turned back into Dates. That keeps a big doc update with
 * merges undoable after the window is closed.
 */

import type { Reply, Session } from "./session"

export const HISTORY_KEY = "listshelper-chat"
const MAX_TURNS = 60
const MAX_UNDO_BYTES = 400_000

/** Item fields that hold a Date (the task store's DATE_KEYS, top level). */
const ROW_DATES = ["createdAt", "deadline", "scheduledDate", "attachedDate", "completedDate", "missedAt", "startedAt", "completedAt", "mustBeDoneAfter", "mustBeDoneBefore"]
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/

/** An undo stack read back from JSON, with the rows' dates made Dates again. */
export function reviveUndo(undo: unknown): Session["undo"] {
  if (!Array.isArray(undo)) return []
  return undo.map((u) => ({
    ...u,
    rows: Array.isArray(u?.rows)
      ? u.rows.map((r: Record<string, unknown>) => {
          const row = { ...r }
          for (const k of ROW_DATES) if (typeof row[k] === "string" && ISO.test(row[k] as string)) row[k] = new Date(row[k] as string)
          return row
        })
      : [],
  })) as Session["undo"]
}

/** The undo stack to save: all of it, merges too, unless it is too big to keep. */
const undoToSave = (undo: Session["undo"]) => (JSON.stringify(undo).length > MAX_UNDO_BYTES ? undo.filter((u) => !u.rows.length) : undo)

export type Turn = { id: number; who: "you" | "helper"; text?: string; replies?: Reply[]; at?: string }
export interface Saved {
  turns: Turn[]
  listId?: string
  undo: Session["undo"]
}

/** A reply without the heavy parts of a plan (the per-item edits). Counts and sample rows stay. */
function slim(reply: Reply): Reply {
  if (reply.kind !== "plan") return reply
  const { changes: _c, merge: _m, creates: _r, ...rest } = reply.plan
  return { ...reply, plan: { ...rest, changes: [] }, choices: [] }
}

export function saveHistory(turns: Turn[], session: Session, storage: Pick<Storage, "setItem"> | undefined = safeStorage()): void {
  if (!storage) return
  try {
    const kept = turns.slice(-MAX_TURNS).map((t) => (t.replies ? { ...t, replies: t.replies.map(slim) } : t))
    const undo = undoToSave(session.undo)
    const saved: Saved = { turns: kept, listId: session.listId, undo }
    storage.setItem(HISTORY_KEY, JSON.stringify(saved))
  } catch {
    // Quota or a private window: the chat still works, it just will not be remembered.
  }
}

export function loadHistory(storage: Pick<Storage, "getItem"> | undefined = safeStorage()): Saved | null {
  if (!storage) return null
  try {
    const raw = storage.getItem(HISTORY_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<Saved>
    if (!Array.isArray(parsed.turns) || !parsed.turns.length) return null
    return { turns: parsed.turns, listId: parsed.listId, undo: reviveUndo(parsed.undo) }
  } catch {
    return null
  }
}

export function clearHistory(storage: Pick<Storage, "removeItem"> | undefined = safeStorage()): void {
  try {
    storage?.removeItem(HISTORY_KEY)
  } catch {
    // Nothing to clear.
  }
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage
  } catch {
    return undefined
  }
}

// ---------------------------------------------------------------- many chats
//
// _2026-12-01:_ the BIMBY keeps several saved chats, not one. Each chat has a **home**: the list it was opened for
// (or none, for the general chat). Opening the BIMBY in a list goes to that list's latest chat, so list-specific
// work stays apart. "New chat" starts another one for the same home. Anything handed in from outside (a BIM chat
// handoff, the lab's example line) gets a chat of its own. The old single chat (`listshelper-chat`) becomes the
// first saved chat on first read.

export const CHATS_KEY = "listshelper-chats"
const MAX_CHATS = 40

export interface SavedChat extends Saved {
  id: string
  /** The list this chat belongs to. Undefined: the general chat. */
  home?: string
  /** Where it came from when it was handed in ("BIM chat"), shown beside the title. */
  from?: string
  created: string
  updated: string
}

export type ChatMeta = Pick<SavedChat, "id" | "home" | "from" | "created">

export function newChatId(): string {
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

export function loadChats(storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | undefined = safeStorage()): SavedChat[] {
  if (!storage) return []
  try {
    const raw = storage.getItem(CHATS_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as SavedChat[]
      return Array.isArray(parsed) ? parsed.filter((c) => c && typeof c.id === "string" && Array.isArray(c.turns)).map((c) => ({ ...c, undo: reviveUndo(c.undo) })) : []
    }
    // First read since chats were split: the one old chat becomes a saved chat, homed on its working list.
    const old = loadHistory(storage)
    if (!old) return []
    const at = old.turns.map((t) => t.at).filter(Boolean).pop() ?? new Date().toISOString()
    const first: SavedChat = { ...old, id: newChatId(), home: old.listId, created: at, updated: at }
    storage.setItem(CHATS_KEY, JSON.stringify([first]))
    storage.removeItem(HISTORY_KEY)
    return [first]
  } catch {
    return []
  }
}

/** The newest chat whose home is this list (undefined: the general chat). */
export function latestChatFor(home: string | undefined, chats: SavedChat[] = loadChats()): SavedChat | undefined {
  return chats.filter((c) => (c.home ?? "") === (home ?? "")).sort((a, b) => b.updated.localeCompare(a.updated))[0]
}

export function loadChat(id: string, chats: SavedChat[] = loadChats()): SavedChat | undefined {
  return chats.find((c) => c.id === id)
}

/** Save one chat, same rules as `saveHistory` (a waiting plan is not kept). Oldest chats past 40 are dropped. */
export function saveChat(meta: ChatMeta, turns: Turn[], session: Session, storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | undefined = safeStorage()): void {
  if (!storage) return
  try {
    const kept = turns.slice(-MAX_TURNS).map((t) => (t.replies ? { ...t, replies: t.replies.map(slim) } : t))
    const undo = undoToSave(session.undo)
    const chat: SavedChat = { ...meta, turns: kept, listId: session.listId, undo, updated: new Date().toISOString() }
    const rest = loadChats(storage).filter((c) => c.id !== meta.id)
    const all = [chat, ...rest].sort((a, b) => b.updated.localeCompare(a.updated)).slice(0, MAX_CHATS)
    storage.setItem(CHATS_KEY, JSON.stringify(all))
  } catch {
    // Quota or a private window: the chat still works, it just will not be remembered.
  }
}

export function removeChat(id: string, storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | undefined = safeStorage()): void {
  if (!storage) return
  try {
    storage.setItem(CHATS_KEY, JSON.stringify(loadChats(storage).filter((c) => c.id !== id)))
  } catch {
    // Nothing to remove.
  }
}

/** A short name for a chat in the picker: its first line said, else "New chat". */
export function chatTitle(chat: Pick<SavedChat, "turns" | "from">): string {
  const first = chat.turns.find((t) => t.who === "you" && t.text && !/^focus on list id /.test(t.text))?.text?.trim()
  const name = first ? (first.length > 42 ? `${first.slice(0, 41)}…` : first) : "New chat"
  return chat.from ? `${name} · from ${chat.from}` : name
}
