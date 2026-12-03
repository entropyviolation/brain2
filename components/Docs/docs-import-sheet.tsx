/**
 * components/Docs/docs-import-sheet.tsx — Review one Drive file or Note
 *
 * Import writes a Docs page. Skip leaves it out. Nothing is written in bulk.
 */
"use client"

import { useCallback, useEffect, useState } from "react"
import {
  driveRowToHtml,
  exportDrivePage,
  importedSourceIds,
  installIphoneReader,
  listDriveDocs,
  listMacNotes,
  loadMacNote,
  noteToDocHtml,
  openIphoneReader,
  pollIphoneNotes,
  signInToGoogle,
  startIphoneNotesImport,
  type ImportRow,
} from "@/lib/docs-import"
import { createImportedDocument } from "./doc-actions"

export type DocsImportKind = "google" | "mac" | "iphone"

const TITLES: Record<DocsImportKind, string> = {
  google: "Import from Google Drive",
  mac: "Import from Mac Notes",
  iphone: "Import from iPhone Notes",
}

interface DocsImportSheetProps {
  kind: DocsImportKind
  onClose: () => void
}

function folderFor(kind: DocsImportKind, row: ImportRow): string {
  if (kind === "google") return row.folder ? `Google Drive/${row.folder}` : "Google Drive"
  if (kind === "mac") {
    const parts = ["Mac Notes", row.account, row.folder].filter(Boolean)
    return parts.join("/")
  }
  return row.folder ? `iPhone Notes/${row.folder}` : "iPhone Notes"
}

export function DocsImportSheet({ kind, onClose }: DocsImportSheetProps) {
  const [rows, setRows] = useState<ImportRow[]>([])
  const [skipped, setSkipped] = useState(0)
  const [index, setIndex] = useState(0)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState("")
  const [preview, setPreview] = useState("")
  const [login, setLogin] = useState(false)
  const [postUrl, setPostUrl] = useState("")
  const [heard, setHeard] = useState(0)

  const loadList = useCallback(async () => {
    setBusy(true)
    setError("")
    const known = importedSourceIds()
    if (kind === "google") {
      const result = await listDriveDocs()
      if (!result.ok) {
        setError(result.error || "Could not list Google Drive.")
        setBusy(false)
        return
      }
      const docs = (result.docs || []).filter((doc) => !known.has(doc.id))
      setSkipped((result.docs || []).length - docs.length)
      setRows(docs)
      setIndex(0)
      setBusy(false)
      return
    }
    if (kind === "mac") {
      const result = await listMacNotes()
      if (!result.ok) {
        setError(result.error || "Could not read Notes.")
        setBusy(false)
        return
      }
      const notes = (result.notes || []).filter((note) => !known.has(note.id))
      setSkipped((result.notes || []).length - notes.length)
      setRows(notes)
      setIndex(0)
      setBusy(false)
      return
    }
    const started = await startIphoneNotesImport()
    if (!started.ok) {
      setError(started.error)
      setBusy(false)
      return
    }
    setPostUrl(started.session.postUrl)
    setBusy(false)
  }, [kind])

  useEffect(() => {
    void loadList()
  }, [loadList])

  useEffect(() => {
    if (kind !== "iphone" || !postUrl) return
    let stop = false
    const tick = async () => {
      const token = postUrl.split("/").pop() || ""
      const result = await pollIphoneNotes(token)
      if (stop || !result.ok) return
      const known = importedSourceIds()
      const notes = (result.notes || []).filter((note) => !known.has(note.id))
      setHeard((result.notes || []).length)
      setRows((prev) => {
        if (notes.length === prev.length && notes.every((note, i) => note.id === prev[i]?.id)) return prev
        return notes.map((note) => {
          const prior = prev.find((row) => row.id === note.id)
          return prior?.html ? { ...note, html: prior.html } : note
        })
      })
    }
    void tick()
    const timer = window.setInterval(() => void tick(), 1500)
    return () => {
      stop = true
      window.clearInterval(timer)
    }
  }, [kind, postUrl])

  const row = rows[index]

  useEffect(() => {
    if (!row || row.html) {
      setPreview(row?.html || "")
      setLogin(false)
      setBusy(false)
      return
    }
    let stop = false
    setPreview("")
    setError("")
    setLogin(false)
    setBusy(true)
    void (async () => {
      if (kind === "google") {
        const exported = await exportDrivePage(row.id, row.kind === "sheet" ? "sheet" : "doc")
        if (stop) return
        if (!exported.ok) {
          setLogin(exported.code === "login")
          setError(exported.error || "Could not fetch that page.")
          setBusy(false)
          return
        }
        const html = driveRowToHtml(row, exported.html || "")
        if (stop) return
        setRows((prev) => prev.map((item) => (item.id === row.id ? { ...item, html } : item)))
        setPreview(html)
        setBusy(false)
        return
      }
      if (kind === "mac") {
        const loaded = await loadMacNote(row.id)
        if (stop) return
        if (!loaded.ok || !loaded.note) {
          setError(loaded.error || "Could not read that note.")
          setBusy(false)
          return
        }
        const html = noteToDocHtml({ ...loaded.note, id: row.id })
        if (stop) return
        setRows((prev) => prev.map((item) => (item.id === row.id ? { ...item, html, passwordProtected: loaded.note?.passwordProtected } : item)))
        setPreview(html)
        setBusy(false)
        return
      }
      const html = noteToDocHtml({
        id: row.id,
        body: row.text || "",
        createdAt: row.createdAt,
        modifiedAt: row.modifiedAt,
        folder: row.folder,
        account: row.account || "On My iPhone",
      })
      if (stop) return
      setPreview(html)
      setBusy(false)
    })()
    return () => {
      stop = true
    }
  }, [kind, row])

  const advance = () => {
    setError("")
    setIndex((n) => n + 1)
  }

  const importCurrent = () => {
    if (!row) return
    const html = row.html || preview
    if (!html) return
    createImportedDocument({
      title: row.title,
      folder: folderFor(kind, row),
      html,
      createdAt: row.createdAt,
      modifiedAt: row.modifiedAt,
      source: kind === "google" ? "google-drive" : kind === "mac" ? "apple-notes" : "iphone-notes",
      sourceId: row.id,
    })
    setRows((prev) => prev.filter((item) => item.id !== row.id))
    setError("")
  }

  const waiting = kind === "iphone" && rows.length === 0
  const done = !busy && !waiting && index >= rows.length

  return (
    <div className="docs-link-overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="docs-link-dialog docs-import-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={TITLES[kind]}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation()
            onClose()
          }
        }}
      >
        <div className="docs-link-title">{TITLES[kind]}</div>
        <div className="docs-link-body docs-import-body">
          <p className="docs-import-count">
            {waiting
              ? heard
                ? `${heard} arrived`
                : "Waiting for Notes"
              : done
                ? rows.length
                  ? "That’s the last one"
                  : "Nothing new to import"
                : `${index + 1} of ${rows.length}`}
            {skipped ? ` · ${skipped} already in Docs` : ""}
          </p>
          {error ? <p className="docs-import-error">{error}</p> : null}
          {kind === "iphone" ? (
            <div className="docs-import-actions-row">
              <button type="button" className="docs-btn" onClick={() => void installIphoneReader().then((r) => r.ok || setError(r.error || ""))}>
                Install reader
              </button>
              <button
                type="button"
                className="docs-btn docs-btn-primary"
                disabled={!postUrl}
                onClick={() => void openIphoneReader(postUrl).then((r) => r.ok || setError(r.error || ""))}
              >
                Read Notes
              </button>
            </div>
          ) : null}
          {row && !done ? (
            <>
              <p className="docs-import-name">{row.title || "Untitled"}</p>
              <p className="docs-import-meta">
                {[row.kind === "sheet" ? "Sheet" : row.kind === "doc" ? "Doc" : "Note", row.folder, row.account]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {row.passwordProtected ? <p className="docs-import-error">This note is locked.</p> : null}
              {preview ? (
                <div className="docs-surface docs-import-preview" dangerouslySetInnerHTML={{ __html: preview }} />
              ) : (
                <p className="docs-import-meta">{busy ? "Fetching the page…" : ""}</p>
              )}
            </>
          ) : null}
          {waiting ? (
            <p className="docs-import-meta">
              Install the reader once, then Read Notes. Each note on the iPhone is sent here. Come back to this screen and choose Import or Skip.
            </p>
          ) : null}
        </div>
        <div className="docs-link-actions">
          <button type="button" className="docs-btn" onClick={onClose}>
            Close
          </button>
          <span className="docs-link-actions-spacer" />
          {login ? (
            <button
              type="button"
              className="docs-btn docs-btn-primary"
              onClick={() => {
                void signInToGoogle().then(() => {
                  setLogin(false)
                  setRows((prev) => prev.map((item) => (item.id === row?.id ? { ...item, html: undefined } : item)))
                })
              }}
            >
              Sign in to Google
            </button>
          ) : null}
          <button type="button" className="docs-btn" disabled={!row || index === 0} onClick={() => setIndex((n) => Math.max(0, n - 1))}>
            Back
          </button>
          <button type="button" className="docs-btn" disabled={!row || done} onClick={advance}>
            Skip
          </button>
          <button type="button" className="docs-btn docs-btn-primary" disabled={!row || done || !preview || !!row?.passwordProtected} onClick={importCurrent}>
            Import
          </button>
        </div>
      </div>
    </div>
  )
}
