/**
 * components/Operations/panels/OperationDocsPanel.tsx — the operation's own Docs
 *
 * A small Docs window that opens one folder only: `operations/<operation name>`
 * (`lib/operation-docs.ts`). Name a new doc, upload one (PDF, Markdown, text,
 * HTML), pick one from the list, and write in the same `DocumentEditor` the
 * Docs tab uses. The docs are ordinary Docs notes, so the Docs tab shows the
 * same folder nested under `operations`.
 */
"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { itemTitle, itemTitleOrUntitled } from "@/lib/item-utils"
import { escapeHtmlText, sanitizeDocHtml } from "@/lib/doc-html"
import { docsInFolder, operationDocsFolder } from "@/lib/operation-docs"
import { DocumentEditor } from "@/components/Docs/DocumentEditor"
import {
  createDocument,
  createDocumentFromPdf,
  deleteDocument,
  documentFolder,
  documentFont,
  documentStatus,
  documentUpdatedAt,
  hydrateDocumentsFromIdb,
  listDocuments,
  loadDocumentBody,
  markDocumentOpened,
  renameDocument,
  setDocumentBody,
  setDocumentFont,
} from "@/components/Docs/doc-actions"
import { registerItemWriteSurface, withItemWriteSource } from "@/lib/item-write-source"
import "./operation-docs.css"

registerItemWriteSurface({ id: "operation-docs", label: "Operation docs" })

/** Every write from this panel is attributed to Operations → Docs. */
const write = <T,>(fn: () => T): T => withItemWriteSource({ surface: "operation-docs" }, fn)

const BLANK = "<p><br></p>"

/** Plain text or Markdown as paragraphs; one blank line splits them. */
export function textToDocHtml(text: string): string {
  const blocks = text.replace(/\r\n?/g, "\n").split(/\n{2,}/).map((b) => b.trim()).filter(Boolean)
  if (blocks.length === 0) return BLANK
  return blocks.map((b) => `<p>${escapeHtmlText(b).replace(/\n/g, "<br>")}</p>`).join("")
}

/** A file's name without its extension, as a doc title. */
function fileTitle(name: string): string {
  return name.replace(/\.[a-z0-9]+$/i, "").trim() || "Untitled document"
}

/** Read one uploaded file into a new doc in `folder`. */
async function createDocFromFile(file: File, folder: string): Promise<Task> {
  const lower = file.name.toLowerCase()
  if (file.type === "application/pdf" || lower.endsWith(".pdf")) return createDocumentFromPdf(file, folder)
  const text = await file.text()
  const html = /\.html?$/.test(lower) || file.type === "text/html" ? sanitizeDocHtml(text) || BLANK : textToDocHtml(text)
  return createDocument(fileTitle(file.name), folder, html)
}

function shortDate(d: Date | null): string {
  if (!d) return ""
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

export function OperationDocsPanel({ operation }: { operation: Task }) {
  const folder = operationDocsFolder(itemTitleOrUntitled(operation))
  const tasks = useTaskStore((s) => s.tasks)
  const docs = useMemo(
    () => docsInFolder(listDocuments(tasks), folder, documentFolder).filter((d) => documentStatus(d) !== "archived"),
    [tasks, folder],
  )

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [nameDraft, setNameDraft] = useState("")
  const [titleDraft, setTitleDraft] = useState("")
  const [draft, setDraft] = useState("")
  const [saveState, setSaveState] = useState<"saved" | "saving" | "error">("saved")
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<{ id: string; html: string } | null>(null)
  const selectedRef = useRef<string | null>(null)
  selectedRef.current = selectedId

  const selected = useMemo(() => docs.find((d) => d.id === selectedId) ?? null, [docs, selectedId])

  useEffect(() => {
    void hydrateDocumentsFromIdb()
  }, [])

  // A doc that left the folder (moved, deleted, operation renamed away) closes.
  useEffect(() => {
    if (selectedId && !docs.some((d) => d.id === selectedId) && !pending.current) setSelectedId(null)
  }, [docs, selectedId])

  const flush = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
    const job = pending.current
    if (!job) return
    setSaveState("saving")
    try {
      const ok = await write(() => setDocumentBody(job.id, job.html))
      if (pending.current === job) pending.current = null
      setSaveState(ok ? (pending.current ? "saving" : "saved") : "error")
    } catch {
      setSaveState("error")
    }
  }, [])

  useEffect(() => () => void flush(), [flush])

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void flush()
    }
    const onUnload = () => void flush()
    document.addEventListener("visibilitychange", onHide)
    window.addEventListener("beforeunload", onUnload)
    return () => {
      document.removeEventListener("visibilitychange", onHide)
      window.removeEventListener("beforeunload", onUnload)
    }
  }, [flush])

  // Load the body of the doc just opened.
  useEffect(() => {
    if (!selected) {
      setDraft("")
      setTitleDraft("")
      return
    }
    markDocumentOpened(selected.id)
    setTitleDraft(itemTitle(selected))
    setDraft(selected.body ?? "")
    setSaveState("saved")
    const id = selected.id
    let cancelled = false
    void loadDocumentBody(id, selected.body ?? "").then((html) => {
      if (!cancelled && selectedRef.current === id && pending.current?.id !== id) setDraft(html)
    })
    return () => {
      cancelled = true
    }
    // Only a different doc reloads; edits to the same doc keep the draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id])

  const open = (id: string | null) => {
    void flush()
    setError(null)
    setSelectedId(id)
  }

  const onBody = (html: string) => {
    if (!selectedId) return
    setDraft(html)
    pending.current = { id: selectedId, html }
    setSaveState("saving")
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), 700)
  }

  const create = (title: string) => {
    void flush()
    const doc = write(() => createDocument(title.trim().replace(/\s+/g, " ") || "Untitled document", folder))
    setNameDraft("")
    setError(null)
    setSelectedId(doc.id)
    setDraft(BLANK)
  }

  const upload = async (files: File[]) => {
    if (files.length === 0) return
    await flush()
    setError(null)
    let last: Task | null = null
    for (const file of files) {
      setBusy(`Reading ${file.name}…`)
      try {
        last = await write(() => createDocFromFile(file, folder))
      } catch (err) {
        console.error(err)
        setError(`Could not read ${file.name}.`)
      }
    }
    setBusy(null)
    if (fileRef.current) fileRef.current.value = ""
    if (last) setSelectedId(last.id)
  }

  const rename = () => {
    if (!selected) return
    const next = titleDraft.trim()
    if (!next) {
      setTitleDraft(itemTitle(selected))
      return
    }
    if (next !== itemTitle(selected)) write(() => renameDocument(selected.id, next))
  }

  const remove = () => {
    if (!selected) return
    if (!window.confirm(`Delete "${itemTitleOrUntitled(selected, "Untitled document")}" permanently?`)) return
    if (pending.current?.id === selected.id) pending.current = null
    write(() => deleteDocument(selected.id))
    setSelectedId(null)
  }

  const titles = useMemo(() => docs.map((d) => itemTitle(d)), [docs])
  const openTopic = (title: string) => {
    const key = title.trim().toLowerCase()
    const hit = docs.find((d) => itemTitle(d).trim().toLowerCase() === key)
    if (hit) open(hit.id)
    else if (key) create(title)
  }

  return (
    <div className="ops-panel ops-docs">
      <div className="ops-deck ops-docs-deck">
        <div className="ops-deck-head">
          Docs <span title="Docs tab folder">{folder}</span>
        </div>
        <div className="ops-docs-body">
          <aside className="ops-docs-side">
            <form
              className="ops-docs-new"
              onSubmit={(e) => {
                e.preventDefault()
                create(nameDraft)
              }}
            >
              <input
                className="ops-input"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                placeholder="Name a new doc"
                aria-label="New doc name"
              />
              <button type="submit" className="ops-btn ops-keycap is-primary" data-no95="">
                New
              </button>
            </form>
            <button
              type="button"
              className="ops-btn ops-keycap ops-docs-upload"
              data-no95=""
              disabled={!!busy}
              onClick={() => fileRef.current?.click()}
            >
              {busy ?? "Upload"}
            </button>
            <input
              ref={fileRef}
              type="file"
              hidden
              multiple
              accept="application/pdf,.pdf,.md,.markdown,.txt,text/plain,text/markdown,.html,.htm,text/html"
              onChange={(e) => void upload(Array.from(e.target.files ?? []))}
            />
            {error && <p className="ops-hint">{error}</p>}
            {docs.length === 0 ? (
              <p className="ops-hint">No docs yet. Name one above, or upload a PDF, Markdown, text or HTML file.</p>
            ) : (
              <ul className="ops-docs-list" aria-label="Operation docs">
                {docs.map((d) => (
                  <li key={d.id}>
                    <button
                      type="button"
                      className="ops-docs-row"
                      data-no95=""
                      aria-current={d.id === selectedId ? "true" : undefined}
                      onClick={() => open(d.id)}
                    >
                      <span className="ops-docs-row-title">{itemTitleOrUntitled(d, "Untitled document")}</span>
                      <span className="ops-docs-row-date">{shortDate(documentUpdatedAt(d))}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>
          <section className="ops-docs-main">
            {selected ? (
              <>
                <div className="ops-docs-titlebar">
                  <input
                    className="ops-input ops-docs-title"
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    onBlur={rename}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur()
                    }}
                    aria-label="Doc name"
                  />
                  <span className={`ops-docs-save is-${saveState}`}>
                    {saveState === "saving" ? "Saving" : saveState === "error" ? "Not saved" : "Saved"}
                  </span>
                  <button type="button" className="ops-btn ops-keycap" data-no95="" onClick={() => open(null)}>
                    Close
                  </button>
                  <button type="button" className="ops-btn ops-keycap" data-no95="" onClick={remove}>
                    Delete
                  </button>
                </div>
                <div className="ops-docs-editor">
                  <DocumentEditor
                    docId={selected.id}
                    value={draft}
                    onChange={onBody}
                    onBlur={() => void flush()}
                    documentFont={documentFont(selected)}
                    onDocumentFontChange={(font) => write(() => setDocumentFont(selected.id, font))}
                    placeholder="Start writing…"
                    topicTitles={titles}
                    selfTitle={titleDraft}
                    onTopic={openTopic}
                  />
                </div>
              </>
            ) : (
              <p className="ops-hint ops-docs-empty">
                {docs.length ? "Pick a doc to read or edit it." : "This operation has no docs yet."}
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
