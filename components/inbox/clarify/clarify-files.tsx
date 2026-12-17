/**
 * components/inbox/clarify/clarify-files.tsx
 * Files attached to the idea (`Task.resources`), shown on the Clarify / walk sheet.
 * A strip of thumbnails; click one to preview it in the sheet, open it in a tab,
 * download it, or remove it. A removal is a draft: it is filed with Save, like the name.
 * Only the reference leaves the idea; the stored bytes stay put until the item is deleted.
 */
"use client"

import { useState } from "react"
import { Download, ExternalLink, Paperclip, Trash2, X } from "lucide-react"
import type { ItemResource } from "@/lib/types"
import { useFileHref } from "@/components/Lists/attributes/AttributeValueField"
import { formatBytes, isWebLinkResource, resourceKind, RESOURCE_KIND_LABEL } from "@/lib/item-resources"
import { isLinkedResource } from "@/lib/resource-links"

function isStored(r: ItemResource): boolean {
  return !isWebLinkResource(r) && !isLinkedResource(r)
}

function FileThumb({ resource }: { resource: ItemResource }) {
  const kind = resourceKind(resource)
  const href = useFileHref(kind === "image" && isStored(resource) ? resource.uri : "")
  return (
    <span className="inbox-files-face" data-kind={kind}>
      {kind === "image" && href ? <img src={href} alt="" /> : <span>{RESOURCE_KIND_LABEL[kind]}</span>}
    </span>
  )
}

function FilePreview({ resource, onRemove, onClose }: { resource: ItemResource; onRemove: () => void; onClose: () => void }) {
  const kind = resourceKind(resource)
  const stored = isStored(resource)
  const href = useFileHref(stored ? resource.uri : "")
  const web = isWebLinkResource(resource)
  const openHref = web ? resource.url : href
  return (
    <div className="inbox-files-view" aria-label={`Viewing ${resource.name}`}>
      <div className="inbox-files-view-head">
        <span className="inbox-files-view-name" title={resource.name}>
          {resource.name}
        </span>
        {formatBytes(resource.size) && <span className="inbox-files-meta">{formatBytes(resource.size)}</span>}
        <span className="inbox-files-keys">
          {openHref && (
            <a className="inbox-files-key" href={openHref} target="_blank" rel="noreferrer">
              <ExternalLink className="h-3 w-3" /> Open
            </a>
          )}
          {stored && href && (
            <a className="inbox-files-key" href={href} download={resource.name}>
              <Download className="h-3 w-3" /> Download
            </a>
          )}
          <button type="button" className="inbox-files-key" onClick={onRemove} aria-label={`Remove ${resource.name}`}>
            <Trash2 className="h-3 w-3" /> Remove
          </button>
          <button type="button" className="inbox-files-key" onClick={onClose} aria-label="Close preview">
            <X className="h-3 w-3" />
          </button>
        </span>
      </div>
      <div className="inbox-files-glass" data-kind={kind}>
        {!stored ? (
          <p>{web ? "A web link. Open it to view." : "Linked from this computer. Open it from the item."}</p>
        ) : !href ? (
          <p>Loading…</p>
        ) : kind === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={href} alt={resource.caption || resource.name} />
        ) : kind === "pdf" ? (
          <iframe src={href} title={resource.name} />
        ) : kind === "audio" ? (
          <audio src={href} controls />
        ) : kind === "video" ? (
          <video src={href} controls />
        ) : (
          <p>No preview for this kind of file. Open or Download it.</p>
        )}
      </div>
    </div>
  )
}

export function ClarifyFiles({
  resources,
  onChange,
}: {
  resources: ItemResource[]
  onChange: (next: ItemResource[]) => void
}) {
  const [openId, setOpenId] = useState<string | null>(null)
  if (resources.length === 0) return null
  const opened = resources.find((r) => r.id === openId) ?? null
  const remove = (id: string) => {
    onChange(resources.filter((r) => r.id !== id))
    setOpenId((cur) => (cur === id ? null : cur))
  }
  return (
    <div className="inbox-clarify-field inbox-files" data-testid="clarify-files">
      <div className="inbox-files-label">
        <Paperclip className="h-3.5 w-3.5" />
        Attached
        <span className="inbox-files-meta">{resources.length}</span>
      </div>
      <div className="inbox-files-strip">
        {resources.map((r) => (
          <span key={r.id} className="inbox-files-card" data-open={openId === r.id || undefined}>
            <button
              type="button"
              className="inbox-files-pick"
              aria-pressed={openId === r.id}
              title={`Preview ${r.name}`}
              onClick={() => setOpenId(openId === r.id ? null : r.id)}
            >
              <FileThumb resource={r} />
              <span className="inbox-files-name">{r.name}</span>
            </button>
            <button
              type="button"
              className="inbox-files-x"
              aria-label={`Remove ${r.name}`}
              title="Remove from this idea"
              onClick={() => remove(r.id)}
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>
      {opened && <FilePreview resource={opened} onRemove={() => remove(opened.id)} onClose={() => setOpenId(null)} />}
    </div>
  )
}
