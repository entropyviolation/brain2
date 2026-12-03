/**
 * components/Bim/convo-list.tsx — BIM chat's conversations, for the console and the phone
 *
 * `ConvoKeys` is the "＋ new" key and the "chats" key that shows the list. `ConvoList` is that list, drawn
 * inside the chat glass in place of the log: every chat, the open one too, by last message, newest first.
 * A chat is "New chat" until the Title BIMBY names it (`lib/ingest/bim-chat-title.ts`); "rename" (or a
 * double-click on the title) lets you name it yourself. Both read `useBimChatStore` directly.
 */
"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useShallow } from "zustand/react/shallow"
import { convoEntries, convoLabel, convoLastAt, useBimChatStore, type BimConvo } from "@/lib/ingest/bim-chat"
import { TITLE_MAX } from "@/lib/ingest/bim-chat-title"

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

/** "＋ new" and "chats N". `keyClass` is the screen's keycap class (`m-keycap` on the phone). */
export function ConvoKeys({ showing, setShowing, keyClass = "" }: { showing: boolean; setShowing: (on: boolean) => void; keyClass?: string }) {
  // Every chat with something in it, the open one included.
  const count = useBimChatStore((s) => s.past.length + (s.lines.length ? 1 : 0))
  const hasLines = useBimChatStore((s) => s.lines.length > 0)
  const newConvo = useBimChatStore((s) => s.newConvo)
  return (
    <span className="bim-convo-keys">
      {/* Never disabled: on an empty chat it still closes the list and drops BIM's open question, so the key always answers. */}
      <button
        data-no95
        type="button"
        className={`${keyClass} bim-convo-new`.trim()}
        title={hasLines ? "Start a new chat. This one is kept under chats." : "This chat is already new. Type to start it."}
        onClick={() => {
          newConvo()
          setShowing(false)
        }}
      >
        ＋ new
      </button>
      <button data-no95 type="button" className={`${keyClass} bim-convo-past${showing ? " is-on" : ""}`.trim()} aria-pressed={showing} title="Your chats. Open one. A reply still running stays in its own chat." onClick={() => setShowing(!showing)}>
        chats{count ? ` ${count}` : ""}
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

/** Every chat, by last message. Tapping one opens it; "rename" names it; ✕ deletes it. A chat with a turn still running says "thinking". */
export function ConvoList({ onDone }: { onDone: () => void }) {
  const parts = useBimChatStore(useShallow((s) => ({ lines: s.lines, openId: s.openId, openStartedAt: s.openStartedAt, openMeta: s.openMeta, past: s.past })))
  const entries = useMemo(() => convoEntries(parts), [parts])
  const openId = useBimChatStore((s) => s.openId)
  const openConvo = useBimChatStore((s) => s.openConvo)
  const dropConvo = useBimChatStore((s) => s.dropConvo)
  const nameUntitled = useBimChatStore((s) => s.nameUntitled)
  const [editing, setEditing] = useState<string | null>(null)
  // Chats from before the Title BIMBY get named quietly while the list is up.
  useEffect(() => {
    void nameUntitled()
  }, [nameUntitled])
  return (
    <ul className="bim-convo-list" aria-label="Chats">
      {entries.map((c) => {
        const label = convoLabel(c)
        const isOpen = c.id === openId
        const yours = c.lines.filter((l) => l.who === "you").length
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
                title="Open. Double-click the name to rename."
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
                  {when(convoLastAt(c))}
                  {c.lines.length ? ` · ${yours} ${yours === 1 ? "message" : "messages"}` : ""}
                  {isOpen ? " · open" : ""}
                  {c.lines.some((l) => l.waiting) ? " · thinking" : ""}
                </span>
              </button>
            )}
            {c.lines.length && editing !== c.id ? (
              <button data-no95 type="button" className="bim-convo-name" aria-label={`Rename "${label}"`} title="Name this chat yourself. A blank name hands it back." onClick={() => setEditing(c.id)}>
                rename
              </button>
            ) : null}
            {c.lines.length ? (
              <button data-no95 type="button" className="bim-convo-drop" aria-label={`Delete "${label}"`} title="Delete this chat. A reply still running is dropped." onClick={() => dropConvo(c.id)}>
                ✕
              </button>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
