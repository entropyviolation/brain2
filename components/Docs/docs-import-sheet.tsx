/**
 * components/Docs/docs-import-sheet.tsx — Pick Drive files or Notes, then import them
 *
 * The list shows titles only. Click a title to peek at the page. Tick rows
 * (shift-click ticks a run), then Import fetches and writes them one after
 * another. A failed row stays ticked so Import tries it again.
 */
"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  filterImportRows,
  importedSourceIds,
  installIphoneReader,
  listDriveDocs,
  listMacNotes,
  loadImportRow,
  openIphoneReader,
  pollIphoneNotes,
  startIphoneNotesImport,
  type ImportRow,
} from "@/lib/docs-import"
import { Download, FileDown, Search, Square, X } from "lucide-react"
import { ensureGoogleFontsLoaded, fontFamilyCss, fontsInHtml, isAllowedFont } from "@/lib/google-fonts"
import { KeycapClose } from "@/components/keycap-close"
import { createImportedDocument } from "./doc-actions"

export type DocsImportKind = "google" | "mac" | "iphone"

const TITLES: Record<DocsImportKind, string> = {
  google: "Import from Google Drive",
  mac: "Import from Mac Notes",
  iphone: "Import from iPhone Notes",
}

type RowStatus = "fetching" | "failed"

interface RowState {
  status: RowStatus
  error?: string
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

function kindLabel(row: ImportRow): string {
  return row.kind === "sheet" ? "Sheet" : row.kind === "doc" ? "Doc" : "Note"
}

function editedText(row: ImportRow): string {
  const when = row.modifiedAt ? new Date(row.modifiedAt) : null
  if (!when || Number.isNaN(when.getTime())) return ""
  return `Edited ${when.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`
}

function metaText(row: ImportRow): string {
  const place = [row.account, row.folder].filter(Boolean).join(" / ")
  return [editedText(row), place].filter(Boolean).join(" · ")
}

const STATUS_TEXT: Record<RowStatus, string> = {
  fetching: "Fetching",
  failed: "Failed",
}

export function DocsImportSheet({ kind, onClose }: DocsImportSheetProps) {
  const [rows, setRows] = useState<ImportRow[]>([])
  const [skipped, setSkipped] = useState(0)
  const [listing, setListing] = useState(true)
  const [error, setError] = useState("")
  const [postUrl, setPostUrl] = useState("")
  const [heard, setHeard] = useState(0)
  const [query, setQuery] = useState("")
  const [picked, setPicked] = useState<Set<string>>(() => new Set())
  const [states, setStates] = useState<Record<string, RowState>>({})
  const [imported, setImported] = useState(0)
  const [peekId, setPeekId] = useState<string | null>(null)
  const [peekBusy, setPeekBusy] = useState(false)
  const [peekError, setPeekError] = useState("")
  const [peekTry, setPeekTry] = useState(0)
  const [running, setRunning] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [runTotal, setRunTotal] = useState(0)
  const [runCount, setRunCount] = useState(0)
  const rowsRef = useRef(rows)
  rowsRef.current = rows
  const stopRef = useRef(false)
  const anchorRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      stopRef.current = true
    }
  }, [])

  const loadList = useCallback(async () => {
    setListing(true)
    setError("")
    const known = importedSourceIds()
    if (kind === "google" || kind === "mac") {
      const result = kind === "google" ? await listDriveDocs() : await listMacNotes()
      const all = kind === "google" ? (result as Awaited<ReturnType<typeof listDriveDocs>>).docs : (result as Awaited<ReturnType<typeof listMacNotes>>).notes
      if (!result.ok) {
        setError(result.error || (kind === "google" ? "Could not list Google Drive." : "Could not read Notes."))
        setListing(false)
        return
      }
      const fresh = (all || []).filter((row) => !known.has(row.id))
      setSkipped((all || []).length - fresh.length)
      setRows(fresh)
      setListing(false)
      return
    }
    const started = await startIphoneNotesImport()
    if (!started.ok) {
      setError(started.error)
      setListing(false)
      return
    }
    setPostUrl(started.session.postUrl)
    setListing(false)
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
        // A note imported here is in `known`, so it stays off the list.
        const merged = notes.map((note) => {
          const prior = prev.find((row) => row.id === note.id)
          return prior?.html ? { ...note, html: prior.html } : note
        })
        if (merged.length === prev.length && merged.every((row, i) => row.id === prev[i]?.id && row.html === prev[i]?.html)) return prev
        return merged
      })
    }
    void tick()
    const timer = window.setInterval(() => void tick(), 1500)
    return () => {
      stop = true
      window.clearInterval(timer)
    }
  }, [kind, postUrl])

  const visible = useMemo(() => filterImportRows(rows, query), [rows, query])
  useEffect(() => {
    anchorRef.current = null
  }, [query])
  const peekRow = peekId ? rows.find((row) => row.id === peekId) : undefined
  // Drive pages come through the browser one at a time; a peek would cancel the run.
  const peekLocked = running && kind === "google"

  useEffect(() => {
    if (!peekRow || peekRow.html || peekLocked) {
      setPeekBusy(false)
      return
    }
    let stop = false
    setPeekBusy(true)
    setPeekError("")
    void (async () => {
      const loaded = await loadImportRow(kind, peekRow)
      if (stop || loaded.code === "cancelled") return
      setPeekBusy(false)
      if (!loaded.ok || !loaded.html) {
        setPeekError(loaded.error || "Could not fetch that page.")
        return
      }
      setRows((prev) => prev.map((item) => (item.id === peekRow.id ? { ...item, html: loaded.html, font: loaded.font } : item)))
    })()
    return () => {
      stop = true
    }
    // Refetch only when the peeked row or a retry changes, not on every rows update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, peekId, peekTry, peekLocked])

  const peekFont = peekRow?.font && isAllowedFont(peekRow.font) ? peekRow.font : ""
  const peekHtml = peekRow?.html || ""

  useEffect(() => {
    if (!peekHtml) return
    ensureGoogleFontsLoaded([...(peekFont ? [peekFont] : []), ...fontsInHtml(peekHtml)])
  }, [peekHtml, peekFont])

  const togglePick = (index: number, shift: boolean) => {
    const row = visible[index]
    if (!row) return
    const on = !picked.has(row.id)
    const anchor = anchorRef.current
    const [from, to] = shift && anchor !== null ? [Math.min(anchor, index), Math.max(anchor, index)] : [index, index]
    setPicked((prev) => {
      const next = new Set(prev)
      for (let i = from; i <= to; i++) {
        const item = visible[i]
        if (!item) continue
        if (on) next.add(item.id)
        else next.delete(item.id)
      }
      return next
    })
    anchorRef.current = index
  }

  const pickShown = (on: boolean) => {
    setPicked((prev) => {
      const next = new Set(prev)
      for (const row of visible) {
        if (on) next.add(row.id)
        else next.delete(row.id)
      }
      return next
    })
  }

  const setState = (id: string, state: RowState) => setStates((prev) => ({ ...prev, [id]: state }))

  const importPicked = async () => {
    const queue = rowsRef.current.filter((row) => picked.has(row.id)).map((row) => row.id)
    if (queue.length === 0) return
    stopRef.current = false
    setRunning(true)
    setStopping(false)
    setRunTotal(queue.length)
    setRunCount(0)
    setError("")
    let failed = 0
    for (const id of queue) {
      if (stopRef.current) break
      const row = rowsRef.current.find((item) => item.id === id)
      if (!row) continue
      setState(id, { status: "fetching" })
      const loaded = await loadImportRow(kind, row)
      if (loaded.code === "cancelled") {
        setStates((prev) => {
          const next = { ...prev }
          delete next[id]
          return next
        })
        break
      }
      if (!loaded.ok || !loaded.html) {
        failed += 1
        setState(id, { status: "failed", error: loaded.error || "Could not fetch that page." })
      } else {
        createImportedDocument({
          title: row.title,
          folder: folderFor(kind, row),
          html: loaded.html,
          createdAt: row.createdAt,
          modifiedAt: row.modifiedAt,
          source: kind === "google" ? "google-drive" : kind === "mac" ? "apple-notes" : "iphone-notes",
          sourceId: row.id,
          font: loaded.font,
        })
        // Imported rows leave the list; the note above counts them.
        setRows((prev) => prev.filter((item) => item.id !== id))
        setStates((prev) => {
          const next = { ...prev }
          delete next[id]
          return next
        })
        setImported((n) => n + 1)
        setPeekId((current) => (current === id ? null : current))
        setPicked((prev) => {
          const next = new Set(prev)
          next.delete(id)
          return next
        })
      }
      setRunCount((n) => n + 1)
    }
    if (failed) setError(`${failed} could not be fetched. They are still ticked; Import tries them again.`)
    anchorRef.current = null
    setRunning(false)
    setStopping(false)
  }

  const pickedCount = rows.filter((row) => picked.has(row.id)).length
  const waiting = kind === "iphone" && rows.length === 0
  const pad = (n: number, width: number) => String(n).padStart(width, "0")
  const readout = listing
    ? "Listing"
    : waiting
      ? heard
        ? `${heard} arrived`
        : "Waiting"
      : running
        ? `${pad(Math.min(runCount + 1, runTotal), String(runTotal).length)} / ${runTotal}`
        : pickedCount
          ? `${pickedCount} picked`
          : `${rows.length} to import`

  return (
    <div className="docs-link-overlay docs-import-overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="docs-import-dialog is-list"
        role="dialog"
        aria-modal="true"
        aria-label={TITLES[kind]}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation()
            if (peekId) setPeekId(null)
            else onClose()
          }
        }}
      >
        <header className="docs-import-cap">
          <div className="docs-import-crt">
            <FileDown className="docs-title-icon" aria-hidden />
            <h2>{TITLES[kind]}</h2>
            <span className="docs-import-readout" aria-live="polite">
              {readout}
            </span>
          </div>
          <KeycapClose onClick={onClose} />
        </header>

        {running ? (
          <div className="docs-import-meter" aria-hidden="true">
            <span style={{ width: `${runTotal ? Math.min(100, (runCount / runTotal) * 100) : 0}%` }} />
          </div>
        ) : null}

        <div className="docs-import-body">
          {skipped || imported ? (
            <p className="docs-import-note">
              {[skipped ? `${skipped} already in Docs, left off the list.` : "", imported ? `${imported} imported just now.` : ""].filter(Boolean).join(" ")}
            </p>
          ) : null}
          {error ? (
            <div className="docs-import-alert" role="alert">
              <span className="docs-import-lamp" aria-hidden="true" />
              <span className="docs-import-alert-text">{error}</span>
            </div>
          ) : null}
          {kind === "iphone" ? (
            <div className="docs-import-actions-row">
              <button type="button" className="docs-btn docs-cap" data-no95 onClick={() => void installIphoneReader().then((r) => r.ok || setError(r.error || ""))}>
                Install reader
              </button>
              <button
                type="button"
                className="docs-btn docs-cap is-primary"
                data-no95
                disabled={!postUrl}
                onClick={() => void openIphoneReader(postUrl).then((r) => r.ok || setError(r.error || ""))}
              >
                Read Notes
              </button>
            </div>
          ) : null}
          {waiting ? (
            <p className="docs-import-note">
              Install the reader once, then Read Notes. Each note on the iPhone is sent here. Come back to this screen, tick the ones you want, and Import.
            </p>
          ) : null}

          {rows.length > 0 ? (
            <>
              <div className="docs-import-tools">
                <label className="docs-home-search docs-import-search">
                  <Search className="docs-home-search-icon" aria-hidden />
                  <input type="text" placeholder="Filter titles and folders" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Filter titles" />
                  {query ? (
                    <button type="button" className="docs-home-search-clear" data-no95 aria-label="Clear filter" onClick={() => setQuery("")}>
                      <X className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  ) : null}
                </label>
                <button type="button" className="docs-btn docs-cap" data-no95 disabled={running} onClick={() => pickShown(true)}>
                  Tick {query ? "shown" : "all"}
                </button>
                <button type="button" className="docs-btn docs-cap" data-no95 disabled={running || pickedCount === 0} onClick={() => pickShown(false)}>
                  Untick
                </button>
                <span className="docs-import-count">
                  {visible.length === rows.length ? `${rows.length} listed` : `${visible.length} of ${rows.length}`}
                </span>
              </div>

              <div className="docs-import-split">
                <ul className="docs-import-list" aria-label="Files to import">
                  {visible.map((row, index) => {
                    const state = states[row.id]
                    return (
                      <li key={row.id} className="docs-import-row" data-state={state?.status || "open"} data-peek={row.id === peekId ? "on" : undefined}>
                        <input
                          type="checkbox"
                          className="docs-import-checkbox"
                          aria-label={`Pick ${row.title || "Untitled"}`}
                          checked={picked.has(row.id)}
                          disabled={running}
                          onChange={() => undefined}
                          onClick={(e) => togglePick(index, e.shiftKey)}
                        />
                        <span className="docs-import-tag" data-kind={row.kind}>
                          {kindLabel(row)}
                        </span>
                        <button
                          type="button"
                          className="docs-import-rowtitle"
                          data-no95
                          title={state?.error || "Peek at this page"}
                          onClick={() => {
                            setPeekError("")
                            setPeekId(row.id === peekId ? null : row.id)
                          }}
                        >
                          <span className="docs-import-rowname">{row.title || "Untitled"}</span>
                          <span className="docs-import-rowmeta">{metaText(row)}</span>
                        </button>
                        {state ? <span className="docs-import-state">{STATUS_TEXT[state.status]}</span> : null}
                      </li>
                    )
                  })}
                  {visible.length === 0 ? <li className="docs-import-empty">Nothing matches that filter.</li> : null}
                </ul>

                <div className="docs-import-well docs-import-peek">
                  {peekRow ? (
                    <>
                      <div className="docs-import-peekhead">
                        <span className="docs-import-tag" data-kind={peekRow.kind}>
                          {kindLabel(peekRow)}
                        </span>
                        <div className="docs-import-headtext">
                          <p className="docs-import-name">{peekRow.title || "Untitled"}</p>
                          <p className="docs-import-meta">{[metaText(peekRow), peekFont].filter(Boolean).join(" · ")}</p>
                        </div>
                      </div>
                      {peekHtml ? (
                        <div
                          className="docs-surface docs-import-preview"
                          style={peekFont ? { fontFamily: fontFamilyCss(peekFont) } : undefined}
                          dangerouslySetInnerHTML={{ __html: peekHtml }}
                        />
                      ) : peekError ? (
                        <div className="docs-import-peekfail">
                          <p className="docs-import-empty">{peekError}</p>
                          <button type="button" className="docs-btn docs-cap" data-no95 onClick={() => setPeekTry((n) => n + 1)}>
                            Try again
                          </button>
                        </div>
                      ) : (
                        <p className="docs-import-empty">
                          {peekLocked
                            ? "Peek waits until the import run is done."
                            : peekBusy
                              ? kind === "google"
                                ? "Your browser is downloading the page from Google. It shows here when it lands in Downloads."
                                : "Fetching the page…"
                              : "No preview yet."}
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="docs-import-empty">
                      Click a title to peek at it.
                      {kind === "google" ? " A Google page comes through your browser, so a peek takes a few seconds." : ""}
                    </p>
                  )}
                </div>
              </div>
            </>
          ) : null}
          {!listing && !waiting && rows.length === 0 && !error ? <p className="docs-import-empty">Nothing new to import.</p> : null}
          {listing ? <p className="docs-import-empty">Listing…</p> : null}
        </div>

        <footer className="docs-import-bay">
          <span className="docs-import-hint">
            {running
              ? stopping
                ? "Stopping after this one."
                : kind === "google"
                  ? "Each page comes through your browser, one at a time."
                  : "Importing one at a time."
              : "Shift-click a box to tick a run."}
          </span>
          <span className="docs-import-spacer" />
          {running ? (
            <button
              type="button"
              className="docs-btn docs-cap"
              data-no95
              disabled={stopping}
              onClick={() => {
                stopRef.current = true
                setStopping(true)
              }}
            >
              <Square className="h-3.5 w-3.5" aria-hidden />
              Stop
            </button>
          ) : null}
          <button type="button" className="docs-btn docs-cap is-primary" data-no95 disabled={running || pickedCount === 0} onClick={() => void importPicked()}>
            <Download className="h-3.5 w-3.5" aria-hidden />
            {pickedCount ? `Import ${pickedCount}` : "Import"}
          </button>
        </footer>
      </div>
    </div>
  )
}
