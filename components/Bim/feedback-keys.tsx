/**
 * components/Bim/feedback-keys.tsx — Thumbs up, thumbs down and a comment bubble on a BIM reply
 *
 * The only good/bad label a reply gets (`lib/bim-feedback.ts`). Accept and Reject on a card stay what they are: a
 * decision about the change. Three plain line icons beside the reply's stamp; a set thumb stays lit. The bubble opens
 * a one-line box; comments sit under the reply in a closed fold, "feedback comment (2)". BIM Tests → Feedback lists
 * every mark and comment.
 */
"use client"

import { useState } from "react"
import { create } from "zustand"
import { MessageSquare, ThumbsDown, ThumbsUp } from "lucide-react"
import { COMMENT_HINT, MARK_HINT, type BimMark } from "@/lib/bim-feedback"
import { useBimChatStore } from "@/lib/ingest/bim-chat"
import type { BimLine } from "@/lib/ingest/bim-chat-line"

/** A reply that can take feedback: BIM's, finished. */
export const takesFeedback = (line: BimLine) => line.who === "bim" && !line.waiting

/** One comment box open at a time, across the console and the phone. */
const useComposer = create<{ open: string | null; set: (id: string | null) => void }>((set) => ({ open: null, set: (open) => set({ open }) }))

/** The three icons, beside the reply's stamp. */
export function FeedbackIcons({ line, size = 12 }: { line: BimLine; size?: number }) {
  const composing = useComposer((s) => s.open === line.id)
  if (!takesFeedback(line)) return null
  const mark = line.feedback?.mark
  const commented = !!line.feedback?.comments?.length
  const key = (m: BimMark, Icon: typeof ThumbsUp, word: string) => (
    <button
      data-no95
      type="button"
      className={`bim-line-icon bim-fb-key${mark === m ? " is-set" : ""}`}
      title={mark === m ? `${MARK_HINT[m]}. Tap again to clear.` : MARK_HINT[m]}
      aria-label={word}
      aria-pressed={mark === m}
      onClick={() => useBimChatStore.getState().markLine(line.id, m)}
    >
      <Icon size={size} strokeWidth={2} aria-hidden="true" />
    </button>
  )
  return (
    <span className="bim-fb" role="group" aria-label="Rate this reply">
      {key("up", ThumbsUp, "Good output")}
      {key("down", ThumbsDown, "Bad output")}
      <button
        data-no95
        type="button"
        className={`bim-line-icon bim-fb-key${commented ? " is-set" : ""}`}
        title={COMMENT_HINT}
        aria-label="Add a feedback comment"
        aria-expanded={composing}
        onClick={() => useComposer.getState().set(composing ? null : line.id)}
      >
        <MessageSquare size={size} strokeWidth={2} aria-hidden="true" />
      </button>
    </span>
  )
}

/** Under the reply: the comment box while open, and the comments in a closed fold. */
export function FeedbackBelow({ line }: { line: BimLine }) {
  const composing = useComposer((s) => s.open === line.id)
  const comments = line.feedback?.comments ?? []
  if (!takesFeedback(line) || (!composing && !comments.length)) return null
  return (
    <div className="bim-fb-below">
      {composing ? <CommentBox lineId={line.id} onDone={() => useComposer.getState().set(null)} /> : null}
      {comments.length ? (
        <details className="bim-fb-fold">
          <summary>
            feedback comment{comments.length === 1 ? "" : "s"} ({comments.length})
          </summary>
          <ul>
            {comments.map((c) => (
              <li key={c.at}>
                <span>{c.text}</span>
                <button data-no95 type="button" className="bim-fb-drop" title="Take this comment out" aria-label="Take this comment out" onClick={() => useBimChatStore.getState().dropLineComment(line.id, c.at)}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  )
}

function CommentBox({ lineId, onDone }: { lineId: string; onDone: () => void }) {
  const [text, setText] = useState("")
  const save = () => {
    if (text.trim()) useBimChatStore.getState().commentLine(lineId, text)
    setText("")
    onDone()
  }
  return (
    <form
      className="bim-fb-box"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <input
        autoFocus
        aria-label="Feedback comment"
        placeholder="e.g. getting confused by the word yesterday"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // The chat's own keys (Enter to send, Escape to close) stay out of this box.
          e.stopPropagation()
          if (e.key === "Escape") onDone()
        }}
      />
      <button data-no95 type="submit" disabled={!text.trim()}>
        save
      </button>
    </form>
  )
}
