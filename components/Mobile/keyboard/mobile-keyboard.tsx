/**
 * components/Mobile/keyboard/mobile-keyboard.tsx — Keycap keyboard for the phone shell.
 *
 * Focus on a text field hides the system keyboard (`inputmode=none`) and
 * shows this deck. Legends are Chakra Petch. Letters are silver caps. Shift, delete, 123, space,
 * return, and hide are the darker modifier caps. Shift is the iOS arrow: outline
 * at rest, filled when on, a bar under it for caps lock.
 * The mic cap dictates (`lib/mobile/speech-bridge.ts`); while it listens it
 * stays pushed in with a red LED, and the words land at the caret as they are heard.
 *
 * The deck, not each cap, takes the touch: a tap in a gap goes to the nearest
 * key. Each finger down is counted, so the field keeps focus through quick
 * two-thumb typing. A blur nobody asked for leaves the deck up a moment; a key
 * tap then brings the field back instead of landing on the page behind.
 *
 * Cut, Copy, Paste and spelling come from the deck's own menu (`text-menu.tsx`), not the stock bubble.
 *
 * In the iPhone app every field is armed (`inputmode=none`) as it lands in the
 * page, and stays armed. A field that focuses itself on open (Quick Add, Search)
 * arms first, then never summons the system keyboard, whose open-and-close
 * shoved the whole screen down and whose key taps fell through onto the scrim.
 */
"use client"

import { Component, useEffect, useLayoutEffect, useRef, useState, type ErrorInfo, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { DismissableLayerBranch } from "@radix-ui/react-dismissable-layer"
import { Mic } from "lucide-react"
import {
  afterLetter,
  autoCap,
  backspace,
  boardForKind,
  cycleShift,
  armForDeck,
  fieldName,
  findFieldNamed,
  markDeckMounted,
  tapKeepsField,
  typingSlip,
  type FieldName,
  dictationAnchor,
  insertText,
  keyboardKind,
  letterGlyph,
  nearestKey,
  hideIsSlip,
  micIsSlip,
  readCaret,
  restoreCaret,
  returnKey,
  revealField,
  runReturn,
  type CaretRange,
  spliceText,
  typingField,
  typingFieldsIn,
  type Board,
  type ShiftMode,
  onDeckCompanion as onCompanion,
} from "@/components/Mobile/keyboard/keyboard-logic"
import { TextMenu } from "@/components/Mobile/keyboard/text-menu"
import { crumb, deckError, deckState, guarded, installDeckLog, recentCrumbs, sendToMac } from "@/components/Mobile/keyboard/deck-log"
import { installSelectionHandles } from "@/components/Mobile/keyboard/selection-handles"
import { lastExitNotes, setDeckOpen } from "@/lib/mobile/keyboard-bridge"
import { foleyHere, keyDown, keyUp, unlockFoley } from "@/lib/key-foley"
import { isDictationAvailable, startDictation, type Dictation } from "@/lib/mobile/speech-bridge"
import { chakraPetchFace } from "@/lib/fonts/deck-face"
import "@/components/Mobile/keyboard/mobile-keyboard.css"

const LETTERS = [
  ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
  ["a", "s", "d", "f", "g", "h", "j", "k", "l"],
  ["z", "x", "c", "v", "b", "n", "m"],
]

const NUMBER_PUNCT = ["-", "/", ":", ";", "(", ")", "$", "&", "@", '"']
const NUMBER_MARKS = [".", ",", "?", "!", "'"]
const SYMBOLS = ["[", "]", "{", "}", "#", "%", "^", "*", "+", "="]
const SYMBOL_MARKS = ["_", "\\", "|", "~", "<", ">", "€", "£", "¥", "•"]

const SHIFT_GAP_MS = 450
/** How long a finger still counts as down after it lifts; iOS fires focus changes just after. */
const LIFT_MS = 80
/** How long the deck stays up after the user taps away from the field. */
const GRACE_MS = 350
/** A blur this soon after a tap outside the deck is the user leaving the field. Any other blur is the page's. */
const OUTSIDE_MS = 900
/** `closing` is a request for the very next blur; it never outlives this. */
const CLOSING_MS = 500
const REPEAT_WAIT_MS = 380
const REPEAT_MS = 45
/** How long a re-render gets to draw a removed field again before the deck gives up on it. */
const REDRAW_MS = 400
/** After a close nobody asked for, taps where the deck was are caught this long (not passed to a dialog's scrim). */
const SHIELD_MS = 700
/** The last closes nobody asked for, newest last, for reading on the phone (`localStorage`, off the vault). */
export const DECK_CLOSE_LOG_KEY = "m-kb-close-log"

type CloseNote = {
  board?: string
  sinceOutsideMs?: number
  sinceKeyMs?: number
  outside?: string
  /** Whether the outside tap kept the field, judged while its target was still in the page. */
  keptAtTouch?: boolean
  active?: string
  /** A close the deck took as asked for (hide, a return that blurs). A mis-hit cap shows up here. */
  asked?: boolean
}

function describe(hit: EventTarget | null | undefined): string {
  if (!(hit instanceof Element)) return ""
  // A bare icon (`svg`, `path`) says nothing: name the key or link it sits in.
  const target = hit.closest("button, a, [role='button'], [role='menuitem'], [role='tab']") ?? hit
  const label = target.getAttribute("aria-label") || target.getAttribute("title") || (target.textContent || "").trim().slice(0, 24)
  const cls = typeof target.className === "string" ? target.className.split(/\s+/).slice(0, 2).join(".") : ""
  return `${target.tagName.toLowerCase()}${cls ? "." + cls : ""}${label ? ` "${label}"` : ""}${target.isConnected ? "" : " (gone)"}`
}

function noteClose(reason: string, name: FieldName | null, extra: CloseNote = {}): void {
  // `crumbs`: what the deck did just before (key kinds, board swaps, iOS keyboard and app events), never text.
  const entry = { at: new Date().toISOString(), kind: "close", reason, field: name?.label || name?.id || name?.name || name?.tag || "", ...extra, crumbs: recentCrumbs(12) }
  try {
    const log = JSON.parse(localStorage.getItem(DECK_CLOSE_LOG_KEY) || "[]") as unknown[]
    log.push(entry)
    localStorage.setItem(DECK_CLOSE_LOG_KEY, JSON.stringify(log.slice(-30)))
  } catch {
    /* the log is a convenience */
  }
  crumb(`${extra.asked ? "asked" : "unasked"} close: ${reason}`)
  // In the iPhone app each one also goes to the Mac (`data/phone-kb-close-log.jsonl`), where it can be read.
  sendToMac(entry)
}

/** What a cap is, for the crash log: its name for a modifier, only "letter" or "glyph" otherwise. Never the text. */
function keyKind(key: HTMLElement): string {
  if (key.classList.contains("is-return")) return "return"
  if (key.classList.contains("is-mod") || key.classList.contains("is-space") || key.classList.contains("is-mic")) return key.getAttribute("aria-label") || "mod"
  return /^[a-z]$/i.test(key.getAttribute("aria-label") || "") ? "letter" : "glyph"
}

/** Each rendered cap's action. The deck looks it up by the cap it resolves a touch to. */
const keyPresses = new WeakMap<Element, { press: () => void; repeat: boolean }>()

type Touch = { key: HTMLElement | null; timers: number[] }

/**
 * The deck, behind a guard: a render error is noted (`deck-log.ts`) and the deck starts over closed, instead of
 * taking the whole page down with it.
 */
export class MobileKeyboard extends Component<object, { round: number }> {
  state = { round: 0 }
  static getDerivedStateFromError(): null {
    return null
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    deckError("render", Object.assign(error, { stack: `${error.stack ?? ""}\n${(info.componentStack ?? "").slice(0, 300)}` }))
    this.setState(({ round }) => ({ round: round + 1 }))
  }
  render() {
    // After a few starts in a row that all failed, stay off rather than loop.
    return this.state.round > 3 ? null : <DeckBody key={this.state.round} />
  }
}

function DeckBody() {
  // Search and Quick Add focus a field on open. They arm only when this is set,
  // and the ref runs before that focus, so iOS never opens its keyboard.
  useLayoutEffect(() => {
    markDeckMounted(document.documentElement, true)
    return () => markDeckMounted(document.documentElement, false)
  }, [])
  const [field, setField] = useState<HTMLElement | null>(null)
  const [board, setBoard] = useState<Board>("letters")
  const boardRef = useRef<Board>("letters")
  boardRef.current = board
  const [shift, setShift] = useState<ShiftMode>("off")
  const fieldRef = useRef<HTMLElement | null>(null)
  const shiftRef = useRef<ShiftMode>("off")
  const touches = useRef(new Map<number, Touch>())
  const grace = useRef(0)
  const closing = useRef(false)
  const closingTimer = useRef(0)
  const lastOutside = useRef(0)
  // When the last deck key went down. A tap off the deck soon after is a missed key, not leaving (`typingSlip`).
  const lastKey = useRef(0)
  // The key before the one going down now, so hide can tell a slip from a request (`hideIsSlip`).
  const lastKind = useRef("")
  const previous = useRef({ at: 0, kind: "" })
  const lastSlip = useRef(0)
  const refocusing = useRef(false)
  const lastShift = useRef(0)
  const deckRef = useRef<HTMLDivElement>(null)
  const [canDictate, setCanDictate] = useState(false)
  const [listening, setListening] = useState(false)
  const dictation = useRef<Dictation | null>(null)
  // What the field is called, so a copy drawn in its place is found again; what the last outside tap hit.
  const named = useRef<FieldName | null>(null)
  const outsideTarget = useRef<EventTarget | null>(null)
  // `tapKeepsField` for the last outside tap, asked at the touch. A conversation pick or a chip that removes
  // itself is gone by the blur, and a removed node has no pop-up to belong to.
  const outsideKeeps = useRef(false)
  // Why the deck is closing, set by whoever closes it. Empty at a close means no path claimed it: logged.
  const closeWhy = useRef("")
  const askedWhy = useRef("")
  const awaiting = useRef(false)
  const caretMem = useRef<CaretRange | null>(null)
  const [shield, setShield] = useState<{ top: number; left: number; width: number; height: number } | null>(null)
  const shieldTimer = useRef(0)

  const rememberCaret = () => {
    const el = fieldRef.current
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      const read = readCaret(el)
      if (read) caretMem.current = read
    }
  }

  /**
   * Put the deck away when nobody asked (the field went and did not come back, or a stray blur ran out its
   * grace). Taps where it stood are caught for a moment, so a finger already on its way to a key does not land
   * on the dialog's scrim and close the whole window. Each one is noted (`DECK_CLOSE_LOG_KEY`).
   */
  const closeUnasked = (reason: string) => {
    const deck = deckRef.current
    const rect = deck?.getBoundingClientRect()
    rememberCaret()
    closeWhy.current = reason
    noteClose(reason, named.current, closeContext())
    setField(null)
    if (!rect || rect.height === 0) return
    window.clearTimeout(shieldTimer.current)
    setShield({ top: rect.top, left: rect.left, width: rect.width, height: rect.height })
    shieldTimer.current = window.setTimeout(() => setShield(null), SHIELD_MS)
  }

  /** What was going on at a close, for the log. */
  const closeContext = (): CloseNote => ({
    board: boardRef.current,
    sinceOutsideMs: lastOutside.current ? Date.now() - lastOutside.current : -1,
    sinceKeyMs: lastKey.current ? Date.now() - lastKey.current : -1,
    outside: describe(outsideTarget.current),
    keptAtTouch: outsideKeeps.current,
    active: describe(document.activeElement),
  })

  /** The field, or the copy a re-render drew in its place (focused and armed). Null when it is really gone. */
  const recover = (): HTMLElement | null => {
    const keep = fieldRef.current
    if (keep?.isConnected) return keep
    const again = named.current ? findFieldNamed(named.current) : null
    if (!again) return null
    // Read the saved caret before focus: focusing the copy records its fresh caret (0) over it.
    const saved = caretMem.current
    refocusing.current = true
    arm(again)
    again.focus({ preventScroll: true })
    if (again instanceof HTMLInputElement || again instanceof HTMLTextAreaElement) {
      restoreCaret(again, saved)
    }
    refocusing.current = false
    fieldRef.current = again
    setField(again)
    return again
  }

  /** The field was removed. Give the page a moment to draw it again, then type into that copy or close. */
  const awaitRedraw = () => {
    // The observer and the blur can both see one removal: one wait, one close, one log line.
    if (awaiting.current) return
    awaiting.current = true
    const started = Date.now()
    const look = () => {
      if (!fieldRef.current || fieldRef.current.isConnected || recover()) {
        awaiting.current = false
        return
      }
      if (Date.now() - started < REDRAW_MS) window.setTimeout(look, 50)
      else {
        awaiting.current = false
        closeUnasked("field removed")
      }
    }
    look()
  }
  const awaitRedrawRef = useRef(awaitRedraw)
  awaitRedrawRef.current = awaitRedraw

  const holding = () => touches.current.size > 0
  const releaseAll = () => {
    for (const touch of touches.current.values()) {
      stopRepeat(touch)
      touch.key?.classList.remove("is-down")
    }
    touches.current.clear()
  }
  const clearGrace = () => {
    window.clearTimeout(grace.current)
    grace.current = 0
  }

  useEffect(() => {
    setCanDictate(isDictationAvailable())
  }, [])

  // The crash recorder, and selection handles that a dialog's scroll lock would otherwise freeze.
  useEffect(() => {
    const stopLog = installDeckLog(lastExitNotes)
    const stopHandles = installSelectionHandles()
    return () => {
      stopHandles()
      stopLog()
    }
  }, [])

  // Leaving the field (or hiding the deck) ends dictation.
  useEffect(() => {
    setDeckOpen(field != null)
    deckState(field != null, field ? fieldName(field).label || fieldName(field).tag || "" : "")
    if (field) return
    releaseAll()
    clearGrace()
    const live = dictation.current
    dictation.current = null
    if (live) void live.stop().catch(() => undefined)
  }, [field])

  // Every close is logged. One no path claimed is the bug this log hunts; one taken as asked shows a mis-hit.
  const wasOpen = useRef(false)
  useEffect(() => {
    if (field) {
      wasOpen.current = true
      closeWhy.current = ""
      return
    }
    if (!wasOpen.current) return
    wasOpen.current = false
    const why = closeWhy.current
    closeWhy.current = ""
    if (why.startsWith("asked:")) noteClose(why.slice(7), named.current, { ...closeContext(), asked: true })
    else if (!why) noteClose("no reason recorded", named.current, closeContext())
  }, [field])

  useEffect(() => {
    fieldRef.current = field
    if (field) {
      named.current = fieldName(field)
      window.clearTimeout(shieldTimer.current)
      setShield(null)
    }
  }, [field])
  useEffect(() => {
    shiftRef.current = shift
  }, [shift])

  useEffect(() => {
    if (!field) return
    setShift("off")
    setBoard(boardForKind(keyboardKind(field, field.dataset.mKbSavedMode || "")))
  }, [field])
  useEffect(() => {
    crumb(`board ${board}`)
  }, [board])

  useEffect(() => {
    const onPointer = (event: Event) => {
      const el = typingField(event.target)
      if (el) arm(el)
      const deck = deckRef.current
      const onDeck = (deck && event.target instanceof Node && deck.contains(event.target)) || onCompanion(event.target)
      if (!el && !onDeck) {
        // A thumb going for the top row that lands just above the deck, or any slip mid-typing, is not leaving.
        const point = event instanceof TouchEvent ? event.touches[0] : event instanceof PointerEvent ? event : null
        const since = lastKey.current ? Date.now() - lastKey.current : -1
        const rect = deck?.getBoundingClientRect()
        const top = rect && rect.height > 0 ? rect.top : null
        if (fieldRef.current && typingSlip(event.target, since, point ? point.clientY : null, top)) {
          lastSlip.current = Date.now()
          return
        }
        lastOutside.current = Date.now()
        outsideTarget.current = event.target
        outsideKeeps.current = tapKeepsField(event.target, fieldRef.current)
      }
    }
    // The page's own blur (a re-render, a dialog moving focus) leaves the deck
    // up. A tap on the page after that, with no field focused, puts it away.
    const onClick = (event: MouseEvent) => {
      if (!fieldRef.current || holding()) return
      if (event.target instanceof Node && deckRef.current?.contains(event.target)) return
      // A cap a board swap took away (123, ABC) is no longer in the deck, but the click is still the deck's.
      if (event.target instanceof Node && !event.target.isConnected) return
      if (onCompanion(event.target)) return
      if (typingField(event.target) || typingField(document.activeElement)) return
      // Only a click that a touch outside the deck began puts it away. iOS can send a click no touch on the
      // page began (a touch the deck could not cancel mid-scroll); that one is not the person leaving.
      if (Date.now() - lastOutside.current > OUTSIDE_MS) return
      if (outsideTarget.current instanceof Node && event.target instanceof Node && !outsideTarget.current.contains(event.target) && !event.target.contains(outsideTarget.current)) return
      // A key or text beside the field in the same pop-up: the blur handler gives the field its focus back.
      if (tapKeepsField(event.target, fieldRef.current)) return
      rememberCaret()
      closeWhy.current = "tapped the page"
      noteClose("tapped the page", named.current, closeContext())
      setField(null)
    }
    const onFocusIn = (event: FocusEvent) => {
      const el = typingField(event.target)
      if (!el) return
      clearGrace()
      const ready = el.dataset.mKbArmed === "1" && el.getAttribute("inputmode") === "none"
      arm(el)
      setField(el)
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        const read = readCaret(el)
        if (read) caretMem.current = read
      }
      // A tap arms inputmode before focus, so iOS never opens its keyboard.
      // A script focus can still summon it. Blur and focus once, after this
      // event, so the mode sticks. Desktop has no system keyboard to drop.
      if (!ready && !refocusing.current && iosWebKit()) {
        queueMicrotask(() => {
          if (document.activeElement !== el) return
          refocusing.current = true
          el.blur()
          el.focus()
          refocusing.current = false
        })
      }
    }
    const onFocusOut = (event: FocusEvent) => {
      if (refocusing.current) return
      const previous = event.target instanceof HTMLElement ? event.target : null
      const to = event.relatedTarget instanceof HTMLElement ? typingField(event.relatedTarget) : null
      if (!closing.current && holding() && fieldRef.current && !to) {
        const keep = fieldRef.current
        refocusing.current = true
        arm(keep)
        keep.focus()
        refocusing.current = false
        return
      }
      const asked = closing.current
      closing.current = false
      window.clearTimeout(closingTimer.current)
      window.setTimeout(() => {
        // The iPhone app keeps fields armed; a browser gets its own keyboard back.
        if (previous && document.activeElement !== previous && !iosWebKit()) disarm(previous)
        if (holding() || refocusing.current) return
        if (typingField(document.activeElement)) return
        if (asked) {
          closeWhy.current = `asked: ${askedWhy.current || "return or hide"}`
          setField(null)
          return
        }
        // A re-render took the field away: type on in the copy it draws, or close once it does not.
        if (!fieldRef.current?.isConnected) {
          awaitRedrawRef.current()
          return
        }
        // A slip mid-typing took the focus: the deck stays and the field gets it back at once.
        if (Date.now() - lastSlip.current < OUTSIDE_MS && Date.now() - lastSlip.current <= Date.now() - lastOutside.current) {
          const keep = fieldRef.current
          window.setTimeout(() => {
            if (!keep.isConnected || typingField(document.activeElement) || fieldRef.current !== keep) return
            refocusing.current = true
            arm(keep)
            keep.focus({ preventScroll: true })
            refocusing.current = false
          }, 0)
          return
        }
        // Not the user's doing: keep the deck. The next key brings the field back.
        if (Date.now() - lastOutside.current > OUTSIDE_MS) return
        // Send, a quick command, an answer chip beside the field: the deck stays and the field gets focus back.
        const target = outsideTarget.current
        const keeps = target instanceof Node && target.isConnected ? tapKeepsField(target, fieldRef.current) : outsideKeeps.current
        if (keeps) {
          const keep = fieldRef.current
          window.setTimeout(() => {
            if (!keep.isConnected || typingField(document.activeElement) || fieldRef.current !== keep) return
            refocusing.current = true
            arm(keep)
            keep.focus({ preventScroll: true })
            refocusing.current = false
          }, 0)
          return
        }
        clearGrace()
        grace.current = window.setTimeout(() => {
          grace.current = 0
          if (!typingField(document.activeElement)) closeUnasked("left the field")
        }, GRACE_MS)
      }, 0)
    }
    // Arm fields as they arrive, so a script focus never opens the system keyboard.
    let watcher: MutationObserver | null = null
    if (iosWebKit()) {
      for (const el of typingFieldsIn(document.body)) arm(el)
      watcher = new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node instanceof Element) for (const el of typingFieldsIn(node)) arm(el)
          }
        }
        // A focused field removed by a re-render fires no blur in WebKit or Chromium. Find its new copy.
        if (fieldRef.current && !fieldRef.current.isConnected) awaitRedrawRef.current()
      })
      watcher.observe(document.body, { childList: true, subtree: true })
    }
    document.addEventListener("pointerdown", onPointer, true)
    document.addEventListener("touchstart", onPointer, true)
    document.addEventListener("click", onClick, true)
    document.addEventListener("focusin", onFocusIn)
    document.addEventListener("focusout", onFocusOut)
    return () => {
      watcher?.disconnect()
      document.removeEventListener("pointerdown", onPointer, true)
      document.removeEventListener("touchstart", onPointer, true)
      document.removeEventListener("click", onClick, true)
      window.clearTimeout(closingTimer.current)
      document.removeEventListener("focusin", onFocusIn)
      document.removeEventListener("focusout", onFocusOut)
    }
  }, [])

  useEffect(() => {
    const deck = deckRef.current
    if (!field || !deck) return
    const height = deck.getBoundingClientRect().height
    document.documentElement.style.setProperty("--m-keyboard-h", `${height}px`)
    document.documentElement.classList.add("m-keyboard-open")
    revealField(field, height)
    return () => {
      document.documentElement.classList.remove("m-keyboard-open")
      document.documentElement.style.removeProperty("--m-keyboard-h")
    }
  }, [field, board])

  useEffect(() => {
    if (!field) return
    const onSelect = () => {
      if (document.activeElement === field) rememberCaret()
    }
    document.addEventListener("selectionchange", onSelect)
    return () => document.removeEventListener("selectionchange", onSelect)
  }, [field])

  // iOS ignores preventDefault on pointerdown: the tap still moves focus (the
  // field blurs, the deck collapses) and a click lands on whatever is behind
  // the deck, especially after hide or a board swap. Cancelling touchstart and
  // mousedown stops both; pointer events still reach the keys.
  useEffect(() => {
    const deck = deckRef.current
    if (!field || !deck) return
    const stop = (event: Event) => {
      if (event.cancelable) event.preventDefault()
    }
    const swallow = (event: Event) => {
      event.preventDefault()
      event.stopPropagation()
    }
    // iOS starts Web Audio only in `touchend`; the first deck tap in BIM chat wakes the key sound.
    const wake = () => {
      if (foleyHere()) unlockFoley()
    }
    deck.addEventListener("touchstart", stop, { passive: false })
    deck.addEventListener("touchend", wake)
    deck.addEventListener("mousedown", stop)
    deck.addEventListener("click", swallow)
    return () => {
      deck.removeEventListener("touchend", wake)
      deck.removeEventListener("touchstart", stop)
      deck.removeEventListener("mousedown", stop)
      deck.removeEventListener("click", swallow)
    }
  }, [field])

  if (typeof document === "undefined") return null
  if (!field) {
    if (!shield) return null
    // A tap meant for a key: caught here, and it brings the field (or the copy drawn in its place) back.
    const back = (event: ReactPointerEvent<HTMLDivElement>) => {
      event.preventDefault()
      event.stopPropagation()
      recover()
    }
    return createPortal(
      <DismissableLayerBranch
        className="m-keyboard-shield"
        aria-hidden="true"
        style={{ position: "fixed", top: shield.top, left: shield.left, width: shield.width, height: shield.height, pointerEvents: "auto" }}
        onPointerDown={back}
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
        }}
      />,
      document.body,
    )
  }

  const kind = keyboardKind(field, field.dataset.mKbSavedMode || "")
  const ret = returnKey(field)
  const cap = shift !== "off" || autoCap(field)
  const typeGlyph = (glyph: string) => {
    const el = fieldRef.current
    if (!el) return
    insertText(el, glyph)
    rememberCaret()
  }
  const typeLetter = (letter: string) => {
    const el = fieldRef.current
    if (!el) return
    insertText(el, letterGlyph(letter, shiftRef.current, autoCap(el)))
    setShift((mode) => afterLetter(mode))
    rememberCaret()
  }
  const onShift = () => {
    const now = Date.now()
    const quick = now - lastShift.current < SHIFT_GAP_MS
    lastShift.current = now
    setShift((mode) => cycleShift(mode, quick))
  }
  /** A key tap brings a blurred field back before it types. */
  const revive = () => {
    clearGrace()
    if (fieldRef.current && !fieldRef.current.isConnected) {
      if (!recover()) awaitRedrawRef.current()
      return
    }
    const keep = fieldRef.current
    if (!keep?.isConnected || document.activeElement === keep) return
    refocusing.current = true
    arm(keep)
    keep.focus({ preventScroll: true })
    refocusing.current = false
  }
  const onDeckDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    // A popup (Radix) hears pointerdown on `document`. For touch it waits for a
    // click, which this deck swallows, then judges the tapped node. If the deck
    // has re-rendered or closed by then the node is gone, and the popup reads
    // the tap as outside and closes. Deck taps never reach `document`.
    event.stopPropagation()
    const deckEl = deckRef.current
    if (!deckEl) return
    // A primary pointer means no other finger is down; drop any lift that never came.
    if (event.isPrimary) releaseAll()
    const touch: Touch = { key: keyAt(deckEl, event.target, event.clientX, event.clientY), timers: [] }
    touches.current.set(event.pointerId, touch)
    previous.current = { at: lastKey.current, kind: lastKind.current }
    lastKey.current = Date.now()
    lastKind.current = touch.key ? keyKind(touch.key) : ""
    revive()
    const key = touch.key
    const handle = key ? keyPresses.get(key) : undefined
    if (!key || !handle) return
    key.classList.add("is-down")
    // In BIM chat the deck's keys click like the console's (`lib/key-foley.ts`); everywhere else it stays quiet.
    if (foleyHere()) guarded("key sound", () => keyDown(key.classList.contains("is-return") ? 1.25 : 1))
    crumb(`key ${keyKind(key)}`)
    // A key that throws is noted and the deck carries on (`deck-log.ts`).
    guarded(`key ${keyKind(key)}`, handle.press)
    if (!handle.repeat) return
    touch.timers.push(
      window.setTimeout(() => {
        touch.timers.push(window.setInterval(() => guarded("key repeat", () => keyPresses.get(key)?.press()), REPEAT_MS))
      }, REPEAT_WAIT_MS),
    )
  }
  const onDeckUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const id = event.pointerId
    const touch = touches.current.get(id)
    if (!touch) return
    stopRepeat(touch)
    touch.key?.classList.remove("is-down")
    if (touch.key && foleyHere()) keyUp()
    window.setTimeout(() => {
      if (touches.current.get(id) === touch) touches.current.delete(id)
    }, LIFT_MS)
  }
  const finish = (why: string) => {
    askedWhy.current = why
    closing.current = true
    window.clearTimeout(closingTimer.current)
    closingTimer.current = window.setTimeout(() => {
      closing.current = false
    }, CLOSING_MS)
    releaseAll()
  }
  const onReturn = () => {
    const el = fieldRef.current
    if (!el) return
    const action = returnKey(el).action
    // Only a return that blurs the field is a request to close. A submit keeps
    // the field (a chat box), so it must not leave the next blur marked "asked".
    if (action === "blur") finish("return")
    runReturn(el, action)
  }
  const onMic = async () => {
    if (listening || dictation.current) {
      const live = dictation.current
      dictation.current = null
      setListening(false)
      crumb("mic stop")
      await live?.stop().catch((error: unknown) => deckError("mic stop", error))
      return
    }
    const before = previous.current
    if (micIsSlip(before.at ? Date.now() - before.at : -1, before.kind)) {
      crumb("mic ignored mid-typing")
      return
    }
    const el = fieldRef.current
    if (!el) return
    const live = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
    const { start, lead } = dictationAnchor(el)
    let written = 0
    const write = (words: string) => {
      const target = fieldRef.current
      if (!target || target !== el) return
      // An empty report must not erase words already written (stop can send one).
      if (!words && written > 0) return
      const text = words ? lead + words : ""
      spliceText(target, start, written, text)
      written = text.length
    }
    setListening(true)
    crumb("mic start")
    try {
      const session = await startDictation(
        (words) => {
          if (live) write(words)
        },
        () => {
          crumb("mic ended")
          dictation.current = null
          setListening(false)
        },
      )
      // A contenteditable cannot be rewritten in place; it gets the final words once.
      dictation.current = live
        ? session
        : {
            stop: async () => {
              const words = await session.stop()
              if (words && fieldRef.current === el) insertText(el, lead + words)
              return words
            },
          }
    } catch (error) {
      deckError("mic start", error)
      setListening(false)
    }
  }
  const onHide = () => {
    const before = previous.current
    if (hideIsSlip(before.at ? Date.now() - before.at : -1, before.kind)) {
      crumb("hide ignored mid-typing")
      return
    }
    finish("hide key")
    fieldRef.current?.blur()
  }

  const deck = (
    <DismissableLayerBranch
      ref={deckRef}
      className={`m-keyboard ${chakraPetchFace}`}
      role="group"
      aria-label="Keyboard"
      style={{ pointerEvents: "auto" }}
      onPointerDown={onDeckDown}
      onPointerUp={onDeckUp}
      onPointerCancel={onDeckUp}
    >
      {board === "pad" ? (
        <Pad
          decimal={kind === "decimal"}
          returnLabel={ret.label}
          onGlyph={typeGlyph}
          onDelete={() => fieldRef.current && backspace(fieldRef.current)}
          onLetters={() => setBoard("letters")}
          onReturn={onReturn}
          onHide={onHide}
        />
      ) : board === "letters" ? (
        <LetterBoard
          cap={cap}
          shift={shift}
          kind={kind}
          returnLabel={ret.label}
          onLetter={typeLetter}
          onGlyph={typeGlyph}
          onShift={onShift}
          onDelete={() => fieldRef.current && backspace(fieldRef.current)}
          onNumbers={() => setBoard("numbers")}
          onMic={canDictate ? () => void onMic() : undefined}
          listening={listening}
          onReturn={onReturn}
          onHide={onHide}
        />
      ) : (
        <SymbolBoard
          symbols={board === "symbols"}
          returnLabel={ret.label}
          onGlyph={typeGlyph}
          onDelete={() => fieldRef.current && backspace(fieldRef.current)}
          onLetters={() => setBoard("letters")}
          onToggle={() => setBoard(board === "symbols" ? "numbers" : "symbols")}
          onReturn={onReturn}
          onHide={onHide}
        />
      )}
    </DismissableLayerBranch>
  )

  return createPortal(
    <>
      {deck}
      <TextMenu field={field} />
    </>,
    document.body,
  )
}

function iosWebKit(): boolean {
  return typeof navigator !== "undefined" && /iPhone|iPad|iPod/i.test(navigator.userAgent)
}

/** The cap under the touch, else the nearest cap: the deck has no dead gaps. */
function keyAt(deck: HTMLElement, target: EventTarget | null, x: number, y: number): HTMLElement | null {
  const hit = target instanceof Element ? target.closest<HTMLElement>("button.m-kb-key") : null
  if (hit && deck.contains(hit)) return hit
  const keys = [...deck.querySelectorAll<HTMLElement>("button.m-kb-key")]
  return keys[nearestKey(keys.map((key) => key.getBoundingClientRect()), x, y)] ?? null
}

function stopRepeat(touch: Touch) {
  for (const id of touch.timers) window.clearTimeout(id)
  touch.timers = []
}

function arm(el: HTMLElement) {
  armForDeck(el)
}

function disarm(el: HTMLElement) {
  if (el.dataset.mKbArmed !== "1") return
  const saved = el.dataset.mKbSavedMode ?? ""
  if (saved) el.setAttribute("inputmode", saved)
  else el.removeAttribute("inputmode")
  delete el.dataset.mKbArmed
  delete el.dataset.mKbSavedMode
}

function Key({
  label,
  name,
  className,
  pressed,
  repeat,
  onPress,
}: {
  label: ReactNode
  name: string
  className?: string
  pressed?: boolean
  repeat?: boolean
  onPress: () => void
}) {
  const ref = useRef<HTMLButtonElement>(null)
  // The deck presses this cap; keep its latest action on the element.
  useLayoutEffect(() => {
    if (ref.current) keyPresses.set(ref.current, { press: onPress, repeat: !!repeat })
  })
  return (
    <button
      ref={ref}
      type="button"
      data-no95
      tabIndex={-1}
      className={className ? `m-kb-key ${className}` : "m-kb-key"}
      aria-label={name}
      aria-pressed={pressed}
    >
      {label}
    </button>
  )
}

/** The iOS shift glyph: an outline arrow at rest, filled once shift is on, and a bar under it for caps lock. */
function ShiftArrow({ mode }: { mode: ShiftMode }) {
  return (
    <svg className="m-kb-shift" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
      <path
        d="M12 3.5 3.5 12.5H8v5h8v-5h4.5z"
        fill={mode === "off" ? "none" : "currentColor"}
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      {mode === "lock" ? <rect x="8" y="19.6" width="8" height="2.2" rx="0.6" fill="currentColor" /> : null}
    </svg>
  )
}

function LetterBoard({
  cap,
  shift,
  kind,
  returnLabel,
  onLetter,
  onGlyph,
  onShift,
  onDelete,
  onNumbers,
  onMic,
  listening,
  onReturn,
  onHide,
}: {
  cap: boolean
  shift: ShiftMode
  kind: string
  returnLabel: string
  onLetter: (letter: string) => void
  onGlyph: (glyph: string) => void
  onShift: () => void
  onDelete: () => void
  onNumbers: () => void
  onMic?: () => void
  listening: boolean
  onReturn: () => void
  onHide: () => void
}) {
  return (
    <>
      {LETTERS.slice(0, 2).map((row, index) => (
        <div key={row.join()} className={index === 1 ? "m-kb-row m-kb-row-inset" : "m-kb-row"}>
          {row.map((letter) => (
            <Key key={letter} label={letterGlyph(letter, cap ? "once" : "off", false)} name={letter} onPress={() => onLetter(letter)} />
          ))}
        </div>
      ))}
      <div className="m-kb-row">
        <Key
          label={<ShiftArrow mode={shift} />}
          name={shift === "lock" ? "caps" : "shift"}
          className={shift === "off" ? "is-mod is-shift" : shift === "lock" ? "is-mod is-shift is-on is-lock" : "is-mod is-shift is-on"}
          pressed={shift !== "off"}
          onPress={onShift}
        />
        {LETTERS[2].map((letter) => (
          <Key key={letter} label={letterGlyph(letter, cap ? "once" : "off", false)} name={letter} onPress={() => onLetter(letter)} />
        ))}
        <Key label="delete" name="delete" className="is-mod" repeat onPress={onDelete} />
      </div>
      <div className="m-kb-row">
        {/* Mic sits at the far left and hide beside the board key, both away from space: each caught slipped taps there (close log, 2026-12-02). Both ignore a tap right after another key. */}
        {onMic ? (
          <Key
            label={listening ? <span className="m-kb-led" aria-hidden="true" /> : <Mic aria-hidden="true" />}
            name={listening ? "stop dictation" : "dictate"}
            className={listening ? "is-mod is-mic is-live" : "is-mod is-mic"}
            pressed={listening}
            onPress={onMic}
          />
        ) : null}
        <Key label="123" name="numbers" className="is-mod" onPress={onNumbers} />
        <Key label="hide" name="hide keyboard" className="is-mod" onPress={onHide} />
        {kind === "email" ? <Key label="@" name="at" onPress={() => onGlyph("@")} /> : null}
        {kind === "url" ? <Key label="/" name="slash" onPress={() => onGlyph("/")} /> : null}
        <Key label="space" name="space" className="is-space" onPress={() => onGlyph(" ")} />
        {kind === "url" ? <Key label=".com" name=".com" className="is-mod" onPress={() => onGlyph(".com")} /> : null}
        <Key label={returnLabel} name={returnLabel} className="is-mod is-return" onPress={onReturn} />
      </div>
    </>
  )
}

function SymbolBoard({
  symbols,
  returnLabel,
  onGlyph,
  onDelete,
  onLetters,
  onToggle,
  onReturn,
  onHide,
}: {
  symbols: boolean
  returnLabel: string
  onGlyph: (glyph: string) => void
  onDelete: () => void
  onLetters: () => void
  onToggle: () => void
  onReturn: () => void
  onHide: () => void
}) {
  const top = symbols ? SYMBOLS : ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"]
  const mid = symbols ? SYMBOL_MARKS : NUMBER_PUNCT
  const low = symbols ? NUMBER_MARKS : NUMBER_MARKS
  return (
    <>
      <div className="m-kb-row">
        {top.map((glyph) => (
          <Key key={glyph} label={glyph} name={glyph} onPress={() => onGlyph(glyph)} />
        ))}
      </div>
      <div className="m-kb-row">
        {mid.map((glyph) => (
          <Key key={glyph} label={glyph} name={glyph} onPress={() => onGlyph(glyph)} />
        ))}
      </div>
      <div className="m-kb-row">
        <Key label={symbols ? "123" : "#+="} name={symbols ? "numbers" : "symbols"} className="is-mod" onPress={onToggle} />
        {low.map((glyph) => (
          <Key key={glyph} label={glyph} name={glyph} onPress={() => onGlyph(glyph)} />
        ))}
        <Key label="delete" name="delete" className="is-mod" repeat onPress={onDelete} />
      </div>
      <div className="m-kb-row">
        <Key label="ABC" name="letters" className="is-mod" onPress={onLetters} />
        <Key label="hide" name="hide keyboard" className="is-mod" onPress={onHide} />
        <Key label="space" name="space" className="is-space" onPress={() => onGlyph(" ")} />
        <Key label={returnLabel} name={returnLabel} className="is-mod is-return" onPress={onReturn} />
      </div>
    </>
  )
}

function Pad({
  decimal,
  returnLabel,
  onGlyph,
  onDelete,
  onLetters,
  onReturn,
  onHide,
}: {
  decimal: boolean
  returnLabel: string
  onGlyph: (glyph: string) => void
  onDelete: () => void
  onLetters: () => void
  onReturn: () => void
  onHide: () => void
}) {
  const rows = [
    ["1", "2", "3"],
    ["4", "5", "6"],
    ["7", "8", "9"],
  ]
  return (
    <>
      {rows.map((row) => (
        <div key={row.join()} className="m-kb-row">
          {row.map((glyph) => (
            <Key key={glyph} label={glyph} name={glyph} onPress={() => onGlyph(glyph)} />
          ))}
        </div>
      ))}
      <div className="m-kb-row">
        <Key label={decimal ? "." : "+"} name={decimal ? "." : "+"} onPress={() => onGlyph(decimal ? "." : "+")} />
        <Key label="0" name="0" onPress={() => onGlyph("0")} />
        <Key label="delete" name="delete" className="is-mod" repeat onPress={onDelete} />
      </div>
      <div className="m-kb-row">
        <Key label="ABC" name="letters" className="is-mod" onPress={onLetters} />
        <Key label="hide" name="hide keyboard" className="is-mod" onPress={onHide} />
        <Key label={returnLabel} name={returnLabel} className="is-mod is-return" onPress={onReturn} />
      </div>
    </>
  )
}
