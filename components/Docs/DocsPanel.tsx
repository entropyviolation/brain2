/**
 * components/Docs/DocsPanel.tsx — Top-level Docs tab (Brain2 document editor)
 *
 * Windows 95–skinned document workspace: folder sidebar, Google Docs-style
 * folder homepage, and a single-pane WYSIWYG editor. Document HTML is stored
 * in IndexedDB (`lib/doc-persist.ts`) so new notes actually survive refresh.
 */
"use client"

import { SecretMark } from "@/components/Secrets/SecretMark"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Archive, ArrowLeft, Download, FileDown, FileText, FileUp, Folder, Info, Link2, Network, Plus, Save, Trash2, Waypoints } from "lucide-react"
import { orbFor } from "@/components/Icons"
import { useTaskStore } from "@/lib/task-store"
import { APP_NAV_KEYS, writeStoredTab, writeStoredId, readStoredId, DOCS_SIDEBAR_SCROLL_SLOT } from "@/lib/app-navigation"
import { subscribeNavRestore } from "@/lib/screen-location"
import { usePersistedScroll } from "@/lib/use-persisted-scroll"
import { exportDocumentAsPdf, exportDocumentsAsPdf } from "@/lib/doc-export"
import { documentToMarkdown, documentsToMarkdown, downloadTextFile, markdownFileName } from "@/lib/doc-markdown"
import { htmlToPlainText } from "@/lib/doc-html"
import { linkTitlesInHtml, renameTopicInHtml } from "@/lib/doc-wiki"
import { registerItemWriteSurface, withItemWriteSource } from "@/lib/item-write-source"
import { listPersistedDocs } from "@/lib/doc-persist"
import { DocumentEditor } from "@/components/Docs/DocumentEditor"
import { DocsHome, docMatchesQuery } from "@/components/Docs/DocsHome"
import { DocsImportSheet, type DocsImportKind } from "@/components/Docs/docs-import-sheet"
import { isIosApp } from "@/lib/docs-import"
import { DocInfoDialog } from "@/components/Docs/DocInfoDialog"
import { itemTitle, itemTitleOrUntitled } from "@/lib/item-utils"
import { normalizeTitle } from "@/lib/graph/extract/relation-phrases"
import { buildTopicGraph, type DocText } from "@/lib/doc-topics"
import { DocGraph } from "@/components/Docs/DocGraph"
import { DocSwitcher } from "@/components/Docs/DocSwitcher"
import { TopicRail } from "@/components/Docs/TopicRail"
import { TextNetwork } from "@/components/Docs/TextNetwork"
import {
  createDocument,
  createDocumentFromPdf,
  deleteDocument,
  documentFolder,
  documentFont,
  documentPageSetup,
  documentStatus,
  hydrateDocumentsFromIdb,
  listDocumentFolders,
  listDocuments,
  loadDocumentBody,
  markDocumentOpened,
  renameDocument,
  setDocumentBody,
  setDocumentFolder,
  setDocumentFont,
  setDocumentStatus,
} from "./doc-actions"
import { DayLogBar, DayLogMaker } from "./day-log-bar"
import { dayLogDateOf } from "@/lib/day-log-bimby/file"
import { DAY_LOG_FOLDER, DAY_LOG_PARENT } from "@/lib/day-log-bimby/render"
import { DAY_LOG_WRITTEN_EVENT } from "@/lib/day-log-bimby/run"
import { WeekLogBar, WeekLogMaker } from "./week-log-bar"
import { WEEK_LOG_FOLDER, weekLogStartOf } from "@/lib/week-log-bimby/week"
import "./docs.css"

const ALL_FOLDER = "__all__"
const UNFILED = "__unfiled__"

/** Folders that always show, even empty. A "/" in a folder label nests it under its parent. */
const BUILTIN_FOLDERS = [DAY_LOG_PARENT, DAY_LOG_FOLDER, WEEK_LOG_FOLDER]

/** Every folder in use, the built-in ones, and each nested folder's parents, sorted so a child follows its parent. */
export function folderTree(used: string[]): string[] {
  const set = new Set<string>([...used, ...BUILTIN_FOLDERS])
  for (const f of [...set]) {
    const parts = f.split("/")
    for (let i = 1; i < parts.length; i++) set.add(parts.slice(0, i).join("/"))
  }
  return [...set].sort((a, b) => a.localeCompare(b))
}

/** A doc is in a folder when its label is that folder or one nested under it. */
const inFolder = (label: string, folder: string) => label === folder || label.startsWith(`${folder}/`)

registerItemWriteSurface({ id: "docs-link-mention", label: "Docs link mention" })

export function DocsPanel() {
  const tasks = useTaskStore((s) => s.tasks)
  const docs = useMemo(() => listDocuments(tasks), [tasks])
  const folders = useMemo(() => folderTree(listDocumentFolders(docs)), [docs])

  const [folderFilter, setFolderFilter] = useState<string>(() => readStoredId(APP_NAV_KEYS.docsFolder) || ALL_FOLDER)
  const [selectedId, setSelectedId] = useState<string | null>(() => readStoredId(APP_NAV_KEYS.docsDocId))
  const [draft, setDraft] = useState("")
  const [titleDraft, setTitleDraft] = useState("")
  const [folderDraft, setFolderDraft] = useState("")
  const [saveState, setSaveState] = useState<"saved" | "saving" | "error">("saved")
  const [query, setQuery] = useState("")
  const [graphOn, setGraphOn] = useState(false)
  /** The Graph pane has two faces: pages and their links, or the words inside them (text network). */
  const [graphFace, setGraphFace] = useState<"pages" | "words">("pages")
  const [homeBodies, setHomeBodies] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [hydrated, setHydrated] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  const [switcherOpen, setSwitcherOpen] = useState(false)
  const [linkTick, setLinkTick] = useState(0)
  const [jump, setJump] = useState<{ id: string; heading: string; token: number } | null>(null)
  const jumpN = useRef(0)
  const draftRef = useRef("")
  const [openStamp, setOpenStamp] = useState<{ id: string; prev: Date | null; now: Date } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingBody = useRef<string | null>(null)
  const selectedIdRef = useRef<string | null>(selectedId)
  const pdfInputRef = useRef<HTMLInputElement>(null)
  const [importer, setImporter] = useState<DocsImportKind | null>(null)
  const [onPhone, setOnPhone] = useState(false)
  useEffect(() => {
    setOnPhone(isIosApp())
  }, [])
  const openStampRef = useRef<{ id: string; prev: Date | null; now: Date } | null>(null)
  const sidebarListRef = useRef<HTMLUListElement>(null)

  selectedIdRef.current = selectedId
  draftRef.current = draft
  usePersistedScroll(DOCS_SIDEBAR_SCROLL_SLOT, sidebarListRef)

  const selected = useMemo(
    () => docs.find((d) => d.id === selectedId) ?? null,
    [docs, selectedId],
  )

  const visibleDocs = useMemo(() => {
    if (folderFilter === ALL_FOLDER) return docs.filter((d) => documentStatus(d) !== "archived")
    if (folderFilter === UNFILED) {
      return docs.filter((d) => !documentFolder(d) && documentStatus(d) !== "archived")
    }
    return docs.filter((d) => inFolder(documentFolder(d), folderFilter) && documentStatus(d) !== "archived")
  }, [docs, folderFilter])

  const searchedDocs = useMemo(
    () => visibleDocs.filter((d) => docMatchesQuery(d, query, homeBodies[d.id])),
    [visibleDocs, query, homeBodies],
  )

  // Drop a stale selection after IDB hydrate; do not auto-open the first document.
  useEffect(() => {
    if (!hydrated) return
    if (!selectedId) return
    if (docs.some((d) => d.id === selectedId)) return
    setSelectedId(null)
  }, [docs, selectedId, hydrated])

  useEffect(() => {
    writeStoredId(APP_NAV_KEYS.docsDocId, selectedId)
  }, [selectedId])

  useEffect(() => {
    writeStoredTab(APP_NAV_KEYS.docsFolder, folderFilter)
  }, [folderFilter])

  useEffect(() => {
    return subscribeNavRestore(() => {
      setSelectedId(readStoredId(APP_NAV_KEYS.docsDocId))
      setFolderFilter(readStoredId(APP_NAV_KEYS.docsFolder) || ALL_FOLDER)
    })
  }, [])

  useEffect(() => {
    void hydrateDocumentsFromIdb().finally(() => setHydrated(true))
  }, [])

  useEffect(() => {
    let cancelled = false
    void listPersistedDocs().then((records) => {
      if (cancelled) return
      const next: Record<string, string> = {}
      for (const rec of records) next[rec.id] = rec.body
      setHomeBodies(next)
    })
    return () => {
      cancelled = true
    }
  }, [docs.length, selectedId, saveState])

  useEffect(() => {
    if (!selected) {
      setDraft("")
      setTitleDraft("")
      setFolderDraft("")
      openStampRef.current = null
      pendingBody.current = null
      setSaveState("saved")
      return
    }
    pendingBody.current = null
    setInfoOpen(false)
    // One stamp per visit (a dev double-run of this effect must not eat "last opened").
    if (openStampRef.current?.id !== selected.id) {
      openStampRef.current = { id: selected.id, prev: markDocumentOpened(selected.id), now: new Date() }
    }
    setOpenStamp(openStampRef.current)
    setTitleDraft(itemTitle(selected))
    setFolderDraft(documentFolder(selected))
    setSaveState("saved")
    setDraft(selected.body ?? "")
    const id = selected.id
    let cancelled = false
    void loadDocumentBody(id, selected.body ?? "").then((html) => {
      if (cancelled || selectedIdRef.current !== id) return
      setDraft(html)
    })
    return () => {
      cancelled = true
    }
  }, [selected?.id])

  // A Day Log or Week Log rebuilt while open: show the new body unless there are unsaved keystrokes.
  useEffect(() => {
    const onWritten = (e: Event) => {
      const id = (e as CustomEvent<{ docId: string }>).detail?.docId
      if (!id || id !== selectedIdRef.current || pendingBody.current !== null) return
      void loadDocumentBody(id, "").then((html) => {
        if (html && selectedIdRef.current === id && pendingBody.current === null) setDraft(html)
      })
    }
    window.addEventListener(DAY_LOG_WRITTEN_EVENT, onWritten)
    return () => window.removeEventListener(DAY_LOG_WRITTEN_EVENT, onWritten)
  }, [])

  const flushBody = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
    const id = selectedIdRef.current
    const body = pendingBody.current
    if (!id || body === null) return
    setSaveState("saving")
    try {
      const ok = await setDocumentBody(id, body)
      if (pendingBody.current === body) pendingBody.current = null
      if (!ok) {
        setSaveState("error")
        return
      }
      if (pendingBody.current === null) setSaveState("saved")
    } catch {
      setSaveState("error")
    }
  }, [])

  useEffect(() => () => {
    void flushBody()
  }, [flushBody])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "s") return
      const root = document.querySelector(".docs95")
      const active = document.activeElement
      if (!root || !active || !root.contains(active)) return
      e.preventDefault()
      void flushBody()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [flushBody])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== "o") return
      const root = document.querySelector(".docs95")
      if (!root || root.getClientRects().length === 0) return
      e.preventDefault()
      setSwitcherOpen(true)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  useEffect(() => {
    const flush = () => {
      void flushBody()
    }
    const onVis = () => {
      if (document.visibilityState === "hidden") flush()
    }
    window.addEventListener("beforeunload", flush)
    document.addEventListener("visibilitychange", onVis)
    return () => {
      window.removeEventListener("beforeunload", flush)
      document.removeEventListener("visibilitychange", onVis)
    }
  }, [flushBody])

  const handleBodyChange = useCallback(
    (html: string) => {
      setDraft(html)
      pendingBody.current = html
      if (timer.current) clearTimeout(timer.current)
      setSaveState("saving")
      timer.current = setTimeout(() => {
        void flushBody()
      }, 700)
    },
    [flushBody],
  )

  const handleCreate = () => {
    void flushBody()
    const folder = folderFilter !== ALL_FOLDER && folderFilter !== UNFILED ? folderFilter : ""
    const doc = createDocument("Untitled document", folder)
    setGraphOn(false)
    setSelectedId(doc.id)
    setDraft("<p><br></p>")
    setSaveState("saved")
  }

  const askJump = (id: string | null, heading?: string) => {
    if (!id || !heading?.trim()) return
    jumpN.current += 1
    setJump({ id, heading: heading.trim(), token: jumpN.current })
  }

  const openTopic = (title: string, heading = "") => {
    const key = normalizeTitle(title)
    if (!key) {
      askJump(selectedIdRef.current, heading)
      return
    }
    const hit = docs.find((d) => normalizeTitle(itemTitle(d)) === key)
    if (hit) {
      void flushBody()
      setGraphOn(false)
      setSwitcherOpen(false)
      setSelectedId(hit.id)
      askJump(hit.id, heading)
      return
    }
    void flushBody()
    const folder = folderFilter !== ALL_FOLDER && folderFilter !== UNFILED ? folderFilter : ""
    const doc = createDocument(title.trim().replace(/\s+/g, " ") || "Untitled document", folder)
    setGraphOn(false)
    setSwitcherOpen(false)
    setSelectedId(doc.id)
    setDraft("<p><br></p>")
    draftRef.current = "<p><br></p>"
    setSaveState("saved")
    askJump(doc.id, heading)
  }

  const rewriteTopic = useCallback(async (from: string, to: string, currentId: string) => {
    const records = await listPersistedDocs()
    const seen = new Set<string>()
    for (const rec of records) {
      seen.add(rec.id)
      if (rec.id === currentId) continue
      const next = renameTopicInHtml(rec.body, from, to)
      if (next !== rec.body) await setDocumentBody(rec.id, next)
    }
    for (const doc of listDocuments(useTaskStore.getState().tasks)) {
      if (seen.has(doc.id) || doc.id === currentId) continue
      const body = doc.body || ""
      const next = renameTopicInHtml(body, from, to)
      if (next !== body) await setDocumentBody(doc.id, next)
    }
    const html = pendingBody.current ?? draftRef.current
    const next = renameTopicInHtml(html, from, to)
    if (next !== html) {
      draftRef.current = next
      pendingBody.current = next
      setDraft(next)
      await setDocumentBody(currentId, next)
      if (pendingBody.current === next) pendingBody.current = null
    }
  }, [])

  /** Obsidian's unlinked-mention Link: the plain words in page `id` become `[[title]]` links. */
  const linkMentionIn = useCallback(
    async (id: string, title: string) => {
      const doc = docs.find((d) => d.id === id)
      const html = homeBodies[id] || doc?.body || (await loadDocumentBody(id)) || ""
      const next = linkTitlesInHtml(html, [title])
      if (next === html) return
      const ok = await withItemWriteSource({ surface: "docs-link-mention" }, () => setDocumentBody(id, next))
      if (ok) setHomeBodies((prev) => ({ ...prev, [id]: next }))
    },
    [docs, homeBodies],
  )

  const topicDocs = useMemo<DocText[]>(
    () =>
      docs
        .filter((d) => documentStatus(d) !== "archived")
        .map((d) => ({
          id: d.id,
          title: itemTitle(d),
          html: homeBodies[d.id] || d.body || "",
          created: d.createdAt ? new Date(d.createdAt).getTime() : undefined,
        })),
    [docs, homeBodies],
  )
  const liveDocs = useMemo<DocText[]>(
    () => topicDocs.map((d) => (d.id === selectedId ? { ...d, html: draft || d.html } : d)),
    [topicDocs, selectedId, draft],
  )
  const topicGraph = useMemo(() => buildTopicGraph(topicDocs), [topicDocs])
  const topicPreviews = useMemo(
    () =>
      liveDocs
        .filter((doc) => doc.id !== selectedId)
        .map((doc) => ({ title: doc.title, text: htmlToPlainText(doc.html).slice(0, 280) })),
    [liveDocs, selectedId],
  )

  const handleUploadPdf = async (file: File) => {
    setBusy("Reading PDF…")
    try {
      await flushBody()
      const folder = folderFilter !== ALL_FOLDER && folderFilter !== UNFILED ? folderFilter : ""
      const doc = await createDocumentFromPdf(file, folder)
      const html = await loadDocumentBody(doc.id, doc.body ?? "")
      setDraft(html)
      setSelectedId(doc.id)
      setSaveState("saved")
    } catch (err) {
      console.error(err)
      window.alert("Could not read that PDF. It may be encrypted or image-only.")
    } finally {
      setBusy(null)
      if (pdfInputRef.current) pdfInputRef.current.value = ""
    }
  }

  const handleDelete = () => {
    if (!selectedId) return
    if (typeof window !== "undefined" && !window.confirm("Delete this document permanently?")) return
    pendingBody.current = null
    deleteDocument(selectedId)
    setSelectedId(null)
  }

  const handleRenameBlur = () => {
    if (!selectedId || !selected) return
    const next = titleDraft.trim()
    const prev = itemTitle(selected)
    if (!next || next === prev) return
    renameDocument(selectedId, next)
    void rewriteTopic(prev, next, selectedId)
  }

  const handleFolderBlur = () => {
    if (!selectedId || !selected) return
    if (folderDraft.trim() !== documentFolder(selected)) {
      setDocumentFolder(selectedId, folderDraft)
    }
  }

  const exportRows = () => {
    if (selected) {
      return [
        {
          title: titleDraft.trim() || itemTitleOrUntitled(selected, "Untitled document"),
          html: pendingBody.current ?? draft,
          font: documentFont(selected),
          folder: documentFolder(selected),
          page: documentPageSetup(selected),
        },
      ]
    }
    return searchedDocs.map((doc) => ({
      title: itemTitleOrUntitled(doc, "Untitled document"),
      html: homeBodies[doc.id] || doc.body || "",
      font: documentFont(doc),
      folder: documentFolder(doc),
    }))
  }

  const handleExportMarkdown = () => {
    void (async () => {
      await flushBody()
      const rows = exportRows()
      if (rows.length === 0) return
      if (rows.length === 1) {
        const row = rows[0]!
        downloadTextFile(markdownFileName(row.title), documentToMarkdown(row.title, row.html))
        return
      }
      const name = folderFilter === ALL_FOLDER || folderFilter === UNFILED ? "Brain2 Docs" : folderLabel
      downloadTextFile(markdownFileName(name), documentsToMarkdown(rows))
    })()
  }

  const handleExportPdf = () => {
    void (async () => {
      await flushBody()
      const rows = exportRows()
      if (rows.length === 0) return
      if (rows.length === 1) exportDocumentAsPdf(rows[0]!)
      else exportDocumentsAsPdf(rows)
    })()
  }

  const folderChoices = useMemo(() => {
    const keys = [
      { id: ALL_FOLDER, label: "All documents" },
      { id: UNFILED, label: "Unfiled" },
      ...folders.map((f) => ({ id: f, label: f.split("/").pop() ?? f, depth: f.split("/").length - 1 })),
    ]
    return keys
  }, [folders])

  const folderLabel =
    folderFilter === ALL_FOLDER
      ? "All documents"
      : folderFilter === UNFILED
        ? "Unfiled"
        : folderFilter

  useEffect(() => {
    if (typeof window === "undefined") return
    const stored = readStoredId(APP_NAV_KEYS.docsFolder)
    if (!stored) return
    if (stored === ALL_FOLDER || stored === UNFILED || folders.includes(stored)) {
      setFolderFilter(stored)
    }
  }, [folders])

  const saveLabel = busy ?? (saveState === "saving" ? "Saving…" : saveState === "error" ? "Save failed" : "Saved")

  return (
    <div className="docs95" data-ui-name="Docs" data-ui-docs="components/Docs/README.md">
      <div className="docs-window">
        <div className="docs-title-bar">
          <div className="docs-title-bar-text">
            <FileText className="docs-title-icon" aria-hidden />
            <h2>Brain2 Docs</h2>
          </div>
          <div className="docs-title-bar-controls" aria-hidden="true">
            <span className="docs-title-btn">_</span>
            <span className="docs-title-btn">□</span>
            <span className="docs-title-btn docs-title-close">×</span>
          </div>
        </div>

        <div className="docs-menubar" role="menubar">
          {selected && (
            <button
              type="button"
              className="docs-btn docs-cap"
              data-no95
              onClick={() => {
                void flushBody()
                setGraphOn(false)
                setSelectedId(null)
              }}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Folder
            </button>
          )}
          <button type="button" className="docs-btn docs-cap is-primary" data-no95 onClick={handleCreate}>
            <Plus className="h-3.5 w-3.5" />
            New
          </button>
          <button type="button" className="docs-btn docs-cap" data-no95 onClick={() => setSwitcherOpen(true)}>
            Open
          </button>
          <button
            type="button"
            className="docs-btn docs-cap"
            data-no95
            onClick={() => pdfInputRef.current?.click()}
            disabled={!!busy}
          >
            <FileUp className="h-3.5 w-3.5" />
            Upload
          </button>
          <input
            ref={pdfInputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="docs-file-input"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void handleUploadPdf(f)
            }}
          />
          {selected && (
            <>
              <button type="button" className="docs-btn docs-cap" data-no95 onClick={() => void flushBody()}>
                <Save className="h-3.5 w-3.5" />
                Save
              </button>
              <button type="button" className="docs-btn docs-cap" data-no95 onClick={handleExportMarkdown}>
                <FileDown className="h-3.5 w-3.5" />
                Markdown
              </button>
              <button type="button" className="docs-btn docs-cap" data-no95 onClick={handleExportPdf} title="Save as PDF">
                <Download className="h-3.5 w-3.5" />
                PDF
              </button>
              <button type="button" className="docs-btn docs-cap" data-no95 onClick={() => setLinkTick((n) => n + 1)}>
                <Link2 className="h-3.5 w-3.5" />
                Link mentions
              </button>
              <button
                type="button"
                className="docs-btn docs-cap is-mod docs-btn-danger"
                data-no95
                onClick={handleDelete}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
              <SecretMark
                checked={selected.secret === true}
                onChange={(on) => useTaskStore.getState().updateTask({ ...selected, secret: on ? true : undefined })}
              />
              <button
                type="button"
                className="docs-btn docs-cap is-mod"
                data-no95
                onClick={() => setDocumentStatus(selected.id, "archived")}
                title="Archive document"
              >
                <Archive className="h-3.5 w-3.5" />
                Archive
              </button>
            </>
          )}
          {!selected ? (
            <>
              <button type="button" className="docs-btn docs-cap" data-no95 onClick={handleExportMarkdown} disabled={searchedDocs.length === 0}>
                <FileDown className="h-3.5 w-3.5" />
                Markdown
              </button>
              <button type="button" className="docs-btn docs-cap" data-no95 onClick={handleExportPdf} disabled={searchedDocs.length === 0} title="Save as PDF">
                <Download className="h-3.5 w-3.5" />
                PDF
              </button>
            </>
          ) : null}
          <button
            type="button"
            className="docs-btn docs-cap"
            data-no95
            aria-pressed={graphOn && graphFace === "pages"}
            onClick={() => {
              void flushBody()
              setGraphOn((on) => !(on && graphFace === "pages"))
              setGraphFace("pages")
            }}
          >
            <Waypoints className="h-3.5 w-3.5" />
            Graph
          </button>
          <button
            type="button"
            className="docs-btn docs-cap"
            data-no95
            aria-pressed={graphOn && graphFace === "words"}
            title="Text network: topics, gaps, and main concepts in the words"
            onClick={() => {
              void flushBody()
              setGraphOn((on) => !(on && graphFace === "words"))
              setGraphFace("words")
            }}
          >
            <Network className="h-3.5 w-3.5" />
            Network
          </button>
        </div>

        <div className="docs-body">
          <aside className="docs-sidebar" aria-label="Folders and documents">
            <div className="docs-sidebar-head">Folders</div>
            <ul className="docs-folder-list">
              {folderChoices.map((f) => (
                <li key={f.id}>
                  <button
                    type="button"
                    className="docs-folder-item"
                    style={"depth" in f && f.depth ? { paddingLeft: 8 + f.depth * 14 } : undefined}
                    title={f.id.startsWith("__") ? undefined : f.id}
                    aria-selected={folderFilter === f.id}
                    onClick={() => {
                      void flushBody()
                      setFolderFilter(f.id)
                      setSelectedId(null)
                      setQuery("")
                    }}
                  >
                    <Folder className="h-3.5 w-3.5" aria-hidden />
                    {f.label}
                  </button>
                </li>
              ))}
            </ul>
            <div className="docs-sidebar-head">Recent documents</div>
            {visibleDocs.length === 0 ? (
              <p className="docs-empty-side">No documents here. Click New to start.</p>
            ) : (
              <ul className="docs-doc-list" ref={sidebarListRef}>
                {visibleDocs.map((d) => (
                  <li key={d.id}>
                    <button
                      type="button"
                      className="docs-doc-item"
                      aria-selected={selectedId === d.id}
                      onClick={() => {
                        void flushBody()
                        setSelectedId(d.id)
                      }}
                    >
                      <img
                        src={orbFor(d.id)}
                        alt=""
                        className="docs-doc-orb"
                        width={14}
                        height={14}
                        loading="lazy"
                        decoding="async"
                      />
                      <span className="truncate">{itemTitleOrUntitled(d)}</span>
                      <span className="docs-doc-meta">{documentStatus(d)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>

          <section className="docs-main" aria-label={graphOn ? "Graph" : selected ? "Editor" : "Documents"}>
            {graphOn && graphFace === "words" ? (
              <TextNetwork
                docs={liveDocs}
                shownIds={searchedDocs.map((d) => d.id)}
                selectedId={selectedId}
                onOpen={(id) => {
                  void flushBody()
                  setGraphOn(false)
                  setSelectedId(id)
                }}
                onMakePage={openTopic}
              />
            ) : null}
            {graphOn && graphFace === "pages" ? (
              <DocGraph
                graph={topicGraph}
                docs={topicDocs}
                focusId={selectedId}
                onOpen={(id) => {
                  void flushBody()
                  setGraphOn(false)
                  setSelectedId(id)
                }}
                onCreate={openTopic}
              />
            ) : null}
            {!graphOn && !selected && folderFilter === DAY_LOG_FOLDER ? (
              <DayLogMaker
                onBuilt={(id) => {
                  void flushBody()
                  setSelectedId(id)
                }}
              />
            ) : null}
            {!graphOn && !selected && folderFilter === WEEK_LOG_FOLDER ? (
              <WeekLogMaker
                onBuilt={(id) => {
                  void flushBody()
                  setSelectedId(id)
                }}
              />
            ) : null}
            {!graphOn && !selected ? (
              <>
                <DocsHome
                  folderLabel={folderLabel}
                  folderId={folderFilter}
                  docs={searchedDocs}
                  bodies={homeBodies}
                  query={query}
                  onQueryChange={setQuery}
                  onOpen={(id) => {
                    void flushBody()
                    setSelectedId(id)
                  }}
                  onCreate={handleCreate}
                  onUpload={() => pdfInputRef.current?.click()}
                  onImportGoogle={onPhone ? undefined : () => setImporter("google")}
                  onImportMac={onPhone ? undefined : () => setImporter("mac")}
                  onImportIphone={onPhone ? () => setImporter("iphone") : undefined}
                />
              {importer ? <DocsImportSheet kind={importer} onClose={() => setImporter(null)} /> : null}
              </>
            ) : !graphOn && selected ? (
              <>
                <div className="docs-meta-row">
                  <input
                    className="docs-title-input"
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    onBlur={handleRenameBlur}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") (e.target as HTMLInputElement).blur()
                    }}
                    aria-label="Document title"
                    placeholder="Document title"
                  />
                  <input
                    className="docs-field docs-folder-field"
                    value={folderDraft}
                    onChange={(e) => setFolderDraft(e.target.value)}
                    onBlur={handleFolderBlur}
                    list="docs-folder-suggestions"
                    placeholder="Folder"
                    aria-label="Folder"
                  />
                  <datalist id="docs-folder-suggestions">
                    {folders.map((f) => (
                      <option key={f} value={f} />
                    ))}
                  </datalist>
                  <span
                    className={`docs-save-pill${saveState === "saving" ? " is-saving" : ""}${saveState === "error" ? " is-error" : ""}`}
                    title={
                      saveState === "error"
                        ? "Could not write this document. Try Save again (⌘/Ctrl+S)."
                        : "Documents save automatically."
                    }
                  >
                    {saveLabel}
                  </span>
                  <button
                    type="button"
                    className="docs-info-btn docs-cap"
                    data-no95
                    onClick={() => setInfoOpen(true)}
                    aria-label="Document info"
                    aria-haspopup="dialog"
                    title="Document info: created, modified, last opened, size"
                  >
                    <Info className="h-4 w-4" aria-hidden />
                  </button>
                </div>

                <DocInfoDialog
                  open={infoOpen}
                  doc={selected}
                  html={draft}
                  previousOpenedAt={openStamp?.id === selected.id ? openStamp.prev : null}
                  openedNowAt={openStamp?.id === selected.id ? openStamp.now : null}
                  onClose={() => setInfoOpen(false)}
                />

                {dayLogDateOf(selected) ? <DayLogBar date={dayLogDateOf(selected)!} /> : null}
                {weekLogStartOf(selected) ? <WeekLogBar start={weekLogStartOf(selected)!} /> : null}

                <TopicRail
                  docs={liveDocs}
                  graph={topicGraph}
                  docId={selected.id}
                  onOpen={(id) => { void flushBody(); setSelectedId(id) }}
                  onCreate={openTopic}
                  onHeading={(heading) => askJump(selected.id, heading)}
                  onLinkMentions={() => setLinkTick((n) => n + 1)}
                  onLinkMentionIn={(id) => void linkMentionIn(id, titleDraft || itemTitle(selected))}
                  onTag={(tag) => {
                    void flushBody()
                    setGraphOn(false)
                    setSelectedId(null)
                    setFolderFilter(ALL_FOLDER)
                    setQuery(`#${tag}`)
                  }}
                />
                <div className="docs-editor-wrap">
                  <DocumentEditor
                    docId={selected.id}
                    value={draft}
                    onChange={handleBodyChange}
                    onBlur={() => void flushBody()}
                    documentFont={documentFont(selected)}
                    onDocumentFontChange={(font) => setDocumentFont(selected.id, font)}
                    placeholder="Start writing…"
                    topicTitles={liveDocs.map((d) => d.title)}
                    selfTitle={titleDraft}
                    topicPreviews={topicPreviews}
                    onTopic={openTopic}
                    onTag={(tag) => {
                      void flushBody()
                      setGraphOn(false)
                      setSelectedId(null)
                      setFolderFilter(ALL_FOLDER)
                      setQuery(`#${tag}`)
                    }}
                    jumpHeading={jump?.id === selected.id ? jump.heading : ""}
                    jumpToken={jump?.id === selected.id ? jump.token : 0}
                    linkTick={linkTick}
                  />
                </div>
              </>
            ) : null}
          </section>
        </div>

        <DocSwitcher
          open={switcherOpen}
          docs={docs.filter((doc) => documentStatus(doc) !== "archived").map((doc) => ({ id: doc.id, title: itemTitle(doc) }))}
          onOpen={(id) => {
            void flushBody()
            setGraphOn(false)
            setSwitcherOpen(false)
            setSelectedId(id)
          }}
          onCreate={(title) => openTopic(title)}
          onClose={() => setSwitcherOpen(false)}
        />

        <div className="docs-statusbar">
          <span className="docs-status-field">
            <span className="docs-crt-count">{docs.length}</span>
            document{docs.length === 1 ? "" : "s"}
            {folders.length ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="docs-crt-count">{folders.length}</span>
                folder{folders.length === 1 ? "" : "s"}
              </>
            ) : null}
          </span>
          <span className="docs-status-hint">Auto-save</span>
        </div>
      </div>
    </div>
  )
}
