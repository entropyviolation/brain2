/**
 * lib/bim-health/side-threads.mjs — Whole BIMBY chats about one thing (pure)
 *
 * Item Expert, the Operation BIMBY, Doc Ask, and the Topic BIMBY each talk about one
 * person, item, list, operation, document, or topic. The nightly BIM loop reads the
 * whole chat (`sideChats`), because a miss is often unmarked and the lines around it
 * are the context. A flag (`flagSideThreads`, the same reasons as BIM chat except a
 * slow answer) is a hint on a turn, not the filter.
 *
 * Those chats are not BIM chat lines and do not join the loop set. The suggestion
 * is `side|<bimby>` in `lib/bim-scorecard/suggestions.ts`.
 *
 * Item Expert threads are `<userDataDir>/private/item-expert-threads.json`.
 * The others are `<userDataDir>/private/bimby-side-threads.json`
 * (`scripts/bimby-threads-api.mjs`): `{ threads: { operation: { <id>: { lines } } } }`.
 */

import { REASONS, flagTurns, turnsOf } from "./flags.mjs"

/** Side BIMBYs the loop may suggest a fix for. `holds` is what one chat is about. */
export const SIDE_BIMBIES = {
  "item-expert": { title: "Item Expert", lib: "lib/item-expert-bimby", holds: "one person, list, or item" },
  operation: { title: "Operation BIMBY", lib: "lib/operation-bimby", holds: "one operation" },
  "doc-ask": { title: "Doc Ask BIMBY", lib: "lib/doc-ask-bimby", holds: "one document" },
  "topic-ask": { title: "Topic BIMBY", lib: "lib/topic-ask-bimby", holds: "one topic" },
}

const SECRET = /\\secret/i

/** The `threads` object, or the store itself when it is already that map. */
export function threadsOf(store) {
  const t = store?.threads ?? store
  return t && typeof t === "object" && !Array.isArray(t) ? t : {}
}

function orderReasons(list) {
  const set = new Set(list)
  return Object.keys(REASONS).filter((k) => set.has(k))
}

function linesOf(raw) {
  if (Array.isArray(raw)) return raw
  if (Array.isArray(raw?.lines)) return raw.lines
  return null
}

/** One BIMBY's threads as the chat hub `flagTurns` reads, plus reply ids the person undid. */
function asHub(store) {
  const hub = { convos: {} }
  const undoneReply = new Set()
  for (const [subject, raw] of Object.entries(threadsOf(store))) {
    const lines = linesOf(raw)
    if (!lines) continue
    const mapped = {}
    lines.forEach((l, i) => {
      if (!l || typeof l.text !== "string" || !l.text.trim() || SECRET.test(l.text)) return
      const you = l.who === "you"
      const id = String(l.id || `${you ? "y" : "b"}-${i}-${l.at || ""}`)
      mapped[id] = { id, who: you ? "you" : "bim", text: l.text, at: String(l.at || "") }
      if (!you && l.undone) undoneReply.add(`${subject}|${id}`)
    })
    if (Object.keys(mapped).length) hub.convos[subject] = { id: subject, title: subject, origin: subject, lines: mapped }
  }
  return { hub, undoneReply }
}

/** Reasons per turn, including an undo marked on the BIMBY's own reply. */
function reasonsOf(hub, undoneReply, opts) {
  const by = new Map()
  for (const f of flagTurns(hub, opts)) by.set(`${f.chatId}|${f.lineId}`, orderReasons(f.reasons))
  for (const t of turnsOf(hub)) {
    if (!t.replies.some((r) => undoneReply.has(`${t.chatId}|${r.id}`))) continue
    const key = `${t.chatId}|${String(t.you.id ?? "")}`
    const had = by.get(key) ?? []
    if (!had.includes("undone")) by.set(key, orderReasons([...had, "undone"]))
  }
  return by
}

/**
 * Every turn of one BIMBY's chats, oldest first. `reasons` is empty when nothing
 * was marked. `store` is `{ threads: { <subject>: { lines } } }` or that map.
 */
export function sideChats(store, bimby, opts = {}) {
  if (!SIDE_BIMBIES[bimby]) return []
  const { hub, undoneReply } = asHub(store)
  const reasons = reasonsOf(hub, undoneReply, opts)
  return turnsOf(hub).map((t) => {
    const reply = t.replies.map((r) => r.text).join("\n")
    const key = `${t.chatId}|${String(t.you.id ?? "")}`
    return {
      chatId: t.chatId,
      title: t.title,
      origin: bimby,
      lineId: String(t.you.id ?? ""),
      at: String(t.you.at ?? ""),
      text: t.you.text,
      reply: reply.length > 600 ? `${reply.slice(0, 600)}…` : reply,
      route: "",
      reasons: reasons.get(key) ?? [],
      bimby,
      subject: t.title,
    }
  })
}

/** The turns a reason names, newest first. A hint. The loop reads `sideChats` instead. */
export function flagSideThreads(store, bimby, opts = {}) {
  return sideChats(store, bimby, opts)
    .filter((t) => t.reasons.length)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
}

function eachBimby(files, opts, read) {
  const out = [...read(files?.itemExpert, "item-expert", opts)]
  for (const [bimby, subjects] of Object.entries(threadsOf(files?.side))) {
    if (bimby === "item-expert" || !SIDE_BIMBIES[bimby] || !subjects || typeof subjects !== "object" || Array.isArray(subjects)) continue
    out.push(...read({ threads: subjects }, bimby, opts))
  }
  return out
}

/** Every side turn for one user, oldest first within each BIMBY. */
export function sideChatsBundle(files, opts = {}) {
  return eachBimby(files, opts, sideChats)
}

/** Keep every line of a chat when `reason` matches one of them. No reason keeps the chats whole. */
export function wholeChats(turns, reason) {
  if (!reason) return turns
  const keep = new Set()
  for (const t of turns) if ((t.reasons ?? []).includes(reason)) keep.add(`${t.bimby}|${t.subject}`)
  return turns.filter((t) => keep.has(`${t.bimby}|${t.subject}`))
}

/**
 * Flagged side turns only. Both hub files. An `item-expert` key in the side file is ignored.
 */
export function flagSideBundle(files, opts = {}) {
  return eachBimby(files, opts, flagSideThreads).sort((a, b) => String(b.at).localeCompare(String(a.at)))
}
