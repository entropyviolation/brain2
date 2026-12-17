/**
 * lib/ingest/bim-chat-convos.ts — BIM chat's conversations: the store's shape, the list, and the chat around a line
 *
 * Split out of `bim-chat.ts` on 2026-12-03. The store itself is made in `bim-chat.ts`; every other part reads it
 * through `chatStore()`, so no file imports `bim-chat.ts` back.
 */
import type { StoreApi } from "zustand"
import type { ListShow } from "@/lib/list-show-bimby/run"
import { readKitchen, type KitchenContext } from "@/lib/kitchen-bimby/parse"
import type { ConvoTitleBy } from "./bim-chat-title"
import type { LineRef } from "./line-reply"
import type { KeptConvo } from "@/lib/bim-chat-sync/store"
import type { CardRef } from "@/lib/report-bimby/reply-target"
import { stripSecretSpans, stripSecretsDeep } from "@/lib/secrets"
import type { IncomingAttachment } from "./types"
import { ATTACH_TAG } from "./chat-drop"
import { type BimLine, CONVO_CAP } from "./bim-chat-line"
import { inArea, lineFacts } from "./bim-line-facts"
import type { BimMark } from "@/lib/bim-feedback"

/** The page's one chat store (`bim-chat.ts` makes it and keeps it on `globalThis` across hot reloads). */
export type BimChatStoreApi = Pick<StoreApi<BimChatState>, "getState" | "setState" | "subscribe">

export function chatStore(): BimChatStoreApi {
  const store = (globalThis as { __brain2BimChatStore?: BimChatStoreApi }).__brain2BimChatStore
  if (!store) throw new Error("The BIM chat store is not made yet: import it from bim-chat.ts")
  return store
}

/**
 * A conversation's name. `titleBy` says who gave it: the Title BIMBY (`ai`, `bim-chat-title.ts`), your first line
 * when no model answered (`line`), or you (`you`, never replaced). No `titleBy` yet: it is drawn as "New chat".
 * `titledAt` is how many lines of yours it had when the BIMBY named it, so it is asked once more at `RETITLE_AT`.
 */
export type ConvoMeta = { title: string; titleBy?: ConvoTitleBy; titledAt?: number }
/** One BIM chat conversation. The open one's lines are `BimChatState.lines`; the rest wait in `past`. `archived` is hidden from the chats list and found by search. */
export type BimConvo = ConvoMeta & { id: string; startedAt: string; lines: BimLine[]; archived?: boolean }

export const NEW_META: ConvoMeta = { title: "" }

/** The name a list draws: the given title, else "New chat" until the Title BIMBY has named it. */
export function convoLabel(c: ConvoMeta): string {
  return (c.titleBy && stripSecretSpans(c.title).trim()) || "New chat"
}

/** When a conversation last moved: its newest line, else when it started. The list is sorted by this, newest first. */
export function convoLastAt(c: Pick<BimConvo, "lines" | "startedAt">): string {
  let last = c.startedAt || ""
  for (const l of c.lines) if (l.at > last) last = l.at
  return last
}

export const byLastAt = (a: BimConvo, b: BimConvo) => (convoLastAt(b) > convoLastAt(a) ? 1 : convoLastAt(b) < convoLastAt(a) ? -1 : 0)

/** The open conversation as a list entry, empty or not. */
export function openEntry(s: BimChatState): BimConvo {
  return { ...s.openMeta, id: s.openId, startedAt: s.openStartedAt || s.lines[0]?.at || "", lines: s.lines }
}

/**
 * Every conversation for the list: the open one (even a fresh, empty "New chat") and the past ones, by last
 * message, newest first. A fresh empty chat has no message yet, so it sorts on top, as a new chat does.
 * Archived chats are left out; `searchConvos` is how they are found.
 */
export function convoEntries(s: Pick<BimChatState, "lines" | "openId" | "openStartedAt" | "openMeta" | "past">): BimConvo[] {
  const open = openEntry(s as BimChatState)
  const rest = s.past.filter((c) => !c.archived).sort(byLastAt)
  if (!open.lines.length) return [open, ...rest]
  return [open, ...rest].sort(byLastAt)
}

/** Archived chats, by last message, newest first: the list's "archived" section. */
export function archivedConvos(s: Pick<BimChatState, "past">, query = ""): BimConvo[] {
  const q = query.trim().toLowerCase()
  return s.past.filter((c) => c.archived && c.lines.length && (!q || convoHit(c, q))).sort(byLastAt)
}

/** True when `q` is in the chat's name or in a line, with secret spans left out. */
export function convoHit(c: BimConvo, q: string): boolean {
  if (convoLabel(c).toLowerCase().includes(q)) return true
  return c.lines.some((l) => stripSecretSpans(l.text).toLowerCase().includes(q))
}

/**
 * Chats for the list's search box. An empty query is the list (`convoEntries`). A query also returns archived
 * chats whose name or lines match, so an archived chat can be opened again.
 */
export function searchConvos(s: Pick<BimChatState, "lines" | "openId" | "openStartedAt" | "openMeta" | "past">, query: string): BimConvo[] {
  const q = query.trim().toLowerCase()
  if (!q) return convoEntries(s)
  const open = openEntry(s as BimChatState)
  const rest = s.past.filter((c) => c.id !== open.id)
  return [open, ...rest].filter((c) => convoHit(c, q)).sort(byLastAt)
}

export function convoId(): string {
  return `convo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

/** A conversation's title: its first line of yours, cut short. */
export function convoTitle(lines: BimLine[]): string {
  // Titles are always drawn, locked or not, so a secret span never becomes one.
  const first = lines.map((l) => (l.who === "you" ? stripSecretSpans(l.text).replace(/\s+/g, " ").trim() : "")).find(Boolean)
  if (!first) return "New chat"
  return first.length > 48 ? `${first.slice(0, 47)}…` : first
}

/**
 * Change the lines of the conversation that `has` matches: the open one first, then the past ones.
 * When none matches, the open one is changed.
 */
export function inConvo(s: BimChatState, has: (lines: BimLine[]) => boolean, change: (lines: BimLine[]) => BimLine[]): Partial<BimChatState> {
  if (has(s.lines)) return { lines: change(s.lines) }
  const at = s.past.findIndex((c) => has(c.lines))
  if (at < 0) return { lines: change(s.lines) }
  return { past: s.past.map((c, i) => (i === at ? { ...c, lines: change(c.lines) } : c)) }
}

/** The lines of the conversation `has` matches, else the open one's. */
export function convoLinesWhere(has: (lines: BimLine[]) => boolean): BimLine[] {
  const s = chatStore().getState()
  if (has(s.lines)) return s.lines
  return s.past.find((c) => has(c.lines))?.lines ?? s.lines
}

/** Every line of every kept conversation, oldest conversation first, `\secret` spans cut. For readers that mine what you said. */
export function allBimLines(includeSecrets = false): BimLine[] {
  const s = chatStore().getState()
  const all = [...[...s.past].reverse().flatMap((c) => c.lines), ...s.lines]
  // A reader never sees a `\secret` span unless it asks (`docs/SECRETS.md`).
  return includeSecrets ? all : stripSecretsDeep(all)
}

/** The open conversation, as a past entry. Empty ones are not kept. Archived chats stay, past the chat cap. */
export function shelve(s: BimChatState): BimConvo[] {
  const archived = s.past.filter((c) => c.archived && c.id !== s.openId)
  const live = s.past.filter((c) => !c.archived && c.id !== s.openId)
  const head = (s.lines.length ? [openEntry(s), ...live] : live).sort(byLastAt).slice(0, CONVO_CAP)
  return [...head, ...archived]
}

/** The chat as the hub should file it when you delete it. Waiting slots are not part of the record. */
export function convoRecord(c: BimConvo): KeptConvo {
  return {
    id: c.id,
    title: c.title,
    ...(c.titleBy ? { titleBy: c.titleBy } : {}),
    ...(c.titledAt != null ? { titledAt: c.titledAt } : {}),
    startedAt: c.startedAt,
    lines: c.lines.filter((l) => !l.waiting),
  }
}

/** The name of conversation `id`, open or past. */
export function metaOf(s: BimChatState, id: string): (ConvoMeta & { lines: BimLine[] }) | null {
  if (id === s.openId) return { ...s.openMeta, lines: s.lines }
  return s.past.find((c) => c.id === id) ?? null
}

export function withMeta(s: BimChatState, id: string, meta: ConvoMeta): Partial<BimChatState> {
  if (id === s.openId) return { openMeta: meta }
  return { past: s.past.map((c) => (c.id === id ? { ...c, ...meta } : c)) }
}

export type BimChatState = {
  /** The open conversation's lines. */
  lines: BimLine[]
  openId: string
  openStartedAt: string
  /** The open conversation's name (`ConvoMeta`). */
  openMeta: ConvoMeta
  /** Other conversations, newest first. A reply that lands after you switched goes to its own one here. */
  past: BimConvo[]
  /** A turn is running. The input never waits on it: lines sent meanwhile queue. */
  busy: boolean
  /** Lines sent and not yet answered, the running one included. */
  queued: number
  /**
   * Send a line. Never blocks: the line and its reply slot show at once, and the turn runs after the ones sent
   * before it. Resolves when this line's reply is in.
   */
  send: (text: string, photos?: IncomingAttachment[], about?: CardRef, line?: LineRef, lookup?: { query: string }) => Promise<void>
  /** BIM asks you something (a check-in). Without `kind` it alternates doing and mood. */
  checkIn: (kind?: "doing" | "mood") => void
  /** The ask me key: clarifying questions from the open chat (`lib/ask-me/`). */
  askMe: () => void
  clear: () => void
  /** Start a new conversation. The open one is kept in `past`; what BIM held between messages is dropped. */
  newConvo: () => void
  /** Open a past conversation, archived ones included. Opening an archived chat brings it back to the list. */
  openConvo: (id: string) => void
  /** Delete a conversation from this person's chats. The hub keeps a copy. */
  dropConvo: (id: string) => void
  /** Hide a conversation from the chats list. Search still finds it, and opening it brings it back. */
  archiveConvo: (id: string) => void
  /** Bring an archived conversation back to the chats list without opening it. */
  unarchiveConvo: (id: string) => void
  /** Name a conversation yourself. A blank name hands it back to the Title BIMBY. */
  renameConvo: (id: string, title: string) => void
  /** Ask the Title BIMBY to name every kept chat that has no name yet (chats from before it), one at a time, quietly. */
  nameUntitled: () => Promise<void>
  /** Right-click → Make secret: the line, the other side of its exchange, and its filed log row become secret (`make-secret.ts`). */
  makeSecret: (id: string) => void
  /** Right-click → Delete: that one line leaves this chat. What it already filed stays. The other device drops it too. */
  dropLine: (id: string) => void
  /** Thumbs up or down on a reply; the same thumb again clears it (`lib/bim-feedback.ts`). */
  markLine: (id: string, mark: BimMark) => void
  /** A feedback comment on a reply, for improving BIM chat. */
  commentLine: (id: string, text: string) => void
  /** Takes out the comment written at `at`. */
  dropLineComment: (id: string, at: string) => void
  /** Run again the lines still queued when BIM last closed, in send order, each with its own send time. Called once after load. */
  resumeQueued: () => void
}

/** The other side of an exchange: your line's reply, or the line of yours a BIM reply answered. */
export function pairOf(line: LineRef, lines: BimLine[]): string | undefined {
  const at = lines.find((l) => l.id === line.id)
  if (line.who === "you") return lines.find((l) => l.replyTo === line.id && !l.waiting)?.text
  return at?.replyTo ? lines.find((l) => l.id === at.replyTo)?.text : undefined
}

export const LOST_TEXT = "Not answered: BIM was closed before this line's turn ran. Send it again."
export const CUT_TEXT = "Not finished: BIM was closed while this line's turn ran. Part of it may be saved; look before you send it again."


/**
 * What is saved for a reply slot still waiting. A plain text line whose turn has not started stays queued: it runs
 * when BIM opens again (`resumeQueued`). Any other waiting slot is saved as failed, with a "try again" key when the
 * line is plain text. A turn that had started says so: it may already have written something.
 */
export const unwaited = (lines: BimLine[]): BimLine[] =>
  lines.map((l) => {
    if (!l.waiting) return l
    if (l.resume && !l.resume.started) return l
    const mine = lines.find((x) => x.id === l.replyTo && x.who === "you")
    const again = mine && !ATTACH_TAG.test(mine.text) ? mine.text : ""
    const { waiting: _w, resume, ...rest } = l
    return { ...rest, status: "error" as const, text: resume?.started ? CUT_TEXT : LOST_TEXT, ...(again ? { retry: again, choices: [{ label: "try again", text: again }] } : {}) }
  })

// ---------------------------------------------------------------- the chat around a line

/** How long after a list was shown "what are they about?" still means it. */
export const LIST_REF_MS = 30 * 60 * 1000

/**
 * The list BIM showed (or described) in one of its last three replies before this line, while fresh: what "they"
 * in "what are they about mostly?" means.
 */
export function recentListShow(text: string, now: Date): ListShow | null {
  const all = convoLinesWhere((ls) => ls.some((l, i) => l.who === "you" && l.text === text && ls[i + 1]?.waiting))
  const mine = all.findIndex((l, i) => l.who === "you" && l.text === text && all[i + 1]?.waiting)
  const before = (mine >= 0 ? all.slice(0, mine) : all).filter((l) => l.who === "bim" && !l.waiting).slice(-3).reverse()
  for (const l of before) {
    const show = l.listShow ?? l.listRef
    if (show && now.getTime() - new Date(l.at).getTime() <= LIST_REF_MS) return show
  }
  return null
}

/** A chat named for buying food: "grocery and cooking", "Trader Joe's run", "shopping list". */
export const GROCERY_NAME = /\b(?:grocer(?:y|ies)|shopping|shop|store|market|costco|trader joe'?s|pantry|restock)\b/i
/** A chat named for making food: "cooking", "dinner ideas", "meal prep", "recipes", "baking". */
export const COOK_NAME = /\b(?:cook|cooking|kitchen|recipes?|food|meals?|meal prep|dinner|lunch|breakfast|baking|bake)\b/i

/** How long a run of kitchen lines makes the next short line a kitchen line too. */
export const KITCHEN_CTX_MS = 30 * 60 * 1000

/** The chat that holds this line (the open one, else a past one), and its name. */
export function convoOfLine(text: string): { id: string; title: string; lines: BimLine[] } {
  const s = chatStore().getState()
  const holds = (ls: BimLine[]) => ls.some((l, i) => l.who === "you" && l.text === text && ls[i + 1]?.waiting)
  if (holds(s.lines) || !s.past.some((c) => holds(c.lines))) return { id: s.openId, title: s.openMeta.titleBy ? s.openMeta.title : "", lines: s.lines }
  const c = s.past.find((x) => holds(x.lines))!
  return { id: c.id, title: c.titleBy ? c.title : "", lines: c.lines }
}

/**
 * What the chat around a line says, for the Kitchen BIMBY: "carrots over whipped feta" after a run of cooking lines
 * is an idea, "with hot honey and cashews" adds to it, and "I made it like a week ago" answers the recipe asked.
 */
export function kitchenContext(text: string, now: Date): KitchenContext {
  const convo = convoOfLine(text)
  const mine = convo.lines.findIndex((l, i) => l.who === "you" && l.text === text && convo.lines[i + 1]?.waiting)
  const before = (mine >= 0 ? convo.lines.slice(0, mine) : convo.lines).filter((l) => !l.waiting && now.getTime() - new Date(l.at).getTime() <= KITCHEN_CTX_MS).slice(-6)
  const replies = before.filter((l) => l.who === "bim")
  const named = { grocery: GROCERY_NAME.test(convo.title), cook: COOK_NAME.test(convo.title) }
  const isKitchen = (l: BimLine) => inArea(l, "KITCHEN")
  // What a Kitchen reply was about ("recipe", "recall · grocery"): its label after "KITCHEN ·".
  const kitchenAbout = (l: BimLine | undefined) => {
    const f = l ? lineFacts(l) : null
    return f?.head === "KITCHEN" ? (f.detail ?? "") : null
  }
  const kitchen = named.grocery || named.cook || replies.some(isKitchen)
  const last = replies.at(-1)
  const lastIdea = !!kitchenAbout(last)?.startsWith("cooking")
  // The last Kitchen reply says which way the chat is going; else the chat's name, when it names one side only.
  const lastKitchen = kitchenAbout(replies.filter(isKitchen).at(-1)) ?? null
  const lean: KitchenContext["lean"] = lastKitchen !== null && /^(?:grocery|store|online|recall · (?:grocery|store))/.test(lastKitchen)
    ? "grocery"
    : lastKitchen !== null && /^(?:cooking|recipe|recall · (?!grocery|store))/.test(lastKitchen)
      ? "cook"
      : named.grocery !== named.cook
        ? named.grocery ? "grocery" : "cook"
        : undefined
  const asked = kitchenAbout(last)?.startsWith("recipe") ? before.filter((l) => l.who === "you").at(-1)?.text : undefined
  const recipe = asked ? readKitchen(asked) : null
  return { kitchen, lastIdea, ...(lean ? { lean } : {}), ...(recipe?.kind === "recipe" ? { lastRecipe: recipe.dish } : {}) }
}

/** The turns before this line, oldest first, for the chat lane. The line being sent is already last in the transcript. */
export function earlierTurns(text: string, secrets = false, count = 8): { who: "you" | "bim"; text: string; at?: string }[] {
  // Up to this line's own turn: lines sent after it (queued) and reply slots still waiting are not context.
  const all = convoLinesWhere((ls) => ls.some((l, i) => l.who === "you" && l.text === text && ls[i + 1]?.waiting))
  const mine = all.findIndex((l, i) => l.who === "you" && l.text === text && all[i + 1]?.waiting)
  const before = (mine >= 0 ? all.slice(0, mine) : all.filter((l, i) => !(i === all.length - 1 && l.who === "you" && l.text === text))).filter((l) => !l.waiting)
  return before.slice(-count).map((l) => ({ who: l.who, text: secrets ? l.text : stripSecretSpans(l.text), ...(l.at ? { at: l.at } : {}) }))
}
