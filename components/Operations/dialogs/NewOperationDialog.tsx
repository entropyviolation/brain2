/**
 * components/Operations/dialogs/NewOperationDialog.tsx — name a new operation
 *
 * Opened only by the board's New operation button (or a pack on the empty
 * board). The user names the operation and picks a pack (the starting panels
 * and suggested categories), then Create makes it and opens its workspace.
 * Old preset ids (`project`, `job`, `standard`) resolve onto a pack.
 */
"use client"

import { useEffect, useState } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { KeycapClose } from "@/components/keycap-close"
import { NativeSelect } from "@/components/ui/native-select"
import { DEFAULT_OPERATION_PACK_ID, OPERATION_PRESETS, getOperationPreset } from "@/lib/operation-types"
import "../operations-chrome.css"

export function NewOperationDialog({
  open,
  initialPresetId,
  onClose,
  onCreate,
}: {
  open: boolean
  initialPresetId?: string
  onClose: () => void
  onCreate: (title: string, presetId: string) => void
}) {
  const [title, setTitle] = useState("")
  const [presetId, setPresetId] = useState(packIdOnOffer(initialPresetId))

  useEffect(() => {
    if (!open) return
    setTitle("")
    setPresetId(packIdOnOffer(initialPresetId))
  }, [open, initialPresetId])

  const preset = OPERATION_PRESETS.find((p) => p.id === presetId)

  const submit = () => {
    const name = title.trim()
    if (!name) return
    onCreate(name, presetId)
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="ops95-dialog sm:max-w-md">
        <DialogHeader className="ops-title-bar flex-row items-center space-y-0 text-left">
          <DialogTitle className="ops-title-text">New operation</DialogTitle>
          <KeycapClose label="Close" onClick={onClose} />
        </DialogHeader>

        <div className="ops-dialog-body">
          <div>
            <label htmlFor="ops-new-name">Name</label>
            <input
              id="ops-new-name"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  submit()
                }
              }}
              placeholder="Name the operation…"
              autoFocus
            />
          </div>
          <div>
            <label htmlFor="ops-new-preset">Shape</label>
            <NativeSelect id="ops-new-preset" value={presetId} onChange={(e) => setPresetId(e.target.value)}>
              {OPERATION_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
            {preset?.description && <p className="ops-hint ops-new-shape-hint">{preset.description}</p>}
          </div>
        </div>

        <div className="ops-actions">
          <button type="button" className="ops-btn ops-keycap" data-no95="" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="ops-btn ops-btn-default ops-keycap is-primary"
            data-no95=""
            onClick={submit}
            disabled={!title.trim()}
          >
            Create
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** A pack id the dialog lists. Old preset ids map; anything else is Blank. */
function packIdOnOffer(id: string | undefined): string {
  const preset = id ? getOperationPreset(id) : undefined
  if (preset && OPERATION_PRESETS.some((pack) => pack.id === preset.id)) return preset.id
  return DEFAULT_OPERATION_PACK_ID
}

export default NewOperationDialog
