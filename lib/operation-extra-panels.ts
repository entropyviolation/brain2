/**
 * lib/operation-extra-panels.ts — Library, Deadlines, People, Shop, Lists
 *
 * These instruments are not in `OPERATION_PANEL_IDS` yet. That union stays
 * where it is so another pass can extend the grammar without a clash.
 * Their ids live in the same `panels` attribute. `workspacePanels` appends
 * the ones the canonical reader drops. Rows are Items, not a JSON blob.
 */
import {
  OPERATION_ATTR,
  canonicalOperationPanelId,
  getOperationPanel,
  resolveOperationPanels,
  type OperationAttributeSource,
  type OperationPanelId,
} from "@/lib/operation-types"

export const EXTRA_OPERATION_PANEL_IDS = ["library", "deadlines", "people", "shop", "lists"] as const

export type ExtraOperationPanelId = (typeof EXTRA_OPERATION_PANEL_IDS)[number]

export type WorkspacePanelId = OperationPanelId | ExtraOperationPanelId

export interface ExtraOperationPanelDefinition {
  id: ExtraOperationPanelId
  label: string
  description: string
  surface: "tab"
}

export const EXTRA_OPERATION_PANELS: readonly ExtraOperationPanelDefinition[] = [
  {
    id: "library",
    label: "Library",
    description:
      "Drop files (audio, image, PDF) as Items. Each file keeps a display name and a note. Not the Resources pile.",
    surface: "tab",
  },
  {
    id: "deadlines",
    label: "Deadlines",
    description: "Calendar events and dated rows for this operation. Not to-dos titled deadline.",
    surface: "tab",
  },
  {
    id: "people",
    label: "People",
    description: "People I Know on this operation, with an optional gift list for each person.",
    surface: "tab",
  },
  {
    id: "shop",
    label: "Shop",
    description:
      "Options with vendor chips, a price band, who it is for, and whether it was bought. Not the grocery list.",
    surface: "tab",
  },
  {
    id: "lists",
    label: "Lists",
    description: "Lists filed with this operation, including a folder of the same name. The items stay on those lists.",
    surface: "tab",
  },
]

const EXTRA_SET = new Set<string>(EXTRA_OPERATION_PANEL_IDS)

export function isExtraOperationPanel(id: string): id is ExtraOperationPanelId {
  return EXTRA_SET.has(id)
}

export function getExtraOperationPanel(id: string): ExtraOperationPanelDefinition | undefined {
  return EXTRA_OPERATION_PANELS.find((panel) => panel.id === id)
}

export function workspacePanelLabel(id: string): string {
  return getOperationPanel(id)?.label ?? getExtraOperationPanel(id)?.label ?? id
}

export function canonicalWorkspacePanelId(id: unknown): WorkspacePanelId | null {
  if (typeof id !== "string") return null
  const key = id.trim().toLowerCase()
  if (isExtraOperationPanel(key)) return key
  return canonicalOperationPanelId(id)
}

/**
 * Ids of these instruments stored on the operation. Unknown strings
 * are ignored. Order follows `EXTRA_OPERATION_PANEL_IDS`.
 */
export function readExtraPanelIds(value: unknown): ExtraOperationPanelId[] {
  const raw = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[,\s]+/)
      : []
  const seen = new Set<ExtraOperationPanelId>()
  for (const entry of raw) {
    if (typeof entry !== "string") continue
    const key = entry.trim().toLowerCase()
    if (isExtraOperationPanel(key)) seen.add(key)
  }
  return EXTRA_OPERATION_PANEL_IDS.filter((id) => seen.has(id))
}

/** Canonical panels, then any extra ids the canonical reader does not keep. */
export function workspacePanels(operation: OperationAttributeSource | null | undefined): WorkspacePanelId[] {
  const canonical = resolveOperationPanels(operation)
  const known = new Set<string>(canonical)
  const extras = readExtraPanelIds(operation?.attributes?.[OPERATION_ATTR.panels]).filter((id) => !known.has(id))
  return [...canonical, ...extras]
}

export function isWorkspaceTab(id: WorkspacePanelId): boolean {
  if (isExtraOperationPanel(id)) return getExtraOperationPanel(id)?.surface === "tab"
  return getOperationPanel(id)?.surface === "tab"
}

/**
 * Panel attribute that keeps Library / Deadlines / People / Shop when a
 * writer only knows the canonical ids.
 */
export function panelsAttributeWithExtras(
  storedPanels: unknown,
  canonical: readonly OperationPanelId[],
): string[] {
  const known = new Set<string>(canonical)
  const extras = readExtraPanelIds(storedPanels).filter((id) => !known.has(id))
  return extras.length ? [...canonical, ...extras] : [...canonical]
}
