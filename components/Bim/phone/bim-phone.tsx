/**
 * components/Bim/phone/bim-phone.tsx — BIM Chat on the iPhone shell
 *
 * A plain text terminal: `YOU:` / `BIM:` lines on a dark glass screen, quick
 * command keycaps under the box, the clarify answers on the question in the chat, and a Send key. The line
 * goes through the Telegram bot's executor (`lib/ingest/bim-chat.ts`), so every
 * command BIM knows works here and writes the same stores.
 */
"use client"

import { DropSign } from "../drop-sign"
import { Camera } from "lucide-react"
import { Fragment, memo, useCallback, useLayoutEffect, useRef, useState } from "react"
import { BIM_FULL, BIM_SHORT } from "@/lib/ingest/bim"
import { useBimChat, useFirstRunIntro } from "@/components/Bim/use-bim-chat"
import { useQuickKeys } from "@/lib/bim-quick-keys"
import { useFitTextarea } from "@/lib/fit-textarea"
import { insertSecretMarks } from "@/lib/secrets"
import type { BimLine } from "@/lib/ingest/bim-chat"
import { replyOrder, replyOrderLabel } from "@/lib/graph/reply-order"
import { ReportCard } from "@/components/Bim/report-card"
import { WireCard } from "@/components/Bim/wire-card"
import { DayCard } from "@/components/Bim/day-card"
import { HabitCard } from "@/components/Bim/habit-card"
import { TimerCard } from "@/components/Bim/timer-card"
import { TimerPins } from "@/components/Bim/timer-pin"
import { ListCard } from "@/components/Bim/list-card"
import { ListsFoundCard } from "@/components/Bim/lists-found-card"
import { OnboardCard } from "@/components/Bim/onboard-card"
import { GoKeys, GoNow, OpenItemNow } from "@/components/Bim/go-keys"
import { jumpToLine, useLineMenu } from "@/components/Bim/line-menu"
import { quoteOf } from "@/lib/ingest/line-reply"
import { ConvoKeys, ConvoList } from "@/components/Bim/convo-list"
import { FeedbackBelow, FeedbackIcons } from "@/components/Bim/feedback-keys"
import "@/components/Bim/bim-ink.css"
import "./bim-phone.css"
// Last, so BIM's cards on a phone outrank the keycap skin and the card files (`../card-touch.css`).
import "@/components/Bim/card-touch.css"

/** The transcript. Memoized: a keystroke in the compose box does not repaint every line and card. */
const PhoneLog = memo(function PhoneLog({ lines, onRetry, onReply, onAnswer }: { lines: BimLine[]; onRetry: (text: string) => void; onReply: (line: BimLine) => void; onAnswer: (text: string) => void }) {
  // Long-press (or right-click) a line: Reply to, Copy, Delete (`line-menu.tsx`).
  const { menu, lineProps } = useLineMenu(onReply, onRetry)
  return (
    <>
      {menu}
      {lines.length === 0 ? (
        <p className="bim-phone-line is-bim">
          <b>BIM</b> Listening. Type anything you would text me — info, today, log: …
        </p>
      ) : (
        lines.map((line) => (
          <Fragment key={line.id}>
            {line.aboutLine ? (
              <span className="bim-quote" role="button" tabIndex={0} title="Show that line" onClick={() => jumpToLine(line.aboutLine!.id)} onKeyDown={(e) => e.key === "Enter" && jumpToLine(line.aboutLine!.id)}>
                ↳ {line.aboutLine.who === "you" ? "you" : "BIM"}: {line.aboutLine.text}
              </span>
            ) : null}
            <p className={`bim-phone-line is-${line.who}${line.status === "error" ? " is-error" : ""}`} {...lineProps(line)}>
              <b>{line.who === "you" ? "YOU" : "BIM"}</b> {line.waiting ? (line.text === "…" ? "▮▮▮" : `▮▮▮ ${line.text}`) : line.text}
            </p>
            <FeedbackIcons line={line} size={14} />
            {line.aboutCard ? <span className="bim-about">↳ re: {line.aboutCard}</span> : null}
            {line.aboutLookup ? <span className="bim-about">↳ learned from Google: {line.aboutLookup}</span> : null}
            {line.readAs ? <span className="bim-phone-route">read as: {line.readAs}</span> : null}
            {line.route ? <span className="bim-phone-route">{line.route}</span> : null}
            {line.who === "bim" && !line.waiting && replyOrder(line) ? <span className="bim-phone-route">{replyOrderLabel(replyOrder(line)!)}</span> : null}
            {line.general ? <span className="bim-phone-route">general, not from your data</span> : null}
            {line.retry && !line.waiting ? (
              <button type="button" className="m-keycap bim-phone-retry" onClick={() => onRetry(line.retry!)}>
                retry
              </button>
            ) : null}
            {line.reportId ? <ReportCard reportId={line.reportId} /> : null}
            {line.wireId ? <WireCard wireId={line.wireId} /> : null}
            {line.dayId ? <DayCard dayId={line.dayId} lineId={line.id} /> : null}
            {line.habitLineId ? <HabitCard lineId={line.habitLineId} /> : null}
            {line.timerId ? <TimerCard timerId={line.timerId} onSend={onRetry} /> : null}
            {line.listShow ? <ListCard show={line.listShow} /> : null}
            {line.listsFound ? <ListsFoundCard found={line.listsFound} /> : null}
            {line.onboardId ? <OnboardCard onboardId={line.onboardId} lineId={line.id} onSend={onRetry} /> : null}
            {line.choices?.length && line.id === lines[lines.length - 1]?.id && !line.waiting ? (
              <div className="bim-phone-keys" aria-label="Answers">
                {line.choices.map((choice, i) => (
                  <button key={choice.text + choice.label} type="button" className="m-keycap" onClick={() => onAnswer(choice.text)}>
                    {i < 9 ? `${i + 1} ` : ""}
                    {choice.label}
                  </button>
                ))}
              </div>
            ) : null}
            {line.go?.length ? <GoKeys go={line.go} /> : null}
            {line.goNow && !line.waiting ? <GoNow lineId={line.id} page={line.goNow} at={line.at} /> : null}
            {line.openItemId && !line.waiting ? <OpenItemNow lineId={line.id} itemId={line.openItemId} at={line.at} keyed={line.listShow?.itemIds?.length !== 1} /> : null}
            {line.evidence?.length ? (
              <details className="bim-phone-ev">
                <summary>evidence ({line.evidence.length})</summary>
                {line.evidence.map((row, i) => <p key={i}>{row}</p>)}
              </details>
            ) : null}
            <FeedbackBelow line={line} />
          </Fragment>
        ))
      )}
    </>
  )
})

export function BimPhoneScreen() {
  const { lines, draft, setDraft, submit, onKeyDown, clear, logRef, llm, setLlm, photos, addPhotos, dropProps, dragging, removePhoto, photoError, replyTarget, clearReplyTarget, lineTarget, replyToLine, lookup, clearLookup } = useBimChat()
  const onReplyLine = useCallback((line: BimLine) => replyToLine({ id: line.id, who: line.who, text: line.text }), [replyToLine])
  const fileInput = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  useFirstRunIntro()
  const quick = useQuickKeys()
  // The SECRET key's caret, placed once the new draft is on screen (a controlled box jumps to the end otherwise).
  const caretTo = useRef<number | null>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (caretTo.current == null || !el) return
    el.focus()
    el.setSelectionRange(caretTo.current, caretTo.current)
    caretTo.current = null
  }, [draft])
  const [showPast, setShowPast] = useState(false)
  useFitTextarea(box, draft)

  return (
    <section className={`bim-phone bim-ink${dragging ? " is-dropping" : ""}`} aria-label="BIM Chat" data-ui-name="BIM Chat" {...dropProps}>
      {dragging ? <DropSign /> : null}
      <header className="bim-phone-head">
        <span className="bim-phone-title">{BIM_SHORT} CHAT</span>
        <span className="bim-phone-sub">{BIM_FULL}</span>
        <button
          type="button"
          className={`m-keycap bim-phone-llm${llm ? " is-on" : ""}`}
          aria-pressed={llm}
          aria-label={llm ? "LLM mode on. Tap for commands only." : "LLM mode off. Tap to use the Mac's models."}
          onClick={() => setLlm(!llm)}
        >
          LLM {llm ? "on" : "off"}
        </button>
        <button type="button" className="m-keycap bim-phone-clear" onClick={clear} disabled={!lines.length}>
          Clear
        </button>
        <ConvoKeys showing={showPast} setShowing={setShowPast} keyClass="m-keycap" />
      </header>

      <div className="bim-phone-screen" ref={logRef} role="log" aria-live="polite">
        {showPast ? <ConvoList onDone={() => setShowPast(false)} /> : <TimerPins onSend={submit} phone />}
        {/* Kept mounted under the list, so "chats" mid-turn does not rebuild the log. */}
        <div className="bim-log-keep" style={{ display: showPast ? "none" : "contents" }}>
          <PhoneLog lines={lines} onRetry={submit} onReply={onReplyLine} onAnswer={(text) => submit(text)} />
        </div>
        <span className="bim-phone-cursor" aria-hidden="true" />
      </div>

      <form
        className="bim-phone-compose"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        {photos.length ? (
          <div className="bim-phone-photos" aria-label="Files to send">
            {photos.map((photo, i) => (
              <span key={i} className="bim-phone-photo">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {photo.kind === "photo" ? <img src={photo.dataUrl} alt={photo.name} /> : <span className="bim-doc-tile" title={photo.name}><b>PDF</b>{photo.name}</span>}
                <button type="button" aria-label={`Remove ${photo.name}`} onClick={() => removePhoto(i)}>
                  ✕
                </button>
              </span>
            ))}
          </div>
        ) : null}
        {photoError ? <p className="bim-phone-photo-error">{photoError}</p> : null}
        {replyTarget ? (
          <p className="bim-replying">
            ↳ replying to <b>{replyTarget.label}</b>
            <button type="button" aria-label="Stop replying to the card" onClick={clearReplyTarget}>✕</button>
          </p>
        ) : null}
        {lookup && !replyTarget && !lineTarget ? (
          <p className="bim-replying">
            ↳ looked up <b>{quoteOf(lookup.query)}</b> · paste what you learned
            <button type="button" aria-label="Stop waiting for what you learned" onClick={clearLookup}>✕</button>
          </p>
        ) : null}
        {lineTarget && !replyTarget ? (
          <p className="bim-replying">
            ↳ replying to <b>{lineTarget.who === "you" ? "you" : "BIM"}: {quoteOf(lineTarget.text)}</b>
            <button type="button" aria-label="Stop replying to that line" onClick={() => replyToLine(null)}>✕</button>
          </p>
        ) : null}
        <input ref={fileInput} type="file" accept="image/*,application/pdf,.pdf,text/*,.txt,.md,.csv,.tsv,.json" multiple hidden aria-label="Attach photos or documents" onChange={addPhotos} />
        <button type="button" className="m-keycap bim-phone-attach" aria-label="Attach photo or document" onClick={() => fileInput.current?.click()}>
          <Camera size="1.1em" aria-hidden />
        </button>
        <textarea
          ref={box}
          aria-label="Message BIM"
          value={draft}
          rows={2}
          placeholder={photos.length ? "Caption (optional)" : "Message BIM"}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <button type="submit" className="m-keycap bim-phone-send" disabled={!draft.trim() && !photos.length}>
          Send
        </button>
      </form>

      <div className="bim-phone-keys bim-phone-quick" aria-label="Quick commands">
        {quick.map((word) => (
          <button key={word} type="button" className="m-keycap" onClick={() => submit(word)}>
            {word}
          </button>
        ))}
        <button
          type="button"
          className="m-keycap"
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            const el = box.current
            const next = insertSecretMarks(draft, el?.selectionStart ?? draft.length, el?.selectionEnd ?? draft.length)
            setDraft(next.text)
            caretTo.current = next.caret
          }}
        >
          secret
        </button>
      </div>
    </section>
  )
}
