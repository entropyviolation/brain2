/**
 * components/Mobile/keyboard/text-menu.tsx — The deck's own Cut / Copy / Paste and spelling menu.
 *
 * The keycap deck arms fields with `inputmode=none`, so iOS never spell-checks what it types, and the stock
 * edit bubble is hidden in the iPhone app (`BrainWebView` in `ios/App/App/TextPlugin.swift`). This menu takes
 * both jobs, drawn in the desk spell menu's face (`components/spell-menu.css`: silver plate, the word on a CRT strip),
 * with rows tall enough for a thumb:
 *
 * - A tap on a misspelled word offers the checker's guesses and Learn (`lib/mobile/text-bridge.ts`).
 * - A tap at the caret offers Paste, Select, Select All.
 * - A selection (long-press, double tap, Select) offers Cut, Copy, Paste, Select All; one misspelled word
 *   selected offers its guesses first.
 *
 * The strip rides on the deck (`data-m-kb-companion`), so its taps never close the deck or a pop-up behind it.
 */
"use client"

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"
import { DismissableLayerBranch } from "@radix-ui/react-dismissable-layer"
import "@/components/spell-menu.css"
import { backspace, insertText, spliceText, DECK_COMPANION_ATTR } from "@/components/Mobile/keyboard/keyboard-logic"
import { HANDLE_GAP, menuItems, menuSpot, singleWord, wordAt, type MenuItem, type Span } from "@/components/Mobile/keyboard/text-menu-logic"
import { crumb, deckError } from "@/components/Mobile/keyboard/deck-log"
import { canPaste, checkWord, copyText, learnWord, pasteText } from "@/lib/mobile/text-bridge"

/** A tap shorter than this and steadier than `TAP_SLOP` is a tap, not a press or a scroll. */
const TAP_MS = 450
const TAP_SLOP = 10
/** A selection still for this long has settled: the handles are not being dragged. */
const SETTLE_MS = 320

type Menu = { items: MenuItem[]; x: number; y: number; word: Span | null; misspelled: string | null; selected: boolean }
type Down = { x: number; y: number; at: number; focused: boolean; caret: number | null }

export function TextMenu({ field }: { field: HTMLElement }) {
  const [menu, setMenu] = useState<Menu | null>(null)
  const [spot, setSpot] = useState<{ left: number; top: number; below: boolean; arrow: number } | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const down = useRef<Down | null>(null)
  const point = useRef<{ x: number; y: number } | null>(null)
  const settle = useRef(0)
  // Each ask gets a number; a late answer to an older ask is dropped.
  const ask = useRef(0)

  useEffect(() => {
    const hide = () => {
      ask.current++
      window.clearTimeout(settle.current)
      setMenu(null)
    }

    /** Ask for the menu's keys and show it. False when there was nothing to show (a word spelled right). */
    const open = async (word: Span | null, selected: boolean, at: { x: number; y: number }): Promise<boolean> => {
      const id = ++ask.current
      const text = textOf(field)
      const picked = selected ? selectedText(field) : ""
      const spellWord = word ? text.slice(word.start, word.end) : picked ? singleWord(picked) : null
      const [spelling, paste] = await Promise.all([
        spellWord ? checkWord(spellWord) : Promise.resolve({ misspelled: false, guesses: [] }),
        canPaste(),
      ])
      if (id !== ask.current || document.activeElement !== field) return false
      if (word && !spelling.misspelled) return false
      const items = menuItems({
        selected,
        hasText: text.length > 0,
        canPaste: paste,
        guesses: spelling.misspelled ? spelling.guesses : null,
      })
      if (!items.length) return false
      const span = word ?? (spelling.misspelled ? caretOf(field) : null)
      setMenu({ items, x: at.x, y: at.y, word: span, misspelled: spelling.misspelled ? spellWord : null, selected })
      return true
    }

    const onDown = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return
      if (event.target instanceof Element && event.target.closest(".m-keyboard")) {
        hide()
        return
      }
      hide()
      if (!(event.target instanceof Node) || !field.contains(event.target)) {
        down.current = null
        return
      }
      const caret = caretOf(field)
      down.current = {
        x: event.clientX,
        y: event.clientY,
        at: Date.now(),
        focused: document.activeElement === field,
        caret: caret && caret.start === caret.end ? caret.start : null,
      }
      point.current = { x: event.clientX, y: event.clientY }
    }

    const onUp = (event: PointerEvent) => {
      const was = down.current
      down.current = null
      if (!was || !(event.target instanceof Node) || !field.contains(event.target)) return
      point.current = { x: event.clientX, y: event.clientY }
      const steady = Math.hypot(event.clientX - was.x, event.clientY - was.y) < TAP_SLOP
      if (!was.focused || !steady || Date.now() - was.at > TAP_MS) return
      const at = { x: event.clientX, y: event.clientY }
      // Let WebKit move the caret first.
      window.setTimeout(() => {
        const caret = caretOf(field)
        if (!caret || caret.start !== caret.end) return
        const text = textOf(field)
        const word = wordAt(text, caret.start)
        if (word && word.end - word.start > 1) {
          // A tap on a word: its spelling when it is wrong, else the edit keys when the tap was on the caret.
          const id = ask.current + 1
          void open(word, false, at).then((shown) => {
            if (!shown && ask.current === id && was.caret === caret.start) void open(null, false, at)
          })
          return
        }
        if (was.caret === caret.start) void open(null, false, at)
      }, 60)
    }

    const onSelection = () => {
      if (document.activeElement !== field) return
      window.clearTimeout(settle.current)
      const caret = caretOf(field)
      if (!caret || caret.start === caret.end) return
      setMenu((now) => (now && !now.word ? null : now))
      settle.current = window.setTimeout(() => {
        const again = caretOf(field)
        if (!again || again.start === again.end || down.current) return
        void open(null, true, rangePoint(field) ?? point.current ?? centerOf(field))
      }, SETTLE_MS)
    }

    const onCancel = () => {
      down.current = null
    }

    document.addEventListener("pointerdown", onDown, true)
    document.addEventListener("pointerup", onUp, true)
    document.addEventListener("pointercancel", onCancel, true)
    document.addEventListener("selectionchange", onSelection)
    field.addEventListener("selectionchange", onSelection)
    field.addEventListener("input", hide)
    field.addEventListener("blur", hide)
    window.addEventListener("scroll", hide, true)
    return () => {
      hide()
      document.removeEventListener("pointerdown", onDown, true)
      document.removeEventListener("pointerup", onUp, true)
      document.removeEventListener("pointercancel", onCancel, true)
      document.removeEventListener("selectionchange", onSelection)
      field.removeEventListener("selectionchange", onSelection)
      field.removeEventListener("input", hide)
      field.removeEventListener("blur", hide)
      window.removeEventListener("scroll", hide, true)
    }
  }, [field])

  // Place the strip once it has a size.
  useLayoutEffect(() => {
    const el = menuRef.current
    if (!menu || !el) {
      setSpot(null)
      return
    }
    const box = el.getBoundingClientRect()
    const deck = document.querySelector(".m-keyboard")?.getBoundingClientRect()
    const screen = { width: window.innerWidth, height: window.innerHeight }
    const at = menuSpot({ x: menu.x, y: menu.y }, box, screen, safeTop(), deck && deck.height > 0 ? deck.top : screen.height, menu.selected ? HANDLE_GAP : undefined)
    setSpot({ ...at, arrow: Math.min(box.width - 18, Math.max(18, menu.x - at.left)) })
  }, [menu])

  // A tap on the strip must not take focus off the field (iOS ignores preventDefault on pointerdown).
  useEffect(() => {
    const el = menuRef.current
    if (!el) return
    // Only a key's touch is held. A touch on the plate's edge or pointer may be a finger going for a selection
    // handle under it: the menu steps aside and the touch goes through to the handle.
    const stop = (event: Event) => {
      const onKey = event.target instanceof Element && event.target.closest("button")
      if (event.type === "touchstart" && !onKey) {
        setMenu(null)
        return
      }
      if (event.cancelable) event.preventDefault()
    }
    const swallow = (event: Event) => {
      event.preventDefault()
      event.stopPropagation()
    }
    el.addEventListener("touchstart", stop, { passive: false })
    el.addEventListener("mousedown", stop)
    el.addEventListener("click", swallow)
    return () => {
      el.removeEventListener("touchstart", stop)
      el.removeEventListener("mousedown", stop)
      el.removeEventListener("click", swallow)
    }
  }, [menu])

  if (!menu) return null

  const run = async (item: MenuItem) => {
    const word = menu.word
    setMenu(null)
    switch (item.action) {
      case "replace":
        if (word && item.text) replaceSpan(field, word, item.text)
        else if (item.text) insertText(field, item.text)
        return
      case "learn": {
        const text = word ? textOf(field).slice(word.start, word.end) : selectedText(field)
        await learnWord(text)
        return
      }
      case "copy":
        await copyText(selectedText(field))
        return
      case "cut": {
        const text = selectedText(field)
        await copyText(text)
        if (text) backspace(field)
        return
      }
      case "paste": {
        const text = await pasteText()
        if (text) insertText(field, text)
        return
      }
      case "select": {
        const caret = caretOf(field)
        const text = textOf(field)
        const at = caret?.start ?? text.length
        const span = wordAt(text, at) ?? wordAt(text, Math.max(0, at - 1)) ?? lastWordBefore(text, at)
        if (span) selectSpan(field, span)
        return
      }
      case "selectAll":
        selectAll(field)
        return
    }
  }

  const onKeyUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    const key = event.target instanceof Element ? event.target.closest<HTMLElement>("button[data-index]") : null
    const item = key ? menu.items[Number(key.dataset.index)] : undefined
    if (!item) return
    crumb(`menu ${item.action}`)
    void run(item).catch((error: unknown) => deckError(`menu ${item.action}`, error))
  }

  const spelling = menu.misspelled != null
  return (
    <DismissableLayerBranch
      ref={menuRef}
      className={`spell-menu m-text-menu${spot?.below ? " is-below" : ""}`}
      role="menu"
      aria-label={spelling ? `Spelling: ${menu.misspelled}` : "Edit"}
      {...{ [DECK_COMPANION_ATTR]: "" }}
      style={{
        left: spot?.left ?? 0,
        top: spot?.top ?? 0,
        visibility: spot ? "visible" : "hidden",
        ["--m-tm-arrow" as string]: `${spot?.arrow ?? 0}px`,
      }}
      onPointerDown={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
      onPointerUp={onKeyUp}
    >
      {spelling ? (
        <p className="spell-menu-word">
          <span>SPELLING</span> <b>{menu.misspelled}</b>
        </p>
      ) : null}
      {menu.items.flatMap((item, index) => {
        const key = (
          <button
            key={`${item.action}-${item.label}`}
            data-no95
            type="button"
            role="menuitem"
            data-index={index}
            className={`m-tm-key${item.action === "replace" ? " is-guess" : ""}`}
            tabIndex={-1}
          >
            <span>{item.label}</span>
          </button>
        )
        // A rule between the spelling keys and the edit keys, as on the desk.
        const prev = menu.items[index - 1]
        const turn = prev && (prev.action === "learn" || prev.action === "replace") !== (item.action === "learn" || item.action === "replace")
        return turn ? [<hr key={`rule-${index}`} className="spell-menu-rule" />, key] : [key]
      })}
    </DismissableLayerBranch>
  )
}

function plain(el: HTMLElement): el is HTMLInputElement | HTMLTextAreaElement {
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
}

function textOf(el: HTMLElement): string {
  return plain(el) ? el.value : el.textContent ?? ""
}

/** The caret or selection as offsets into `textOf`. For a contenteditable, only within one text node. */
function caretOf(el: HTMLElement): Span | null {
  if (plain(el)) {
    try {
      if (el.selectionStart == null || el.selectionEnd == null) return null
      return { start: el.selectionStart, end: el.selectionEnd }
    } catch {
      return null
    }
  }
  const sel = window.getSelection()
  if (!sel || !sel.rangeCount || !el.contains(sel.anchorNode)) return null
  const range = sel.getRangeAt(0)
  const before = document.createRange()
  before.selectNodeContents(el)
  before.setEnd(range.startContainer, range.startOffset)
  const start = before.toString().length
  return { start, end: start + range.toString().length }
}

function selectedText(el: HTMLElement): string {
  if (plain(el)) {
    const span = caretOf(el)
    return span ? el.value.slice(span.start, span.end) : ""
  }
  return window.getSelection()?.toString() ?? ""
}

/** A DOM range over `textOf` offsets in a contenteditable. */
function rangeOver(el: HTMLElement, span: Span): Range | null {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  let seen = 0
  let started = false
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0
    if (!started && span.start <= seen + length) {
      range.setStart(node, span.start - seen)
      started = true
    }
    if (started && span.end <= seen + length) {
      range.setEnd(node, span.end - seen)
      return range
    }
    seen += length
  }
  return null
}

function selectSpan(el: HTMLElement, span: Span): void {
  if (plain(el)) {
    try {
      el.setSelectionRange(span.start, span.end)
    } catch {
      /* types without a caret */
    }
    return
  }
  const range = rangeOver(el, span)
  const sel = window.getSelection()
  if (!range || !sel) return
  sel.removeAllRanges()
  sel.addRange(range)
}

function replaceSpan(el: HTMLElement, span: Span, text: string): void {
  if (plain(el)) {
    spliceText(el, span.start, span.end - span.start, text)
    return
  }
  selectSpan(el, span)
  insertText(el, text)
}

function selectAll(el: HTMLElement): void {
  if (plain(el)) {
    el.select()
    return
  }
  const range = document.createRange()
  range.selectNodeContents(el)
  const sel = window.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(range)
}

function lastWordBefore(text: string, at: number): Span | null {
  for (let i = Math.min(at, text.length) - 1; i >= 0; i--) {
    const span = wordAt(text, i)
    if (span) return span
  }
  return null
}

/** The top of a contenteditable selection, centred. Inputs and textareas give no rect for their selection. */
function rangePoint(el: HTMLElement): { x: number; y: number } | null {
  if (plain(el)) return null
  const sel = window.getSelection()
  if (!sel?.rangeCount) return null
  const rect = sel.getRangeAt(0).getBoundingClientRect()
  if (!rect.width && !rect.height) return null
  return { x: rect.left + rect.width / 2, y: rect.top }
}

function centerOf(el: HTMLElement): { x: number; y: number } {
  const rect = el.getBoundingClientRect()
  return { x: rect.left + rect.width / 2, y: rect.top }
}

let safeTopPx: number | null = null
/** `env(safe-area-inset-top)` in pixels, measured once. */
function safeTop(): number {
  if (safeTopPx != null) return safeTopPx
  const probe = document.createElement("div")
  probe.style.cssText = "position:fixed;top:0;left:0;height:env(safe-area-inset-top,0px);visibility:hidden;pointer-events:none"
  document.body.appendChild(probe)
  safeTopPx = probe.getBoundingClientRect().height
  probe.remove()
  return safeTopPx
}
