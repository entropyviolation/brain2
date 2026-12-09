/**
 * components/Home/Habits/helper/habit-helper-dialog.tsx — Chat with the Habits BIMBY
 *
 * Opening it lists today's open habits with a nudge each and may ask why one keeps being missed. Tell it
 * what you did or didn't do; it proposes cell changes (`ProposalTable`), and nothing is written until
 * Accept. Enter sends, Shift+Enter is a new line. The flow is `lib/habit-helper/`, tuned in `/lab/habit-helper`.
 *
 * Built as a small BIM console: a silver mill frame with a nameplate and keycaps, the transcript and the
 * compose well on CRT glass in BIM's ink. Each line is a memoised `LineView`, so typing in the well does not
 * redraw the transcript.
 */
"use client"

import { memo, useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { useHabitsBimby, type BimbyLine } from "@/lib/habit-helper/store"
import { ProposalTable } from "./proposal-table"
import { ReasonsView } from "./reasons-view"

const TRY = [
  "daily habits completed - drank water, read 10 pages, stretched",
  "I didn't go outside today because I woke up too late and it was dark",
  "which habits do I complete the most/least?",
  "check my BIM chat logs for habits I looked over this week",
  "propose new BIM chat keyword connections for my habits",
  "mark all daily habits done today",
  "Give relevant shorthand names to all of my daily habits that don't already have them",
]

const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })

/** "BIMBY · 09:12 · 1.4s · qwen2.5" — who, when, and for a reply how long and by what. */
function legend(l: BimbyLine): string {
  const who = l.who === "you" ? "YOU" : "BIMBY"
  const took = l.who === "bimby" && l.ms ? ` · ${(l.ms / 1000).toFixed(1)}s${l.model ? ` · ${l.model}` : l.route === "log" ? " · rules" : ""}` : ""
  return `${who} · ${clock(l.at)}${took}`
}

const LineView = memo(function LineView({
  line: l,
  canSkip,
  busy,
  onSkip,
  onReasons,
}: {
  line: BimbyLine
  canSkip: boolean
  busy: boolean
  onSkip: () => void
  onReasons: (habitId: string) => void
}) {
  return (
    <div className="hh-line" data-who={l.who} data-why={l.why ? "1" : undefined}>
      <div className="hh-bubble">
        <span className="hh-who">{legend(l)}</span>
        <p>{l.text}</p>
        {canSkip || l.reasonsFor ? (
          <span className="hh-bubble-keys">
            {canSkip ? (
              <button type="button" className="hh-link" data-no95="" disabled={busy} onClick={onSkip}>Skip this question</button>
            ) : null}
            {l.reasonsFor ? (
              <button type="button" className="hh-link" data-no95="" onClick={() => onReasons(l.reasonsFor!)}>Open Reasons</button>
            ) : null}
          </span>
        ) : null}
      </div>
      {l.who === "bimby" ? <ProposalTable line={l} onReasons={onReasons} /> : null}
    </div>
  )
})

export function HabitsBimbyDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const lines = useHabitsBimby((s) => s.lines)
  const busy = useHabitsBimby((s) => s.busy)
  const pending = useHabitsBimby((s) => s.pending)
  const send = useHabitsBimby((s) => s.send)
  const greet = useHabitsBimby((s) => s.open)
  const clear = useHabitsBimby((s) => s.clear)
  const [draft, setDraft] = useState("")
  const [reasonsFor, setReasonsFor] = useState<string | null>(null)
  const log = useRef<HTMLDivElement>(null)
  const well = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (open) greet()
  }, [open, greet])
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [lines.length, busy, open])

  const submit = (text = draft) => {
    if (!text.trim() || busy) return
    void send(text)
    if (text === draft) setDraft("")
  }
  const skip = useCallback(() => {
    if (!useHabitsBimby.getState().busy) void send("skip")
  }, [send])
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      submit()
    }
  }
  const tryLine = (t: string) => {
    setDraft(t)
    well.current?.focus()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="hh-dialog" data-ui-name="Habits BIMBY" data-ui-docs="components/Home/Habits/helper/README.md" onOpenAutoFocus={(e) => e.preventDefault()}>
        <header className="hh-head">
          <span className="hh-lamp" data-busy={busy ? "1" : "0"} aria-hidden />
          <DialogTitle className="hh-plate">Habits BIMBY</DialogTitle>
          <DialogDescription className="hh-sub">Say what you did or didn&apos;t do. It proposes the changes; nothing is saved until you accept.</DialogDescription>
          <span className="hh-doors">
            <a className="hh-cap is-mod" href="/lab/habit-helper" title="Edit and test the BIMBY's prompt and routing">Flow lab</a>
            {lines.length ? (
              <button type="button" className="hh-cap is-mod" data-no95="" onClick={clear}>Clear</button>
            ) : null}
          </span>
        </header>
        <div className="hh-glass">
          <div className="hh-log" ref={log} aria-live="polite">
            {lines.map((l) => (
              <LineView
                key={l.id}
                line={l}
                canSkip={!!l.why && pending?.habitId === l.why.habitId && pending.day === l.why.day}
                busy={busy}
                onSkip={skip}
                onReasons={setReasonsFor}
              />
            ))}
            {busy ? <div className="hh-line" data-who="bimby"><div className="hh-bubble hh-thinking" aria-label="Thinking"><i /><i /><i /></div></div> : null}
            {lines.length <= 1 ? (
              <div className="hh-empty">
                <span className="hh-who">TRY</span>
                {TRY.map((t) => (
                  <button key={t} type="button" className="hh-chip" data-no95="" onClick={() => tryLine(t)}>{t}</button>
                ))}
              </div>
            ) : null}
          </div>
          {reasonsFor ? <ReasonsView habitId={reasonsFor} onClose={() => setReasonsFor(null)} /> : null}
        </div>
        <div className="hh-compose">
          <div className="hh-well" data-why={pending ? "1" : undefined}>
            <textarea
              ref={well}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKey}
              rows={2}
              placeholder={pending ? "Why it was missed, in your words… (or “skip”)" : "drank water, read 10 pages, stretched…"}
              aria-label="Tell the Habits BIMBY what you did"
            />
            <span className="hh-hint">Enter sends · Shift+Enter new line</span>
          </div>
          <button type="button" className="hh-cap is-primary hh-send" data-no95="" disabled={busy || !draft.trim()} onClick={() => submit()}>Send</button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
