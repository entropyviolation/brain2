/**
 * components/Docs/phone-format-bar.tsx — Docs format bar for the phone
 *
 * Notion / Google Docs mobile shape: one row of keys docked on top of the
 * keyboard, sideways scroll for the rest, and an **Aa** key that opens a text
 * sheet (style, font, size) above the row. Every key cancels its own
 * pointer/mouse down, so a tap never takes focus from the page and the
 * highlighted text stays highlighted. The editor also keeps the last range,
 * for the taps that do blur (see `DocumentEditor.tsx`).
 */
"use client"

import type { CSSProperties, ReactNode, SyntheticEvent } from "react"
import {
  ALargeSmall,
  Bold,
  Check,
  Image as ImageIcon,
  IndentDecrease,
  IndentIncrease,
  Italic,
  KeyboardOff,
  Link as LinkIcon,
  List,
  ListOrdered,
  Minus,
  Plus,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  TextSelect,
  Underline,
  Undo2,
} from "lucide-react"
import { GOOGLE_FONTS, fontFamilyCss } from "@/lib/google-fonts"
import { DOC_FONT_SIZES } from "@/lib/doc-html"
import { DECK_COMPANION_ATTR, DECK_LEAVE_ATTR } from "@/components/Mobile/keyboard/keyboard-logic"

export type FormatScope = "selection" | "doc"
export type BlockStyle = "h1" | "h2" | "h3" | "p" | "blockquote"

const STYLES: { tag: BlockStyle; label: string }[] = [
  { tag: "h1", label: "Title" },
  { tag: "h2", label: "Heading" },
  { tag: "h3", label: "Subheading" },
  { tag: "p", label: "Body" },
  { tag: "blockquote", label: "Quote" },
]

/** Keep focus (and the selection) in the page on a tap. */
const keep = (e: SyntheticEvent) => e.preventDefault()

function Key({
  label,
  onPress,
  pressed,
  disabled,
  children,
  wide,
  leave,
}: {
  label: string
  onPress: () => void
  pressed?: boolean
  disabled?: boolean
  children: ReactNode
  wide?: boolean
  leave?: boolean
}) {
  return (
    <button
      type="button"
      className={wide ? "docs-pkey docs-pkey-wide" : "docs-pkey"}
      data-no95
      {...(leave ? { [DECK_LEAVE_ATTR]: "" } : {})}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onPointerDown={keep}
      onMouseDown={keep}
      onClick={onPress}
    >
      {children}
    </button>
  )
}

export interface PhoneMarks {
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  ul: boolean
  ol: boolean
}

export const NO_MARKS: PhoneMarks = { bold: false, italic: false, underline: false, strike: false, ul: false, ol: false }

export interface PhoneFormatBarProps {
  inset: number
  /** Any touch on the bar; the editor uses it to keep the bar through a blur. */
  onTouch: () => void
  blockTag: string | null
  marks: PhoneMarks
  sheetOpen: boolean
  onSheet: (open: boolean) => void
  onCommand: (command: string, value?: string) => void
  onStyle: (tag: BlockStyle) => void
  onSelectAll: () => void
  onLink: () => void
  onImage: () => void
  onDone: () => void
  /** Text sheet */
  font: string
  size: number
  scope: FormatScope
  hasSelection: boolean
  onScope: (scope: FormatScope) => void
  onFont: (font: string) => void
  onSize: (px: number) => void
}

export function PhoneFormatBar(p: PhoneFormatBarProps) {
  const sizeIdx = Math.max(0, DOC_FONT_SIZES.findIndex((n) => n >= p.size))
  const step = (dir: -1 | 1) => {
    const next = DOC_FONT_SIZES[Math.min(DOC_FONT_SIZES.length - 1, Math.max(0, sizeIdx + dir))]
    if (next) p.onSize(next)
  }

  return (
    <div
      className="docs-pbar"
      style={{ "--docs-vv-kb": `${p.inset}px` } as CSSProperties}
      data-no95
      {...{ [DECK_COMPANION_ATTR]: "" }}
      onPointerDownCapture={p.onTouch}
    >
      {p.sheetOpen ? (
        <div className="docs-psheet" role="dialog" aria-label="Text" onPointerDown={keep} onMouseDown={keep}>
          <div className="docs-psheet-head">
            <span className="docs-psheet-title">Text</span>
            <div className="docs-pseg" role="radiogroup" aria-label="Apply to">
              <button
                type="button"
                role="radio"
                aria-checked={p.scope === "selection"}
                disabled={!p.hasSelection}
                onClick={() => p.onScope("selection")}
              >
                Selected text
              </button>
              <button type="button" role="radio" aria-checked={p.scope === "doc"} onClick={() => p.onScope("doc")}>
                Whole doc
              </button>
            </div>
          </div>

          <div className="docs-pstyles" role="group" aria-label="Style">
            {STYLES.map((s) => (
              <button
                key={s.tag}
                type="button"
                className={`docs-pstyle docs-pstyle-${s.tag}`}
                aria-pressed={p.blockTag === s.tag}
                onClick={() => p.onStyle(s.tag)}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="docs-psize" role="group" aria-label="Size">
            <span className="docs-psheet-label">Size</span>
            <button type="button" className="docs-pkey" aria-label="Smaller" onClick={() => step(-1)}>
              <Minus className="h-4 w-4" />
            </button>
            <span className="docs-psize-value" aria-live="polite">
              {p.size}
            </span>
            <button type="button" className="docs-pkey" aria-label="Larger" onClick={() => step(1)}>
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <div className="docs-pfonts" role="listbox" aria-label="Font">
            {GOOGLE_FONTS.map((f) => (
              <button
                key={f}
                type="button"
                role="option"
                aria-selected={p.font === f}
                className="docs-pfont"
                style={{ fontFamily: fontFamilyCss(f) }}
                onClick={() => p.onFont(f)}
              >
                <span>{f}</span>
                {p.font === f ? <Check className="h-4 w-4" aria-hidden /> : null}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="docs-prow" role="toolbar" aria-label="Formatting">
        <div className="docs-prow-scroll">
        <Key label="Text style, font and size" pressed={p.sheetOpen} onPress={() => p.onSheet(!p.sheetOpen)}>
          <ALargeSmall className="h-5 w-5" />
        </Key>
        <Key label="Select all" onPress={p.onSelectAll}>
          <TextSelect className="h-5 w-5" />
        </Key>
        <span className="docs-pkey-sep" aria-hidden />
        <Key label="Bold" pressed={p.marks.bold} onPress={() => p.onCommand("bold")}>
          <Bold className="h-5 w-5" />
        </Key>
        <Key label="Italic" pressed={p.marks.italic} onPress={() => p.onCommand("italic")}>
          <Italic className="h-5 w-5" />
        </Key>
        <Key label="Underline" pressed={p.marks.underline} onPress={() => p.onCommand("underline")}>
          <Underline className="h-5 w-5" />
        </Key>
        <Key label="Strikethrough" pressed={p.marks.strike} onPress={() => p.onCommand("strikeThrough")}>
          <Strikethrough className="h-5 w-5" />
        </Key>
        <span className="docs-pkey-sep" aria-hidden />
        <Key label="Bulleted list" pressed={p.marks.ul} onPress={() => p.onCommand("insertUnorderedList")}>
          <List className="h-5 w-5" />
        </Key>
        <Key label="Numbered list" pressed={p.marks.ol} onPress={() => p.onCommand("insertOrderedList")}>
          <ListOrdered className="h-5 w-5" />
        </Key>
        <Key label="Outdent" onPress={() => p.onCommand("outdent")}>
          <IndentDecrease className="h-5 w-5" />
        </Key>
        <Key label="Indent" onPress={() => p.onCommand("indent")}>
          <IndentIncrease className="h-5 w-5" />
        </Key>
        <span className="docs-pkey-sep" aria-hidden />
        <Key label="Link" onPress={p.onLink}>
          <LinkIcon className="h-5 w-5" />
        </Key>
        <Key label="Image" onPress={p.onImage}>
          <ImageIcon className="h-5 w-5" />
        </Key>
        <Key label="Clear formatting" onPress={() => p.onCommand("removeFormat")}>
          <RemoveFormatting className="h-5 w-5" />
        </Key>
        <span className="docs-pkey-sep" aria-hidden />
        <Key label="Undo" onPress={() => p.onCommand("undo")}>
          <Undo2 className="h-5 w-5" />
        </Key>
        <Key label="Redo" onPress={() => p.onCommand("redo")}>
          <Redo2 className="h-5 w-5" />
        </Key>
        </div>
        <Key label="Hide keyboard" leave onPress={p.onDone}>
          <KeyboardOff className="h-5 w-5" />
        </Key>
      </div>
    </div>
  )
}
