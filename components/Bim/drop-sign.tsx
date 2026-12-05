/**
 * components/Bim/drop-sign.tsx — the sign over BIM chat while files are dragged onto it
 *
 * Drawn by the console and the phone screen while `useBimChat().dragging` is on. It takes no pointer events, so
 * the drop lands on the chat under it (`dropProps`). What each kind of file becomes: `lib/ingest/chat-drop.ts`.
 */
import "./drop-sign.css"

export function DropSign() {
  return (
    <div className="bim-drop-sign" aria-hidden="true">
      <span className="bim-drop-sign-title">Drop to attach</span>
      <span className="bim-drop-sign-meta">photos · PDFs · text files</span>
    </div>
  )
}
