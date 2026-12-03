/**
 * components/Docs/DocsHome.tsx — Folder homepage (Google Docs-style card grid)
 *
 * Search + "new / upload" cards + document tiles for the current folder filter.
 */
"use client"

import { useRef } from "react"
import { FileUp, Search, X } from "lucide-react"
import { orbFor } from "@/components/Icons"
import { documentPreviewText, htmlToPlainText } from "@/lib/doc-html"
import { docsHomeScrollSlot } from "@/lib/app-navigation"
import { usePersistedScroll } from "@/lib/use-persisted-scroll"
import {
  documentFolder,
  documentStatus,
  documentUpdatedAt,
} from "./doc-actions"
import type { Task } from "@/lib/types"
import { itemTitle } from "@/lib/item-utils"

function formatOpened(doc: Task): string {
  const date = documentUpdatedAt(doc) ?? (doc.createdAt instanceof Date ? doc.createdAt : new Date(doc.createdAt))
  if (Number.isNaN(date.getTime())) return ""
  const now = new Date()
  const sameDay = date.toDateString() === now.toDateString()
  if (sameDay) {
    return `Opened ${date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`
  }
  return `Opened ${date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`
}

export function docMatchesQuery(doc: Task, query: string, fullBody?: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const title = itemTitle(doc).toLowerCase()
  if (title.includes(q)) return true
  const folder = documentFolder(doc).toLowerCase()
  if (folder.includes(q)) return true
  const text = htmlToPlainText(fullBody || doc.body || "").toLowerCase()
  return text.includes(q)
}

interface DocsHomeProps {
  folderLabel: string
  folderId: string
  docs: Task[]
  bodies: Record<string, string>
  query: string
  onQueryChange: (q: string) => void
  onOpen: (id: string) => void
  onCreate: () => void
  onUpload: () => void
  onImportGoogle?: () => void
  onImportMac?: () => void
  onImportIphone?: () => void
}

export function DocsHome({
  folderLabel,
  folderId,
  docs,
  bodies,
  query,
  onQueryChange,
  onOpen,
  onCreate,
  onUpload,
  onImportGoogle,
  onImportMac,
  onImportIphone,
}: DocsHomeProps) {
  const homeRef = useRef<HTMLDivElement>(null)
  usePersistedScroll(docsHomeScrollSlot(folderId), homeRef)

  return (
    <div className="docs-home" ref={homeRef}>
      <div className="docs-home-start">
        <div className="docs-home-start-head">
          <h3>Start a new document</h3>
        </div>
        <div className="docs-home-templates docs-home-keys" role="group" aria-label="New document">
          <button type="button" className="docs-milled-key docs-cap" data-no95 onClick={onCreate}>
            Blank
          </button>
          <button type="button" className="docs-milled-key docs-cap" data-no95 onClick={onUpload}>
            <FileUp className="h-3.5 w-3.5" aria-hidden />
            Upload PDF
          </button>
          {onImportGoogle ? (
            <button type="button" className="docs-milled-key docs-cap" data-no95 onClick={onImportGoogle}>
              Import from Google Drive
            </button>
          ) : null}
          {onImportMac ? (
            <button type="button" className="docs-milled-key docs-cap" data-no95 onClick={onImportMac}>
              Import from Mac Notes
            </button>
          ) : null}
          {onImportIphone ? (
            <button type="button" className="docs-milled-key docs-cap" data-no95 onClick={onImportIphone}>
              Import from iPhone Notes
            </button>
          ) : null}
        </div>
      </div>

      <div className="docs-home-recent">
        <div className="docs-home-recent-head">
          <h3>{folderLabel}</h3>
          <div className="docs-home-search">
            <Search className="docs-home-search-icon" aria-hidden />
            <input
              type="text"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="Search documents"
              aria-label={`Search ${folderLabel}`}
              spellCheck={false}
              autoComplete="off"
            />
            {query ? (
              <button
                type="button"
                className="docs-home-search-clear"
                data-no95
                onClick={() => onQueryChange("")}
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </div>
        {docs.length === 0 ? (
          <p className="docs-home-empty">
            {query.trim() ? "No documents match that search." : "No documents here. Create a blank document or upload a PDF."}
          </p>
        ) : (
          <ul className="docs-home-grid">
            {docs.map((d) => {
              const html = bodies[d.id] || d.body || ""
              const thumb = html.length > 4000 ? html.slice(0, 4000) : html
              return (
                <li key={d.id}>
                  <button type="button" className="docs-home-card" onClick={() => onOpen(d.id)}>
                    <div className="docs-home-thumb" aria-hidden>
                      <div
                        className="docs-home-thumb-inner"
                        dangerouslySetInnerHTML={{
                          __html: thumb || "<p></p>",
                        }}
                      />
                    </div>
                    <div className="docs-home-card-meta">
                      <img
                        src={orbFor(d.id)}
                        alt=""
                        className="docs-home-card-orb"
                        width={18}
                        height={18}
                        loading="lazy"
                        decoding="async"
                      />
                      <div className="docs-home-card-text">
                        <span className="docs-home-card-title">{d.description || "Untitled"}</span>
                        <span className="docs-home-card-sub">
                          {formatOpened(d)}
                          {documentStatus(d) !== "draft" ? ` · ${documentStatus(d)}` : ""}
                        </span>
                        <span className="docs-home-card-snippet">{documentPreviewText(html, 90)}</span>
                      </div>
                    </div>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
