/**
 * components/Home/Tracking/pen-merge-dialog.tsx — Merge two pens into one
 *
 * Opened from the Pen library with exactly two pens of one view selected.
 * The pen that keeps its id defaults to the one with more painted time. Each
 * face part that differs (name, color, photograph, level, place, detail
 * question) is a pick between A and B; the name can also be typed fresh.
 * Everything else is a union (`lib/pen-merge.ts`). **Merge for good** runs
 * `mergePensEverywhere` (`lib/pen-merge-apply.ts`): blocks, children,
 * details, links, task clock links and a running clock move to the kept pen,
 * and the other pen is gone. Undo (Cmd-Z) takes it back as one action.
 */
"use client"

import { useMemo, useState } from "react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { formatPenTime } from "@/components/Home/Tracking/pen-gallery-dialog"
import { mergePensEverywhere } from "@/lib/pen-merge-apply"
import type { PenFace } from "@/lib/pen-merge"
import { penLevel } from "@/lib/pen-levels"
import { ancestorChain } from "@/lib/pen-tree"
import { useTimeTrackingStore, type TrackPen } from "@/lib/time-tracking-store"
import "./tracking-chrome.css"
import "./tracking-settings.css"

type Side = "a" | "b"

type Usage = { minutes: number; blocks: number }

type Part = {
  key: keyof PenFace
  label: string
  show: (pen: TrackPen) => string
}

export function PenMergeDialog({
  scopeId,
  penIds,
  onClose,
  onMerged,
}: {
  scopeId: string
  penIds: [string, string]
  onClose: () => void
  onMerged?: (keptId: string) => void
}) {
  const scope = useTimeTrackingStore((s) => s.scopes.find((x) => x.id === scopeId))
  const entries = useTimeTrackingStore((s) => s.entries)
  const pens = useMemo(
    () => penIds.map((id) => scope?.pens.find((p) => p.id === id)).filter(Boolean) as TrackPen[],
    [scope, penIds],
  )

  const usage = useMemo(() => {
    const map = new Map<string, Usage>(penIds.map((id) => [id, { minutes: 0, blocks: 0 }]))
    for (const e of entries) {
      if (e.scopeId !== scopeId) continue
      for (const id of penIds) {
        if (e.penId !== id && !e.secondaryPenIds?.includes(id)) continue
        const row = map.get(id)!
        row.blocks += 1
        if (e.kind !== "instant") row.minutes += Math.max(0, e.endMin - e.startMin)
      }
    }
    return map
  }, [entries, scopeId, penIds])

  const [a, b] = pens
  const defaultKeep: Side = a && b && (usage.get(b.id)?.minutes ?? 0) > (usage.get(a.id)?.minutes ?? 0) ? "b" : "a"
  const [keep, setKeep] = useState<Side>(defaultKeep)
  const [picks, setPicks] = useState<Partial<Record<keyof PenFace, Side>>>({})
  const [customName, setCustomName] = useState<string | null>(null)

  if (!scope || !a || !b) return null
  const penOf = (side: Side) => (side === "a" ? a : b)
  const kept = penOf(keep)
  const dropped = penOf(keep === "a" ? "b" : "a")

  const parts: Part[] = [
    { key: "name", label: "Name", show: (p) => p.name },
    { key: "color", label: "Color", show: (p) => p.color },
    { key: "image", label: "Photo", show: (p) => (p.image ? "photo" : "none") },
    { key: "levelId", label: "Level", show: (p) => penLevel(scope, p.id)?.name ?? "none" },
    { key: "place", label: "Place", show: (p) => p.place?.address ?? p.place?.zip ?? (p.place?.coords?.length ? `${p.place.coords.length} spots` : "none") },
    { key: "variantLabel", label: "Detail asks", show: (p) => p.variantLabel ?? "none" },
  ]
  const differing = parts.filter((part) => part.show(a) !== part.show(b) || (part.key === "image" && a.image !== b.image))
  const pickOf = (key: keyof PenFace): Side => picks[key] ?? keep

  const face: PenFace = {}
  for (const part of differing) {
    const pen = penOf(pickOf(part.key))
    ;(face as Record<string, unknown>)[part.key] = pen[part.key as keyof TrackPen]
  }
  if (customName?.trim()) face.name = customName.trim()
  const finalName = face.name ?? kept.name
  const finalColor = face.color ?? kept.color
  const finalImage = "image" in face ? face.image : kept.image

  const droppedUsage = usage.get(dropped.id) ?? { minutes: 0, blocks: 0 }
  const keptUsage = usage.get(kept.id) ?? { minutes: 0, blocks: 0 }
  const childCount = scope.pens.filter((p) => p.parentId === dropped.id || p.parentIds?.includes(dropped.id)).length

  const merge = () => {
    mergePensEverywhere(scopeId, kept.id, dropped.id, face)
    onMerged?.(kept.id)
    onClose()
  }

  const penHead = (side: Side) => {
    const pen = penOf(side)
    const u = usage.get(pen.id) ?? { minutes: 0, blocks: 0 }
    const path = ancestorChain(scope.pens, pen.id).slice(0, -1).map((p) => p.name)
    return (
      <button
        type="button"
        data-no95=""
        className="trk-merge-pen"
        aria-pressed={keep === side}
        onClick={() => setKeep(side)}
        title={`Keep ${pen.name}'s record; fold the other into it`}
      >
        <span className="trk-merge-side">{side.toUpperCase()}</span>
        <span
          className="trk-gallery-swatch"
          style={{ background: pen.image ? `center / cover url(${pen.image}), ${pen.color}` : pen.color }}
          aria-hidden
        />
        <span className="trk-gallery-name">{pen.name}</span>
        <span className="trk-gallery-path">{path.length ? path.join(" › ") : scope.name}</span>
        <span className="trk-gallery-meta">
          {formatPenTime(u.minutes)} · {u.blocks} {u.blocks === 1 ? "mark" : "marks"}
          {pen.tags?.length ? ` · ${pen.tags.length} tags` : ""}
          {pen.variants?.length ? ` · ${pen.variants.length} details` : ""}
        </span>
        <span className="trk-merge-keep">{keep === side ? "Keeps record" : "Folds in"}</span>
      </button>
    )
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="trk95 trk-dialog trk-pen-merge" data-ui-name="Merge pens" data-ui-docs="components/Home/Tracking/README.md">
        <DialogHeader className="trk-dialog-head">
          <DialogTitle>Merge pens · {scope.name}</DialogTitle>
          <DialogDescription className="trk-help">
            Two pens become one. Pick the pen whose record stays, then pick each part that differs.
          </DialogDescription>
        </DialogHeader>

        <div className="trk-merge-pair" role="group" aria-label="Pen that keeps its record">
          {penHead("a")}
          {penHead("b")}
        </div>

        <div className="trk-merge-parts">
          <p className="trk-section-title">Keep from</p>
          {differing.length === 0 ? <p className="trk-help">Name, color, photo and level already match.</p> : null}
          {differing.map((part) => (
            <div key={part.key} className="trk-merge-row" role="radiogroup" aria-label={part.label}>
              <span className="trk-merge-label">{part.label}</span>
              {(["a", "b"] as const).map((side) => {
                const pen = penOf(side)
                const on = part.key === "name" && customName !== null ? false : pickOf(part.key) === side
                return (
                  <button
                    key={side}
                    type="button"
                    role="radio"
                    data-no95=""
                    aria-checked={on}
                    className="trk-merge-choice"
                    onClick={() => {
                      setPicks((p) => ({ ...p, [part.key]: side }))
                      if (part.key === "name") setCustomName(null)
                    }}
                  >
                    {part.key === "color" ? <span className="trk-merge-dot" style={{ background: pen.color }} aria-hidden /> : null}
                    {part.key === "image" && pen.image ? (
                      <span className="trk-merge-dot" style={{ background: `center / cover url(${pen.image})` }} aria-hidden />
                    ) : null}
                    {part.show(pen)}
                  </button>
                )
              })}
            </div>
          ))}
          <div className="trk-merge-row">
            <span className="trk-merge-label">New name</span>
            <input
              className="trk-gallery-search"
              aria-label="Type a new name for the merged pen"
              placeholder="or type a new name"
              value={customName ?? ""}
              onChange={(event) => setCustomName(event.target.value || null)}
            />
          </div>
        </div>

        <div className="trk-merge-result">
          <span
            className="trk-gallery-swatch"
            style={{ background: finalImage ? `center / cover url(${finalImage}), ${finalColor}` : finalColor }}
            aria-hidden
          />
          <div>
            <p className="trk-gallery-name">{finalName}</p>
            <p className="trk-gallery-meta">
              {formatPenTime(keptUsage.minutes + droppedUsage.minutes)} · {keptUsage.blocks + droppedUsage.blocks} marks after merge
            </p>
            <p className="trk-help">
              {droppedUsage.blocks} {droppedUsage.blocks === 1 ? "block moves" : "blocks move"} from “{dropped.name}”
              {childCount ? `, ${childCount} ${childCount === 1 ? "pen moves" : "pens move"} under it` : ""}. Tags, details and links join. “
              {dropped.name}” is removed. Cmd-Z undoes it.
            </p>
          </div>
        </div>

        <div className="trk-dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="trk-merge-go" onClick={merge}>
            Merge for good
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
