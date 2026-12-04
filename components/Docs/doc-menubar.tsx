/**
 * components/Docs/doc-menubar.tsx — File / Edit / View / Insert / Format / Page
 *
 * The full-screen editor's menu row, Google Docs shape. Each menu title is a
 * silver keycap; its list drops under it. A pointer down anywhere in the row
 * or a list does not take the selection out of the page. While one list is
 * open, moving to another title opens that one. Escape or a click outside
 * closes it. `DocMenuKey` is one such key on its own (Export, More).
 */
"use client"

import { useEffect, useRef, useState, type ReactNode, type RefObject, type SyntheticEvent } from "react"
import { Check } from "lucide-react"

export type MenuEntry =
  | {
      label: string
      /** Key hint on the right, e.g. "⌘B". */
      hint?: string
      /** Shows a check (a radio choice or a switch that is on). */
      checked?: boolean
      disabled?: boolean
      run: () => void
    }
  | "sep"

export interface Menu {
  label: string
  items: MenuEntry[]
}

const keep = (e: SyntheticEvent) => e.preventDefault()

/** Closes an open list on Escape or a pointer down outside `rootRef`. */
function useCloseOutside(isOpen: boolean, close: () => void, rootRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!isOpen) return
    const onDown = (e: PointerEvent) => {
      if (rootRef.current?.contains(e.target as Node)) return
      close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close()
    }
    document.addEventListener("pointerdown", onDown, true)
    window.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("pointerdown", onDown, true)
      window.removeEventListener("keydown", onKey)
    }
  }, [isOpen, close, rootRef])
}

function MenuRows({ label, items, onPick }: { label: string; items: readonly MenuEntry[]; onPick: () => void }) {
  return (
    <div className="docs-menu-panel" role="menu" aria-label={label} onPointerDown={keep}>
      {items.map((item, i) =>
        item === "sep" ? (
          <div key={`sep-${i}`} className="docs-menu-sep" role="separator" />
        ) : (
          <button
            key={item.label}
            type="button"
            className="docs-menu-row"
            data-no95
            role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
            aria-checked={item.checked === undefined ? undefined : item.checked}
            disabled={item.disabled}
            onClick={() => {
              onPick()
              item.run()
            }}
          >
            <span className="docs-menu-check" aria-hidden>
              {item.checked ? <Check className="h-3.5 w-3.5" /> : null}
            </span>
            <span className="docs-menu-label">{item.label}</span>
            {item.hint ? <span className="docs-menu-hint">{item.hint}</span> : null}
          </button>
        ),
      )}
    </div>
  )
}

/**
 * One keycap that drops a list: Export in the Docs toolbar, Insert and More in
 * the format bar. Same list as the full-screen menus; the page keeps its
 * selection while it is open.
 */
export function DocMenuKey({
  label,
  items,
  className,
  title,
  align = "left",
  children,
}: {
  label: string
  items: readonly MenuEntry[]
  /** The key's classes (it is a keycap either way). */
  className: string
  title?: string
  /** "right" drops the list from the key's right edge. */
  align?: "left" | "right"
  /** The key's face; defaults to the label. */
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const close = useRef(() => setOpen(false)).current
  useCloseOutside(open, close, rootRef)
  return (
    <div className={align === "right" ? "docs-menu is-right" : "docs-menu"} ref={rootRef} onMouseDown={keep}>
      <button
        type="button"
        className={className}
        data-no95
        aria-haspopup="menu"
        aria-expanded={open}
        aria-pressed={open || undefined}
        title={title ?? label}
        onPointerDown={keep}
        onClick={() => setOpen((o) => !o)}
      >
        {children ?? label}
      </button>
      {open ? <MenuRows label={label} items={items} onPick={close} /> : null}
    </div>
  )
}

export function DocMenubar({ menus }: { menus: readonly Menu[] }) {
  const [open, setOpen] = useState<number | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const close = useRef(() => setOpen(null)).current
  useCloseOutside(open !== null, close, rootRef)

  return (
    <div className="docs-menubar-row" role="menubar" aria-label="Document menus" ref={rootRef} onMouseDown={keep}>
      {menus.map((menu, index) => (
        <div key={menu.label} className="docs-menu">
          <button
            type="button"
            className="docs-tool docs-cap docs-menu-key"
            data-no95
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={open === index}
            aria-pressed={open === index || undefined}
            onPointerDown={keep}
            onClick={() => setOpen((o) => (o === index ? null : index))}
            onMouseEnter={() => setOpen((o) => (o === null ? o : index))}
          >
            {menu.label}
          </button>
          {open === index ? <MenuRows label={menu.label} items={menu.items} onPick={close} /> : null}
        </div>
      ))}
    </div>
  )
}
