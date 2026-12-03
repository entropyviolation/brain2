"use client"

import { ListsHelperKey } from "./ListsHelperKey"
import type { FolderView } from "@/lib/lists-ui-store"
import type { ListDisplayMode } from "@/lib/types"
import type { OpenTarget } from "@/components/Lists/types"
import { ToolbarSearch } from "./ToolbarSearch"
import { ViewModeControls } from "./ViewModeControls"
import { ROOT_ALL_FOLDER_ID } from "@/components/Lists/constants"
import { GLOBAL_ALL_ITEMS_LIST_ID, folderAllItemsCategoryId } from "@/lib/folder-all-items"

/** The list the BIMBY key opens on: a plain list, or a folder's (or Home's) All Items list. */
function bimbyListId(t: OpenTarget): string | undefined {
  if (t?.type === "category") return t.id
  if (t?.type === "folder-all") return t.folderId === ROOT_ALL_FOLDER_ID ? GLOBAL_ALL_ITEMS_LIST_ID : folderAllItemsCategoryId(t.folderId)
  return undefined
}

export interface ListsToolbarProps {
  openTarget: OpenTarget
  isHome: boolean
  isAll: boolean
  searchResetKey: number
  searchActive: boolean
  selectMode: boolean
  folderView: FolderView
  currentDisplay: import("@/lib/lists-ui-store").ListDisplay
  location: string
  entryKeys: string[]
  enabledDisplays?: ListDisplayMode[]
  onUp: () => void
  onNewList: () => void
  onNewFolder: () => void
  onImport: () => void
  onSettings: () => void
  onToggleSelect: () => void
  onSearchChange: (value: string) => void
  onClearSearch: () => void
  onFolderViewChange: (view: FolderView) => void
  onListDisplayChange: (key: string, display: import("@/lib/lists-ui-store").ListDisplay) => void
  onAutoOrganize: () => void
  listIconsDesktop?: boolean
  onListDesktopOrganize?: () => void
  onPileUp?: () => void
  listIconsGravity?: boolean
  onListIconsGravityChange?: (on: boolean) => void
  onGravityReset?: () => void
  onGravitySettle?: () => void
  onGravitySettings?: () => void
}

export function ListsToolbar({
  openTarget,
  isHome,
  isAll,
  searchResetKey,
  searchActive,
  selectMode,
  folderView,
  currentDisplay,
  location,
  entryKeys,
  enabledDisplays,
  onUp,
  onNewList,
  onNewFolder,
  onImport,
  onSettings,
  onToggleSelect,
  onSearchChange,
  onClearSearch,
  onFolderViewChange,
  onListDisplayChange,
  onAutoOrganize,
  listIconsDesktop,
  onListDesktopOrganize,
  onPileUp,
  listIconsGravity,
  onListIconsGravityChange,
  onGravityReset,
  onGravitySettle,
  onGravitySettings,
}: ListsToolbarProps) {
  return (
    <div className="fm-toolbar-stack">
      <div className="fm-toolbar">
        <button className="fm-btn fm-btn-sm" disabled={!openTarget && (isHome || isAll)} onClick={onUp}>
          ↑ Up
        </button>
        <div className="fm-toolbar-sep" role="separator" aria-label="New" />
        <button className="fm-btn fm-btn-sm fm-cap-seafoam" onClick={onNewList}>
          New List
        </button>
        <button className="fm-btn fm-btn-sm fm-cap-cornflower" onClick={onNewFolder}>
          New Folder
        </button>
        <button className="fm-btn fm-btn-sm fm-cap-mod fm-import-sheet" onClick={onImport} title="New list from a JSON, CSV, TSV, or Excel file">
          Import
        </button>
        <div className="fm-toolbar-sep" role="separator" />
        <button className="fm-btn fm-btn-sm fm-cap-mod" onClick={onSettings}>
          Settings
        </button>
        <button className={`fm-btn fm-btn-sm${selectMode ? " active" : ""}`} onClick={onToggleSelect}>
          {selectMode ? "Cancel Select" : "Select"}
        </button>
        <ListsHelperKey listId={bimbyListId(openTarget)} />
        <div className="fm-toolbar-spacer" />
        <ToolbarSearch resetKey={searchResetKey} onChange={onSearchChange} />
        {searchActive && (
          <button className="fm-btn fm-btn-sm" onClick={onClearSearch}>
            Clear
          </button>
        )}
      </div>
      <div className="fm-toolbar fm-toolbar-modes">
        <ViewModeControls
          openTarget={openTarget}
          folderView={folderView}
          currentDisplay={currentDisplay}
          location={location}
          entryKeys={entryKeys}
          enabledDisplays={enabledDisplays}
          onFolderViewChange={onFolderViewChange}
          onListDisplayChange={onListDisplayChange}
          onAutoOrganize={onAutoOrganize}
          listIconsDesktop={listIconsDesktop}
          onListDesktopOrganize={onListDesktopOrganize}
          onPileUp={onPileUp}
          listIconsGravity={listIconsGravity}
          onListIconsGravityChange={onListIconsGravityChange}
          onGravityReset={onGravityReset}
          onGravitySettle={onGravitySettle}
          onGravitySettings={onGravitySettings}
        />
      </div>
    </div>
  )
}
