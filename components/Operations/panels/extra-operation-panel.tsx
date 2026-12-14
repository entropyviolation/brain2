/**
 * components/Operations/panels/extra-operation-panel.tsx
 *
 * Mounts Library, Deadlines, People, Shop, and Lists. OperationWorkspace calls
 * this when the panel id is one of those. The canonical panel switch stays
 * as it is.
 */
"use client"

import type { Task } from "@/lib/types"
import type { ExtraOperationPanelId } from "@/lib/operation-extra-panels"
import { OperationLibraryPanel } from "./OperationLibraryPanel"
import { OperationDeadlinesPanel } from "./OperationDeadlinesPanel"
import { OperationPeoplePanel } from "./OperationPeoplePanel"
import { OperationShopPanel } from "./OperationShopPanel"
import { OperationListsPanel } from "./OperationListsPanel"

export function ExtraOperationPanel({
  panelId,
  operation,
  onOpenItem,
}: {
  panelId: ExtraOperationPanelId
  operation: Task
  onOpenItem?: (id: string) => void
}) {
  switch (panelId) {
    case "library":
      return <OperationLibraryPanel operation={operation} onOpenItem={onOpenItem} />
    case "deadlines":
      return <OperationDeadlinesPanel operation={operation} onOpenItem={onOpenItem} />
    case "people":
      return <OperationPeoplePanel operation={operation} onOpenItem={onOpenItem} />
    case "shop":
      return <OperationShopPanel operation={operation} onOpenItem={onOpenItem} />
    case "lists":
      return <OperationListsPanel operation={operation} onOpenItem={onOpenItem} />
    default:
      return null
  }
}
