/**
 * components/ItemDetail/type-views/ItemTypeViewCards.tsx — Type cards on item detail
 *
 * One type stays a nameplate. Two or more are a switch: click a card and the
 * detail view uses that type's panels, capabilities, and layout. The item
 * itself does not change type. Double-click still opens the type editor.
 *
 * A card named in `opensTypeIds` (the Operation card on an operation) is also
 * a door: a click on it, when it is the only card or the one in view, calls
 * `onOpen` (the operation's detail screen in Operations).
 */
"use client"

import { useRef } from "react"
import type { ItemTypeDefinition } from "@/lib/types"

/** A door waits this long so a double-click can still open the type editor. */
const DOOR_DELAY_MS = 260

export function ItemTypeViewCards({
  types,
  activeId,
  primaryId,
  onSelect,
  onEdit,
  opensTypeIds,
  onOpen,
}: {
  types: ItemTypeDefinition[]
  activeId: string
  primaryId: string
  onSelect: (typeId: string) => void
  onEdit: (type: ItemTypeDefinition) => void
  opensTypeIds?: readonly string[]
  onOpen?: () => void
}) {
  const switching = types.length > 1
  const doorTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cancelDoor = () => {
    if (doorTimer.current) clearTimeout(doorTimer.current)
    doorTimer.current = null
  }
  return (
    <>
      {types.map((type) => {
        const id = String(type.id)
        const viewing = switching && id === activeId
        const door = Boolean(onOpen) && (opensTypeIds ?? []).includes(id)
        return (
          <button
            key={id}
            type="button"
            className={`id-type-plate${switching ? " is-switch" : ""}${viewing ? " is-view" : ""}${door ? " is-door" : ""}`}
            style={{ ["--id-type-color" as string]: type.color ?? "#cbd5e1" }}
            aria-pressed={switching ? viewing : undefined}
            title={
              door
                ? `Open this ${type.itemLabel ?? type.name.toLowerCase()} in ${type.pluralName ?? type.name}. Double-click to edit the type.`
                : switching
                  ? "Show this type's detail view. Double-click to edit the type."
                  : "Double-click to view or edit this type"
            }
            data-testid={door ? "type-card-open" : undefined}
            onClick={() => {
              if (switching && !viewing) onSelect(id)
              else if (door) {
                cancelDoor()
                doorTimer.current = setTimeout(() => {
                  doorTimer.current = null
                  onOpen?.()
                }, DOOR_DELAY_MS)
              }
            }}
            onDoubleClick={() => {
              cancelDoor()
              onEdit(type)
            }}
          >
            <span className="id-type-lamp" aria-hidden />
            {type.name}
            {id === primaryId && switching && <span className="id-type-primary">primary</span>}
          </button>
        )
      })}
    </>
  )
}
