/**
 * components/Operations/panels/OperationLibraryPanel.tsx — Files as Items
 *
 * Drop or add a file. Images become photos. Other files, including audio,
 * become documents with the file on the item. Each row has a name and a note.
 * The operation links the item. It does not store a file list of its own.
 */
"use client"

import { useRef, useState } from "react"
import { useTaskStore } from "@/lib/task-store"
import { fileToFileValue } from "@/components/Lists/attributes/helpers"
import { IsolatedInput } from "@/components/ui/isolated-text-field"
import {
  LIBRARY_ATTR,
  LIBRARY_AUDIO_FILE_NOTE,
  buildLibraryItem,
  libraryItems,
  libraryNote,
} from "@/lib/operation-library"
import type { Task } from "@/lib/types"
import { linkChild, unlinkChild } from "../operation-actions"

function newId(): string {
  return `lib_${crypto.randomUUID()}`
}

function writeLibraryItem(item: Task) {
  useTaskStore.getState().addTask(item)
  linkChild(String(item.attributes?.[LIBRARY_ATTR.forOperation] ?? ""), "related", item.id)
}

export function OperationLibraryPanel({
  operation,
  onOpenItem,
}: {
  operation: Task
  onOpenItem?: (id: string) => void
}) {
  const tasks = useTaskStore((s) => s.tasks)
  const rows = libraryItems(tasks, operation.id)
  const [name, setName] = useState("")
  const [note, setNote] = useState("")
  const [over, setOver] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const addFiles = async (files: File[]) => {
    if (files.length === 0) return
    setError(null)
    setBusy(true)
    try {
      for (const file of files) {
        const stored = await fileToFileValue(file)
        writeLibraryItem(
          buildLibraryItem({
            id: newId(),
            operationId: operation.id,
            name: file.name,
            mime: stored.mime,
            file: stored,
          }),
        )
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not store the file.")
    } finally {
      setBusy(false)
    }
  }

  const addNamed = () => {
    const trimmed = name.trim()
    if (!trimmed) return
    writeLibraryItem(
      buildLibraryItem({
        id: newId(),
        operationId: operation.id,
        name: trimmed,
        note,
        mime: "",
        file: null,
      }),
    )
    setName("")
    setNote("")
  }

  const patch = (id: string, nextName: string, nextNote: string) => {
    const store = useTaskStore.getState()
    const item = store.tasks.find((task) => task.id === id)
    if (!item) return
    const title = nextName.trim() || item.title || "Untitled"
    const attributes = { ...(item.attributes ?? {}) }
    const trimmed = nextNote.trim()
    if (trimmed) attributes[LIBRARY_ATTR.note] = trimmed
    else delete attributes[LIBRARY_ATTR.note]
    store.updateTask({ ...item, title, description: title, attributes })
  }

  const remove = (id: string) => {
    unlinkChild(operation.id, "related", id)
    useTaskStore.getState().deleteTask(id)
  }

  return (
    <div className="ops-panel">
      <div
        className={`ops-deck ops-drop${over ? " is-over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          void addFiles(Array.from(e.dataTransfer.files))
        }}
      >
        <div className="ops-deck-head">Library</div>
        <p className="ops-hint">{LIBRARY_AUDIO_FILE_NOTE}</p>
        <p className="ops-hint">Drop a file here, or add one by name. Each row is its own item.</p>
        {rows.length === 0 ? (
          <p className="ops-hint">No files yet.</p>
        ) : (
          <ul className="ops-res-list">
            {rows.map((row) => (
              <li key={row.id} className="ops-res">
                <div className="ops-res-head">
                  {row.attributes?.[LIBRARY_ATTR.audio] === true ? <span className="ops-chip ops-chip-static">Audio</span> : null}
                  {onOpenItem ? (
                    <button type="button" className="ops-item-hit ops-res-name" data-no95="" onClick={() => onOpenItem(row.id)}>
                      {row.title || row.description}
                    </button>
                  ) : (
                    <span className="ops-res-name">{row.title || row.description}</span>
                  )}
                  <button
                    type="button"
                    className="ops-btn ops-icon-btn"
                    aria-label={`Remove ${row.title || "file"}`}
                    onClick={() => remove(row.id)}
                  >
                    ×
                  </button>
                </div>
                <IsolatedInput
                  value={row.title || ""}
                  onCommit={(value) => patch(row.id, value, libraryNote(row))}
                  placeholder="Name"
                  aria-label={`Name for ${row.title || "file"}`}
                  className="ops-input"
                />
                <IsolatedInput
                  value={libraryNote(row)}
                  onCommit={(value) => patch(row.id, row.title || "", value)}
                  placeholder="Note"
                  aria-label={`Note for ${row.title || "file"}`}
                  className="ops-input"
                />
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="ops-add-row">
        <input
          className="ops-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && addNamed()}
          placeholder="Display name"
          aria-label="Display name"
        />
        <input
          className="ops-input"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Note"
          aria-label="Note for the new file"
        />
        <button type="button" className="ops-btn ops-btn-default ops-keycap is-primary" data-no95="" onClick={addNamed} disabled={!name.trim() || busy}>
          Add
        </button>
        <button type="button" className="ops-btn ops-keycap" data-no95="" onClick={() => fileRef.current?.click()} disabled={busy}>
          {busy ? "Adding…" : "Add file"}
        </button>
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          aria-label="Files for this library"
          onChange={(e) => {
            const files = Array.from(e.target.files || [])
            e.target.value = ""
            void addFiles(files)
          }}
        />
      </div>
      {error ? <p className="ops-hint">{error}</p> : null}
    </div>
  )
}
