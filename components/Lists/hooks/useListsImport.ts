/**
 * components/Lists/hooks/useListsImport.ts
 *
 * Import for both doors. Toolbar **Import** (`new-list`) makes a new list from
 * a file. Inspector **Import items** (`into-list`) fills the open list and can
 * merge into its items. Both open `ImportWizardDialog`. The hidden file input
 * stays in the window body; this hook owns its ref, the parse, and the writes.
 *
 * Writes: a new list through `addList`, attributes through `updateList`, new
 * items through `addTask`, merged items through `commitItemEdit`. All carry the
 * `import` write source.
 */
import { useCallback, useMemo, useRef, useState } from "react"
import type React from "react"
import { commitItemEdit } from "@/lib/commit-item-edit"
import { composeListAttributes } from "@/lib/item-types"
import { withItemWriteSource } from "@/lib/item-write-source"
import { parseImportFile, type ImportSource } from "@/lib/list-import/parse"
import type { ExistingItem, ImportPlan } from "@/lib/list-import/plan"
import { isExplicitlyScheduleable } from "@/lib/scheduling"
import type { ListDisplay } from "@/lib/lists-ui-store"
import type { AttributeDefinition, Folder, ItemTypeDefinition, List, Task } from "@/lib/types"
import type { OpenTarget } from "@/components/Lists/types"
import type { ImportWizardMode } from "@/components/Lists/dialogs/ImportWizardDialog"
import type { useListsTaskActions } from "@/components/Lists/hooks/useListsTaskActions"

export interface ListsImportState {
  source: ImportSource
  mode: ImportWizardMode
  /** Target list (into-list). */
  listId: string | null
}

export interface ListsImportView extends ListsImportState {
  listName?: string
  schema: AttributeDefinition[]
  existing: ExistingItem[]
}

export function useListsImport({
  categories,
  allTasks,
  itemTypes,
  currentFolder,
  isHome,
  addList,
  addTask,
  updateList,
  addListToFolder,
  toggleHomePin,
  taskActions,
  setListDisplay,
  setOpenTarget,
}: {
  categories: List[]
  allTasks: Task[]
  itemTypes: ItemTypeDefinition[]
  currentFolder: Folder | null
  isHome: boolean
  addList: (list: List) => void
  addTask: (task: Task) => void
  updateList: (list: List) => void
  addListToFolder: (folderId: string, listId: string) => void
  toggleHomePin: (id: string) => void
  taskActions: ReturnType<typeof useListsTaskActions>
  setListDisplay: (id: string, display: ListDisplay) => void
  setOpenTarget: (target: OpenTarget) => void
}) {
  const importRef = useRef<HTMLInputElement>(null)
  /** Which door opened the file picker. */
  const pending = useRef<{ mode: ImportWizardMode; listId: string | null }>({ mode: "new-list", listId: null })
  const [state, setState] = useState<ListsImportState | null>(null)

  const pickFile = useCallback((mode: ImportWizardMode, listId: string | null = null) => {
    pending.current = { mode, listId }
    importRef.current?.click()
  }, [])

  const handleImportFile = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const { mode, listId } = pending.current
    void (async () => {
      try {
        const source = await parseImportFile(file)
        if (source.records.length === 0 || source.paths.length === 0) {
          window.alert("No records found in that file.")
          return
        }
        setState({ source, mode, listId })
      } catch (err) {
        console.error("Failed to read import file", err)
        window.alert("Could not read that file. JSON, CSV, TSV, and Excel files are read.")
      }
    })()
    if (importRef.current) importRef.current.value = ""
  }, [])

  const view = useMemo<ListsImportView | null>(() => {
    if (!state) return null
    const list = state.listId ? categories.find((c) => c.id === state.listId) : undefined
    if (state.mode === "into-list" && !list) return null
    return {
      ...state,
      listName: list?.name,
      schema: list ? composeListAttributes(list, itemTypes) : [],
      existing: list
        ? allTasks
            .filter((t) => t.lists?.includes(list.id))
            .map((t) => ({ id: t.id, description: t.description, attributes: t.attributes }))
        : [],
    }
  }, [state, categories, itemTypes, allTasks])

  const performImport = useCallback(
    ({ plan, listName }: { plan: ImportPlan; listName: string }) => {
      if (!state) return
      const target = state.listId ? categories.find((c) => c.id === state.listId) : undefined

      if (state.mode === "into-list" && target) {
        withItemWriteSource({ surface: "import", name: target.name }, () => {
          if (plan.newAttributes.length > 0) {
            updateList({ ...target, itemAttributes: [...(target.itemAttributes ?? []), ...plan.newAttributes] })
          }
          for (const create of plan.creates) {
            const base = taskActions.buildBaseTask(create.name, target.id)
            base.lists = [target.id]
            base.attributes = { ...(base.attributes ?? {}), ...create.attributes }
            addTask(base)
          }
          for (const merge of plan.merges) {
            if (merge.changed === 0) continue
            commitItemEdit(merge.id, { attributes: merge.attributes }, { surface: "import", name: target.name })
          }
        })
        setState(null)
        return
      }

      const categoryId = Date.now().toString()
      withItemWriteSource({ surface: "import", name: listName }, () => {
        addList({
          id: categoryId,
          name: listName || "Imported list",
          color: "#3B82F6",
          description: `Imported from ${state.source.fileName}`,
          createdAt: new Date(),
          order: categories.length,
          scheduleable: isExplicitlyScheduleable(currentFolder),
          itemAttributes: plan.newAttributes,
        })
        if (currentFolder) addListToFolder(currentFolder.id, categoryId)
        if (isHome) toggleHomePin(categoryId)
        for (const create of plan.creates) {
          const base = taskActions.buildBaseTask(create.name)
          base.lists = [categoryId]
          base.attributes = { ...(base.attributes ?? {}), ...create.attributes }
          addTask(base)
        }
      })
      // Open the new list in spreadsheet view so the grid matches the file.
      setListDisplay(categoryId, "spreadsheet")
      setOpenTarget({ type: "category", id: categoryId })
      setState(null)
    },
    [state, categories, currentFolder, isHome, addList, addTask, updateList, addListToFolder, toggleHomePin, taskActions, setListDisplay, setOpenTarget],
  )

  const closeImport = useCallback(() => setState(null), [])
  const pickAnother = useCallback(() => {
    if (!state) return
    pickFile(state.mode, state.listId)
  }, [state, pickFile])

  return { importRef, importView: view, pickFile, handleImportFile, performImport, closeImport, pickAnother }
}
