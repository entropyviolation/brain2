"use client"

/**
 * components/quick-add-files.tsx — Staged files on the Add Idea sheet.
 *
 * Each dropped or chosen file has a name, a note, and a type. The type starts
 * as whatever the file is (Photo, PDF, Document, File) and can be changed.
 */
import { formatBytes } from "@/lib/item-resources"
import {
  QUICK_ADD_FILE_KIND_LABEL,
  QUICK_ADD_FILE_KINDS,
  isQuickAddFileKind,
  type QuickAddFileDraft,
  type QuickAddFileKind,
} from "@/lib/quick-add-drop"

export function QuickAddFilePick({ onPick }: { onPick: (files: File[]) => void }) {
  return (
    <label className="qa-mode-key">
      Choose file
      <input
        type="file"
        multiple
        className="sr-only"
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? [])
          e.target.value = ""
          if (picked.length) onPick(picked)
        }}
      />
    </label>
  )
}

export function QuickAddFileList({
  files,
  onChange,
  onRemove,
}: {
  files: QuickAddFileDraft[]
  onChange: (id: string, patch: { name?: string; note?: string; kind?: QuickAddFileKind }) => void
  onRemove: (id: string) => void
}) {
  if (files.length === 0) return null
  return (
    <ul className="qa-files" aria-label="Files to add">
      {files.map((row) => (
        <li key={row.id} className="qa-file">
          <div className="qa-file-mark" title={formatBytes(row.file.size) || row.file.name}>
            {row.previewUrl ? <img src={row.previewUrl} alt="" /> : QUICK_ADD_FILE_KIND_LABEL[row.kind]}
          </div>
          <div className="qa-file-fields">
            <label>
              Name
              <input
                value={row.name}
                onChange={(e) => onChange(row.id, { name: e.target.value })}
              />
            </label>
            <label>
              Note
              <textarea
                rows={2}
                className="qa-file-note"
                value={row.note}
                onChange={(e) => onChange(row.id, { note: e.target.value })}
              />
            </label>
            <div className="qa-file-foot">
              <label>
                Type
                <select
                  value={row.kind}
                  onChange={(e) => {
                    if (isQuickAddFileKind(e.target.value)) onChange(row.id, { kind: e.target.value })
                  }}
                >
                  {QUICK_ADD_FILE_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {QUICK_ADD_FILE_KIND_LABEL[kind]}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="qa-file-remove" onClick={() => onRemove(row.id)}>
                Remove
              </button>
            </div>
          </div>
        </li>
      ))}
    </ul>
  )
}
