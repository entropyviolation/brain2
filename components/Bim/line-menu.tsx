/**
 * components/Bim/line-menu.tsx — Right-click (or long-press) a chat line: Reply to, Copy, Make secret, Delete
 *
 * **Send again** (your lines only) sends the same words as a new line at the bottom of this chat; the console also
 * has a redo key on hover. Shared by the console and the phone log. The menu opens at the pointer over any line's background; a right-click
 * on a card, a key, a field, or over selected text keeps the browser's own menu. **Reply to** marks the line
 * (`useLineReply`); the next line you send answers it (`lib/ingest/line-reply.ts`). **Make secret** wraps the line,
 * the other side of its exchange, and the log row it was filed as in `\secret` marks (`lib/ingest/make-secret.ts`).
 * **Delete** removes that one line from the chat (`dropLine`). What it already filed stays.
 */
"use client"

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react"
import { useBimChatStore, type BimLine } from "@/lib/ingest/bim-chat"
import { stripSecretSpans } from "@/lib/secrets"
import { quoteOf } from "@/lib/ingest/line-reply"
import { startLookup } from "@/lib/learn-bimby/lookup"

type Open = { x: number; y: number; line: BimLine } | null

/** Where the browser's own menu should win: inside a card, a key, a field, a fold, or with text selected. */
function keepNative(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el?.closest) return true
  if (el.closest("button, a, input, textarea, select, summary, details, [contenteditable], .report-card, .day-card, .wire-card, .habit-card, [data-card]")) return true
  const picked = typeof window !== "undefined" ? window.getSelection()?.toString() : ""
  return !!picked?.trim()
}

/** Your line as you wrote it: the screen may show it with secrets cut (`useShownLines`), the store keeps it whole. */
export function sentText(line: BimLine): string {
  return useBimChatStore.getState().lines.find((l) => l.id === line.id)?.text ?? line.text
}

export function useLineMenu(onReply: (line: BimLine) => void, onResend?: (text: string) => void) {
  const [open, setOpen] = useState<Open>(null)
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null)

  const onContextMenu = useCallback((event: MouseEvent, line: BimLine) => {
    if (line.waiting || keepNative(event.target)) return
    event.preventDefault()
    setOpen({ x: event.clientX, y: event.clientY, line })
  }, [])

  // Touch: hold half a second on a line (iOS fires no contextmenu).
  const onPointerDown = useCallback((event: PointerEvent, line: BimLine) => {
    if (event.pointerType !== "touch" || line.waiting || keepNative(event.target)) return
    const { clientX: x, clientY: y } = event
    // A hold that selected text is a selection, not a menu: the handles stay free to drag.
    press.current = {
      x,
      y,
      timer: setTimeout(() => {
        press.current = null
        if (window.getSelection()?.toString().trim()) return
        setOpen({ x, y, line })
      }, 500),
    }
  }, [])
  const cancelPress = useCallback((event?: PointerEvent) => {
    const p = press.current
    if (!p) return
    if (event && event.type === "pointermove" && Math.hypot(event.clientX - p.x, event.clientY - p.y) < 8) return
    clearTimeout(p.timer)
    press.current = null
  }, [])

  const menu = open ? (
    <LineMenu
      at={open}
      onClose={() => setOpen(null)}
      onReply={() => {
        onReply(open.line)
        setOpen(null)
      }}
      onResend={
        onResend && open.line.who === "you" && open.line.text.trim()
          ? () => {
              onResend(sentText(open.line))
              setOpen(null)
            }
          : undefined
      }
    />
  ) : null

  return { menu, lineProps: (line: BimLine) => ({ "data-line-id": line.id, onContextMenu: (e: MouseEvent) => onContextMenu(e, line), onPointerDown: (e: PointerEvent) => onPointerDown(e, line), onPointerUp: () => cancelPress(), onPointerCancel: () => cancelPress(), onPointerMove: cancelPress }) }
}

function LineMenu({ at, onClose, onReply, onResend }: { at: NonNullable<Open>; onClose: () => void; onReply: () => void; onResend?: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.querySelector("button")?.focus()
    const away = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener("pointerdown", away, true)
    window.addEventListener("keydown", esc, true)
    window.addEventListener("blur", onClose)
    return () => {
      window.removeEventListener("pointerdown", away, true)
      window.removeEventListener("keydown", esc, true)
      window.removeEventListener("blur", onClose)
    }
  }, [onClose])
  // Keep it on screen.
  const x = Math.min(at.x, (typeof window !== "undefined" ? window.innerWidth : 9999) - 200)
  const y = Math.min(at.y, (typeof window !== "undefined" ? window.innerHeight : 9999) - 280)
  // Inside a transformed dialog, `fixed` is placed from the dialog, not the window: measure and shift back.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const box = el.getBoundingClientRect()
    el.style.left = `${x + (x - box.left)}px`
    el.style.top = `${y + (y - box.top)}px`
  }, [x, y])
  return (
    <div ref={ref} className="bim-line-menu" role="menu" aria-label="Line actions" style={{ left: x, top: y }}>
      <p className="bim-line-menu-quote">
        {at.line.who === "you" ? "YOU" : "BIM"} · {quoteOf(at.line.text, 48)}
      </p>
      <button data-no95 type="button" role="menuitem" title="Answer this line. The next thing you send is about it." onClick={onReply}>
        ↳ Reply to
      </button>
      {onResend ? (
        <button data-no95 type="button" role="menuitem" title="Send these words again, as a new line" onClick={onResend}>
          ↻ Send again
        </button>
      ) : null}
      {at.line.who === "you" && stripSecretSpans(at.line.text).trim() ? (
        <button
          data-no95
          type="button"
          role="menuitem"
          title="Google these exact words. Then paste what you learned and BIM keeps it."
          onClick={() => {
            startLookup(sentText(at.line))
            onClose()
          }}
        >
          Search Google
        </button>
      ) : null}
      <button
        data-no95
        type="button"
        role="menuitem"
        title="Copy this line"
        onClick={() => {
          void navigator.clipboard?.writeText(at.line.text).catch(() => {})
          onClose()
        }}
      >
        Copy
      </button>
      {stripSecretSpans(at.line.text).trim() ? (
        <button
          data-no95
          type="button"
          role="menuitem"
          title="Wrap this exchange in secret marks. Hidden unless you say secrets included."
          onClick={() => {
            useBimChatStore.getState().makeSecret(at.line.id)
            onClose()
          }}
        >
          Make secret
        </button>
      ) : null}
      <button
        data-no95
        type="button"
        role="menuitem"
        title="Remove this line from the chat. What it already filed stays."
        onClick={() => {
          useBimChatStore.getState().dropLine(at.line.id)
          onClose()
        }}
      >
        Delete
      </button>
    </div>
  )
}

/** Scroll the log to a quoted line and flash it. */
export function jumpToLine(id: string) {
  const el = document.querySelector<HTMLElement>(`[data-line-id="${CSS.escape(id)}"]`)
  if (!el) return
  el.scrollIntoView({ block: "center", behavior: "smooth" })
  el.classList.remove("is-flash")
  void el.offsetWidth
  el.classList.add("is-flash")
}
