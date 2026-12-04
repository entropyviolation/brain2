/**
 * components/Reviews/morning/StringListEditor.tsx — Numbered lines.
 *
 * New to-dos and gratitude. Enter can move to the next line and keep the text.
 * Each line is a one-row textarea that grows with its text, so a long line
 * wraps instead of running off the field (2026-12-03, the iPhone cut them off).
 *
 * Phone typing (2026-12-03): some iPhone keyboards send return as text, not as
 * an Enter keydown, so a line break in the text also splits the line. A pasted
 * list becomes one line per row. Add and Enter focus the new line and keep it
 * above the keyboard. Backspace on an empty line removes it. While the phone
 * keyboard is up, the lines carry `data-typing` and the ritual folds its step
 * chrome so the list gets the room (`ritual-steps.css`). Remove and Add keep the
 * keyboard open. The iPhone app's own keycap deck counts as the keyboard too
 * (`html.m-keyboard-open`), and the sheet then stands above the deck.
 */
"use client"

import { useEffect, useRef, useState, type MouseEvent, type RefObject } from "react"
import { Plus, X } from "lucide-react"

export function StringListEditor({
  values,
  onChange,
  placeholder,
  enterAdvances = false,
  max,
}: {
  values: string[]
  onChange: (next: string[]) => void
  placeholder: string
  /** Enter moves to the next line (adding one at the end) and keeps the text where it was. */
  enterAdvances?: boolean
  max?: number
}) {
  const rows = values.length ? values : [""]
  const refs = useRef<Array<HTMLTextAreaElement | null>>([])
  const [focusAt, setFocusAt] = useState<{ i: number; caret: "start" | "end" } | null>(null)
  const full = max !== undefined && rows.length >= max
  const box = useRef<HTMLDivElement | null>(null)
  const typing = usePhoneTyping(box)
  // Grow each line to its text (iOS Safari has no `field-sizing: content` yet).
  useEffect(() => {
    for (const el of refs.current) fitLine(el)
  })
  useEffect(() => {
    if (focusAt === null) return
    const el = refs.current[focusAt.i]
    if (el) {
      el.focus()
      const at = focusAt.caret === "end" ? el.value.length : 0
      el.setSelectionRange(at, at)
      keepInView(el)
    }
    setFocusAt(null)
  }, [focusAt, rows.length])
  const advance = (i: number) => {
    if (i + 1 < rows.length) return setFocusAt({ i: i + 1, caret: "end" })
    // An empty last line stays the last line: no stack of blanks.
    if (!rows[i].trim() || full) return
    onChange([...rows, ""])
    setFocusAt({ i: i + 1, caret: "start" })
  }
  /** Text with line breaks: the first part stays, each other part becomes its own line. */
  const splitInto = (i: number, text: string) => {
    const parts = text.split(/\r?\n/)
    const head = parts[0]
    const rest = parts.slice(1).map((p) => p.trim())
    const tail = rest.filter(Boolean)
    const room = max === undefined ? tail.length : Math.max(0, max - rows.length)
    const added = tail.slice(0, room)
    // A bare return (nothing after the break) acts like Enter.
    const next = [...rows.slice(0, i), head, ...added, ...rows.slice(i + 1)]
    onChange(next)
    if (added.length) setFocusAt({ i: i + added.length, caret: "end" })
    else if (enterAdvances) {
      if (i + 1 < next.length) setFocusAt({ i: i + 1, caret: "end" })
      else if (head.trim() && !full) {
        onChange([...next, ""])
        setFocusAt({ i: i + 1, caret: "start" })
      }
    }
  }
  const remove = (i: number) => {
    if (rows.length <= 1) return onChange([""])
    onChange(rows.filter((_, j) => j !== i))
  }
  return (
    <div className="mr-lines" ref={box} data-typing={typing ? "true" : undefined}>
      {rows.map((v, i) => (
        <div key={i} className="mr-line" data-filled={v.trim() ? "true" : undefined}>
          <span className="mr-line-num" aria-hidden>
            {i + 1}
          </span>
          <textarea
            rows={1}
            className="mr-line-field"
            ref={(el) => {
              refs.current[i] = el
            }}
            value={v}
            enterKeyHint={enterAdvances ? "next" : undefined}
            autoCapitalize="sentences"
            onFocus={(e) => keepInView(e.currentTarget)}
            onChange={(e) => {
              const text = e.target.value
              if (/[\r\n]/.test(text)) return splitInto(i, text)
              fitLine(e.currentTarget)
              onChange(rows.map((x, j) => (j === i ? text : x)))
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (enterAdvances && e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                advance(i)
                return
              }
              // Backspace on an empty line removes it and goes to the end of the one above.
              if (e.key === "Backspace" && !v && i > 0) {
                e.preventDefault()
                remove(i)
                setFocusAt({ i: i - 1, caret: "end" })
              }
            }}
            placeholder={placeholder}
          />
          <button
            type="button"
            className="rk-cap is-square rst-own mr-line-remove"
            aria-label={`Remove line ${i + 1}`}
            onMouseDown={keepFocus}
            onClick={() => remove(i)}
          >
            <X aria-hidden />
          </button>
        </div>
      ))}
      {!full ? (
        <button
          type="button"
          className="rk-cap rst-own justify-self-start"
          onMouseDown={keepFocus}
          onClick={() => {
            // Reuse an empty last line instead of stacking blanks.
            const last = rows.length - 1
            if (!rows[last].trim()) return setFocusAt({ i: last, caret: "start" })
            onChange([...rows, ""])
            setFocusAt({ i: rows.length, caret: "start" })
          }}
        >
          <Plus aria-hidden />
          Add
        </button>
      ) : null}
    </div>
  )
}

function fitLine(el: HTMLTextAreaElement | null) {
  if (!el) return
  el.style.height = "auto"
  el.style.height = `${el.scrollHeight + 2}px`
}

/** Keep the line clear of the phone keyboard once it has opened. */
function keepInView(el: HTMLElement) {
  window.setTimeout(() => el.scrollIntoView({ block: "nearest", behavior: "smooth" }), 250)
}

/** A tap on a key leaves the caret (and the phone keyboard) where it was. */
function keepFocus(e: MouseEvent) {
  if (e.currentTarget.closest(".mr-lines")?.contains(document.activeElement)) e.preventDefault()
}

/**
 * True while a line here has focus and the on-screen keyboard has shrunk the
 * visual viewport. Desktop windows never shrink it, so they never fold.
 * Focus leaving waits a beat, so a tap on a key lands before the layout moves.
 */
function usePhoneTyping(box: RefObject<HTMLDivElement | null>) {
  const [typing, setTyping] = useState(false)
  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null
    const el = box.current
    if (!vv || !el) return
    let timer = 0
    const check = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        const inside = el.contains(document.activeElement) && document.activeElement?.tagName === "TEXTAREA"
        // The iPhone app's keycap deck is drawn in the page and marks <html> instead.
        const deck = document.documentElement.classList.contains("m-keyboard-open")
        const keyboard = deck || window.innerHeight - vv.height > 150
        setTyping(inside && keyboard)
      }, 120)
    }
    const deckWatch = new MutationObserver(check)
    deckWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
    vv.addEventListener("resize", check)
    el.addEventListener("focusin", check)
    el.addEventListener("focusout", check)
    return () => {
      window.clearTimeout(timer)
      deckWatch.disconnect()
      vv.removeEventListener("resize", check)
      el.removeEventListener("focusin", check)
      el.removeEventListener("focusout", check)
    }
  }, [box])
  // Once the chrome folds, put the line being typed back in view.
  useEffect(() => {
    if (!typing) return
    const a = document.activeElement
    if (a instanceof HTMLElement && box.current?.contains(a)) keepInView(a)
  }, [typing, box])
  return typing
}
