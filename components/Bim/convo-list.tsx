/**
 * components/Bim/convo-list.tsx — BIM chat's conversations, for the console and the phone
 *
 * `ConvoKeys` is the "＋ new" key and the "chats" key that shows the list. `ConvoList` is that list, drawn
 * inside the chat glass in place of the log: every chat, the open one too, by last message, newest first.
 * A chat is "New chat" until the Title BIMBY names it (`lib/ingest/bim-chat-title.ts`); "rename" (or a
 * double-click on the title) lets you name it yourself. ✕ asks before a chat goes: archive (hidden from the
 * list, kept under "archived", still found by search; restore or opening it brings it back) or delete (gone from
 * your chats on every device; the hub keeps a copy for the admin dashboard's deleted chats).
 *
 * Chats are shared with the other device (`lib/bim-chat-sync/`): `ConvoKeys` is on screen whenever BIM is, so it
 * runs the sync (pull on open, on focus, every 20 s). Each row says where the chat began (MAC or IPHONE), and the
 * list ends with how sync stands.
 */
"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useShallow } from "zustand/react/shallow"
import { archivedConvos, convoLabel, convoLastAt, searchConvos, useBimChatStore, type BimConvo } from "@/lib/ingest/bim-chat"
import { TITLE_MAX } from "@/lib/ingest/bim-chat-title"
import { useBimChatSync, useBimSyncStatus } from "@/lib/bim-chat-sync/sync"
import { originLabel, useBimChatSyncStore, type ChatOrigin } from "@/lib/bim-chat-sync/store"
import "./convo-origin.css"

function when(iso: string): string {
  if (!iso) return "now"
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return ""
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return time
  const day = d.toLocaleDateString([], { month: "short", day: "numeric", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) })
  return `${day} · ${time}`
}

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

/** ⌘N on a Mac, Ctrl+N elsewhere; no Shift or Option, and a held key does not stack new chats. */
export function isNewChatKey(e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "repeat">): boolean {
  if (e.repeat || e.shiftKey || e.altKey || e.key.toLowerCase() !== "n") return false
  return isMac() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
}

const newChatKeyLabel = () => (isMac() ? "⌘N" : "Ctrl+N")

/** "＋ new" and "chats N". `keyClass` is the screen's keycap class (`m-keycap` on the phone). `onNew` runs after a new chat opens (the desktop focuses the message box). */
export function ConvoKeys({ showing, setShowing, keyClass = "", onNew }: { showing: boolean; setShowing: (on: boolean) => void; keyClass?: string; onNew?: () => void }) {
  useBimChatSync()
  // Every chat with something in it, the open one included. Archived chats are not counted.
  const count = useBimChatStore((s) => s.past.filter((c) => !c.archived).length + (s.lines.length ? 1 : 0))
  const hasLines = useBimChatStore((s) => s.lines.length > 0)
  const newConvo = useBimChatStore((s) => s.newConvo)
  const startNew = useCallback(() => {
    newConvo()
    setShowing(false)
    onNew?.()
  }, [newConvo, setShowing, onNew])
  // ⌘N (Ctrl+N off the Mac) is the same as ＋ new. The desktop app gets it; a browser tab keeps ⌘N for a new window.
  const startNewRef = useRef(startNew)
  startNewRef.current = startNew
  // Set after mount so the server's tooltip matches the first client render.
  const [keyLabel, setKeyLabel] = useState("")
  useEffect(() => {
    setKeyLabel(newChatKeyLabel())
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isNewChatKey(e)) return
      e.preventDefault()
      startNewRef.current()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
  return (
    <span className="bim-convo-keys">
      <button data-no95 type="button" className={`${keyClass} bim-convo-past${showing ? " is-on" : ""}`.trim()} aria-pressed={showing} title="Your chats. Open one. A reply still running stays in its own chat." onClick={() => setShowing(!showing)}>
        chats{count ? ` ${count}` : ""}
      </button>
      {/* Never disabled: on an empty chat it still closes the list and drops BIM's open question, so the key always answers. */}
      <button
        data-no95
        type="button"
        className={`${keyClass} bim-convo-new`.trim()}
        title={`${hasLines ? "Start a new chat. This one is kept under chats." : "This chat is already new. Type to start it."}${keyLabel ? ` (${keyLabel})` : ""}`}
        aria-keyshortcuts="Meta+N Control+N"
        onClick={startNew}
      >
        ＋ new
      </button>
    </span>
  )
}

/** One row's name, or the box you type a new one in. Enter keeps it, Esc leaves it; a blank name hands it back to the BIMBY. */
function TitleEdit({ convo, onDone }: { convo: BimConvo; onDone: () => void }) {
  const renameConvo = useBimChatStore((s) => s.renameConvo)
  const [text, setText] = useState(convo.titleBy ? convoLabel(convo) : "")
  const box = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  useEffect(() => {
    box.current?.focus()
    box.current?.select()
  }, [])
  const keep = () => {
    if (done.current) return
    done.current = true
    if (text.trim() !== (convo.titleBy ? convoLabel(convo) : "")) renameConvo(convo.id, text)
    onDone()
  }
  return (
    <input
      ref={box}
      className="bim-convo-rename"
      value={text}
      maxLength={TITLE_MAX}
      placeholder="New chat (blank: BIM names it)"
      aria-label="Chat name"
      onChange={(e) => setText(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === "Enter") keep()
        if (e.key === "Escape") {
          done.current = true
          onDone()
        }
      }}
      onBlur={keep}
    />
  )
}

/** Where a chat began: a small plain tag. Nothing when not known yet (a chat not sent to the hub). */
function OriginTag({ origin }: { origin?: ChatOrigin }) {
  const label = originLabel(origin)
  return label ? <span className="bim-convo-origin">{label}</span> : null
}

/** The list's last line: both devices' chats, and when they last met. */
function SyncLine() {
  const { state, lastOkAt, error } = useBimSyncStatus()
  const owed = useBimChatSyncStore((s) => Object.keys(s.dirty).length + Object.keys(s.orphans).length)
  if (state === "idle") return null
  const text = state === "ok" ? `Mac + iPhone · synced ${when(new Date(lastOkAt).toISOString())}` : `Not synced: ${error}${owed ? ` · ${owed} ${owed === 1 ? "line" : "lines"} to send` : ""} · kept here`
  return (
    <li className={`bim-convo-sync${state === "offline" ? " is-offline" : ""}`} aria-live="polite">
      {text}
    </li>
  )
}

/** Are you sure, then archive (kept under "archived") or delete (gone from your chats). An archived chat is only asked about delete. */
function Confirm({ label, onArchive, onDelete, onCancel }: { label: string; onArchive?: () => void; onDelete: () => void; onCancel: () => void }) {
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    first.current?.focus()
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onCancel])
  return (
    <div className="bim-convo-ask" role="group" aria-label="Are you sure?">
      <p className="bim-convo-ask-title">Are you sure?</p>
      <p className="bim-convo-title">{label}</p>
      <span className="bim-convo-ask-keys">
        {onArchive ? (
          <button data-no95 ref={first} type="button" className="bim-convo-ask-key" aria-label="Archive this chat" title="Hide it from this list. It stays under archived and in search; restore brings it back." onClick={onArchive}>
            archive
          </button>
        ) : null}
        <button data-no95 ref={onArchive ? undefined : first} type="button" className="bim-convo-ask-key" aria-label="Delete this chat" title="Remove it from your chats on every device." onClick={onDelete}>
          delete
        </button>
        <button data-no95 type="button" className="bim-convo-ask-key" aria-label="Cancel" onClick={onCancel}>
          cancel
        </button>
      </span>
      <p className="bim-convo-meta">{onArchive ? "Archive hides it; you can bring it back. Delete removes it from your chats." : "Delete removes it from your chats. It cannot be brought back here."}</p>
    </div>
  )
}

/** Every chat, by last message. Tapping one opens it; "rename" names it; ✕ asks to archive or delete it. A chat with a turn still running says "thinking". */
export function ConvoList({ onDone }: { onDone: () => void }) {
  const parts = useBimChatStore(useShallow((s) => ({ lines: s.lines, openId: s.openId, openStartedAt: s.openStartedAt, openMeta: s.openMeta, past: s.past })))
  const [query, setQuery] = useState("")
  const [asking, setAsking] = useState<string | null>(null)
  // "archived": the shelf of archived chats, each with restore. Search still finds them from the main list too.
  const [shelf, setShelf] = useState<"chats" | "archived">("chats")
  const archivedCount = useMemo(() => archivedConvos(parts).length, [parts])
  const onShelf = shelf === "archived" && archivedCount > 0
  const entries = useMemo(() => (onShelf ? archivedConvos(parts, query) : searchConvos(parts, query)), [parts, query, onShelf])
  const openId = useBimChatStore((s) => s.openId)
  const openConvo = useBimChatStore((s) => s.openConvo)
  const dropConvo = useBimChatStore((s) => s.dropConvo)
  const archiveConvo = useBimChatStore((s) => s.archiveConvo)
  const unarchiveConvo = useBimChatStore((s) => s.unarchiveConvo)
  const nameUntitled = useBimChatStore((s) => s.nameUntitled)
  const [editing, setEditing] = useState<string | null>(null)
  const origins = useBimChatSyncStore((s) => s.chats)
  const cancelAsk = useCallback(() => setAsking(null), [])
  const asked = useMemo(() => {
    if (!asking) return null
    if (parts.openId === asking) return { ...parts.openMeta, id: parts.openId, startedAt: parts.openStartedAt || parts.lines[0]?.at || "", lines: parts.lines }
    return parts.past.find((c) => c.id === asking) ?? null
  }, [asking, parts])
  // Chats from before the Title BIMBY get named quietly while the list is up.
  useEffect(() => {
    void nameUntitled()
  }, [nameUntitled])
  return (
    <div className="bim-convo">
      {asked ? (
        <Confirm
          label={convoLabel(asked)}
          onArchive={
            "archived" in asked && asked.archived
              ? undefined
              : () => {
                  archiveConvo(asked.id)
                  setAsking(null)
                }
          }
          onDelete={() => {
            dropConvo(asked.id)
            setAsking(null)
          }}
          onCancel={cancelAsk}
        />
      ) : null}
      <input
        className="bim-convo-find"
        type="search"
        value={query}
        placeholder={onShelf ? "Search archived chats" : "Search chats"}
        aria-label={onShelf ? "Search archived chats" : "Search chats"}
        onChange={(e) => setQuery(e.target.value)}
      />
      {archivedCount ? (
        <span className="bim-convo-shelf" role="group" aria-label="Which chats">
          <button data-no95 type="button" className={`bim-convo-shelf-key${onShelf ? "" : " is-on"}`} aria-pressed={!onShelf} onClick={() => setShelf("chats")}>
            chats
          </button>
          <button data-no95 type="button" className={`bim-convo-shelf-key${onShelf ? " is-on" : ""}`} aria-pressed={onShelf} title="Chats you archived. Restore one, or open it to bring it back." onClick={() => setShelf("archived")}>
            archived {archivedCount}
          </button>
        </span>
      ) : null}
      <ul className="bim-convo-list" aria-label={onShelf ? "Archived chats" : "Chats"}>
        {entries.map((c) => {
          const label = convoLabel(c)
          const isOpen = c.id === openId
          const yours = c.lines.filter((l) => l.who === "you").length
          const origin = origins[c.id]?.origin
          return (
            <li key={c.id} className={isOpen ? "is-open" : undefined}>
              {editing === c.id ? (
                <span className="bim-convo-open is-editing">
                  <TitleEdit convo={c} onDone={() => setEditing(null)} />
                  <span className="bim-convo-meta">Enter keeps it · Esc leaves it · blank lets BIM name it</span>
                </span>
              ) : (
                <button
                  data-no95
                  type="button"
                  className="bim-convo-open"
                  aria-current={isOpen ? "true" : undefined}
                  title={`Open. Double-click the name to rename.${origin ? ` Started on the ${originLabel(origin)}.` : ""}`}
                  onClick={() => {
                    openConvo(c.id)
                    onDone()
                  }}
                  onDoubleClick={(e) => {
                    e.preventDefault()
                    setEditing(c.id)
                  }}
                >
                  <span className={`bim-convo-title${c.titleBy ? "" : " is-new"}`}>{label}</span>
                  <span className="bim-convo-meta">
                    <OriginTag origin={origin} />
                    {when(convoLastAt(c))}
                    {c.lines.length ? ` · ${yours} ${yours === 1 ? "message" : "messages"}` : ""}
                    {isOpen ? " · open" : ""}
                    {c.archived ? " · archived" : ""}
                    {c.lines.some((l) => l.waiting) ? " · thinking" : ""}
                  </span>
                </button>
              )}
              {c.archived && editing !== c.id ? (
                <button data-no95 type="button" className="bim-convo-name bim-convo-restore" aria-label={`Restore "${label}"`} title="Bring it back to your chats." onClick={() => unarchiveConvo(c.id)}>
                  restore
                </button>
              ) : null}
              {c.lines.length && editing !== c.id && !c.archived ? (
                <button data-no95 type="button" className="bim-convo-name" aria-label={`Rename "${label}"`} title="Name this chat yourself. A blank name hands it back." onClick={() => setEditing(c.id)}>
                  rename
                </button>
              ) : null}
              {c.lines.length ? (
                <button data-no95 type="button" className="bim-convo-drop" aria-label={`Delete "${label}"`} title={c.archived ? "Delete this chat." : "Archive or delete this chat."} onClick={() => setAsking(c.id)}>
                  ✕
                </button>
              ) : null}
            </li>
          )
        })}
        {query.trim() && !entries.length ? <li className="bim-convo-none">{onShelf ? "No archived chat matches." : "No chat matches."}</li> : null}
        <SyncLine />
      </ul>
    </div>
  )
}
