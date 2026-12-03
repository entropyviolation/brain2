/**
 * components/spell-menu.tsx — App-wide right-click menu for text fields, with spelling fixes
 *
 * Desktop app only. Electron shows no menu of its own, so main (`electron/spellcheck.js`) sends each right-click
 * in a field or over selected text here: the misspelled word, the system dictionary's guesses, and which edit
 * commands apply. This draws it in the silver keycap face of the BIM line menu. A guess replaces the word in place;
 * **Learn spelling** adds it to the dictionary. The field keeps focus the whole time (the menu never takes it),
 * because the replace and the edit commands act on the focused field's selection. Arrow keys move, Enter picks,
 * Escape closes. A browser tab keeps its native menu; the iPhone app's deck draws this face too
 * (`components/Mobile/keyboard/text-menu.tsx`).
 *
 * Mounted once in `app/layout.tsx`, so BIM chat, docs, and every other field get it.
 */
"use client"

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"

type SpellAction = "replace" | "learn" | "lookUp" | "undo" | "redo" | "cut" | "copy" | "paste" | "selectAll"

export type SpellMenuPayload = {
  x: number
  y: number
  editable: boolean
  word: string
  suggestions: string[]
  selection: string
  can: { undo: boolean; redo: boolean; cut: boolean; copy: boolean; paste: boolean; selectAll: boolean }
  lookUp: boolean
}

type SpellBridge = {
  onMenu: (cb: (payload: SpellMenuPayload) => void) => () => void
  act: (action: SpellAction, arg?: string) => Promise<boolean>
}

function spellBridge(): SpellBridge | null {
  if (typeof window === "undefined") return null
  const desktop = (window as unknown as { desktop?: { spell?: SpellBridge } }).desktop
  return desktop?.spell ?? null
}

const MAC = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform || navigator.userAgent)
const MOD = MAC ? "⌘" : "Ctrl+"

export type SpellRow =
  | { kind: "item"; key: string; label: string; action: SpellAction; arg?: string; hint?: string; disabled?: boolean; guess?: boolean }
  | { kind: "rule"; key: string }
  | { kind: "note"; key: string; label: string }

/** The rows for one right-click, in menu order. Pure, so it is tested without a window. */
export function spellRows(p: SpellMenuPayload): SpellRow[] {
  const groups: SpellRow[][] = []
  if (p.word) {
    const guesses: SpellRow[] = p.suggestions.length
      ? p.suggestions.map((s, i) => ({ kind: "item", key: `g${i}`, label: s, action: "replace", arg: s, guess: true }))
      : [{ kind: "note", key: "none", label: "No guesses" }]
    groups.push(guesses)
    groups.push([{ kind: "item", key: "learn", label: "Learn spelling", action: "learn", arg: p.word }])
  }
  if (p.lookUp && (p.word || p.selection.trim())) {
    groups.push([{ kind: "item", key: "look", label: "Look up", action: "lookUp" }])
  }
  if (p.editable) {
    groups.push([
      { kind: "item", key: "undo", label: "Undo", action: "undo", hint: `${MOD}Z`, disabled: !p.can.undo },
      { kind: "item", key: "redo", label: "Redo", action: "redo", hint: MAC ? "⇧⌘Z" : "Ctrl+Y", disabled: !p.can.redo },
    ])
    groups.push([
      { kind: "item", key: "cut", label: "Cut", action: "cut", hint: `${MOD}X`, disabled: !p.can.cut },
      { kind: "item", key: "copy", label: "Copy", action: "copy", hint: `${MOD}C`, disabled: !p.can.copy },
      { kind: "item", key: "paste", label: "Paste", action: "paste", hint: `${MOD}V`, disabled: !p.can.paste },
    ])
    groups.push([{ kind: "item", key: "all", label: "Select all", action: "selectAll", hint: `${MOD}A`, disabled: !p.can.selectAll }])
  } else {
    groups.push([{ kind: "item", key: "copy", label: "Copy", action: "copy", hint: `${MOD}C`, disabled: !p.can.copy }])
  }
  return groups.flatMap((g, i) => (i ? [{ kind: "rule", key: `r${i}` } as SpellRow, ...g] : g))
}

export function SpellMenuHost() {
  const [open, setOpen] = useState<SpellMenuPayload | null>(null)
  useEffect(() => spellBridge()?.onMenu((p) => setOpen(p)), [])
  const close = useCallback(() => setOpen(null), [])
  if (!open) return null
  return <SpellMenu at={open} onClose={close} />
}

function SpellMenu({ at, onClose }: { at: SpellMenuPayload; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const rows = spellRows(at)
  const live = rows.flatMap((r, i) => (r.kind === "item" && !r.disabled ? [i] : []))
  const [hot, setHot] = useState(-1)

  const pick = useCallback(
    (row: SpellRow) => {
      if (row.kind !== "item" || row.disabled) return
      onClose()
      void spellBridge()?.act(row.action, row.arg)
    },
    [onClose],
  )

  // The field keeps focus, so keys are read on the window while the menu is up.
  useEffect(() => {
    const away = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault()
        e.stopPropagation()
        onClose()
        return
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault()
        e.stopPropagation()
        if (!live.length) return
        setHot((h) => {
          const at = live.indexOf(h)
          if (e.key === "ArrowDown") return live[at < 0 ? 0 : (at + 1) % live.length]
          return live[at <= 0 ? live.length - 1 : at - 1]
        })
        return
      }
      if (e.key === "Enter") {
        // Never let this Enter reach the field: in BIM chat it would send the line.
        e.preventDefault()
        e.stopPropagation()
        if (hot >= 0) pick(rows[hot])
        else onClose()
        return
      }
      // Any other key is typing: let it through to the field and get out of the way.
      onClose()
    }
    window.addEventListener("pointerdown", away, true)
    window.addEventListener("keydown", keys, true)
    window.addEventListener("blur", onClose)
    window.addEventListener("resize", onClose)
    window.addEventListener("wheel", onClose, { passive: true })
    return () => {
      window.removeEventListener("pointerdown", away, true)
      window.removeEventListener("keydown", keys, true)
      window.removeEventListener("blur", onClose)
      window.removeEventListener("resize", onClose)
      window.removeEventListener("wheel", onClose)
    }
  }, [onClose, live, hot, pick, rows])

  // Keep it on screen: flip up or left when it would run off the window.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const box = el.getBoundingClientRect()
    const x = at.x + box.width > window.innerWidth - 6 ? Math.max(6, at.x - box.width) : at.x
    const y = at.y + box.height > window.innerHeight - 6 ? Math.max(6, at.y - box.height) : at.y
    el.style.left = `${x}px`
    el.style.top = `${y}px`
    el.style.visibility = "visible"
  }, [at])

  return (
    <div
      ref={ref}
      className="spell-menu"
      role="menu"
      aria-label={at.word ? `Spelling: ${at.word}` : "Edit"}
      style={{ left: at.x, top: at.y, visibility: "hidden" }}
      // Never take focus from the field: replace and paste act on its selection.
      onMouseDown={(e) => e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {at.word ? (
        <p className="spell-menu-word" title="Not in the dictionary">
          <span>SPELLING</span> <b>{at.word}</b>
        </p>
      ) : null}
      {rows.map((row, i) => {
        if (row.kind === "rule") return <hr key={row.key} className="spell-menu-rule" />
        if (row.kind === "note") return <p key={row.key} className="spell-menu-note">{row.label}</p>
        return (
          <button
            key={row.key}
            data-no95
            type="button"
            role="menuitem"
            tabIndex={-1}
            disabled={row.disabled}
            className={`${row.guess ? "is-guess" : ""}${hot === i ? " is-hot" : ""}`}
            onMouseEnter={() => setHot(i)}
            onMouseLeave={() => setHot(-1)}
            onClick={() => pick(row)}
          >
            <span>{row.label}</span>
            {row.hint ? <kbd>{row.hint}</kbd> : null}
          </button>
        )
      })}
    </div>
  )
}
