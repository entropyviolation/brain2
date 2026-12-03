/**
 * components/Docs/format-menus.tsx — Font, size, and ink for the desktop page
 *
 * The font list is drawn here, one row per family in that family. The old
 * select painted every row with the selected name. A pointer down on the
 * menu does not take the selection out of the page.
 */
"use client"

import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react"
import { Check, ChevronDown, Minus, Plus } from "lucide-react"
import { GOOGLE_FONTS, ensureGoogleFontsLoaded, fontFamilyCss, isAllowedFont } from "@/lib/google-fonts"
import { DOC_FONT_SIZES } from "@/lib/doc-html"
import type { FormatScope } from "@/components/Docs/phone-format-bar"

const keep = (e: SyntheticEvent) => e.preventDefault()

const INKS = ["#111111", "#1a365d", "#7f1d1d", "#14532d", "#5b21b6"] as const
const MARKS = [
  { color: "transparent", label: "No mark" },
  { color: "#fff3a3", label: "Yellow mark" },
  { color: "#c7f0d8", label: "Green mark" },
  { color: "#d6e4ff", label: "Blue mark" },
  { color: "#f3d1dc", label: "Rose mark" },
] as const

export function FontMenu({
  font,
  disabled,
  hasSelection,
  onFont,
}: {
  font: string
  disabled?: boolean
  hasSelection: boolean
  onFont: (font: string, target: FormatScope) => void
}) {
  const [open, setOpen] = useState(false)
  const [scope, setScope] = useState<FormatScope>("selection")
  const rootRef = useRef<HTMLDivElement>(null)
  const shown = isAllowedFont(font) ? font : "Source Sans 3"

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("pointerdown", onDown)
    return () => document.removeEventListener("pointerdown", onDown)
  }, [open])

  return (
    <div className="docs-pop" ref={rootRef}>
      <button
        type="button"
        className="docs-tool docs-cap docs-font-key"
        data-no95
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Font ${shown}`}
        title="Font"
        onMouseDown={keep}
        onPointerDown={keep}
        onClick={() => {
          if (open) {
            setOpen(false)
            return
          }
          ensureGoogleFontsLoaded([...GOOGLE_FONTS])
          setScope(hasSelection ? "selection" : "doc")
          setOpen(true)
        }}
      >
        <span className="docs-font-key-name" style={{ fontFamily: fontFamilyCss(shown) }}>
          {shown}
        </span>
        <ChevronDown className="h-3 w-3" aria-hidden />
      </button>
      {open ? (
        <div className="docs-pop-panel" role="dialog" aria-label="Font" onMouseDown={keep} onPointerDown={keep}>
          <div className="docs-pop-scope" role="radiogroup" aria-label="Apply font to">
            <button type="button" role="radio" aria-checked={scope === "selection"} disabled={!hasSelection} onClick={() => setScope("selection")}>
              Selected text
            </button>
            <button type="button" role="radio" aria-checked={scope === "doc"} onClick={() => setScope("doc")}>
              Whole page
            </button>
          </div>
          <div className="docs-font-list" role="listbox" aria-label="Font">
            {GOOGLE_FONTS.map((f) => (
              <button
                key={f}
                type="button"
                role="option"
                aria-selected={f === shown}
                className="docs-font-row"
                style={{ fontFamily: fontFamilyCss(f) }}
                onClick={() => {
                  onFont(f, scope)
                  setOpen(false)
                }}
              >
                <span>{f}</span>
                {f === shown ? <Check className="h-3.5 w-3.5" aria-hidden /> : null}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}

export function SizeStepper({
  size,
  disabled,
  onSize,
}: {
  size: string
  disabled?: boolean
  onSize: (px: string) => void
}) {
  const n = Number(size) || 16
  const idx = Math.max(0, DOC_FONT_SIZES.findIndex((s) => s >= n))
  const step = (dir: -1 | 1) => {
    const next = DOC_FONT_SIZES[Math.min(DOC_FONT_SIZES.length - 1, Math.max(0, idx + dir))]
    if (next && next !== n) onSize(String(next))
  }
  return (
    <span className="docs-size" role="group" aria-label="Text size">
      <button type="button" className="docs-tool docs-cap docs-size-key" data-no95 disabled={disabled || idx <= 0} aria-label="Smaller" onMouseDown={keep} onPointerDown={keep} onClick={() => step(-1)}>
        <Minus className="h-3 w-3" />
      </button>
      <span className="docs-size-value" aria-live="polite">
        {n}
      </span>
      <button
        type="button"
        className="docs-tool docs-cap docs-size-key"
        data-no95
        disabled={disabled || idx >= DOC_FONT_SIZES.length - 1}
        aria-label="Larger"
        onMouseDown={keep}
        onPointerDown={keep}
        onClick={() => step(1)}
      >
        <Plus className="h-3 w-3" />
      </button>
    </span>
  )
}

export function InkMenu({
  disabled,
  onInk,
  onMark,
}: {
  disabled?: boolean
  onInk: (color: string) => void
  onMark: (color: string) => void
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("pointerdown", onDown)
    return () => document.removeEventListener("pointerdown", onDown)
  }, [open])
  return (
    <div className="docs-pop" ref={rootRef}>
      <button
        type="button"
        className="docs-tool docs-cap"
        data-no95
        disabled={disabled}
        aria-label="Text color and highlight"
        aria-expanded={open}
        title="Color"
        onMouseDown={keep}
        onPointerDown={keep}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="docs-ink-a" aria-hidden>
          A
        </span>
      </button>
      {open ? (
        <div className="docs-pop-panel docs-ink-panel" role="dialog" aria-label="Color" onMouseDown={keep} onPointerDown={keep}>
          <div className="docs-ink-row" role="group" aria-label="Text color">
            {INKS.map((color) => (
              <button key={color} type="button" className="docs-swatch" style={{ background: color }} aria-label={`Ink ${color}`} onClick={() => { onInk(color); setOpen(false) }} />
            ))}
          </div>
          <div className="docs-ink-row" role="group" aria-label="Highlight">
            {MARKS.map((mark) => (
              <button
                key={mark.label}
                type="button"
                className="docs-swatch docs-swatch-mark"
                style={{ background: mark.color === "transparent" ? "#fff" : mark.color }}
                aria-label={mark.label}
                onClick={() => { onMark(mark.color); setOpen(false) }}
              />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}

export function ToolKey({
  label,
  pressed,
  disabled,
  onPress,
  children,
}: {
  label: string
  pressed?: boolean
  disabled?: boolean
  onPress: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className="docs-tool docs-cap"
      data-no95
      title={label}
      aria-label={label}
      aria-pressed={pressed || undefined}
      disabled={disabled}
      onMouseDown={keep}
      onPointerDown={keep}
      onClick={onPress}
    >
      {children}
    </button>
  )
}
