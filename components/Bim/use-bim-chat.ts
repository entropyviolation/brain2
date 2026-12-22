/**
 * components/Bim/use-bim-chat.ts — shared draft + scroll for both BIM screens
 *
 * The phone terminal and the desktop console read one transcript
 * (`useBimChatStore`) and send through one executor path. This hook holds the
 * draft, keeps the log pinned to the newest line, and sends Enter / Send.
 */
"use client"

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent, type KeyboardEvent } from "react"
import { BIM_CHAT_DRAFT_KEY, readDraft, writeTextDraft } from "@/lib/draft-store"
import { BIM_CHAT_ADD_EVENT } from "@/lib/doc-selection/doc-selection-bus"
import { setupLine, useBimChatStore, type BimLine } from "@/lib/ingest/bim-chat"
import { firstRunIntro } from "@/lib/onboard-bimby/run"
import { maskSecrets, useSecretsShown } from "@/lib/secrets-store"
import { useBimLlmMode } from "@/lib/ingest/bim-switchboard"
import { useReplyTarget } from "@/lib/report-bimby/reply-target"
import { useLineReply } from "@/lib/ingest/line-reply"
import { ATTACH_MAX, dragHasFiles, readChatFiles } from "@/lib/ingest/chat-drop"
import { isLearnPaste, liveLookup, useLookup } from "@/lib/learn-bimby/lookup"
import type { IncomingAttachment } from "@/lib/ingest/types"

/**
 * The transcript as a screen may draw it (`docs/SECRETS.md`). Locked, every `\secret` span is cut from every line,
 * card ref and choice, and a line that was all secret (yours, or BIM's answer from your secrets) is not drawn at all. Unlocked with the chat switch
 * on, the lines come back as written. The store keeps them as written either way.
 */
/** The graph's Ask prefix (`lib/memory-graph/build.ts` `bimGraph`) with no question after it. */
export function isBareAsk(text: string): boolean {
  return /^\s*About what I said earlier \("[\s\S]*"\):\s*$/.test(text)
}

export function useShownLines(lines: BimLine[]): BimLine[] {
  const shown = useSecretsShown("chat")
  return useMemo(() => {
    if (shown) return lines
    const masked = maskSecrets(lines, false)
    const gone = new Set(masked.filter((l, i) => !l.text.trim() && !!lines[i]!.text.trim()).map((l) => l.id))
    // The reply to a line that was all secret ("Logged: · 10:59 AM") goes with it.
    return masked.filter((l) => !gone.has(l.id) && !(l.replyTo && gone.has(l.replyTo)))
  }, [lines, shown])
}

export function useBimChat() {
  const lines = useShownLines(useBimChatStore((s) => s.lines))
  const busy = useBimChatStore((s) => s.busy)
  const send = useBimChatStore((s) => s.send)
  const clear = useBimChatStore((s) => s.clear)
  const checkIn = useBimChatStore((s) => s.checkIn)
  const askMe = useBimChatStore((s) => s.askMe)
  const llm = useBimLlmMode((s) => s.on)
  const setLlm = useBimLlmMode((s) => s.setOn)
  const [draft, setDraftState] = useState("")
  const [photos, setPhotos] = useState<IncomingAttachment[]>([])
  const [photoError, setPhotoError] = useState("")
  const photosRef = useRef(photos)
  photosRef.current = photos
  const logRef = useRef<HTMLDivElement>(null)
  // The card change the next line answers (tap a change on a card). Only your typed line carries it, not a tapped answer.
  const replyTarget = useReplyTarget((s) => s.target)
  const setReplyTarget = useReplyTarget((s) => s.set)
  // The earlier chat line the next line answers (right-click → Reply to). A card change, when both are set, wins.
  const lineTarget = useLineReply((s) => s.target)
  const setLineTarget = useLineReply((s) => s.set)
  useEffect(() => {
    if (replyTarget) setLineTarget(null)
  }, [replyTarget, setLineTarget])
  // The Google key on a line arms a lookup: the next long line you send is what you learned (`lib/learn-bimby/`).
  const lookup = liveLookup(useLookup((s) => s.target))
  const setLookup = useLookup((s) => s.set)

  // The unsent line is kept on every keystroke and comes back after a closed
  // screen or a reload. Only a send clears it. Stable, so the memoized log does not repaint per keystroke.
  const setDraft = useCallback((text: string) => {
    setDraftState(text)
    writeTextDraft(BIM_CHAT_DRAFT_KEY, text)
  }, [])
  useEffect(() => {
    const saved = readDraft<{ text?: string }>(BIM_CHAT_DRAFT_KEY)?.text
    if (saved) setDraftState((now) => now || saved)
  }, [])

  // Text sent from a Docs selection is already in the saved draft; show it.
  useEffect(() => {
    const onAdd = () => {
      const saved = readDraft<{ text?: string }>(BIM_CHAT_DRAFT_KEY)?.text
      if (saved) setDraftState(saved)
    }
    window.addEventListener(BIM_CHAT_ADD_EVENT, onAdd)
    return () => window.removeEventListener(BIM_CHAT_ADD_EVENT, onAdd)
  }, [])

  // Follow the newest line only while you are at the bottom. Scrolled up to read (or to work a card
  // while a save runs), a reply or a card repaint no longer yanks you down. Your own send always does.
  const pinned = useRef(true)
  const lastLine = lines[lines.length - 1]
  const lastWho = lastLine?.who
  // A reply takes its waiting slot's place: same count, taller line. Follow that too.
  const lastShape = lastLine ? `${lastLine.id}:${lastLine.waiting ? "w" : ""}:${lastLine.text.length}` : ""
  useEffect(() => {
    const log = logRef.current
    if (!log) return
    if (lastWho === "you") pinned.current = true
    if (!pinned.current) return
    log.scrollTop = log.scrollHeight
    // Off-screen lines are laid out at an estimated height until seen; pin again once real heights are in.
    const frame = requestAnimationFrame(() => {
      log.scrollTop = log.scrollHeight
    })
    return () => cancelAnimationFrame(frame)
  }, [lines.length, busy, lastWho, lastShape])

  // When the glass shrinks (the keyboard opens), keep the newest line in view if it was in view.
  useEffect(() => {
    const log = logRef.current
    if (!log) return
    const onScroll = () => {
      pinned.current = log.scrollHeight - log.scrollTop - log.clientHeight < 32
    }
    log.addEventListener("scroll", onScroll, { passive: true })
    if (typeof ResizeObserver === "undefined") return () => log.removeEventListener("scroll", onScroll)
    const watch = new ResizeObserver(() => {
      if (pinned.current) log.scrollTop = log.scrollHeight
    })
    watch.observe(log)
    return () => {
      log.removeEventListener("scroll", onScroll)
      watch.disconnect()
    }
  }, [])

  /**
   * Photos and PDFs wait in the compose well with the caption until sent. A text document's words join the draft,
   * so you see what BIM will read. Anything else is named and left out (`lib/ingest/chat-drop.ts`).
   */
  const addFiles = useCallback(
    async (files: File[]) => {
      if (!files.length) return
      const got = await readChatFiles(files)
      const over = Math.max(0, photosRef.current.length + got.attachments.length - ATTACH_MAX)
      if (got.attachments.length) setPhotos((prev) => [...prev, ...got.attachments].slice(0, ATTACH_MAX))
      if (got.texts.length) {
        const now = readDraft<{ text?: string }>(BIM_CHAT_DRAFT_KEY)?.text ?? ""
        setDraft([now.trim(), ...got.texts].filter(Boolean).join("\n\n"))
      }
      const notes = [got.refused.length ? `BIM takes photos, PDFs and text files. Left out: ${got.refused.join(", ")}.` : "", over ? `Up to ${ATTACH_MAX} files a line; ${over} left out.` : ""]
      setPhotoError(notes.filter(Boolean).join(" "))
    },
    [setDraft],
  )

  /** The attach key: pick or shoot photos, or pick PDFs and text files. */
  const addPhotos = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ""
    await addFiles(files)
  }

  /**
   * Drag files onto the open chat to attach them. `dragging` is on while files hover, for the drop sign.
   * A depth count, because dragenter and dragleave fire for every child the drag crosses.
   */
  const [dragging, setDragging] = useState(false)
  const depth = useRef(0)
  const dropProps = useMemo(
    () => ({
      onDragEnter: (e: DragEvent<HTMLElement>) => {
        if (!dragHasFiles(e.dataTransfer?.types)) return
        e.preventDefault()
        depth.current += 1
        setDragging(true)
      },
      onDragOver: (e: DragEvent<HTMLElement>) => {
        if (!dragHasFiles(e.dataTransfer?.types)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = "copy"
      },
      onDragLeave: (e: DragEvent<HTMLElement>) => {
        if (!dragHasFiles(e.dataTransfer?.types)) return
        depth.current = Math.max(0, depth.current - 1)
        if (!depth.current) setDragging(false)
      },
      onDrop: (e: DragEvent<HTMLElement>) => {
        if (!dragHasFiles(e.dataTransfer?.types)) return
        e.preventDefault()
        depth.current = 0
        setDragging(false)
        void addFiles(Array.from(e.dataTransfer.files ?? []))
      },
    }),
    [addFiles],
  )

  const removePhoto = (index: number) => setPhotos((prev) => prev.filter((_, i) => i !== index))

  const submit = (text = draft) => {
    // ASK BIG sends the draft with "big: " in front: still your own line, so the box clears and a reply target holds.
    const own = text === draft || (!!draft.trim() && text === `big: ${draft.trim()}`)
    const attached = own ? photos : []
    // Never waits on a running turn: the line queues and gets its own reply slot (`useBimChatStore.send`).
    if (!text.trim() && !attached.length) return
    // The graph's Ask key only starts a line. Sent with nothing after it, it was filed as a log line (2026-12-02).
    if (!attached.length && isBareAsk(text)) return
    // Your own send always follows: a card key (Add, Continue) sends too. A send adds your line and BIM's reply
    // slot at once, so the last line is never yours by the time the pin effect runs.
    pinned.current = true
    // A short line ("thanks", a command) leaves the lookup armed for the paste that follows.
    const learned = own && lookup && !replyTarget && !lineTarget && !attached.length && isLearnPaste(text) ? lookup : undefined
    void send(text, attached, own && replyTarget ? replyTarget : undefined, own && lineTarget ? lineTarget : undefined, learned ? { query: learned.query } : undefined)
    if (learned) setLookup(null)
    if (own) {
      setDraft("")
      setPhotos([])
      setPhotoError("")
      if (replyTarget) setReplyTarget(null)
      if (lineTarget) setLineTarget(null)
    }
  }

  /** Enter sends; Shift+Enter keeps a new line for bulk dumps. */
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      submit()
    }
  }

  return { lines, busy, draft, setDraft, submit, onKeyDown, clear, checkIn, askMe, logRef, llm, setLlm, photos, addPhotos, addFiles, dropProps, dragging, removePhoto, photoError, replyTarget, clearReplyTarget: () => setReplyTarget(null), lineTarget, replyToLine: setLineTarget, lookup, clearLookup: () => setLookup(null) }
}

/** Last BIM line, when it still carries tap answers. */
export function openChoices(lines: ReturnType<typeof useBimChatStore.getState>["lines"]) {
  const last = lines[lines.length - 1]
  return last?.who === "bim" && last.choices?.length ? last.choices : []
}

/** The built-in quick keys. The keys drawn are `useQuickKeys()` (`lib/bim-quick-keys.ts`): these, less any removed, plus yours. */
export { BUILT_IN_QUICK as BIM_QUICK } from "@/lib/bim-quick-keys"

/**
 * A brand-new chat (no lines, no past conversations) that has never run setup opens with BIM's welcome and the first
 * setup question (`lib/onboard-bimby/`). Once: the setup store leaves "new" as soon as it starts.
 */
export function useFirstRunIntro(): void {
  useEffect(() => {
    const chat = useBimChatStore.getState()
    if (chat.lines.length || chat.past.length) return
    const intro = firstRunIntro(new Date(), chat.openId)
    if (!intro) return
    useBimChatStore.setState((s) => (s.lines.length ? {} : { lines: [setupLine(intro)] }))
  }, [])
}
