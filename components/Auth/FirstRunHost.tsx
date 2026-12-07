/**
 * components/Auth/FirstRunHost.tsx — A new account's first minute
 *
 * Mounted once in `app/layout.tsx`, inside `AuthGate`. Two jobs
 * (`lib/first-run.ts`):
 *
 * 1. First open of a brand-new account: flip to the Demo profile, which seeds
 *    the stock fiction and reloads, so the person lands in a full app.
 * 2. While on the Demo profile: a thin strip at the bottom with a capture box
 *    (the first item goes through `addTask`, the same door as every room),
 *    **Start fresh** (Live, empty) and **Reset to demo**. It can be hidden.
 *
 * It also fills an empty home city from the device, only when the browser has
 * already granted location (`lib/home-location.ts`); it never prompts.
 *
 * Demo never writes Live keys, so an item captured here stays in Demo.
 */
"use client"

import { useEffect, useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { readSession } from "@/lib/auth"
import { readDataProfile, resetDemoProfile, switchDataProfile } from "@/lib/data-profile"
import { consumeFirstRun, demoStripHidden, hideDemoStrip } from "@/lib/first-run"
import { createListItem } from "@/lib/item-utils"
import { useTaskStore } from "@/lib/task-store"
import { autoLocateHome, ensureHomePlace } from "@/lib/home-location"

export function FirstRunHost() {
  const [show, setShow] = useState(false)
  const [text, setText] = useState("")
  const [added, setAdded] = useState<string | null>(null)

  useEffect(() => {
    if (!readSession()) return
    // Home city: pin a saved one, or fill an empty one from the device when the browser already allows it.
    void autoLocateHome().then((did) => (did ? undefined : ensureHomePlace()))
    if (consumeFirstRun(localStorage)) {
      switchDataProfile("demo")
      return
    }
    setShow(readDataProfile() === "demo" && !demoStripHidden(localStorage))
  }, [])

  if (!show) return null

  function capture(e: FormEvent) {
    e.preventDefault()
    const line = text.trim()
    if (!line) return
    useTaskStore.getState().addTask(createListItem(line))
    setAdded(line)
    setText("")
  }

  return (
    <div
      role="region"
      aria-label="Sample data"
      data-testid="demo-strip"
      className="fixed inset-x-0 bottom-0 z-[900] flex flex-wrap items-center gap-2 border-t bg-background/95 px-3 py-2 text-sm shadow-sm backdrop-blur"
    >
      <span className="text-muted-foreground">You are looking at sample data.</span>
      <form onSubmit={capture} className="flex min-w-[220px] flex-1 items-center gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Capture your first item"
          aria-label="Capture your first item"
          data-testid="demo-strip-capture"
          className="h-8 min-w-0 flex-1 rounded border bg-background px-2"
        />
        <Button type="submit" size="sm" disabled={!text.trim()}>
          Capture
        </Button>
      </form>
      {added ? <span className="text-muted-foreground" data-testid="demo-strip-added">Captured: {added}</span> : null}
      <Button type="button" size="sm" variant="outline" onClick={() => switchDataProfile("live")}>
        Start fresh
      </Button>
      <Button type="button" size="sm" variant="outline" onClick={() => resetDemoProfile()}>
        Reset to demo
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={() => {
          hideDemoStrip(localStorage)
          setShow(false)
        }}
      >
        Hide
      </Button>
    </div>
  )
}
