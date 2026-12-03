/**
 * components/Bim/bim-dock.tsx — BIM Chat, minimized
 *
 * The console folds into the same dock a minimized item popup waits on (`ItemDetailDock`): a silver plate with
 * BIM's mark, a title key that opens the chat again, and × to close it. The chat itself lives in its store, so
 * nothing is lost while it waits. Loaded with the console, the first time BIM opens (`bim-key.tsx`).
 */
"use client"

import { ItemDetailDock } from "@/components/ItemDetail/chrome/ItemDetailDock"
import { useBimChatStore } from "@/lib/ingest/bim-chat"
import { useSetupStore } from "@/lib/onboard-bimby/store"
import { TOTAL_ASKED } from "@/lib/onboard-bimby/script"
import "@/components/ItemDetail/chrome/item-detail-chrome.css"

/** BIM's mark for the dock orb: the terminal glyph in phosphor on dark glass. No image file needed. */
const BIM_MARK =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 22 22"><rect x="1" y="1" width="20" height="20" rx="5" fill="#353a3f" stroke="#8a959c"/><path d="M6 8l3.5 3L6 14" fill="none" stroke="#5cf2d6" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M11 15h5" stroke="#5cf2d6" stroke-width="1.8" stroke-linecap="round"/></svg>',
  )

export interface BimDockProps {
  shape: "bar" | "icon"
  onShape: (shape: "bar" | "icon") => void
  onRestore: () => void
  onClose: () => void
}

export function BimDock({ shape, onShape, onRestore, onClose }: BimDockProps) {
  const busy = useBimChatStore((s) => s.busy)
  const setup = useSetupStore((s) => (s.status === "active" ? Math.min(s.step + 1, TOTAL_ASKED) : 0))
  // While setup runs, the dock says so, so the way back to it is plain.
  const title = setup ? `BIM · setup ${setup}/${TOTAL_ASKED} · back` : busy ? "BIM · working…" : "BIM Chat"
  return <ItemDetailDock title={title} iconSrc={BIM_MARK} shape={shape} onShape={onShape} onRestore={onRestore} onClose={onClose} />
}
