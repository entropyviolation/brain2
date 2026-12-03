"use client"

/**
 * components/Lists/toolbar/ListsHelperKey.tsx — The Lists BIMBY, one key away
 *
 * A toolbar key that opens the open list's own chat with the BIMBY (`lib/lists-helper/window.ts`): its latest
 * saved chat, or a new one. A folder's All Items opens on that folder's All Items list. The window itself is
 * `components/Lists/ListsBimbyHost.tsx`, mounted once for the app, so a minimized chat waits on the dock while
 * you move through lists.
 */
import { MessageSquare } from "lucide-react"
import { useListsBimbyWindow } from "@/lib/lists-helper/window"

export function ListsHelperKey({ listId }: { listId?: string }) {
  const openFor = useListsBimbyWindow((s) => s.openFor)
  return (
    <button type="button" className="fm-btn fm-btn-sm fm-cap-cornflower" onClick={() => openFor(listId)} aria-label="BIMBY" title="Find duplicates and make bulk changes, with a plan to approve first. Each list keeps its own chat.">
      BIMBY
      <MessageSquare size={12} aria-hidden="true" />
    </button>
  )
}
