/**
 * components/Bim/bim-key.tsx — header key for the BIM Chat console
 *
 * Sits with Capture on the pin bar. The console chunk loads on the first
 * press (or on a graph request another page left: `takeBimGraphRequest`), like the other header doors.
 */
"use client"

import { BIM_GRAPH_OPEN_EVENT, takeBimGraphRequest, useBimGraphFocus } from "@/lib/memory-graph/open"
import { useCallback, useEffect, useRef, useState, type ComponentType } from "react"
import { SquareTerminal } from "lucide-react"
import { Button } from "@/components/ui/button"
import { backfillFlightsFromChat, confirmFlightsLanded, FLIGHT_BACKFILL_KEY, whenFlightStoresReady } from "@/lib/flight-bimby/backfill"
import { allBimLines, useBimChatStore } from "@/lib/ingest/bim-chat"
import { BIM_CHAT_ADD_EVENT } from "@/lib/doc-selection/doc-selection-bus"
import { BIM_GO_EVENT } from "@/lib/bim-go"
import type { BimDockProps } from "@/components/Bim/bim-dock"

/** Phone bar only: "1" while BIM Chat is open, so a relaunch of the app comes back to it. */
export const BIM_CHAT_OPEN_KEY = "brain2-bim-chat-open"

/** One catch-up per page load, however many times this key mounts. */
let flightBackfillStarted = false

type ConsoleProps = { open: boolean; onOpenChange: (open: boolean) => void; onMinimize?: () => void }

/**
 * `word` prints a word key instead of the terminal glyph. `phoneBar` is the
 * phone header key beside Menu: a plain button that wears that bar's keycap.
 * `hidden` draws no key: ⌘J and the console only (the Agent lab, `components/Lab/LabHotkeys.tsx`).
 */
export function BimKey({ word, phoneBar, hidden }: { word?: string; phoneBar?: string; hidden?: boolean } = {}) {
  const [open, setOpenState] = useState(false)
  const [Console, setConsole] = useState<ComponentType<ConsoleProps> | null>(null)
  // Minimized: the console is closed and waits on the dock (`bim-dock.tsx`), like a minimized item popup.
  const [minimized, setMinimized] = useState(false)
  const [dockShape, setDockShape] = useState<"bar" | "icon">("bar")
  const [Dock, setDock] = useState<ComponentType<BimDockProps> | null>(null)

  // The phone bar key remembers open/closed. Closing the app leaves it open; only the close key clears it.
  const setOpen = useCallback(
    (next: boolean) => {
      setOpenState(next)
      // Opening restores; closing (✕, Escape, a click outside) also leaves the dock.
      setMinimized(false)
      if (phoneBar === undefined) return
      try {
        if (next) localStorage.setItem(BIM_CHAT_OPEN_KEY, "1")
        else localStorage.removeItem(BIM_CHAT_OPEN_KEY)
      } catch {
        /* without storage it just opens closed next time */
      }
    },
    [phoneBar],
  )

  useEffect(() => {
    if (phoneBar === undefined) return
    try {
      const narrow = typeof window.matchMedia === "function" && window.matchMedia("(max-width: 767px)").matches
      if (narrow && localStorage.getItem(BIM_CHAT_OPEN_KEY)) setOpenState(true)
    } catch {
      /* stays closed */
    }
  }, [phoneBar])

  // A graph request left by a page with no BIM key of its own (the BIM chat test page): open on GRAPH, centered.
  useEffect(() => {
    const narrow = typeof window.matchMedia === "function" && window.matchMedia("(max-width: 767px)").matches
    if (narrow !== (phoneBar !== undefined)) return
    const center = takeBimGraphRequest()
    if (center === undefined) return
    useBimGraphFocus.setState((s) => ({ centerId: center, asked: s.asked + 1 }))
    setOpen(true)
  }, [phoneBar, setOpen])

  // Once per device: file flights that were pasted into BIM Chat before the Flight BIMBY could read them.
  useEffect(() => {
    let live = true
    try {
      if (flightBackfillStarted || localStorage.getItem(FLIGHT_BACKFILL_KEY)) return
      flightBackfillStarted = true
    } catch {
      return
    }
    void (async () => {
      await whenFlightStoresReady()
      if (!live) return
      const filed = await backfillFlightsFromChat(allBimLines())
      const landed = await confirmFlightsLanded(filed)
      if (!landed) return
      try {
        localStorage.setItem(FLIGHT_BACKFILL_KEY, new Date().toISOString())
      } catch {
        /* the flag is a convenience; ids keep a repeat harmless */
      }
      // Only say so when something was actually added; a repeat that finds it all there stays quiet.
      if (!filed.some((f) => f.status !== "existing")) return
      const text = `Caught up on flights you pasted earlier:\n${filed.map((f) => f.line).join("\n")}`
      useBimChatStore.setState((s) => ({ lines: [...s.lines, { id: `bim-flights-${Date.now().toString(36)}`, at: new Date().toISOString(), who: "bim" as const, text, status: "ok" as const, kind: "tell" as const }] }))
    })()
    return () => {
      live = false
    }
  }, [])

  // Docs selection menu: "Add to BIM chat" opens the console with the text in the compose well.
  useEffect(() => {
    const onAdd = () => {
      // Both header keys are mounted (CSS hides one); only the visible one opens.
      const narrow = typeof window.matchMedia === "function" && window.matchMedia("(max-width: 767px)").matches
      if (narrow === (phoneBar !== undefined)) setOpen(true)
    }
    window.addEventListener(BIM_CHAT_ADD_EVENT, onAdd)
    // "graph in BIM" (an item's Links tab) opens the console on GRAPH (`lib/memory-graph/open.ts`).
    window.addEventListener(BIM_GRAPH_OPEN_EVENT, onAdd)
    return () => {
      window.removeEventListener(BIM_CHAT_ADD_EVENT, onAdd)
      window.removeEventListener(BIM_GRAPH_OPEN_EVENT, onAdd)
    }
  }, [phoneBar, setOpen])

  const minimize = useCallback(() => {
    setOpen(false)
    setMinimized(true)
  }, [setOpen])

  // A page key in chat (`lib/bim-go.ts`): fold the console so the page is in view. Only the key at this width.
  useEffect(() => {
    const onGo = () => {
      const narrow = typeof window.matchMedia === "function" && window.matchMedia("(max-width: 767px)").matches
      if (narrow !== (phoneBar !== undefined)) return
      if (openRef.current) minimize()
    }
    window.addEventListener(BIM_GO_EVENT, onGo)
    return () => window.removeEventListener(BIM_GO_EVENT, onGo)
  }, [phoneBar, minimize])

  // Cmd/Ctrl-J opens BIM Chat from anywhere, and closes it again. Cmd-K is search; Shift and Alt chords stay free.
  const openRef = useRef(open)
  openRef.current = open
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.shiftKey || e.altKey || !(e.metaKey || e.ctrlKey)) return
      if (e.key !== "j" && e.key !== "J") return
      const narrow = typeof window.matchMedia === "function" && window.matchMedia("(max-width: 767px)").matches
      if (narrow !== (phoneBar !== undefined)) return
      e.preventDefault()
      setOpen(!openRef.current)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [phoneBar, setOpen])

  useEffect(() => {
    if (!open || Console) return
    let live = true
    void import("@/components/Bim/console/bim-console").then((mod) => {
      if (live) setConsole(() => mod.BimConsole)
    })
    void import("@/components/Bim/bim-dock").then((mod) => {
      if (live) setDock(() => mod.BimDock)
    })
    return () => {
      live = false
    }
  }, [open, Console])

  return (
    <>
      {hidden ? null : phoneBar ? (
        <button type="button" className={phoneBar} title="BIM Chat" aria-label="BIM Chat" aria-keyshortcuts="Meta+J Control+J" onClick={() => setOpen(true)}>
          <SquareTerminal aria-hidden="true" />
        </button>
      ) : (
      <Button
        variant="outline"
        size="sm"
        className={word ? undefined : "b2-shell-icon"}
        title="BIM Chat (⌘J)"
        aria-label="BIM Chat"
        aria-keyshortcuts="Meta+J Control+J"
        data-ui-name="BIM Chat"
        onClick={() => setOpen(true)}
      >
        {word ?? <SquareTerminal />}
      </Button>
      )}
      {Console ? <Console open={open} onOpenChange={setOpen} onMinimize={minimize} /> : null}
      {minimized && Dock ? <Dock shape={dockShape} onShape={setDockShape} onRestore={() => setOpen(true)} onClose={() => setMinimized(false)} /> : null}
    </>
  )
}
