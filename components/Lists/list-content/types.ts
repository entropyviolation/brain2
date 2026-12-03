import type React from "react"
import type { ListDisplay } from "@/lib/lists-ui-store"
import type { Task, List, Folder, ChecklistCheckboxVar, ListItemSort } from "@/lib/types"
import type { ListItemSortOption } from "@/lib/list-item-sort"
import type { ViewFeatureLead } from "./ViewFeatureBars"

/** Shared drag/select/complete handlers for all list-content display modes. */
/** One thing to add from a gallery: a description, a file, or both. */
export interface MediaDraft {
  title?: string
  file?: File
}

export interface ListContentTaskHandlers {
  tasks: Task[]
  onTaskSelect: (taskId: string) => void
  onCompleteTask: (taskId: string) => void
  onMissedOpportunity?: (taskId: string) => void
  onTaskDragStart: (e: React.DragEvent, task: Task) => void
  onDragEnd: () => void
  selectMode?: boolean
  selectedTaskIds?: string[]
  onToggleTaskSelect?: (taskId: string) => void
}

export interface ListContentDefaultProps extends ListContentTaskHandlers {
  openCategory: List | null
  categories: List[]
  /** A view feature's semantic search is on: its attribute leads, right after the name (`ViewFeatureBars.tsx`). */
  lead?: ViewFeatureLead | null
}

export interface ListContentChecklistProps extends ListContentTaskHandlers {
  /** Extra checklist ticks; undefined = Completed only. */
  checkboxVars?: ChecklistCheckboxVar[]
}

export interface ListContentIconsProps extends ListContentTaskHandlers {
  onIconPickerOpen: (taskId: string) => void
}

export interface ListContentDetailsProps extends ListContentTaskHandlers {
  openCategory: List | null
  categories: List[]
  folders: Folder[]
  openFolderAll: boolean
  currentFolder: Folder | null | undefined
}

export interface ListContentPanelProps extends ListContentTaskHandlers {
  currentDisplay: ListDisplay
  categories: List[]
  folders: Folder[]
  openCategory: List | null
  openFolderAll: boolean
  openSmart: boolean
  currentFolder: Folder | null | undefined
  /** Global All Items (All \ All Items), not a per-folder All list. */
  isRootAll?: boolean
  itemLabel: string
  openIconKey: string
  folderAllUncategorizedOnly: Record<string, boolean>
  onFolderAllUncategorizedOnlyChange: (folderId: string, checked: boolean) => void
  /** List ids hidden in this folder's All Items view (empty = all shown). */
  folderAllHiddenListIds: Record<string, string[]>
  folderAllHideUncategorized?: Record<string, boolean>
  /** Folder ids hidden in the global All Items view (empty = all shown). Checkboxes live in the inspector. */
  globalAllHiddenFolderIds?: string[]
  globalAllUncategorizedOnly?: boolean
  onGlobalAllUncategorizedOnlyChange?: (checked: boolean) => void
  globalAllHideUncategorized?: boolean
  addingTaskToTarget: string | null
  openTargetKeyValue: string
  onAddTask: (description: string) => void
  /** Photo / Document galleries: add items from dropped or chosen files. */
  onAddMedia?: (drafts: MediaDraft[]) => void | Promise<void>
  onCancelAddTask: () => void
  onShowAddTask: () => void
  showBulkAdd: boolean
  onBulkAdd: (text: string) => void
  onShowBulkAdd: (show: boolean) => void
  onBulkAddCancel: () => void
  onIconPickerOpen: (taskId: string) => void
  /** Hide Add / Bulk add on period To Do smart lists. Archive lists are real lists. */
  allowAdd?: boolean
  /** This list opted into Sent this week. Shows a quiet Show sent control. */
  sentThisWeek?: boolean
  showSent?: boolean
  onShowSentChange?: (show: boolean) => void
  /** Icons display: velvet free-drag desktop. Off keeps the wrapping flex grid. */
  iconsDesktop?: boolean
  /** Bumps when the toolbar asks list desktop to pack with the velvet grid. */
  listOrganizeEpoch?: number
  /** Bumps when the toolbar asks list desktop to pile up. */
  listPileEpoch?: number
  /** Bumps when the toolbar asks Gravity Reset (restore snapshot + turn off). */
  listGravityResetEpoch?: number
  /** Bumps when the toolbar asks Skip to stable (settle field; Gravity stays on). */
  listGravitySettleEpoch?: number
  /** Default view row order (rows arrive already sorted). Unset = custom order. */
  sort?: ListItemSort
  /** Keys the Sort control offers (built-ins + this list's attributes). No control when absent. */
  sortOptions?: ListItemSortOption[]
  onSortChange?: (sort: ListItemSort | undefined) => void
  /** Active caption search. Rows arrive filtered; only the empty message reads it. */
  searchQuery?: string
}
