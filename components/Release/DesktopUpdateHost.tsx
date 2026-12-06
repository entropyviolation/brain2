/**
 * components/Release/DesktopUpdateHost.tsx — The one-click update key
 *
 * Mounted once in `app/layout.tsx`. In a released desktop build
 * (`lib/desktop-release.ts`) it tells the updater which hub this person signed
 * in to, then listens. When the hub has a newer signed build, a small plate
 * sits at the bottom right: the build time and one key, Update. One press
 * downloads, checks, swaps the app and reopens it (`electron/updater.js`).
 * Nothing shows in a browser, on the phone, or in a developer run.
 */
"use client"

import { useEffect, useState } from "react"
import { Keycap } from "@/components/chrome"
import { defaultHubUrl } from "@/lib/auth"
import { buildTimeLabel, desktopUpdates, updateKeyLabel, type UpdateState } from "@/lib/desktop-release"
import "./release.css"

export function DesktopUpdateHost() {
  const [state, setState] = useState<UpdateState | null>(null)
  const [hidden, setHidden] = useState("")

  useEffect(() => {
    const updates = desktopUpdates()
    if (!updates) return
    const hub = defaultHubUrl()
    if (hub) void updates.useHub(hub)
    void updates.get().then(setState)
    return updates.onState(setState)
  }, [])

  const label = updateKeyLabel(state)
  const failed = state?.phase === "error" && Boolean(state.latest) && hidden !== state.error
  if (!state || (!label && !failed) || (state.phase === "available" && hidden === state.latest?.version)) return null
  const busy = state.phase === "downloading" || state.phase === "installing"

  return (
    <div className="b2-update-plate" role="status" data-testid="desktop-update">
      <span className="b2-update-lamp" data-on={busy ? "busy" : "on"} aria-hidden />
      <span className="b2-update-text">
        {failed ? state.error : `New build ${buildTimeLabel(state.latest?.builtAt)}`}
      </span>
      {failed && state.canMove ? (
        <Keycap type="button" onClick={() => void desktopUpdates()?.moveToApplications()}>
          Move to Applications
        </Keycap>
      ) : null}
      {label ? (
        <Keycap type="button" plastic="seafoam" disabled={busy} onClick={() => void desktopUpdates()?.updateNow()}>
          {label}
        </Keycap>
      ) : null}
      {busy ? null : (
        <Keycap type="button" plastic="mod" aria-label="Later" onClick={() => setHidden(failed ? state.error ?? "" : state.latest?.version ?? "")}>
          Later
        </Keycap>
      )}
    </div>
  )
}
