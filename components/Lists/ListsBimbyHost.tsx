"use client"

/**
 * components/Lists/ListsBimbyHost.tsx — The Lists BIMBY window, mounted once for the whole app
 *
 * Reads `useListsBimbyWindow` (`lib/lists-helper/window.ts`). Open: the chat over a dimmed page. Minimized: the
 * chat stays mounted but hidden, so a waiting plan or duplicate review is kept, and a plate waits on the same dock
 * as a minimized item (`ItemDetailDock`). Move through lists, then click the plate to come back. A click on the
 * dimmed page minimizes, like an item popup; Esc and × close (every chat is saved). Loads the chat code only once
 * the BIMBY is first opened.
 */
import { lazy, Suspense, useCallback, useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { useListsBimbyWindow } from "@/lib/lists-helper/window"

const Chat = lazy(() => import("@/components/Lab/ListsHelper/ListsHelperChat").then((m) => ({ default: m.ListsHelperChat })))
const Dock = lazy(() => import("@/components/ItemDetail/chrome/ItemDetailDock").then((m) => ({ default: m.ItemDetailDock })))

/** The BIMBY's mark for the dock orb: a chat bubble in phosphor on dark glass. */
const MARK =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 22 22"><rect x="1" y="1" width="20" height="20" rx="5" fill="#353a3f" stroke="#8a959c"/><path d="M6 7h10v6.5h-5.5L8 16v-2.5H6z" fill="none" stroke="#5cf2d6" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  )

export function ListsBimbyHost() {
  const w = useListsBimbyWindow()
  const [status, setStatus] = useState("")
  const onStatus = useCallback((s: string) => setStatus(s), [])

  useEffect(() => {
    if (w.state !== "open") return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && useListsBimbyWindow.getState().close()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [w.state])

  if (w.state === "shut" || !w.chatId || typeof document === "undefined") return null
  const open = w.state === "open"
  return (
    <>
      {createPortal(
        <div className="lh-scrim" role="presentation" hidden={!open} onMouseDown={(e) => e.target === e.currentTarget && w.minimize()}>
          <div className="lh-embed" role="dialog" aria-label="Lists BIMBY" aria-hidden={!open}>
            <Suspense fallback={null}>
              <Chat
                chatId={w.chatId}
                home={w.home}
                onChat={(id, home) => w.openChat(id, home)}
                queued={w.queued}
                onQueuedTaken={w.takeQueued}
                onStatus={onStatus}
                onMinimize={w.minimize}
                onClose={w.close}
              />
            </Suspense>
          </div>
        </div>,
        document.body,
      )}
      {open ? null : (
        <Suspense fallback={null}>
          <Dock title={status ? `Lists BIMBY · ${status}` : "Lists BIMBY"} iconSrc={MARK} shape={w.shape} onShape={w.setShape} onRestore={w.restore} onClose={w.close} />
        </Suspense>
      )}
    </>
  )
}
