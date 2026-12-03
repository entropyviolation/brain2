/**
 * components/Docs/DocumentEditor.tsx — Notion/Google-Docs–style WYSIWYG surface
 *
 * Single viewing pane (no markdown split). Highlight text, then pick a font or
 * size from the keycap bar; the menu puts that range back before it styles.
 * `[[Title]]` becomes a topic link, including a title that has no page yet.
 * Hyperlinks: click to open, right-click to edit, Ctrl/Cmd+K
 * dialog, paste URL onto selection, type URL + space to auto-link. Cmd/Ctrl+V
 * pastes plain text (no rich formatting), like Google Sheets. Cmd/Ctrl+F finds
 * in this document (`doc-find-bar.tsx`).
 */
"use client"

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link as LinkIcon,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Type,
  RemoveFormatting,
  Strikethrough,
  Subscript,
  Superscript,
  Table,
  Underline,
  Undo2,
} from "lucide-react"
import {
  GOOGLE_FONTS,
  ensureGoogleFontsLoaded,
  fontsInHtml,
  fontFamilyCss,
  isAllowedFont,
  DEFAULT_DOC_FONT,
} from "@/lib/google-fonts"
import {
  applyInlineStyleToRange,
  bodyToEditorHtml,
  clearInlineStyleIn,
  escapeHtmlText,
  htmlWordCount,
  sanitizeDocHtml,
  selectionBlockTag,
} from "@/lib/doc-html"
import { pdfArrayBufferToHtml } from "@/lib/pdf-to-html"
import {
  closestAnchor,
  isPlainUrl,
  linkifyPlainText,
  normalizeHref,
  trailingUrlToLink,
  urlOnlyToAnchorHtml,
  wordBeforeCaret,
} from "@/lib/doc-links"
import { LinkDialog, type LinkDialogValues } from "@/components/Docs/LinkDialog"
import { DocSelectionMenu, type SelectionAsk } from "@/components/Docs/selection-menu"
import { resizeImageForDoc } from "@/lib/image-resize"
import { docsScrollSlot, readScrollOffset, writeScrollOffset } from "@/lib/app-navigation"
import { canPersistScroller } from "@/lib/use-persisted-scroll"
import "./document-editor.css"
import { NO_MARKS, PhoneFormatBar, type BlockStyle, type FormatScope, type PhoneMarks } from "@/components/Docs/phone-format-bar"
import { FontMenu, InkMenu, SizeStepper, ToolKey } from "@/components/Docs/format-menus"
import { applyLiveFormats } from "@/lib/doc-live"
import { createTopicAnchor, expandWikiSyntax, fillEmbedPreviews, linkTitlesInRoot, markUnresolvedTopics, scrollToHeading } from "@/lib/doc-wiki"
import { looksLikeDocMarkdown } from "@/lib/doc-markdown"
import { useDocsPhone, useKeyboardInset } from "@/components/Docs/use-docs-phone"
import { DocFindBar } from "@/components/Docs/doc-find-bar"

interface DocumentEditorProps {
  /** Document HTML (or legacy markdown — converted on load). */
  value: string
  onChange: (html: string) => void
  onBlur?: () => void
  readOnly?: boolean
  placeholder?: string
  /** Default body font for the whole page (selection overrides locally). */
  documentFont?: string
  onDocumentFontChange?: (font: string) => void
  /** Remount key when switching documents. */
  docId?: string
  /** Document titles for the `[[` topic menu. */
  topicTitles?: string[]
  /** Title of the open page. Typed mentions of it stay prose. */
  selfTitle?: string
  /** First lines of other pages, for `![[Title]]` previews. */
  topicPreviews?: readonly { title: string; text: string }[]
  /** A `[[topic]]` was opened. A heading scrolls inside that page. */
  onTopic?: (title: string, heading?: string) => void
  /** A `#tag` was opened. */
  onTag?: (tag: string) => void
  /** Scroll the page to this heading. `jumpToken` repeats the same heading. */
  jumpHeading?: string
  jumpToken?: number
  /** Bumps when the page should wrap plain title mentions in links. */
  linkTick?: number
}

export function DocumentEditor({
  value,
  onChange,
  onBlur,
  readOnly = false,
  placeholder = "Start writing…",
  documentFont,
  onDocumentFontChange,
  docId,
  topicTitles = [],
  selfTitle = "",
  topicPreviews = [],
  onTopic,
  onTag,
  jumpHeading = "",
  jumpToken = 0,
  linkTick = 0,
}: DocumentEditorProps) {
  const surfaceRef = useRef<HTMLDivElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const lastEmitted = useRef<string>("")
  const [selFont, setSelFont] = useState(documentFont && isAllowedFont(documentFont) ? documentFont : DEFAULT_DOC_FONT)
  const [selSize, setSelSize] = useState("16")
  const [blockTag, setBlockTag] = useState<string | null>("p")
  const [wikiAsk, setWikiAsk] = useState<{ query: string; x: number; y: number } | null>(null)
  const [wikiHi, setWikiHi] = useState<number | null>(null)
  const wikiQuery = useRef("")
  const [busy, setBusy] = useState<string | null>(null)
  const [wordCount, setWordCount] = useState(0)
  const [linkOpen, setLinkOpen] = useState(false)
  const [selAsk, setSelAsk] = useState<SelectionAsk | null>(null)
  const [linkInitial, setLinkInitial] = useState<LinkDialogValues>({ text: "", url: "" })
  const [linkEditing, setLinkEditing] = useState(false)
  const [selectedImg, setSelectedImg] = useState<HTMLImageElement | null>(null)
  const savedRange = useRef<Range | null>(null)
  const editingAnchor = useRef<HTMLAnchorElement | null>(null)
  const restoringScroll = useRef(false)
  const pendingScroll = useRef(0)
  const userScrolled = useRef(false)
  /** Last range inside the page. A tap on a picker can blur the page and drop
   *  the live selection (iOS always does); commands put this one back first. */
  const keptRange = useRef<Range | null>(null)
  const phone = useDocsPhone()
  const phoneRef = useRef(phone)
  phoneRef.current = phone
  const [focused, setFocused] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [hasSelection, setHasSelection] = useState(false)
  const [scope, setScope] = useState<FormatScope>("selection")
  const [marks, setMarks] = useState<PhoneMarks>(NO_MARKS)
  const barOn = phone && !readOnly && (focused || sheetOpen)
  /** Last touch on the format bar. A blur right after it is the bar's, not the user leaving. */
  const barTouchAt = useRef(0)

  const keyboardInset = useKeyboardInset(barOn)
  const [find, setFind] = useState<{ seed: string; tick: number } | null>(null)

  // Cmd/Ctrl+F searches this document instead of the browser page, while the
  // editor is on screen (a hidden tab keeps the browser's own find).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== "f") return
      const root = wrapRef.current?.closest(".docs-editor") as HTMLElement | null
      if (!root || root.getClientRects().length === 0) return
      e.preventDefault()
      const sel = window.getSelection()
      const picked =
        sel && !sel.isCollapsed && surfaceRef.current?.contains(sel.anchorNode) ? sel.toString() : ""
      const seed = picked && picked.length <= 80 && !picked.includes("\n") ? picked : ""
      setFind((f) => ({ seed, tick: (f?.tick ?? 0) + 1 }))
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  // A different document closes the find bar.
  useEffect(() => setFind(null), [docId])

  const applySurfaceHtml = (el: HTMLDivElement, html: string, mode: "restore" | "keep") => {
    const keep = mode === "restore" ? pendingScroll.current : Math.max(el.scrollTop, pendingScroll.current)
    pendingScroll.current = keep
    restoringScroll.current = true
    el.innerHTML = html
    el.scrollTop = keep
    requestAnimationFrame(() => {
      const node = surfaceRef.current
      if (!node) return
      node.scrollTop = keep
      requestAnimationFrame(() => {
        if (!surfaceRef.current) return
        surfaceRef.current.scrollTop = keep
        restoringScroll.current = false
      })
    })
  }

  const restorePendingScroll = () => {
    const el = surfaceRef.current
    if (!el || userScrolled.current) return
    restoringScroll.current = true
    el.scrollTop = pendingScroll.current
    requestAnimationFrame(() => {
      restoringScroll.current = false
    })
  }

  // Load document into the surface when docId / external value changes.
  useEffect(() => {
    const el = surfaceRef.current
    if (!el) return
    userScrolled.current = false
    pendingScroll.current = docId ? readScrollOffset(docsScrollSlot(docId)) : 0
    const html = bodyToEditorHtml(value)
    if (html === lastEmitted.current && el.innerHTML === html) {
      restorePendingScroll()
      return
    }
    // Don't clobber while the user is typing the same doc unless value is external.
    if (document.activeElement === el && lastEmitted.current && value === lastEmitted.current) {
      restorePendingScroll()
      return
    }
    applySurfaceHtml(el, html, "restore")
    lastEmitted.current = html
    setWordCount(htmlWordCount(html))
    setSelectedImg(null)
  }, [docId]) // eslint-disable-line react-hooks/exhaustive-deps -- intentional: only remount on doc switch

  // When parent flushes a different body while not focused, sync.
  useEffect(() => {
    const el = surfaceRef.current
    if (!el) return
    if (document.activeElement === el) return
    const html = bodyToEditorHtml(value)
    if (html !== el.innerHTML) {
      applySurfaceHtml(el, html, "keep")
      lastEmitted.current = html
      setWordCount(htmlWordCount(html))
    } else {
      restorePendingScroll()
    }
  }, [value])

  useEffect(() => {
    const el = surfaceRef.current
    if (!el || !docId) return
    const slot = docsScrollSlot(docId)
    let zeroTimer: number | null = null
    const persist = () => {
      if (!canPersistScroller(el) || (el.scrollTop === 0 && pendingScroll.current > 0)) {
        if (pendingScroll.current > 0) writeScrollOffset(slot, pendingScroll.current)
        return
      }
      writeScrollOffset(slot, el.scrollTop)
    }
    const onScroll = () => {
      if (!canPersistScroller(el)) return
      const top = el.scrollTop
      if (restoringScroll.current && Math.abs(top - pendingScroll.current) < 2) return
      if (top === 0 && pendingScroll.current > 0) {
        if (zeroTimer) window.clearTimeout(zeroTimer)
        zeroTimer = window.setTimeout(() => {
          zeroTimer = null
          const node = surfaceRef.current
          if (!node || !canPersistScroller(node) || node.scrollTop !== 0) return
          userScrolled.current = true
          pendingScroll.current = 0
          writeScrollOffset(slot, 0)
        }, 80)
        return
      }
      userScrolled.current = true
      pendingScroll.current = top
      writeScrollOffset(slot, top)
    }
    el.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("pagehide", persist)
    document.addEventListener("visibilitychange", persist)
    const imgs = el.querySelectorAll("img")
    const onImg = () => restorePendingScroll()
    imgs.forEach((img) => {
      if (!img.complete) img.addEventListener("load", onImg)
    })
    const later = window.setTimeout(() => restorePendingScroll(), 50)
    const settled = window.setTimeout(() => restorePendingScroll(), 220)
    return () => {
      if (zeroTimer) window.clearTimeout(zeroTimer)
      persist()
      window.clearTimeout(later)
      window.clearTimeout(settled)
      el.removeEventListener("scroll", onScroll)
      window.removeEventListener("pagehide", persist)
      document.removeEventListener("visibilitychange", persist)
      imgs.forEach((img) => img.removeEventListener("load", onImg))
    }
  }, [docId, value])

  useEffect(() => {
    const fonts = [
      ...(isAllowedFont(documentFont) ? [documentFont] : []),
      ...(isAllowedFont(selFont) ? [selFont] : []),
      ...GOOGLE_FONTS.slice(0, 12),
      ...fontsInHtml(value),
    ]
    ensureGoogleFontsLoaded(fonts)
  }, [documentFont, selFont, value])

  useEffect(() => {
    if (isAllowedFont(documentFont)) setSelFont(documentFont)
  }, [docId, documentFont])

  const emit = useCallback(() => {
    const el = surfaceRef.current
    if (!el) return
    const html = sanitizeDocHtml(el.innerHTML)
    lastEmitted.current = html
    setWordCount(htmlWordCount(html))
    onChange(html)
  }, [onChange])

  const knownTitles = useCallback(
    () => [...topicTitles, selfTitle].filter(Boolean),
    [topicTitles, selfTitle],
  )

  useEffect(() => {
    const el = surfaceRef.current
    if (!el) return
    markUnresolvedTopics(el, knownTitles())
    fillEmbedPreviews(el, topicPreviews)
  }, [knownTitles, topicPreviews, value, docId])

  useEffect(() => {
    if (!jumpHeading) return
    const el = surfaceRef.current
    if (!el) return
    const timer = window.setTimeout(() => scrollToHeading(el, jumpHeading), 40)
    return () => window.clearTimeout(timer)
  }, [jumpHeading, jumpToken, docId])

  const linkSeen = useRef(0)
  useEffect(() => {
    if (!linkTick || linkTick === linkSeen.current) return
    linkSeen.current = linkTick
    const el = surfaceRef.current
    if (!el) return
    if (linkTitlesInRoot(el, topicTitles, selfTitle) > 0) {
      markUnresolvedTopics(el, knownTitles())
      emit()
    }
  }, [linkTick, topicTitles, selfTitle, knownTitles, emit])

  /** The live selection when it is in the page, else the kept one. */
  const liveRangeInPage = (): Range | null => {
    const root = surfaceRef.current
    const sel = window.getSelection()
    if (!root || !sel || sel.rangeCount === 0) return null
    const r = sel.getRangeAt(0)
    return root.contains(r.commonAncestorContainer) ? r : null
  }

  /** Put the page's selection back (focus + kept range) before a command. */
  const restoreKept = () => {
    const root = surfaceRef.current
    if (!root) return
    if (liveRangeInPage()) {
      if (document.activeElement !== root) root.focus({ preventScroll: true })
      return
    }
    root.focus({ preventScroll: true })
    const kept = keptRange.current
    const sel = window.getSelection()
    if (kept && sel && root.contains(kept.commonAncestorContainer)) {
      sel.removeAllRanges()
      sel.addRange(kept)
    }
  }

  const selectRange = (range: Range) => {
    keptRange.current = range.cloneRange()
    const root = surfaceRef.current
    if (!root || document.activeElement !== root) return
    const sel = window.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(range)
  }

  const readMarks = () => {
    const q = (c: string) => {
      try {
        return document.queryCommandState(c)
      } catch {
        return false
      }
    }
    setMarks({
      bold: q("bold"),
      italic: q("italic"),
      underline: q("underline"),
      strike: q("strikeThrough"),
      ul: q("insertUnorderedList"),
      ol: q("insertOrderedList"),
    })
  }

  const runCommand = (command: string, valueArg?: string) => {
    if (readOnly) return
    restoreKept()
    document.execCommand(command, false, valueArg)
    emit()
    setBlockTag(selectionBlockTag())
    readMarks()
  }

  /** The whole page as a range (for Select all and whole-doc changes). */
  const wholeRange = (): Range | null => {
    const root = surfaceRef.current
    if (!root) return null
    const r = document.createRange()
    r.selectNodeContents(root)
    return r
  }

  const selectAll = () => {
    const root = surfaceRef.current
    const r = wholeRange()
    if (!root || !r) return
    root.focus({ preventScroll: true })
    const sel = window.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(r)
    keptRange.current = r.cloneRange()
    setHasSelection(true)
    setScope("selection")
  }

  /** Style the kept / live range, or the whole page, with inline CSS. */
  const styleRange = (styles: Partial<CSSStyleDeclaration>, target: FormatScope) => {
    const range = target === "doc" ? wholeRange() : (liveRangeInPage() ?? keptRange.current)
    if (!range) return
    const next = applyInlineStyleToRange(range, styles)
    if (next && target === "selection") selectRange(next)
  }

  const applySelectionFont = (font: string, target: FormatScope = "selection") => {
    if (!isAllowedFont(font) || readOnly) return
    setSelFont(font)
    ensureGoogleFontsLoaded([font])
    const root = surfaceRef.current
    if (target === "doc" && root) {
      // Whole page: drop every inline family, then the page font shows everywhere.
      clearInlineStyleIn(root, ["font-family"])
      if (onDocumentFontChange) onDocumentFontChange(font)
      else styleRange({ fontFamily: fontFamilyCss(font) }, "doc")
      emit()
      return
    }
    // The menu takes focus. Put the highlighted range back, then style that.
    restoreKept()
    styleRange({ fontFamily: fontFamilyCss(font) }, "selection")
    emit()
  }

  const applySelectionSize = (px: string, target: FormatScope = "selection") => {
    if (readOnly) return
    setSelSize(px)
    const root = surfaceRef.current
    if (target === "doc" && root) {
      clearInlineStyleIn(root, ["font-size"])
      if (px !== "16") styleRange({ fontSize: `${px}px` }, "doc")
      emit()
      return
    }
    restoreKept()
    styleRange({ fontSize: `${px}px` }, "selection")
    emit()
  }

  const applyPhoneStyle = (tag: BlockStyle) => {
    if (tag === "blockquote") runCommand("formatBlock", "blockquote")
    else applyHeading(tag)
  }

  const applyHeading = (tag: "h1" | "h2" | "h3" | "p") => {
    runCommand("formatBlock", tag)
  }

  const saveSelection = () => {
    const sel = window.getSelection()
    if (!sel || sel.rangeCount === 0) {
      savedRange.current = null
      return
    }
    const range = sel.getRangeAt(0)
    const root = surfaceRef.current
    if (!root || !root.contains(range.commonAncestorContainer)) {
      savedRange.current = null
      return
    }
    savedRange.current = range.cloneRange()
  }

  const restoreSelection = () => {
    const range = savedRange.current
    const root = surfaceRef.current
    if (!range || !root) return false
    root.focus()
    const sel = window.getSelection()
    if (!sel) return false
    sel.removeAllRanges()
    sel.addRange(range)
    return true
  }

  const openLinkDialog = (opts?: { anchor?: HTMLAnchorElement | null }) => {
    if (readOnly) return
    const root = surfaceRef.current
    if (!root) return
    saveSelection()
    const anchor =
      opts?.anchor ??
      (() => {
        const sel = window.getSelection()
        if (!sel || sel.rangeCount === 0) return null
        return closestAnchor(sel.anchorNode, root)
      })()

    editingAnchor.current = anchor
    setLinkEditing(!!anchor)

    if (anchor) {
      setLinkInitial({
        text: anchor.textContent ?? "",
        url: anchor.getAttribute("href") ?? "",
      })
    } else {
      const sel = window.getSelection()
      const selected = sel && !sel.isCollapsed ? sel.toString() : ""
      const prefillUrl = isPlainUrl(selected) ? normalizeHref(selected.trim()) : "https://"
      setLinkInitial({
        text: isPlainUrl(selected) ? "" : selected,
        url: isPlainUrl(selected) ? prefillUrl : selected && !/\s/.test(selected) && selected.includes(".") ? normalizeHref(selected) : "https://",
      })
    }
    setLinkOpen(true)
  }

  const applyLinkFromDialog = ({ text, href }: { text: string; href: string }) => {
    const root = surfaceRef.current
    if (!root) return
    setLinkOpen(false)

    const existing = editingAnchor.current
    if (existing && root.contains(existing)) {
      existing.setAttribute("href", href)
      existing.setAttribute("target", "_blank")
      existing.setAttribute("rel", "noopener noreferrer")
      if (text && text !== existing.textContent) existing.textContent = text
      editingAnchor.current = null
      emit()
      root.focus()
      return
    }

    restoreSelection()
    const sel = window.getSelection()
    const hasSelection = !!(sel && !sel.isCollapsed && sel.toString().length > 0)

    if (hasSelection) {
      // Link the highlighted text; if dialog text differs, replace then link.
      if (text && sel && text !== sel.toString()) {
        document.execCommand("insertText", false, text)
        // Re-select inserted text
        const r = savedRange.current
        if (r) {
          // After insertText selection collapses at end — select backward by text length
          const after = window.getSelection()
          if (after && after.rangeCount) {
            const end = after.getRangeAt(0)
            end.setStart(end.startContainer, Math.max(0, end.startOffset - text.length))
            after.removeAllRanges()
            after.addRange(end)
          }
        }
      }
      document.execCommand("createLink", false, href)
      // Ensure target/rel on new anchors
      const a = closestAnchor(window.getSelection()?.anchorNode ?? null, root)
      if (a) {
        a.setAttribute("target", "_blank")
        a.setAttribute("rel", "noopener noreferrer")
      }
    } else {
      const html = `<a href="${escapeHtmlText(href)}" target="_blank" rel="noopener noreferrer">${escapeHtmlText(text)}</a>`
      document.execCommand("insertHTML", false, html)
    }
    editingAnchor.current = null
    emit()
    root.focus()
  }

  const removeLinkFromDialog = () => {
    const root = surfaceRef.current
    const existing = editingAnchor.current
    setLinkOpen(false)
    if (existing && root?.contains(existing)) {
      const text = existing.textContent ?? ""
      const tn = document.createTextNode(text)
      existing.parentNode?.replaceChild(tn, existing)
      editingAnchor.current = null
      emit()
      root.focus()
      return
    }
    restoreSelection()
    document.execCommand("unlink")
    emit()
  }

  const tryAutoLinkBeforeCaret = (): boolean => {
    const sel = window.getSelection()
    if (!sel || !sel.isCollapsed || sel.rangeCount === 0) return false
    const range = sel.getRangeAt(0)
    const info = wordBeforeCaret(range)
    if (!info) return false
    const link = trailingUrlToLink(info.word)
    if (!link) return false
    // Don't re-link inside an existing anchor.
    const root = surfaceRef.current
    if (!root || closestAnchor(info.textNode, root)) return false

    const linkRange = document.createRange()
    linkRange.setStart(info.textNode, info.startOffset)
    linkRange.setEnd(info.textNode, info.startOffset + link.coreLength)
    sel.removeAllRanges()
    sel.addRange(linkRange)
    document.execCommand("createLink", false, link.href)
    const a = closestAnchor(sel.anchorNode, root)
    if (a) {
      a.setAttribute("target", "_blank")
      a.setAttribute("rel", "noopener noreferrer")
    }
    // Place caret after the link (and any trailing punct left in the text node).
    const after = document.createRange()
    if (a?.nextSibling) {
      after.setStart(a.nextSibling, 0)
    } else if (a?.parentNode) {
      after.setStartAfter(a)
    }
    after.collapse(true)
    sel.removeAllRanges()
    sel.addRange(after)
    return true
  }

  const insertLink = () => openLinkDialog()

  const refreshWikiAsk = () => {
    const root = surfaceRef.current
    const sel = window.getSelection()
    if (!root || readOnly || !sel || !sel.isCollapsed || sel.rangeCount === 0) {
      setWikiAsk(null)
      return
    }
    const range = sel.getRangeAt(0)
    if (range.startContainer.nodeType !== Node.TEXT_NODE || !root.contains(range.startContainer)) {
      setWikiAsk(null)
      return
    }
    const before = (range.startContainer as Text).data.slice(0, range.startOffset)
    const m = before.match(/\[\[([^[\]]{0,60})$/)
    if (!m) {
      wikiQuery.current = ""
      setWikiAsk(null)
      return
    }
    if (wikiQuery.current !== m[1]) {
      wikiQuery.current = m[1]
      setWikiHi(null)
    }
    const rect = range.getBoundingClientRect()
    const host = wrapRef.current?.getBoundingClientRect()
    setWikiAsk({
      query: m[1],
      x: rect.left - (host?.left ?? 0),
      y: rect.bottom - (host?.top ?? 0) + 4,
    })
  }

  const acceptWiki = (title: string) => {
    const root = surfaceRef.current
    const sel = window.getSelection()
    if (!root || !sel || sel.rangeCount === 0) return
    const range = sel.getRangeAt(0)
    if (range.startContainer.nodeType !== Node.TEXT_NODE) return
    const text = range.startContainer as Text
    const before = text.data.slice(0, range.startOffset)
    const m = before.match(/\[\[([^[\]]*)$/)
    if (!m) return
    const token = document.createRange()
    token.setStart(text, range.startOffset - m[0].length)
    token.setEnd(text, range.startOffset)
    const anchor = createTopicAnchor(title, title)
    token.deleteContents()
    token.insertNode(anchor)
    const after = document.createRange()
    after.setStartAfter(anchor)
    after.collapse(true)
    sel.removeAllRanges()
    sel.addRange(after)
    setWikiAsk(null)
    emit()
  }

  const onSurfaceInput = () => {
    const root = surfaceRef.current
    if (root && !readOnly) applyLiveFormats(root, { titles: topicTitles, selfTitle })
    if (root) markUnresolvedTopics(root, [...topicTitles, selfTitle].filter(Boolean))
    refreshWikiAsk()
    emit()
  }

  const onSurfaceBlur = () => {
    if (!phone || Date.now() - barTouchAt.current > 700) setFocused(false)
    // Don't flush-blur while the link dialog is open (focus moves there).
    if (linkOpen) return
    emit()
    onBlur?.()
  }

  const onSelectionChange = useCallback(() => {
    const el = surfaceRef.current
    if (!el) return
    const sel = window.getSelection()
    if (!sel || sel.rangeCount === 0 || !el.contains(sel.anchorNode)) return
    const range = sel.getRangeAt(0)
    keptRange.current = range.cloneRange()
    setHasSelection(!range.collapsed)
    setBlockTag(selectionBlockTag())
    readMarks()
    refreshWikiAsk()
    const node = range.startContainer
    const host = node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node.parentElement
    if (host && el.contains(host)) {
      const cs = window.getComputedStyle(host)
      const fam = cs.fontFamily.split(",")[0]?.trim().replace(/^["']|["']$/g, "")
      if (fam && isAllowedFont(fam)) setSelFont(fam)
      const px = Math.round(parseFloat(cs.fontSize))
      if (Number.isFinite(px)) setSelSize(String(px))
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- readMarks only sets state

  // The bar stays through its own taps; a tap anywhere else on the page puts it away.
  useEffect(() => {
    if (!barOn) return
    const onDown = (e: Event) => {
      const t = e.target
      if (!(t instanceof Node)) return
      if (surfaceRef.current?.contains(t)) return
      if (t instanceof Element && t.closest(".docs-pbar, .m-keyboard, .docs-link-overlay")) return
      setSheetOpen(false)
      if (document.activeElement !== surfaceRef.current) setFocused(false)
    }
    document.addEventListener("pointerdown", onDown, true)
    return () => document.removeEventListener("pointerdown", onDown, true)
  }, [barOn])

  useEffect(() => {
    document.addEventListener("selectionchange", onSelectionChange)
    return () => document.removeEventListener("selectionchange", onSelectionChange)
  }, [onSelectionChange])

  const insertImageFile = async (file: File) => {
    if (readOnly) return
    if (!file.type.startsWith("image/")) {
      window.alert("Please choose an image file.")
      return
    }
    setBusy("Resizing image…")
    try {
      const { dataUrl } = await resizeImageForDoc(file, {
        maxEdge: 1920,
        maxBytes: 1.5 * 1024 * 1024,
      })
      if (!dataUrl.startsWith("data:image/")) {
        window.alert("Could not read that image.")
        return
      }
      surfaceRef.current?.focus()
      const alt = file.name.replace(/"/g, "").replace(/\.[^.]+$/, "") || "image"
      document.execCommand(
        "insertHTML",
        false,
        `<img class="docs-img" src="${dataUrl}" alt="${alt}" draggable="false" />`,
      )
      emit()
    } catch (err) {
      console.error(err)
      window.alert("Could not insert that image.")
    } finally {
      setBusy(null)
    }
  }

  const ingestPdfFile = async (file: File) => {
    if (readOnly) return
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      window.alert("Please choose a PDF file.")
      return
    }
    setBusy("Reading PDF…")
    try {
      const buf = await file.arrayBuffer()
      const result = await pdfArrayBufferToHtml(buf)
      const el = surfaceRef.current
      if (!el) return
      const hasContent = (el.textContent ?? "").trim().length > 0
      const header = `<p><strong>From PDF: ${file.name.replace(/</g, "")}</strong></p>`
      if (hasContent) {
        const append = window.confirm(
          `Ingested ${result.pageCount} page(s) (~${result.charCount} characters).\n\nOK = Append to end · Cancel = Replace document`,
        )
        el.innerHTML = sanitizeDocHtml(
          append ? `${el.innerHTML}<hr />${header}${result.html}` : `${header}${result.html}`,
        )
      } else {
        el.innerHTML = sanitizeDocHtml(`${header}${result.html}`)
      }
      emit()
    } catch (err) {
      console.error(err)
      window.alert("Could not read that PDF. It may be encrypted or image-only.")
    } finally {
      setBusy(null)
    }
  }

  const onPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (readOnly) return
    const items = e.clipboardData?.items
    if (items) {
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          e.preventDefault()
          const file = item.getAsFile()
          if (file) void insertImageFile(file)
          return
        }
      }
    }

    const plain = e.clipboardData.getData("text/plain")
    // Always paste without rich formatting (Google Sheets–style Cmd/Ctrl+V).
    e.preventDefault()
    if (!plain) return

    const sel = window.getSelection()
    const selected = sel && !sel.isCollapsed ? sel.toString() : ""

    // Paste a URL onto selected text → that text becomes the link.
    if (selected && isPlainUrl(plain)) {
      const href = normalizeHref(plain.trim())
      document.execCommand("createLink", false, href)
      const root = surfaceRef.current
      const a = root ? closestAnchor(window.getSelection()?.anchorNode ?? null, root) : null
      if (a) {
        a.setAttribute("target", "_blank")
        a.setAttribute("rel", "noopener noreferrer")
      }
      emit()
      return
    }

    // Bare URL with no selection → insert as a clickable link.
    if (!selected && isPlainUrl(plain)) {
      const html = urlOnlyToAnchorHtml(plain)
      if (html) {
        document.execCommand("insertHTML", false, html)
        emit()
        return
      }
    }

    // Plain text stays plain. A paste that already looks like a note becomes links,
    // headings, tasks, and callouts.
    const pasted = looksLikeDocMarkdown(plain)
      ? bodyToEditorHtml(plain)
      : sanitizeDocHtml(expandWikiSyntax(linkifyPlainText(plain)))
    document.execCommand("insertHTML", false, pasted)
    const root = surfaceRef.current
    if (root) markUnresolvedTopics(root, [...topicTitles, selfTitle].filter(Boolean))
    emit()
  }

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (readOnly) return
    const file = e.dataTransfer.files?.[0]
    if (!file) return
    e.preventDefault()
    if (file.type.startsWith("image/")) void insertImageFile(file)
    else if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
      void ingestPdfFile(file)
    }
  }

  const paneStyle = {
    fontFamily: fontFamilyCss(documentFont),
    fontSize: "16px",
  }

  return (
    <div className="docs-editor" data-no95>
      {phone ? null : (
      <div className="docs-editor-toolbar" role="toolbar" aria-label="Formatting">
        <ToolKey label="Bold" pressed={marks.bold} disabled={readOnly} onPress={() => runCommand("bold")}><Bold className="h-3.5 w-3.5" /></ToolKey>
        <ToolKey label="Italic" pressed={marks.italic} disabled={readOnly} onPress={() => runCommand("italic")}><Italic className="h-3.5 w-3.5" /></ToolKey>
        <ToolKey label="Underline" pressed={marks.underline} disabled={readOnly} onPress={() => runCommand("underline")}><Underline className="h-3.5 w-3.5" /></ToolKey>
        <ToolKey label="Strikethrough" pressed={marks.strike} disabled={readOnly} onPress={() => runCommand("strikeThrough")}><Strikethrough className="h-3.5 w-3.5" /></ToolKey>
        <span className="docs-tool-sep" aria-hidden />
        <ToolKey label="Heading 1" pressed={blockTag === "h1"} disabled={readOnly} onPress={() => applyHeading("h1")}><Heading1 className="h-3.5 w-3.5" /></ToolKey>
        <ToolKey label="Heading 2" pressed={blockTag === "h2"} disabled={readOnly} onPress={() => applyHeading("h2")}><Heading2 className="h-3.5 w-3.5" /></ToolKey>
        <ToolKey label="Heading 3" pressed={blockTag === "h3"} disabled={readOnly} onPress={() => applyHeading("h3")}><Heading3 className="h-3.5 w-3.5" /></ToolKey>
        <ToolKey label="Normal paragraph" pressed={blockTag === "p"} disabled={readOnly} onPress={() => applyHeading("p")}><Type className="h-3.5 w-3.5" /></ToolKey>
        <ToolKey label="Quote" pressed={blockTag === "blockquote"} disabled={readOnly} onPress={() => runCommand("formatBlock", "blockquote")}><Quote className="h-3.5 w-3.5" /></ToolKey>
        <span className="docs-tool-sep" aria-hidden />
        <ToolKey label="Bulleted list" pressed={marks.ul} disabled={readOnly} onPress={() => runCommand("insertUnorderedList")}><List className="h-3.5 w-3.5" /></ToolKey>
        <ToolKey label="Numbered list" pressed={marks.ol} disabled={readOnly} onPress={() => runCommand("insertOrderedList")}><ListOrdered className="h-3.5 w-3.5" /></ToolKey>
        <ToolKey label="Checklist" disabled={readOnly} onPress={() => runCommand("insertHTML", '<ul class="docs-checks"><li class="docs-check"><span class="docs-tick" contenteditable="false" data-checked="0"></span>Item</li></ul>')}><ListChecks className="h-3.5 w-3.5" /></ToolKey>
        <ToolKey label="Align left" disabled={readOnly} onPress={() => runCommand("justifyLeft")}><AlignLeft className="h-3.5 w-3.5" /></ToolKey>
        <ToolKey label="Align center" disabled={readOnly} onPress={() => runCommand("justifyCenter")}><AlignCenter className="h-3.5 w-3.5" /></ToolKey>
        <ToolKey label="Align right" disabled={readOnly} onPress={() => runCommand("justifyRight")}><AlignRight className="h-3.5 w-3.5" /></ToolKey>
        <ToolKey label="Outdent" disabled={readOnly} onPress={() => runCommand("outdent")}><IndentDecrease className="h-3.5 w-3.5" /></ToolKey>
        <ToolKey label="Indent" disabled={readOnly} onPress={() => runCommand("indent")}><IndentIncrease className="h-3.5 w-3.5" /></ToolKey>
        <span className="docs-tool-sep" aria-hidden />
        <FontMenu font={selFont} disabled={readOnly} hasSelection={hasSelection} onFont={applySelectionFont} />
        <SizeStepper size={selSize} disabled={readOnly} onSize={(px) => applySelectionSize(px)} />
        <InkMenu
          disabled={readOnly}
          onInk={(color) => { restoreKept(); styleRange({ color }, "selection"); emit() }}
          onMark={(color) => { restoreKept(); styleRange({ backgroundColor: color }, "selection"); emit() }}
        />
        <span className="docs-tool-sep" aria-hidden />
        <ToolKey label="Link" disabled={readOnly} onPress={insertLink}><LinkIcon className="h-3.5 w-3.5" /></ToolKey>
        <ToolKey label="Image" disabled={readOnly} onPress={() => imageInputRef.current?.click()}><ImageIcon className="h-3.5 w-3.5" /></ToolKey>
        <ToolKey label="Table" disabled={readOnly} onPress={() => runCommand("insertHTML", '<table class="docs-table"><tbody><tr><td><br></td><td><br></td><td><br></td></tr><tr><td><br></td><td><br></td><td><br></td></tr><tr><td><br></td><td><br></td><td><br></td></tr></tbody></table><p><br></p>')}><Table className="h-3.5 w-3.5" /></ToolKey>
        <ToolKey label="Line" disabled={readOnly} onPress={() => runCommand("insertHorizontalRule")}><Minus className="h-3.5 w-3.5" /></ToolKey>
        <ToolKey label="Subscript" disabled={readOnly} onPress={() => runCommand("subscript")}><Subscript className="h-3.5 w-3.5" /></ToolKey>
        <ToolKey label="Superscript" disabled={readOnly} onPress={() => runCommand("superscript")}><Superscript className="h-3.5 w-3.5" /></ToolKey>
        <ToolKey label="Clear formatting" disabled={readOnly} onPress={() => runCommand("removeFormat")}><RemoveFormatting className="h-3.5 w-3.5" /></ToolKey>
        <span className="docs-tool-sep" aria-hidden />
        <ToolKey label="Undo" disabled={readOnly} onPress={() => runCommand("undo")}><Undo2 className="h-3.5 w-3.5" /></ToolKey>
        <ToolKey label="Redo" disabled={readOnly} onPress={() => runCommand("redo")}><Redo2 className="h-3.5 w-3.5" /></ToolKey>
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="docs-file-input"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void insertImageFile(f)
            e.target.value = ""
          }}
        />
      </div>
      )}

      {phone ? (
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          className="docs-file-input"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void insertImageFile(f)
            e.target.value = ""
          }}
        />
      ) : null}

      <div
        className={barOn ? "docs-surface-wrap docs-surface-wrap-pbar" : "docs-surface-wrap"}
        ref={wrapRef}
        style={barOn ? ({ "--docs-kb": `${keyboardInset}px` } as React.CSSProperties) : undefined}
      >
      <div
        ref={surfaceRef}
        className="docs-surface"
        style={paneStyle}
        contentEditable={!readOnly}
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="Document"
        data-placeholder={placeholder}
        onInput={() => {
          setSelectedImg((img) => (img && img.isConnected ? img : null))
          onSurfaceInput()
        }}
        onFocus={() => setFocused(true)}
        onBlur={onSurfaceBlur}
        onPaste={onPaste}
        onDrop={onDrop}
        onDragOver={(e) => e.preventDefault()}
        onClick={(e) => {
          const root = surfaceRef.current
          if (!root) return
          const tick = (e.target as HTMLElement | null)?.closest?.(".docs-tick")
          if (tick && root.contains(tick)) {
            e.preventDefault()
            tick.setAttribute("data-checked", tick.getAttribute("data-checked") === "1" ? "0" : "1")
            emit()
            return
          }
          const embed = (e.target as HTMLElement | null)?.closest?.("aside.docs-embed")
          if (embed && root.contains(embed)) {
            e.preventDefault()
            e.stopPropagation()
            const title = embed.getAttribute("data-topic")
            if (title) onTopic?.(title)
            return
          }
          const topicEl = (e.target as HTMLElement | null)?.closest?.("a.docs-topic")
          if (topicEl && root.contains(topicEl)) {
            e.preventDefault()
            e.stopPropagation()
            const title = topicEl.getAttribute("data-topic") || ""
            const heading = topicEl.getAttribute("data-heading") || ""
            if (title || heading) onTopic?.(title, heading)
            return
          }
          const tagEl = (e.target as HTMLElement | null)?.closest?.("a.docs-tag")
          if (tagEl && root.contains(tagEl)) {
            e.preventDefault()
            e.stopPropagation()
            const tag = tagEl.getAttribute("data-tag")
            if (tag) onTag?.(tag)
            return
          }
          const img = (e.target as HTMLElement | null)?.closest?.("img")
          if (img && root.contains(img)) {
            e.preventDefault()
            e.stopPropagation()
            setSelectedImg(img as HTMLImageElement)
            return
          }
          setSelectedImg(null)
          const anchor = closestAnchor(e.target as Node, root)
          if (!anchor) return
          e.preventDefault()
          e.stopPropagation()
          window.open(anchor.href, "_blank", "noopener,noreferrer")
        }}
        onContextMenu={(e) => {
          const root = surfaceRef.current
          if (!root) return
          const anchor = readOnly ? null : closestAnchor(e.target as Node, root)
          if (anchor) {
            e.preventDefault()
            openLinkDialog({ anchor })
            return
          }
          // Highlighted text inside the page: offer the doors out of the doc.
          const sel = window.getSelection()
          const picked = sel && !sel.isCollapsed && root.contains(sel.anchorNode) ? sel.toString().trim() : ""
          if (!picked || !docId) return
          e.preventDefault()
          setSelAsk({ text: picked, x: e.clientX, y: e.clientY })
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setSelectedImg(null)
            setWikiAsk(null)
          }
          if (wikiAsk && !e.shiftKey && (e.key === "Enter" || e.key === "ArrowDown" || e.key === "ArrowUp")) {
            const picks = wikiPicks(topicTitles, wikiAsk.query)
            const typed = wikiAsk.query.trim()
            const showCreate = Boolean(typed) && !topicTitles.some((title) => title.toLowerCase() === typed.toLowerCase())
            const count = picks.length + (showCreate ? 1 : 0)
            if (count > 0) {
              const current = wikiHi ?? wikiHighlight(picks, typed, showCreate)
              if (e.key === "Enter") {
                e.preventDefault()
                if (showCreate && current === picks.length) acceptWiki(typed)
                else if (picks[current]) acceptWiki(picks[current])
                return
              }
              e.preventDefault()
              const next = e.key === "ArrowDown" ? (current + 1) % count : (current + count - 1) % count
              setWikiHi(next)
              return
            }
          }
          if (e.key === " " || e.key === "Enter") {
            if (!e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
              if (tryAutoLinkBeforeCaret()) emit()
            }
          }
          if (!(e.metaKey || e.ctrlKey)) return
          const k = e.key.toLowerCase()
          if (k === "b") {
            e.preventDefault()
            runCommand("bold")
          } else if (k === "i") {
            e.preventDefault()
            runCommand("italic")
          } else if (k === "u") {
            e.preventDefault()
            runCommand("underline")
          } else if (k === "k") {
            e.preventDefault()
            openLinkDialog()
          }
        }}
      />
      {find ? (
        <DocFindBar
          surfaceRef={surfaceRef}
          seed={find.seed}
          focusTick={find.tick}
          onClose={(current) => {
            setFind(null)
            const surface = surfaceRef.current
            if (!surface) return
            surface.focus({ preventScroll: true })
            if (current) {
              const sel = window.getSelection()
              sel?.removeAllRanges()
              sel?.addRange(current)
            }
          }}
        />
      ) : null}
      {selectedImg && wrapRef.current && !readOnly && (
        <ImageResizeOverlay
          img={selectedImg}
          container={wrapRef.current}
          onChange={emit}
          onDeselect={() => setSelectedImg(null)}
        />
      )}
      {wikiAsk && !readOnly && (wikiPicks(topicTitles, wikiAsk.query).length > 0 || wikiAsk.query.trim()) ? (
        <div className="docs-wiki-menu" style={{ left: wikiAsk.x, top: wikiAsk.y }} role="listbox" aria-label="Topics">
          {wikiPicks(topicTitles, wikiAsk.query).map((title, index) => (
            <button
              key={title}
              type="button"
              className="docs-wiki-row"
              role="option"
              aria-selected={(wikiHi ?? wikiHighlight(wikiPicks(topicTitles, wikiAsk.query), wikiAsk.query, Boolean(wikiAsk.query.trim()) && !topicTitles.some((item) => item.toLowerCase() === wikiAsk.query.trim().toLowerCase()))) === index}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setWikiHi(index)}
              onClick={() => acceptWiki(title)}
            >
              {title}
            </button>
          ))}
          {wikiAsk.query.trim() && !topicTitles.some((t) => t.toLowerCase() === wikiAsk.query.trim().toLowerCase()) ? (
            <button
              type="button"
              className="docs-wiki-row is-new"
              role="option"
              aria-selected={(wikiHi ?? wikiHighlight(wikiPicks(topicTitles, wikiAsk.query), wikiAsk.query, true)) === wikiPicks(topicTitles, wikiAsk.query).length}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setWikiHi(wikiPicks(topicTitles, wikiAsk.query).length)}
              onClick={() => acceptWiki(wikiAsk.query.trim())}
            >
              {`Create "${wikiAsk.query.trim()}"`}
            </button>
          ) : null}
        </div>
      ) : null}
      </div>

      {docId ? <DocSelectionMenu docId={docId} ask={selAsk} onClose={() => setSelAsk(null)} /> : null}
      <LinkDialog
        open={linkOpen}
        initial={linkInitial}
        editing={linkEditing}
        onApply={applyLinkFromDialog}
        onRemove={linkEditing ? removeLinkFromDialog : undefined}
        onClose={() => {
          setLinkOpen(false)
          editingAnchor.current = null
          surfaceRef.current?.focus()
          restoreSelection()
        }}
      />

      {barOn ? (
        <PhoneFormatBar
          inset={keyboardInset}
          onTouch={() => {
            barTouchAt.current = Date.now()
          }}
          blockTag={blockTag}
          marks={marks}
          sheetOpen={sheetOpen}
          onSheet={(open) => {
            if (open) {
              ensureGoogleFontsLoaded([...GOOGLE_FONTS])
              setScope(hasSelection ? "selection" : "doc")
            }
            setSheetOpen(open)
          }}
          onCommand={runCommand}
          onStyle={applyPhoneStyle}
          onSelectAll={selectAll}
          onLink={() => {
            restoreKept()
            openLinkDialog()
          }}
          onImage={() => imageInputRef.current?.click()}
          onDone={() => {
            setSheetOpen(false)
            setFocused(false)
            surfaceRef.current?.blur()
          }}
          font={scope === "doc" && isAllowedFont(documentFont) ? documentFont : selFont}
          size={Number(selSize) || 16}
          scope={scope}
          hasSelection={hasSelection}
          onScope={setScope}
          onFont={(f) => applySelectionFont(f, scope)}
          onSize={(n) => applySelectionSize(String(n), scope)}
        />
      ) : null}

      <div className="docs-editor-status">
        <span>{busy ?? (wordCount === 0 ? "Empty page" : "")}</span>
        <span>
          {wordCount} {wordCount === 1 ? "word" : "words"}
        </span>
      </div>
    </div>
  )
}

function wikiHighlight(picks: string[], query: string, showCreate: boolean): number {
  const q = query.trim().toLowerCase()
  const exact = picks.findIndex((title) => title.toLowerCase() === q)
  if (exact >= 0) return exact
  const prefix = picks.findIndex((title) => title.toLowerCase().startsWith(q))
  if (prefix >= 0) return prefix
  if (showCreate) return picks.length
  return 0
}

function wikiPicks(titles: string[], query: string): string[] {
  const q = query.trim().toLowerCase()
  const seen = new Set<string>()
  const out: string[] = []
  for (const title of titles) {
    const key = title.trim().toLowerCase()
    if (!key || seen.has(key)) continue
    if (q && !key.includes(q)) continue
    seen.add(key)
    out.push(title.trim())
    if (out.length >= 8) break
  }
  return out
}

function ImageResizeOverlay({
  img,
  container,
  onChange,
}: {
  img: HTMLImageElement
  container: HTMLElement
  onChange: () => void
  onDeselect: () => void
}) {
  const [box, setBox] = useState({ top: 0, left: 0, width: 0, height: 0 })

  const measure = useCallback(() => {
    const c = container.getBoundingClientRect()
    const r = img.getBoundingClientRect()
    setBox({
      top: r.top - c.top,
      left: r.left - c.left,
      width: r.width,
      height: r.height,
    })
  }, [img, container])

  useEffect(() => {
    measure()
    img.classList.add("docs-img-selected")
    const surface = container.querySelector(".docs-surface")
    const onScroll = () => measure()
    surface?.addEventListener("scroll", onScroll)
    window.addEventListener("resize", onScroll)
    return () => {
      img.classList.remove("docs-img-selected")
      surface?.removeEventListener("scroll", onScroll)
      window.removeEventListener("resize", onScroll)
    }
  }, [img, container, measure])

  const startDrag = (corner: "nw" | "ne" | "sw" | "se") => (e: ReactPointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startW = img.getBoundingClientRect().width
    const maxW = Math.max(80, container.clientWidth - 32)
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX
      const sign = corner.includes("e") ? 1 : -1
      const next = Math.round(Math.min(maxW, Math.max(48, startW + dx * sign)))
      img.style.width = `${next}px`
      img.style.height = "auto"
      img.setAttribute("width", String(next))
      measure()
    }
    const onUp = () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
      onChange()
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
  }

  return (
    <div
      className="docs-img-box"
      style={{ top: box.top, left: box.left, width: box.width, height: box.height }}
    >
      <button type="button" className="docs-img-handle nw" aria-label="Resize from top left" onPointerDown={startDrag("nw")} />
      <button type="button" className="docs-img-handle ne" aria-label="Resize from top right" onPointerDown={startDrag("ne")} />
      <button type="button" className="docs-img-handle sw" aria-label="Resize from bottom left" onPointerDown={startDrag("sw")} />
      <button type="button" className="docs-img-handle se" aria-label="Resize from bottom right" onPointerDown={startDrag("se")} />
    </div>
  )
}
