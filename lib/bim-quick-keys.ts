/**
 * lib/bim-quick-keys.ts — The quick keys under BIM chat's message box
 *
 * Six keys are built in (info, today, status, inbox, habits, undo). You ask BIM for more ("add a groc button",
 * "add a button for gm") and to take one away ("remove the habits button"). A key sends its word as if typed.
 *
 * Synced between the Mac and the iPhone through the vault (`brain2-bim-quick-keys`). Every edit is one row with
 * the time it was made, so the two devices merge instead of overwriting: a new key is a new row, a removed key
 * is its row with `hidden: true` (a built-in one too), and the row edited last wins (`unionQuickKeys` in
 * `lib/vault-guard.js`; the phone sends rows as patches, `lib/phone-window.ts`).
 */
"use client"

import { keepPersisted } from "@/lib/persist-keep"
import { useMemo } from "react"
import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { registerPhoneWindowStore } from "@/lib/phone-window"
import { isPhoneWebStorage } from "@/lib/phone-device"

export type QuickKey = {
  id: string
  /** What the key sends, as if typed. */
  word: string
  /** When this row was last changed (ISO). The later row wins when two devices merge. */
  at: string
  /** Taken away. Kept as a row so the removal reaches the other device. */
  hidden?: boolean
  /** Where it was added. */
  from?: "mac" | "iphone"
}

/** The built-in keys, in order. Each can be removed and added back. */
export const BUILT_IN_QUICK = ["info", "today", "status", "inbox", "habits", "undo"] as const

const BUILT_IN_TIP: Record<string, string> = {
  info: "What BIM can do, and the commands",
  today: "A snapshot of today",
  status: "Where things stand right now",
  inbox: "What's waiting in the inbox",
  habits: "Today's habits",
  undo: "Take back the last thing BIM wrote",
}

const builtInId = (word: string) => `quick-${word}`

/** A key's hover words. */
export function quickTip(word: string): string {
  return BUILT_IN_TIP[word] ?? `Sends “${word}”. Ask BIM to remove the ${word} button to take it away.`
}

/** Most words a key may carry; longer lines are not quick. */
export const QUICK_WORD_MAX = 40
/** Most keys shown. */
export const QUICK_MAX = 16

const norm = (word: string) => word.trim().replace(/\s+/g, " ").toLowerCase()

/** The keys to draw, in order: the built-in ones not removed, then yours by when you added them. */
export function shownQuickKeys(rows: readonly QuickKey[]): string[] {
  const byId = new Map(rows.map((row) => [row.id, row]))
  const out: string[] = []
  for (const word of BUILT_IN_QUICK) {
    if (!byId.get(builtInId(word))?.hidden) out.push(word)
  }
  const mine = rows.filter((row) => !row.hidden && !BUILT_IN_QUICK.includes(row.word as (typeof BUILT_IN_QUICK)[number])).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  for (const row of mine) if (!out.includes(row.word)) out.push(row.word)
  return out.slice(0, QUICK_MAX)
}

function device(): "mac" | "iphone" {
  return isPhoneWebStorage() ? "iphone" : "mac"
}

/** The row for `word`: the built-in one by its fixed id, yours by a stable id from the word. */
function idFor(word: string): string {
  const w = norm(word)
  if ((BUILT_IN_QUICK as readonly string[]).includes(w)) return builtInId(w)
  return `quick-mine-${w.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "key"}`
}

export type QuickEdit = { ok: true; word: string; already: boolean } | { ok: false; reason: "empty" | "too-long" | "full" | "missing" }

/** Add a key, or bring a removed one back. Pure: returns the next rows. */
export function addQuickKey(rows: readonly QuickKey[], word: string, now = new Date(), from: QuickKey["from"] = "mac"): { rows: QuickKey[]; edit: QuickEdit } {
  const w = norm(word)
  if (!w) return { rows: [...rows], edit: { ok: false, reason: "empty" } }
  if (w.length > QUICK_WORD_MAX) return { rows: [...rows], edit: { ok: false, reason: "too-long" } }
  if (shownQuickKeys(rows).includes(w)) return { rows: [...rows], edit: { ok: true, word: w, already: true } }
  if (shownQuickKeys(rows).length >= QUICK_MAX) return { rows: [...rows], edit: { ok: false, reason: "full" } }
  const id = idFor(w)
  const row: QuickKey = { id, word: w, at: now.toISOString(), from }
  return { rows: [...rows.filter((r) => r.id !== id), row], edit: { ok: true, word: w, already: false } }
}

/** Take a key away (a built-in one too). Pure. */
export function removeQuickKey(rows: readonly QuickKey[], word: string, now = new Date(), from: QuickKey["from"] = "mac"): { rows: QuickKey[]; edit: QuickEdit } {
  const w = norm(word)
  if (!shownQuickKeys(rows).includes(w)) return { rows: [...rows], edit: { ok: false, reason: "missing" } }
  const id = idFor(w)
  const row: QuickKey = { id, word: w, at: now.toISOString(), hidden: true, from }
  return { rows: [...rows.filter((r) => r.id !== id), row], edit: { ok: true, word: w, already: false } }
}

type QuickState = {
  keys: QuickKey[]
  add: (word: string) => QuickEdit
  remove: (word: string) => QuickEdit
}

export const useQuickKeysStore = create<QuickState>()(
  persist(
    (set, get) => ({
      keys: [],
      add: (word) => {
        const { rows, edit } = addQuickKey(get().keys, word, new Date(), device())
        if (edit.ok && !edit.already) set({ keys: rows })
        return edit
      },
      remove: (word) => {
        const { rows, edit } = removeQuickKey(get().keys, word, new Date(), device())
        if (edit.ok) set({ keys: rows })
        return edit
      },
    }),
    {
      name: "bim-quick-keys",
      version: 1,
      migrate: keepPersisted,
      storage: createCogsJSONStorage(),
      partialize: (s) => ({ keys: s.keys }),
    },
  ),
)

registerPhoneWindowStore(useQuickKeysStore)

/** React: the words to draw as quick keys. */
export function useQuickKeys(): string[] {
  const rows = useQuickKeysStore((s) => s.keys)
  return useMemo(() => shownQuickKeys(rows), [rows])
}

// ---- What BIM reads as a request to change the keys ----

export type QuickAsk = { kind: "add" | "remove"; word: string }

const KEY = String.raw`(?:quick\s+)?(?:button|key|keycap|shortcut)`
const HERE = String.raw`(?:\s+(?:here|(?:to|in|on|under|at)\s+(?:the\s+)?(?:bim\s+)?(?:chat|bim|here|this\s+chat|(?:the\s+)?bottom|quick\s+keys|keys|buttons)))?`
const QUOTED = String.raw`["“'‘]([^"”'’]+)["”'’]`
const ADD = String.raw`(?:please\s+)?(?:can\s+you\s+)?(?:add|make|create|put|give\s+me|i\s+want|i\s+need)`
const REMOVE = String.raw`(?:please\s+)?(?:can\s+you\s+)?(?:remove|delete|drop|hide|get\s+rid\s+of|take\s+away|take\s+off)`

const ADD_FOR = new RegExp(String.raw`^${ADD}\s+(?:a|an|another)?\s*(?:new\s+)?${KEY}\s+(?:for|that\s+says|that\s+sends|saying|called|named|labeled|labelled)\s+(?:${QUOTED}|(.+?))${HERE}\s*[.!]*$`, "i")
const ADD_WORD = new RegExp(String.raw`^${ADD}\s+(?:a|an|another)?\s*(?:new\s+)?(?:${QUOTED}|([\w][\w\s:'-]{0,${QUICK_WORD_MAX}}?))\s+${KEY}${HERE}\s*[.!]*$`, "i")
const REMOVE_WORD = new RegExp(String.raw`^${REMOVE}\s+(?:the\s+|a\s+|my\s+)?(?:${QUOTED}|([\w][\w\s:'-]{0,${QUICK_WORD_MAX}}?))\s+${KEY}${HERE}\s*[.!]*$`, "i")
const REMOVE_FOR = new RegExp(String.raw`^${REMOVE}\s+(?:the\s+)?${KEY}\s+(?:for|that\s+says|that\s+sends|saying|called|named)\s+(?:${QUOTED}|(.+?))${HERE}\s*[.!]*$`, "i")

/**
 * "add a groc button", "add a button for gm", "make a "water 1" key in bim chat", "remove the habits button".
 * Null for anything else. A line that names a list ("add an owned button to books") is the list-buttons lane's:
 * only "to chat / here / bim / the bottom" may follow the key. A removal must name a key that is shown.
 */
export function readQuickAsk(text: string, shown: readonly string[]): QuickAsk | null {
  const line = text.trim()
  if (!line || line.length > 120) return null
  const add = ADD_FOR.exec(line) ?? ADD_WORD.exec(line)
  if (add) {
    const word = norm(add[1] ?? add[2] ?? "")
    if (!word || /^(?:quick|new|another|a|an|the)$/.test(word)) return null
    return { kind: "add", word }
  }
  const remove = REMOVE_FOR.exec(line) ?? REMOVE_WORD.exec(line)
  if (remove) {
    const word = norm(remove[1] ?? remove[2] ?? "")
    if (!word || !shown.includes(word)) return null
    return { kind: "remove", word }
  }
  return null
}

/** BIM's answer to a key request, and the change made. */
export function answerQuickAsk(ask: QuickAsk): string {
  const store = useQuickKeysStore.getState()
  if (ask.kind === "add") {
    const edit = store.add(ask.word)
    if (!edit.ok) {
      if (edit.reason === "too-long") return `That is too long for a key (${QUICK_WORD_MAX} letters at most).`
      if (edit.reason === "full") return `There are already ${QUICK_MAX} quick keys. Remove one first ("remove the … button").`
      return "Say what the key should send, like “add a groc button”."
    }
    if (edit.already) return `There is already a ${edit.word} key under the message box.`
    return `Added a ${edit.word} key under the message box. It sends “${edit.word}”, here and on your other device.`
  }
  const edit = store.remove(ask.word)
  if (!edit.ok) return `There is no ${ask.word} key to remove.`
  return `Removed the ${edit.word} key, here and on your other device. “add a ${edit.word} button” brings it back.`
}
