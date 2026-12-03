/**
 * components/ItemDetail/chrome/ItemListTag.tsx
 *
 * One list this item sits on, in the Details rail of the popup and the page.
 * A squared plate: the list's color as a small lamp, the name, and a slim
 * remove segment behind a hairline. Double-click the plate opens the list.
 * Replaces the round pill with the circled ×.
 */
"use client"

import type { List } from "@/lib/types"

export function ItemListTag({
  list,
  onOpen,
  onRemove,
}: {
  list: List
  onOpen: () => void
  /** Omit to show the tag without a remove segment (page, not editing). */
  onRemove?: () => void
}) {
  return (
    <span
      className="id-list-tag"
      style={{ ["--tag-lamp" as string]: list.color || "#8a9096" }}
      title="Double-click to open this list"
      onDoubleClick={onOpen}
    >
      <i className="id-list-tag-lamp" aria-hidden="true" />
      <span className="id-list-tag-name">{list.name}</span>
      {onRemove ? (
        <button
          type="button"
          data-no95=""
          className="id-list-tag-remove"
          aria-label={`Take off ${list.name}`}
          title={`Take off ${list.name}`}
          onClick={(e) => {
            e.stopPropagation()
            onRemove()
          }}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
            <path d="M1 1 7 7M7 1 1 7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="square" />
          </svg>
        </button>
      ) : null}
    </span>
  )
}
