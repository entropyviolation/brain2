/**
 * components/Bim/console/bim-console.tsx — BIM Chat console on the desktop
 *
 * A silver handheld with CRT glass wells (`bim-console.css`, ink from `components/Bim/bim-ink.css`):
 * tab keys, the chat glass with a compose well, and BIM's dossier card with a pixel face. Answer keys
 * sit on the question in the chat. A digit in the box stays typed. CHAT, LOG, COMMANDS (filterable), and SUGGESTIONS
 * (week suggestions, then a door to `/lab/bim-flow`; a pass keeps running if you leave) and GRAPH
 * (`../graph/memory-graph.tsx`) are live. ACTIONS and
 * RULES are **Planned**. Keys sound (`lib/key-foley.ts`; the speaker key mutes). A reply's route chip opens a
 * THOUGHT strip, and that opens the whole turn (`../thought-popup.tsx`).
 * Every line runs through the Telegram bot's executor (`lib/ingest/bim-chat.ts`). The MODE switch on
 * top of the chat picks plain routing or the local models. The ask me key reads this chat and asks what is still unclear.
 */
"use client"

import { DropSign } from "../drop-sign"
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react"
import { FeedbackBelow, FeedbackIcons } from "@/components/Bim/feedback-keys"
import { ArrowUp, Mic, Paperclip, RotateCcw, Search, Settings, Volume2, VolumeX } from "lucide-react"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { KeycapClose } from "@/components/keycap-close"
import { BIM_CONSOLE_BIO, BIM_FULL, BIM_SHORT } from "@/lib/ingest/bim"
import { BIM_CHAT_ID, useBimChatStore, type BimLine } from "@/lib/ingest/bim-chat"
import { replyOrder, replyOrderLabel } from "@/lib/graph/reply-order"
import { OnboardCard } from "@/components/Bim/onboard-card"
import { GoKeys, GoNow, OpenItemNow } from "@/components/Bim/go-keys"
import { ConvoKeys, ConvoList } from "../convo-list"
import { BoardKeys, ProposalBoard, type BoardKind } from "../proposal-board"
import { ALL_COMMANDS } from "@/lib/ingest/command-glossary"
import { useIngestStore } from "@/lib/ingest/ingest-store"
import { useBimLlmMode } from "@/lib/ingest/bim-switchboard"
import { TALK_DIALS, useBimTalkDial } from "@/lib/filing-bimby/dial"
import { CLOUD_FALLBACK_MODELS, CLOUD_MODE_HINT, CLOUD_MODES, listCloudChatModels, useCloudModels } from "@/lib/bim-flow/cloud"
import { macOffModel, usePhoneCloud } from "@/lib/bim-flow/phone-cloud"
import { SecretsToggle } from "@/components/Secrets/SecretsToggle"
import { useBimChat, useFirstRunIntro } from "@/components/Bim/use-bim-chat"
import { quickTip, useQuickKeys } from "@/lib/bim-quick-keys"
import { insertSecretMarks } from "@/lib/secrets"
import { maskSecrets, useSecretsShown } from "@/lib/secrets-store"
import { ReportCard } from "@/components/Bim/report-card"
import { WireCard } from "@/components/Bim/wire-card"
import { DayCard } from "@/components/Bim/day-card"
import { HabitCard } from "@/components/Bim/habit-card"
import { TimerCard } from "@/components/Bim/timer-card"
import { TimerPins } from "@/components/Bim/timer-pin"
import { ListCard } from "@/components/Bim/list-card"
import { ListsFoundCard } from "@/components/Bim/lists-found-card"
import { jumpToLine, sentText, useLineMenu } from "@/components/Bim/line-menu"
import { quoteOf } from "@/lib/ingest/line-reply"
import { startLookup } from "@/lib/learn-bimby/lookup"
import { BimBlob } from "@/components/Bim/bim-blob"
import { listOllamaModels, modelActivity, watchModelActivity } from "@/lib/bim-flow/ollama"
import { BLINK_HOLD_MS, llmLedState, llmLedWords, watchLlmLed, type LlmLedState } from "@/lib/mobile/llm-led"
import { isIosApp } from "@/components/Mobile/phone-desk-keys"
import { LlmSuggestions } from "./llm-suggestions"
import { useSuggestionRun } from "./suggestion-run"
import { appendDictated, useDesktopDictation } from "@/lib/desktop-dictation"
import { dmMonoFace } from "@/lib/fonts/dm-mono"
import { addToBimChat } from "@/lib/doc-selection/doc-selection-bus"
import { FOLEY_LEVELS, FOLEY_VOICES, keyDown, keyUp, setFoley, setFoleyLevel, setFoleyVoice, switchClack, unlockFoley, useFoley, useFoleySettings } from "@/lib/key-foley"
import { TALK_SAYS } from "@/lib/bim-talk/talk"
import { useFitTextarea } from "@/lib/fit-textarea"
import { setStatusInkDark } from "@/lib/mobile/status-ink"
import { BIM_LOOKS, setBimLook, useBimDark, useBimLook } from "@/lib/bim-look"
import { getTrace } from "@/lib/agents/trace-store"
import { useTaskStore } from "@/lib/task-store"
import { itemTitle } from "@/lib/item-utils"
import { nameIndex, namedIn } from "@/lib/memory-graph/build"
import { openBimGraph, useBimGraphFocus } from "@/lib/memory-graph/open"
import { MemoryGraphPane } from "../graph/memory-graph"
import { ThoughtPopup } from "../thought-popup"
import { SpeakerGrille } from "../speaker-grille"
import { useStampFontVariables } from "@/lib/fonts/stamp-font-variables"
import "@/components/Bim/bim-ink.css"
import "./bim-console.css"
// Last, so BIM's cards on a phone outrank the keycap skin and the card files (`../card-touch.css`).
import "@/components/Bim/card-touch.css"

const TABS = ["chat", "log", "commands", "llm", "graph", "actions", "rules"] as const
type ConsoleTab = (typeof TABS)[number]

const PLANNED: Partial<Record<ConsoleTab, string>> = {
  actions: "Actions. What BIM did for you, and what he proposes to do, each one approvable.",
  rules: "Rules. Standing instructions BIM follows when a message or a time matches.",
}

/** The key reads in uppercase. The id stays, so a saved tab and the graph door still say `llm`. */
const TAB_LABEL: Record<ConsoleTab, string> = {
  chat: "chat",
  log: "log",
  commands: "commands",
  llm: "suggestions",
  graph: "graph",
  actions: "actions",
  rules: "rules",
}

const TAB_TIP: Record<ConsoleTab, string> = {
  chat: "The conversation. Type a line and BIM answers.",
  log: "What this chat wrote to the ingest log.",
  commands: "Every command and keyword BIM understands. Filter the list.",
  llm: "Suggestions from the last 7 days. A pass keeps running if you leave this tab or close BIM.",
  graph: "What Brain2 knows, as a graph: you or any item, two steps of real links out, and the beliefs about each.",
  actions: PLANNED.actions!,
  rules: PLANNED.rules!,
}


/**
 * Pressing Send or a quick key leaves the focus in the message box. On the phone the keycap deck then stays up
 * (`components/Mobile/keyboard/`), and on the desktop the next keystroke still types.
 */
function keepFocus(event: { preventDefault: () => void }): void {
  event.preventDefault()
}

/** Sentences to start from. They fill the message well; the person finishes and sends. */
const TRY = ["setup", "tour", "info", "groc milk eggs", "gm", "log: walked the dog"] as const

const TRY_TIP: Record<(typeof TRY)[number], string> = {
  setup: "Put setup in the message well. It walks through Brain2. You send it.",
  tour: "Put tour in the message well. A short tour of a page. You send it.",
  info: "Put info in the message well. What BIM can do. You send it.",
  "groc milk eggs": "Put a grocery line in the message well. You send it.",
  gm: "Put gm in the message well. Good morning. You send it.",
  "log: walked the dog": "Put a log line in the message well. You send it.",
}

/** A touch phone opens the keycap deck on focus; let the person tap the field instead of focusing it on open. */
function touchFirst(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches
}

/** The time alone for today; "Nov 9 · 11:40" for another day, with the year when it is not this year. */
export function clock(iso: string, now = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  if (d.toDateString() === now.toDateString()) return time
  const sameYear = d.getFullYear() === now.getFullYear()
  const day = d.toLocaleDateString([], { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) })
  return `${day} · ${time}`
}

/** The chat history. Memoized: a keystroke in the well does not repaint every line under the glass. */
const ChatLog = memo(function ChatLog({ lines, onTry, onThought, onRetry, onReply, onAnswer }: { lines: BimLine[]; onTry: (text: string) => void; onThought: (line: BimLine) => void; onRetry: (text: string) => void; onReply: (line: BimLine) => void; onAnswer: (text: string) => void }) {
  // Right-click a line's background: Reply to, Copy, Delete (`line-menu.tsx`).
  const { menu, lineProps } = useLineMenu(onReply, onRetry)
  return (
    <>
      {menu}
      {lines.length === 0 ? (
        <div className="bim-empty">
          <p className="bim-legend">BIM · listening</p>
          <p>Type what you would text me. Tap one to start from it:</p>
          <div className="bim-chips" aria-label="Examples">
            {TRY.map((word) => (
              <button data-no95 key={word} type="button" title={TRY_TIP[word]} onClick={() => onTry(word)}>
                {word}
              </button>
            ))}
          </div>
        </div>
      ) : (
        lines.map((line) => (
          <div key={line.id} className={`bim-msg is-${line.who}${line.status === "error" ? " is-error" : ""}`} {...lineProps(line)}>
            <span className="bim-msg-who">
              {line.who === "you" ? "YOU" : "BIM"} {clock(line.at)}
              <FeedbackIcons line={line} />
              {line.who === "you" && line.text.trim() ? (
                <>
                  <button data-no95 type="button" className="bim-line-icon" title="Send this again" aria-label="Send this again" onClick={() => onRetry(sentText(line))}>
                    <RotateCcw size={12} strokeWidth={2} aria-hidden="true" />
                  </button>
                  <button data-no95 type="button" className="bim-line-icon" title="Google these exact words. Then paste what you learned here and BIM keeps it." aria-label="Search Google for this line" onClick={() => startLookup(sentText(line))}>
                    <Search size={12} strokeWidth={2} aria-hidden="true" />
                  </button>
                </>
              ) : null}
            </span>
            {line.aboutLine ? (
              <span className="bim-quote" role="button" tabIndex={0} title="Show that line" onClick={() => jumpToLine(line.aboutLine!.id)} onKeyDown={(e) => e.key === "Enter" && jumpToLine(line.aboutLine!.id)}>
                ↳ {line.aboutLine.who === "you" ? "you" : "BIM"}: {line.aboutLine.text}
              </span>
            ) : null}
            {line.waiting ? (
              <span className="bim-wait" role="status" aria-label={line.text === "…" ? "BIM is working" : `BIM: ${line.text}`}>
                <i />
                <i />
                <i />
                {line.text !== "…" ? <em className="bim-msg-route"> {line.text}</em> : null}
              </span>
            ) : (
              <p className="bim-msg-text">{line.text}</p>
            )}
            {line.aboutCard ? <span className="bim-about">↳ re: {line.aboutCard}</span> : null}
            {line.aboutLookup ? <span className="bim-about">↳ learned from Google: {line.aboutLookup}</span> : null}
            {line.readAs ? <span className="bim-msg-route">read as: {line.readAs}</span> : null}
            {line.route || (line.who === "bim" && line.traceId && !line.waiting) ? <ThoughtChip line={line} onThought={onThought} /> : null}
            {line.general ? <span className="bim-msg-route">general, not from your data</span> : null}
            {line.who === "bim" && !line.waiting && replyOrder(line) ? <span className="bim-msg-route">{replyOrderLabel(replyOrder(line)!)}</span> : null}
            {line.retry && !line.waiting ? (
              <button data-no95 type="button" className="bim-msg-route bim-route-key bim-retry" title={`Send again: ${line.retry}`} onClick={() => onRetry(line.retry!)}>
                <span aria-hidden="true">↻</span> retry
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
              <div className="bim-chips" aria-label="Answers">
                {line.choices.map((choice, i) => (
                  <button data-no95 key={choice.text + choice.label} type="button" title={`Send this answer: ${choice.label}`} onClick={() => onAnswer(choice.text)}>
                    {i < 9 ? <kbd>{i + 1}</kbd> : null}
                    {choice.label}
                  </button>
                ))}
              </div>
            ) : null}
            {line.go?.length ? <GoKeys go={line.go} /> : null}
            {line.goNow && !line.waiting ? <GoNow lineId={line.id} page={line.goNow} at={line.at} /> : null}
            {line.openItemId && !line.waiting ? <OpenItemNow lineId={line.id} itemId={line.openItemId} at={line.at} keyed={line.listShow?.itemIds?.length !== 1} /> : null}
            {line.evidence?.length ? <EvidenceFold line={line} onThought={onThought} /> : null}
            <FeedbackBelow line={line} />
          </div>
        ))
      )}
    </>
  )
})

/**
 * The route chip is a key: it opens the THOUGHT strip under the reply (the stages the turn went through, in
 * order, and what it cost). OPEN FULL THOUGHT opens the whole turn. Two clicks, so the chat stays quiet.
 */
function ThoughtChip({ line, onThought }: { line: BimLine; onThought: (line: BimLine) => void }) {
  const [open, setOpen] = useState(false)
  const shown = useSecretsShown("chat")
  const trace = useMemo(() => (open && line.traceId ? maskSecrets(getTrace(line.traceId), shown) : undefined), [open, line.traceId, shown])
  const stages = trace ? trace.events.filter((e) => !e.parent || !trace.events.some((p) => p.id === e.parent)) : []
  return (
    <>
      <button data-no95 type="button" className="bim-msg-route bim-route-key" aria-expanded={open} title="How BIM got here" onClick={() => setOpen(!open)}>
        <span aria-hidden="true">{open ? "▾" : "▸"}</span> {line.route ?? "thought"}
      </button>
      {open ? (
        <div className="bim-thought-strip">
          {trace ? (
            <ol aria-label="Stages in order">
              {stages.map((e) => (
                <li key={e.id} className={`is-${e.status}`} title={e.note ?? e.status}>
                  <i aria-hidden="true" />
                  {e.actor}
                </li>
              ))}
            </ol>
          ) : (
            <p>{line.traceId ? "Trace no longer on this device." : "No trace kept for this line."}</p>
          )}
          {trace ? (
            <p className="bim-thought-cost">
              {trace.cost.calls ? `${trace.cost.calls} model call${trace.cost.calls === 1 ? "" : "s"}` : "code only"} · {trace.events.length} steps ·{" "}
              {trace.result.wrote.length ? `wrote ${trace.result.wrote.join(", ")}` : "wrote nothing"}
            </p>
          ) : null}
          <div className="bim-thought-keys">
            <button data-no95 type="button" title="Open the whole turn: what you said, the route, the prompts and what was written" onClick={() => onThought(line)}>
              open full thought ⇱
            </button>
            <button data-no95 type="button" title="Open BIM's memory graph" onClick={() => openBimGraph(null)}>
              graph ⇱
            </button>
          </div>
        </div>
      ) : null}
    </>
  )
}

/** The rows an answer read. A row that names an item can be walked in the graph. Names are matched only once open. */
function EvidenceFold({ line, onThought }: { line: BimLine; onThought: (line: BimLine) => void }) {
  const [open, setOpen] = useState(false)
  const tasks = useTaskStore((s) => (open ? s.tasks : null))
  const index = useMemo(() => (tasks ? nameIndex(tasks) : []), [tasks])
  const rows = line.evidence ?? []
  return (
    <details className="bim-msg-ev" onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>
        evidence · {rows.length} row{rows.length === 1 ? "" : "s"}
      </summary>
      <ul>
        {rows.map((row, i) => {
          const named = open ? namedIn(row, index, 2) : []
          return (
            <li key={i}>
              <span>{row}</span>
              {named.map((id) => (
                <button data-no95 key={id} type="button" className="bim-ev-node" title="Walk this in the graph" onClick={() => openBimGraph(id)}>
                  ◎ {itemTitle(tasks?.find((t) => t.id === id)) || "item"}
                </button>
              ))}
            </li>
          )
        })}
      </ul>
      <button data-no95 type="button" className="bim-ev-all" title="Open the evidence and the whole thought" onClick={() => onThought(line)}>
        view evidence and thought ⇱
      </button>
    </details>
  )
}

function ChatPane({ onThought }: { onThought: (line: BimLine) => void }) {
  const { lines, busy, draft, setDraft, submit, onKeyDown, askMe, logRef, llm, setLlm, photos, addPhotos, dropProps, dragging, removePhoto, photoError, replyTarget, clearReplyTarget, lineTarget, replyToLine, lookup, clearLookup } = useBimChat()
  const box = useRef<HTMLTextAreaElement>(null)
  useFirstRunIntro()
  // Built-in keys plus the ones you asked BIM for, the same on the Mac and the iPhone (`lib/bim-quick-keys.ts`).
  const quick = useQuickKeys()
  const onReplyLine = useCallback(
    (line: BimLine) => {
      replyToLine({ id: line.id, who: line.who, text: line.text })
      box.current?.focus()
    },
    [replyToLine],
  )
  // The SECRET key's caret, placed once the new draft is on screen (a controlled box jumps to the end otherwise).
  const caretTo = useRef<number | null>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (caretTo.current == null || !el) return
    el.focus()
    el.setSelectionRange(caretTo.current, caretTo.current)
    caretTo.current = null
  }, [draft])
  const fileInput = useRef<HTMLInputElement>(null)
  // The navy ring shows only once the person clicks into the box or types; autofocus on open stays quiet.
  const [editing, setEditing] = useState(false)
  // Electron only: mic → local Whisper (`lib/desktop-dictation.ts`); the words join the draft.
  const dictate = useDesktopDictation((text) => {
    setDraft(appendDictated(draft, text))
    box.current?.focus()
  })
  const dictating = dictate.state !== "idle"
  const micOn = dictate.state === "warming" || dictate.state === "listening"
  // The box is as tall as the words (to a cap), and the newest line stays in view as you type.
  useFitTextarea(box, dictating && dictate.live ? appendDictated(draft, dictate.live) : draft)

  /**
   * A card button (Accept, Reject) is swapped out when its change saves, and the focus it held drops to the page,
   * so typing goes nowhere. After a click in the log, if the focus was lost, it goes back to the box.
   */
  const keepTyping = (event: MouseEvent<HTMLDivElement>) => {
    if (touchFirst() || !(event.target as HTMLElement).closest("button")) return
    const back = () => {
      const now = document.activeElement
      if (!now || now === document.body || !now.isConnected) box.current?.focus({ preventScroll: true })
    }
    setTimeout(back, 0)
    setTimeout(back, 400)
  }

  const [showPast, setShowPastRaw] = useState(false)
  // TIDY UP or APPROVE, drawn in the glass in place of the log (`../proposal-board.tsx`). One view at a time.
  const [board, setBoardRaw] = useState<BoardKind | null>(null)
  const setShowPast = useCallback((on: boolean) => {
    setShowPastRaw(on)
    if (on) setBoardRaw(null)
  }, [])
  const setBoard = useCallback((b: BoardKind | null) => {
    setBoardRaw(b)
    if (b) setShowPastRaw(false)
  }, [])
  const startWith = useCallback(
    (text: string) => {
      setShowPast(false)
      setBoard(null)
      setDraft(text)
      box.current?.focus()
    },
    [setDraft, setShowPast, setBoard],
  )

  return (
    <div className={`bim-crt-pane${dragging ? " is-dropping" : ""}`} {...dropProps}>
      {dragging ? <DropSign /> : null}
      <div className="bim-chat-top bim-tray">
        <ModeSwitch llm={llm} setLlm={setLlm} />
        <ConvoKeys showing={showPast} setShowing={setShowPast} onNew={() => setTimeout(() => box.current?.focus({ preventScroll: true }), 0)} />
      </div>
      <div className="bim-bezel">
        <div className="bim-glass bim-scroll" ref={logRef} role="log" aria-live="polite" onClick={keepTyping}>
          {showPast ? <ConvoList onDone={() => setShowPast(false)} /> : board ? <ProposalBoard kind={board} onDone={() => setBoard(null)} /> : <TimerPins onSend={submit} />}
          {/* The log stays mounted under the list: closing "chats" mid-turn no longer rebuilds every line and card at once. */}
          <div className="bim-log-keep" style={{ display: showPast || board ? "none" : "contents" }}>
            <ChatLog lines={lines} onTry={startWith} onThought={onThought} onRetry={submit} onReply={onReplyLine} onAnswer={(text) => submit(text)} />
          </div>
        </div>
      </div>
      <div className="bim-compose">
        <div className={editing || draft ? "bim-glass bim-well is-editing" : "bim-glass bim-well"}>
          {photos.length ? (
            <div className="bim-photos" aria-label="Files to send">
              {photos.map((photo, i) => (
                <span key={i} className="bim-photo">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {photo.kind === "photo" ? <img src={photo.dataUrl} alt={photo.name} /> : <span className="bim-doc-tile" title={photo.name}><b>PDF</b>{photo.name}</span>}
                  <button data-no95 type="button" aria-label={`Remove ${photo.name}`} title={`Remove ${photo.name}`} onClick={() => removePhoto(i)}>
                    ✕
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          {photoError ? <p className="bim-photo-error">{photoError}</p> : null}
          {dictate.error ? <p className="bim-photo-error">{dictate.error}</p> : null}
          {dictating ? (
            <p className={`bim-dictate-status is-${dictate.state}`} role="status" aria-live="polite">
              <span className="bim-dictate-lamp" aria-hidden="true" />
              {dictate.state === "warming" ? "MIC ON · LOADING WHISPER…" : dictate.state === "listening" ? "LISTENING · PRESS MIC TO STOP" : "FINISHING…"}
            </p>
          ) : null}
          {replyTarget ? (
            <p className="bim-replying">
              ↳ replying to <b>{replyTarget.label}</b>
              <button data-no95 type="button" aria-label="Stop replying to the card" title="Stop replying to the card" onClick={clearReplyTarget}>✕</button>
            </p>
          ) : null}
          {lookup && !replyTarget && !lineTarget ? (
            <p className="bim-replying">
              ↳ looked up <b>{quoteOf(lookup.query)}</b> · paste what you learned and BIM keeps it
              <button data-no95 type="button" aria-label="Stop waiting for what you learned" title="Stop waiting for what you learned" onClick={clearLookup}>✕</button>
            </p>
          ) : null}
          {lineTarget && !replyTarget ? (
            <p className="bim-replying">
              ↳ replying to <b>{lineTarget.who === "you" ? "you" : "BIM"}: {quoteOf(lineTarget.text)}</b>
              <button data-no95 type="button" aria-label="Stop replying to that line" title="Stop replying to that line" onClick={() => replyToLine(null)}>✕</button>
            </p>
          ) : null}
          <textarea
            ref={box}
            aria-label="Message BIM"
            value={dictating && dictate.live ? appendDictated(draft, dictate.live) : draft}
            readOnly={dictating}
            className={dictating ? "is-dictating" : undefined}
            placeholder={photos.length ? "Caption (or leave blank and I will ask)…" : replyTarget ? "Say what's wrong or what you know…" : lookup && !lineTarget ? "Paste what you learned (the AI summary, or the parts that matter)…" : lineTarget ? "Reply to that line (\"found one\", \"never mind\")…" : "Message BIM…"}
            onChange={(event) => {
              setEditing(true)
              setDraft(event.target.value)
            }}
            onKeyDown={onKeyDown}
            onPointerDown={() => setEditing(true)}
            onBlur={() => setEditing(false)}
            autoFocus={!touchFirst()}
          />
        </div>
        <div className="bim-send">
          <input ref={fileInput} type="file" accept="image/*,application/pdf,.pdf,text/*,.txt,.md,.csv,.tsv,.json" multiple hidden aria-label="Attach photos or documents" onChange={addPhotos} />
          {/* Attach and dictate share one row above SEND, each about half its width. Icons only. */}
          <div className="bim-send-row">
            <button data-no95 type="button" className="is-mod" aria-label="Attach photo or document" title="Attach photos, PDFs or text files, or drag them onto the chat. Words you send become a photo’s name." onClick={() => fileInput.current?.click()}>
              <Paperclip className="bim-key-icon" aria-hidden="true" />
            </button>
            {dictate.available ? (
              <button
                data-no95
                type="button"
                className={micOn ? "is-mod bim-dictate is-live" : "is-mod bim-dictate"}
                aria-label={micOn ? "Stop dictation" : "Dictate"}
                aria-pressed={micOn}
                title={micOn ? "Stop and transcribe" : dictate.state === "transcribing" ? "Transcribing…" : "Dictate (local Whisper)"}
                disabled={dictate.state === "transcribing"}
                onClick={() => void dictate.toggle()}
              >
                <Mic className="bim-key-icon" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <button data-no95 type="button" className="is-primary" aria-label="Send" title="Send this line. Enter sends. Shift+Enter is a new line." disabled={!draft.trim() && !photos.length} onPointerDown={keepFocus} onClick={() => submit()}>
            <span className="bim-key-word">SEND ↵</span>
            <ArrowUp className="bim-key-icon" aria-hidden="true" />
          </button>
          <BigSendKey draft={draft} blocked={photos.length > 0} onSend={submit} />
        </div>
      </div>
      <div className="bim-quick bim-tray" aria-label="Quick commands">
        {quick.map((word) => (
          <button data-no95 key={word} type="button" title={quickTip(word)} onPointerDown={keepFocus} onClick={() => submit(word)}>
            {word}
          </button>
        ))}
        {/* Puts `\secret … \secret` at the caret (or wraps the selection); deletes nothing (`docs/SECRETS.md`). */}
        <button
          data-no95
          type="button"
          title="Mark words secret: \secret … \secret. Hidden from search, graphs and every reply unless you say “secrets included”."
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            const el = box.current
            const next = insertSecretMarks(draft, el?.selectionStart ?? draft.length, el?.selectionEnd ?? draft.length)
            setEditing(true)
            setDraft(next.text)
            caretTo.current = next.caret
          }}
        >
          secret
        </button>
        <button data-no95 type="button" className="bim-quick-gap" disabled={busy} title="Read this chat and ask what is still unclear" onClick={() => askMe()}>
          ask me
        </button>
        {/* TIDY UP took the CLEAR key's place on 2026-12-16 (it went unused); the store still has `clear`. */}
        <BoardKeys open={board} setOpen={setBoard} busy={busy} onReview={() => submit("review questions")} />
      </div>
    </div>
  )
}

/**
 * How BIM reads a line, on top of the chat where it is seen. ROUTER is the Telegram bot: commands,
 * and plain lines filed by the grammar ladder. LLM adds the local models: questions are answered
 * from your data, and an answer it cannot find becomes a question back to you.
 */
function ModeSwitch({ llm, setLlm }: { llm: boolean; setLlm: (on: boolean) => void }) {
  // The lamp beside "llm" is the model's own LED: green when the models answer, a soft flicker while a call
  // runs, grey when they cannot be reached. Off (grey) in router mode, as before.
  const [lamp, lampCheck] = useLlmLamp(llm)
  const dead = llm && (lamp === "off" || lamp === "down")
  const macOff = usePhoneCloud((s) => (isIosApp() ? macOffModel(s) : null))
  const lampWords = llm && lamp ? llmLedWords(lamp, undefined, macOff) : undefined
  return (
    <div className="bim-mode">
      <span className="bim-mode-label">MODE</span>
      {/* One slide switch: ROUTER on the left, LLM on the right. The words are lamps you can tap too. */}
      <div className={`bim-sw${llm ? " is-llm" : ""}`}>
        <span className={`bim-sw-word${llm ? "" : " is-lit"}`} aria-hidden="true" title="Plain routing: commands run and lines are filed. No models." onClick={() => llm && (switchClack(), setLlm(false))}>
          router
        </span>
        <button
          data-no95
          type="button"
          role="switch"
          aria-checked={llm}
          aria-label={llm ? "LLM mode on. Click for plain routing, no models." : "Plain routing on. Click to answer from your data with local models."}
          title={llm ? "LLM mode is on. Questions are answered from your data. Click for plain routing." : "Plain routing is on. Click to use the local models."}
          className="bim-sw-track"
          onClick={() => setLlm(!llm)}
        >
          <span className="bim-sw-knob" aria-hidden="true" />
        </button>
        <span
          className={`bim-sw-word${llm ? " is-lit" : ""}${dead ? " is-dead" : ""}${llm && lamp === "busy" ? " is-busy" : ""}`}
          aria-hidden="true"
          title={lampWords ?? "Local models answer questions from your data, and ask you when they don't know."}
          onClick={() => (llm ? lampCheck() : (switchClack(), setLlm(true)))}
        >
          llm
        </span>
      </div>
      <span className="bim-mode-says">
        {llm
          ? "Local models answer questions from your data, and ask you when they don't know."
          : "Plain routing: commands run, lines are filed. No models."}
      </span>
      <div className="bim-secrets">
        <SecretsToggle surface="chat" label="Include secrets in answers" />
      </div>
    </div>
  )
}

function LogPane() {
  const events = useIngestStore((s) => s.events)
  const [faultsOnly, setFaultsOnly] = useState(false)
  const mine = useMemo(
    () => events.filter((e) => e.channel === "simulate" && e.chatId === BIM_CHAT_ID && (!faultsOnly || e.status === "error")),
    [events, faultsOnly],
  )
  return (
    <div className="bim-crt-pane">
      <div className="bim-tools bim-tray">
        <button data-no95 type="button" className={faultsOnly ? "is-on" : undefined} aria-pressed={faultsOnly} title="Show only errors from this chat in the ingest log" onClick={() => setFaultsOnly(!faultsOnly)}>
          errors only
        </button>
      </div>
      <div className="bim-bezel">
        <div className="bim-glass bim-scroll">
          {mine.length === 0 ? <p className="bim-dim">{faultsOnly ? "No errors. Good." : "Nothing from BIM chat has been written to the ingest log yet."}</p> : null}
          {mine.map((e) => (
            <p key={e.id} className={`bim-event${e.status === "error" ? " is-error" : ""}`}>
              <small>
                {clock(e.at)} · {e.kind} · {e.status}
              </small>
              {e.summary}
              <span>&gt; {e.raw}</span>
            </p>
          ))}
        </div>
      </div>
    </div>
  )
}

function CommandsPane() {
  const [query, setQuery] = useState("")
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? ALL_COMMANDS.split("\n").filter((row) => row.toLowerCase().includes(q)).join("\n") : ALL_COMMANDS
  }, [query])
  return (
    <div className="bim-crt-pane">
      <div className="bim-tools bim-tray">
        <input type="search" aria-label="Filter commands" placeholder="Filter commands…" value={query} onChange={(event) => setQuery(event.target.value)} />
      </div>
      <div className="bim-bezel">
        <div className="bim-glass bim-scroll">
          <pre className="bim-commands">{shown || "No command matches."}</pre>
        </div>
      </div>
    </div>
  )
}

/**
 * The llm lamp's state while LLM mode is on; `null` until the first answer or with LLM off. The iPhone app has
 * no model of its own, so it reads the Mac's Ollama through the hub (`lib/mobile/llm-led.ts`). Elsewhere the
 * models are this machine's: Ollama's model list each minute, and this process's own calls for the flicker.
 * The second value checks again at once (a tap on the lit lamp).
 */
function useLlmLamp(on: boolean): [LlmLedState | null, () => void] {
  const ios = useMemo(() => isIosApp(), [])
  const [phone, setPhone] = useState<LlmLedState | null>(null)
  const watch = useRef<ReturnType<typeof watchLlmLed> | null>(null)
  useEffect(() => {
    if (!on || !ios) return
    watch.current = watchLlmLed((s) => setPhone(llmLedState(s)))
    return () => {
      watch.current?.stop()
      watch.current = null
      setPhone(null)
    }
  }, [on, ios])

  const up = useModelsUp(on && !ios)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!on || ios) return
    let hold: ReturnType<typeof setTimeout> | undefined
    const read = () => {
      const a = modelActivity()
      const recent = a.lastAt ? Date.now() - a.lastAt < BLINK_HOLD_MS : false
      setBusy(a.inFlight > 0 || recent)
      clearTimeout(hold)
      if (a.inFlight === 0 && recent) hold = setTimeout(read, BLINK_HOLD_MS)
    }
    const off = watchModelActivity(read)
    return () => {
      off()
      clearTimeout(hold)
      setBusy(false)
    }
  }, [on, ios])

  const check = useCallback(() => watch.current?.now(), [])
  if (!on) return [null, check]
  if (ios) return [phone, check]
  if (up === null) return [null, check]
  return [up ? (busy ? "busy" : "idle") : "down", check]
}

/** With LLM on, asks Ollama for its models now and every minute. `null` until the first answer. */
function useModelsUp(on: boolean): boolean | null {
  const [up, setUp] = useState<boolean | null>(null)
  useEffect(() => {
    if (!on) return
    let live = true
    const check = () => void listOllamaModels().then((m) => live && setUp(!!m))
    check()
    const t = window.setInterval(check, 60_000)
    return () => {
      live = false
      window.clearInterval(t)
    }
  }, [on])
  return on ? up : null
}

/** BIG on "ask" or "unsure": sends this one line to the big model. On "always" every line goes there already, so no key. */
function BigSendKey({ draft, blocked, onSend }: { draft: string; blocked: boolean; onSend: (text: string) => void }) {
  const mode = useCloudModels((s) => s.mode)
  const model = useCloudModels((s) => s.model)
  const llm = useBimLlmMode((s) => s.on)
  if (!llm || mode === "off" || mode === "always") return null
  return (
    <button data-no95 type="button" className="bim-big-send" title={`Send this line to ${model}`} disabled={!draft.trim() || blocked} onPointerDown={keepFocus} onClick={() => onSend(`big: ${draft.trim()}`)}>
      ask big
    </button>
  )
}

/**
 * BIG: when BIM may ask a free cloud model (`lib/bim-flow/cloud.ts`), and which one. The list comes from the
 * providers keyed in this Mac's `.env.local`; with none keyed it says so.
 */
function BigModelDial() {
  const { mode, model, setMode, setModel } = useCloudModels()
  const [models, setModels] = useState<string[] | null>(null)
  const [keyed, setKeyed] = useState<string[]>([])
  useEffect(() => {
    if (mode === "off" || models) return
    let live = true
    void listCloudChatModels().then((got) => {
      if (!live) return
      setKeyed(got.providers)
      setModels(got.models.length ? got.models : CLOUD_FALLBACK_MODELS)
    })
    return () => {
      live = false
    }
  }, [mode, models])
  const options = models ?? CLOUD_FALLBACK_MODELS
  return (
    <dd className="bim-big-model">
      <span className="bim-talk-dial" role="radiogroup" aria-label="When BIM may ask a big cloud model">
        {CLOUD_MODES.map((m) => (
          <button key={m} type="button" role="radio" data-no95 aria-checked={mode === m} className={mode === m ? "is-lit" : undefined} onClick={() => setMode(m)} title={CLOUD_MODE_HINT[m]}>
            {m}
          </button>
        ))}
      </span>
      {mode !== "off" ? (
        <>
          <select value={options.includes(model) ? model : ""} onChange={(e) => setModel(e.target.value)} aria-label="Big cloud model">
            {options.includes(model) ? null : <option value="">{model || "pick a model"}</option>}
            {options.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          {models && !keyed.length ? <small>No key yet: add GROQ_API_KEY, CEREBRAS_API_KEY or OPENROUTER_API_KEY to .env.local.</small> : <small>Free tiers may log what they read. Secrets never go.</small>}
        </>
      ) : null}
      <small>{CLOUD_MODE_HINT[mode]}</small>
      <a className="bim-bench-link" href="/lab/big-models">Test and compare models</a>
    </dd>
  )
}

/**
 * MAC OFF, iPhone app only: with the Mac off, asleep or out of reach, chat runs on a free cloud model called from
 * this phone (`lib/bim-flow/phone-cloud.ts`). The keys are copied from the Mac while it answers.
 */
function MacOffDial() {
  const { on, keys, copiedAt, setOn } = usePhoneCloud()
  const model = macOffModel({ on: true, keys })
  return (
    <dd className="bim-big-model">
      <span className="bim-talk-dial" role="radiogroup" aria-label="What BIM uses when the Mac is off">
        {([true, false] as const).map((v) => (
          <button key={String(v)} type="button" role="radio" data-no95 aria-checked={on === v} className={on === v ? "is-lit" : undefined} onClick={() => setOn(v)} title={v ? "A free cloud model, called from this phone" : "No models: lines are filed by the router"}>
            {v ? "cloud" : "router"}
          </button>
        ))}
      </span>
      {on ? (
        model ? (
          <small>
            {model}. Key copied from the Mac {copiedAt ? new Date(copiedAt).toLocaleDateString() : ""}. Free tiers may log what they read. Secrets never go.
          </small>
        ) : (
          <small>No key on this phone yet. Open BIM once while the Mac answers and has a GROQ_API_KEY, CEREBRAS_API_KEY or OPENROUTER_API_KEY.</small>
        )
      ) : null}
    </dd>
  )
}

function Dossier() {
  const pending = useIngestStore((s) => s.pendingByChat[`simulate:${BIM_CHAT_ID}`])
  const count = useIngestStore((s) => s.events.filter((e) => e.chatId === BIM_CHAT_ID).length)
  const busy = useBimChatStore((s) => s.busy)
  const llm = useBimLlmMode((s) => s.on)
  const talk = useBimTalkDial((s) => s.dial)
  const setTalk = useBimTalkDial((s) => s.setDial)
  const up = useModelsUp(llm)
  // The blob holds still when no model is in the loop: LLM off (plain routing) or Ollama not answering.
  const still = !llm || up === false
  return (
    <aside className="bim-crt-side">
      <div className="bim-glass bim-card">
        <div className={`bim-face${busy ? " is-busy" : ""}`} title={busy ? "BIM is thinking" : still ? (llm ? "Models not answering: BIM is still" : "Plain routing: BIM is still") : undefined}>
          <BimBlob thinking={busy} still={still} />
        </div>
        <dl>
          <dt>NAME</dt>
          <dd>
            {BIM_SHORT} · {BIM_FULL}
          </dd>
          <dt>MODE</dt>
          <dd>{llm ? (up === false ? "LLM · models not answering" : "LLM · local models") : "router · no models"}</dd>
          <dt>TALK</dt>
          <dd className="bim-talk-dial" role="radiogroup" aria-label="How much BIM says back">
            {TALK_DIALS.map((d) => (
              <button key={d} type="button" role="radio" data-no95 aria-checked={talk === d} className={talk === d ? "is-lit" : undefined} onClick={() => setTalk(d)} title={TALK_SAYS[d]}>
                {d}
              </button>
            ))}
            <small>{TALK_SAYS[talk]}{talk === "chat" && !llm ? " Turn LLM on for this." : ""}</small>
          </dd>
          <dt>BIG</dt>
          <BigModelDial />
          {isIosApp() ? (
            <>
              <dt>MAC OFF</dt>
              <MacOffDial />
            </>
          ) : null}
          <dt>OPEN THREAD</dt>
          <dd>{pending ? (pending.ritual?.flow ?? pending.kind) : "none"}</dd>
          <dt>LOGGED</dt>
          <dd>{count}</dd>
        </dl>
      </div>
      <div className="bim-glass bim-scroll bim-bio">
        <p className="bim-legend">Quick guide</p>
        {BIM_CONSOLE_BIO}
      </div>
    </aside>
  )
}

/** Icon-only key: the key sound on or off. The grille beside it is the speaker. */
function SoundKey() {
  const on = useFoley()
  return (
    <div className="bim-speaker">
      <button data-no95 type="button" className="bim-sound-key" aria-pressed={on} aria-label={on ? "Mute key sound" : "Turn key sound on"} title={on ? "Key sound is on. Click to mute the clicks." : "Key sound is off. Click to hear the keys."} onClick={() => setFoley(!on)}>
        {on ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
      </button>
      <SpeakerGrille on={on} />
    </div>
  )
}

/** Every key sounds (`lib/key-foley.ts`): the slide switch clacks, SEND is a heavier key. */
function soundFor(target: EventTarget | null, up: boolean): void {
  const el = target instanceof Element ? target : null
  if (!el) return
  if (el.closest(".bim-sw-word")) return
  const key = el.closest("button")
  // The speaker key and the voice keys play their own sound.
  if (!key || key.disabled || key.classList.contains("bim-sound-key") || key.classList.contains("bim-voice-key")) return
  if (up) return keyUp()
  if (key.classList.contains("bim-sw-track")) return switchClack()
  keyDown(key.classList.contains("is-primary") ? 1.25 : 1)
}

/**
 * SETTINGS (the gear key right of GRAPH): the look (light, dark, match the device) and the key sound. Pick a switch voice and a level; each key plays it.
 * Per device, like the speaker key. On the iPhone the keycap deck sounds the same while BIM is open.
 */
function SettingsPane() {
  const { on, voice, level } = useFoleySettings()
  const look = useBimLook()
  return (
    <div className="bim-crt-pane">
      <div className="bim-bezel">
        <div className="bim-glass bim-scroll bim-settings">
          <p className="bim-legend">Look</p>
          <div className="bim-settings-row bim-tray" role="radiogroup" aria-label="BIM chat look">
            {BIM_LOOKS.map((l) => (
              <button data-no95 key={l.id} type="button" role="radio" aria-checked={look === l.id} className={`bim-voice-key${look === l.id ? " is-on" : ""}`} title={l.says} onClick={() => setBimLook(l.id)}>
                {l.name}
              </button>
            ))}
          </div>
          <p className="bim-legend">Key sound</p>
          <div className="bim-settings-row bim-tray">
            <button data-no95 type="button" className={`bim-voice-key${on ? " is-on" : ""}`} aria-pressed={on} title={on ? "Key sound is on. Tap to mute." : "Key sound is off. Tap to hear the keys."} onClick={() => setFoley(!on)}>
              {on ? <Volume2 className="bim-key-icon" aria-hidden="true" /> : <VolumeX className="bim-key-icon" aria-hidden="true" />}
              {on ? "on" : "off"}
            </button>
          </div>
          <p className="bim-legend">Switch</p>
          <div className="bim-settings-voices" role="radiogroup" aria-label="Key sound voice">
            {FOLEY_VOICES.map((v) => (
              <button
                data-no95
                key={v.id}
                type="button"
                role="radio"
                aria-checked={voice === v.id}
                className={`bim-voice-key${voice === v.id ? " is-on" : ""}`}
                disabled={!on}
                title={v.says}
                onClick={() => setFoleyVoice(v.id)}
              >
                <span className="bim-voice-name">{v.name}</span>
                <span className="bim-voice-says">{v.says}</span>
              </button>
            ))}
          </div>
          <p className="bim-legend">Level</p>
          <div className="bim-settings-row bim-tray" role="radiogroup" aria-label="Key sound level">
            {FOLEY_LEVELS.map((l) => (
              <button data-no95 key={l.id} type="button" role="radio" aria-checked={level === l.id} className={`bim-voice-key${level === l.id ? " is-on" : ""}`} disabled={!on} onClick={() => setFoleyLevel(l.id)}>
                {l.name}
              </button>
            ))}
          </div>
          <p className="bim-dim">Kept on this device. The console&apos;s keys and, on the iPhone, the keycap deck use it while BIM is open. The ringer switch still mutes it.</p>
        </div>
      </div>
    </div>
  )
}

const LIVE = TABS.filter((t) => !PLANNED[t])
const SOON = TABS.filter((t) => PLANNED[t])

export function BimConsole({ open, onOpenChange, onMinimize }: { open: boolean; onOpenChange: (open: boolean) => void; onMinimize?: () => void }) {
  const [tab, setTabNow] = useState<ConsoleTab>("chat")
  // The gear key's pane covers the tab's until a tab key (or the gear again) is pressed.
  const [settings, setSettings] = useState(false)
  const setTab = useCallback((t: ConsoleTab) => {
    setSettings(false)
    setTabNow(t)
  }, [])
  const [thought, setThought] = useState<BimLine | null>(null)
  // The dialog portals to <body>, so the keys' DM Mono variable goes on <html>.
  useStampFontVariables(dmMonoFace)
  const planned = PLANNED[tab]
  const busy = useBimChatStore((s) => s.busy)
  const suggesting = useSuggestionRun()
  const sugLive = suggesting.phase === "loading" || suggesting.phase === "running"

  // On the iPhone the case runs up under the status bar, so its clock and battery go dark while BIM is open
  // on the silver case, and stay light on the dark one.
  const dark = useBimDark()
  useEffect(() => {
    if (!open || dark) return
    setStatusInkDark(true)
    return () => setStatusInkDark(false)
  }, [open, dark])

  // "graph in BIM" and the graph keys in chat ask for GRAPH (`lib/memory-graph/open.ts`).
  const asked = useBimGraphFocus((s) => s.asked)
  const seen = useRef(0)
  useEffect(() => {
    if (asked === seen.current) return
    seen.current = asked
    setThought(null)
    setTab("graph")
  }, [asked, setTab])

  // ASK BIM on a graph node: the question joins the compose well, and CHAT shows it. Nothing is sent.
  const ask = useCallback((text: string) => {
    addToBimChat(text)
    setTab("chat")
  }, [setTab])

  const tabKey = (t: ConsoleTab) => (
    <button
      data-no95
      key={t}
      type="button"
      className={`${t === tab && !settings ? "is-on" : ""}${PLANNED[t] ? " is-soon" : ""}${t === "llm" && sugLive ? " is-live" : ""}`.trim() || undefined}
      aria-pressed={t === tab && !settings}
      title={t === "llm" && sugLive ? "A suggestion pass is running. It keeps going if you switch tabs or close BIM." : TAB_TIP[t]}
      onClick={() => setTab(t)}
    >
      {TAB_LABEL[t]}
    </button>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={`bim-crt bim-ink${dark ? " bim-dark" : ""}`} hideClose onPointerDownCapture={(e) => soundFor(e.target, false)} onPointerUpCapture={(e) => soundFor(e.target, true)} onTouchEndCapture={unlockFoley}>
        <DialogTitle className="sr-only">{BIM_SHORT} Chat</DialogTitle>
        <DialogDescription className="sr-only">{BIM_FULL} console</DialogDescription>
        <div className="bim-crt-top">
          <div className="bim-glass bim-crt-plate">
            <span className={`bim-lamp${busy ? "" : " is-idle"}`} aria-hidden="true" />
            {BIM_SHORT}
          </div>
          <span className="bim-crt-name">{BIM_FULL}</span>
          <nav className="bim-crt-tabs" aria-label="BIM console tabs">
            <div className="bim-tray bim-tabs-live">
              {LIVE.map(tabKey)}
              <button
                data-no95
                type="button"
                data-m-kb-leave
                className={`is-mod bim-gear-key${settings ? " is-on" : ""}`}
                aria-pressed={settings}
                aria-label="Settings"
                title="Settings: the look and the key sound"
                onClick={() => setSettings(!settings)}
              >
                <Settings className="bim-key-icon" aria-hidden="true" />
              </button>
            </div>
            <span className="bim-crt-soon">not wired yet</span>
            <div className="bim-tray is-dashed bim-tabs-soon">{SOON.map(tabKey)}</div>
          </nav>
          <div className="bim-win bim-tray">
            <SoundKey />
            {onMinimize ? (
              <button data-no95 type="button" className="bim-crt-min" title="Fold BIM into the dock. The chat stays, and a suggestion pass keeps running." aria-label="Minimize BIM Chat" onClick={onMinimize}>
                <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden focusable="false">
                  <path className="bim-win-lip" d="M2.15 6.65 H9.85" />
                  <path className="bim-win-ink" d="M2.15 6 H9.85" />
                </svg>
              </button>
            ) : null}
            <KeycapClose className="bim-crt-x" label="Close BIM Chat" title="Close BIM Chat. The chat is kept, and a suggestion pass keeps running." onClick={() => onOpenChange(false)} />
          </div>
        </div>
        <div className="bim-crt-main">
          <div className="bim-crt-left">
            {settings ? <SettingsPane /> : null}
            <div className="bim-crt-left-keep" style={{ display: settings ? "none" : "contents" }}>
            {tab === "chat" ? <ChatPane onThought={setThought} /> : null}
            {tab === "log" ? <LogPane /> : null}
            {tab === "commands" ? <CommandsPane /> : null}
            {tab === "graph" ? <MemoryGraphPane onAsk={ask} onThought={setThought} onChat={() => setTab("chat")} /> : null}
            {tab === "llm" ? (
              <div className="bim-bezel">
                <div className="bim-glass bim-scroll">
                  <LlmSuggestions />
                  <p className="bim-legend">Flow bench</p>
                  <p>Local model gates over BIM text. Writes nothing.</p>
                  <button data-no95 type="button" title="Open the flow bench, where these passes can be reviewed and annotated" onClick={() => (window.location.href = "/lab/bim-flow/")}>
                    Open flow bench
                  </button>
                </div>
              </div>
            ) : null}
            {planned ? (
              <div className="bim-bezel">
                <div className="bim-glass bim-scroll">
                  <p className="bim-legend">PLANNED — NOT CONNECTED YET.</p>
                  <p className="bim-dim">{planned}</p>
                </div>
              </div>
            ) : null}
            </div>
          </div>
          <Dossier />
        </div>
        <div className="bim-foot">
          <span>Enter sends · Shift+Enter new line · 1–9 picks an answer · route chip ▸ shows the thought</span>
        </div>
        {thought ? <ThoughtPopup line={thought} said={useBimChatStore.getState().lines.find((l) => l.id === thought.replyTo)?.text} onClose={() => setThought(null)} /> : null}
      </DialogContent>
    </Dialog>
  )
}
