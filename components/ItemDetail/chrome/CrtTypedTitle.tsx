/**
 * components/ItemDetail/chrome/CrtTypedTitle.tsx
 *
 * The item name on the fascia CRT, in DotGothic16. When an item opens, the
 * name is typed onto the glass one character at a time behind a block
 * cursor, like an old terminal printing a line; the cursor blinks a few
 * times and goes out. The real input (or text) sits underneath, invisible
 * while typing, so clicking in stops the show and edits at once.
 * Reduced motion skips the typing. Once per item id.
 */
"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"

type Phase = "typing" | "settle" | "done"

export function CrtTypedTitle({ itemId, text, children }: { itemId: string; text: string; children: ReactNode }) {
  const textRef = useRef(text)
  textRef.current = text
  const [shown, setShown] = useState(0)
  const [phase, setPhase] = useState<Phase>("done")

  useEffect(() => {
    const full = textRef.current || ""
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    if (!full || reduce) {
      setPhase("done")
      return
    }
    let n = 0
    let timer = 0
    const base = Math.max(16, Math.min(48, 1100 / full.length))
    setShown(0)
    setPhase("typing")
    const tick = () => {
      n += 1
      setShown(n)
      if (n >= full.length) {
        setPhase("settle")
        timer = window.setTimeout(() => setPhase("done"), 1300)
        return
      }
      // A space or a word end lands a beat later, like a hand on the keys.
      const ch = full[n - 1]
      const pause = ch === " " ? base * 1.8 : /[.,:;)]/.test(ch) ? base * 3 : 0
      timer = window.setTimeout(tick, base * (0.6 + Math.random() * 0.8) + pause)
    }
    timer = window.setTimeout(tick, 260)
    return () => window.clearTimeout(timer)
  }, [itemId])

  const live = phase !== "done"
  const skip = () => {
    if (live) setPhase("done")
  }

  return (
    <span
      className={`id-crt-title${phase === "typing" ? " is-typing" : ""}${live ? " is-live" : ""}`}
      onPointerDownCapture={skip}
      onFocusCapture={skip}
    >
      {children}
      {live && (
        <span className="id-crt-title-screen" aria-hidden="true">
          {(textRef.current || "").slice(0, phase === "typing" ? shown : undefined)}
          <i className={`id-crt-cursor${phase === "settle" ? " is-blink" : ""}`} />
        </span>
      )}
    </span>
  )
}
