/**
 * components/Settings/data/DesktopAppPanel.tsx — Desktop app and iPhone
 *
 * Settings → Data → **Desktop app and iPhone**.
 *
 * This app: the build's version and time, the hub it updates from, and one
 * key that checks or updates (`electron/updater.js`). The hub's download page
 * (`/get`) opens in the browser for sending to a friend.
 *
 * iPhone app: one lamp per step (Xcode, Apple ID, iPhone plugged in and
 * trusted, Developer Mode), re-read every few seconds while the bay is open so
 * a lamp lights as the person plugs in and taps Trust. When every lamp is lit,
 * Install on iPhone builds this same build for their phone with their own
 * Apple ID and installs it over the cable (`electron/iphone-install.js`).
 *
 * In a browser or a developer run there are no bridges; the bay says where
 * the download page is instead.
 */
"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Smartphone, MonitorDown } from "lucide-react"
import { Keycap } from "@/components/chrome"
import { defaultHubUrl } from "@/lib/auth"
import {
  buildTimeLabel,
  desktopIphone,
  desktopRelease,
  desktopUpdates,
  sizeLabel,
  type IphoneJob,
  type IphoneReadiness,
  type UpdateState,
} from "@/lib/desktop-release"
import "@/components/Release/release.css"

const POLL_MS = 4000

function Lamp({ on }: { on: boolean | "busy" }) {
  return <span className="b2-update-lamp" data-on={on === "busy" ? "busy" : on ? "on" : "off"} aria-hidden />
}

function statusLine(s: UpdateState | null): string {
  if (!s) return ""
  switch (s.phase) {
    case "checking":
      return "Asking the hub for a newer build."
    case "current":
      return `Up to date. Checked ${buildTimeLabel(s.checkedAt)}.`
    case "available":
      return `New build from ${buildTimeLabel(s.latest?.builtAt)}${s.size ? `, ${sizeLabel(s.size)}` : ""}.`
    case "downloading": {
      const p = s.progress
      return p?.total ? `Downloading ${sizeLabel(p.received)} of ${sizeLabel(p.total)}.` : "Downloading."
    }
    case "installing":
      return "Installing. Brain2 closes and opens again."
    case "error":
      return s.error ?? "That did not work."
    default:
      return "Checks the hub every 30 minutes."
  }
}

function UpdateSection() {
  const release = desktopRelease()
  const updates = desktopUpdates()
  const [state, setState] = useState<UpdateState | null>(null)

  useEffect(() => {
    if (!updates) return
    void updates.get().then(setState)
    return updates.onState(setState)
  }, [updates])

  if (!release || !updates) {
    const hub = defaultHubUrl()
    return (
      <div className="space-y-2 text-sm" data-testid="desktop-app-none">
        <p>
          This window is not a downloaded Brain2 app, so it does not update itself. Friends download the Mac app from
          the hub&apos;s page{hub ? ":" : "."}
        </p>
        {hub ? (
          <p>
            <a className="underline break-all" href={`${hub}/get`} target="_blank" rel="noreferrer">
              {hub}/get
            </a>
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">On the hub Mac, npm run release publishes a new build there.</p>
      </div>
    )
  }

  const busy = state?.phase === "checking" || state?.phase === "downloading" || state?.phase === "installing"
  const notes = state?.phase === "available" ? state.latest?.notes ?? [] : []
  return (
    <div className="space-y-3 text-sm" data-testid="desktop-app-updates">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="text-muted-foreground">Build</dt>
        <dd>
          {buildTimeLabel(release.builtAt)} <span className="text-muted-foreground">({release.version})</span>
        </dd>
        <dt className="text-muted-foreground">Hub</dt>
        <dd className="break-all">{state?.hubUrl || release.hubUrl}</dd>
      </dl>
      <p className="flex items-center gap-2" role="status">
        <Lamp on={busy ? "busy" : state?.phase !== "error"} />
        <span>{statusLine(state)}</span>
      </p>
      {notes.length ? (
        <ul className="list-disc space-y-0.5 pl-5 text-xs">
          {notes.slice(0, 8).map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {state?.phase === "available" ? (
          <Keycap type="button" plastic="seafoam" onClick={() => void updates.updateNow()}>
            Update
          </Keycap>
        ) : (
          <Keycap type="button" disabled={busy} onClick={() => void updates.check()}>
            Check now
          </Keycap>
        )}
        {state?.phase === "error" && state.canMove ? (
          <Keycap type="button" onClick={() => void updates.moveToApplications()}>
            Move to Applications
          </Keycap>
        ) : null}
        <Keycap type="button" plastic="mod" onClick={() => void updates.openPage()}>
          Download page
        </Keycap>
      </div>
    </div>
  )
}

function IphoneSection() {
  const iphone = desktopIphone()
  const [ready, setReady] = useState<IphoneReadiness | null>(null)
  const [job, setJob] = useState<IphoneJob | null>(null)
  const [teamId, setTeamId] = useState("")
  const [deviceId, setDeviceId] = useState("")
  const inFlight = useRef(false)

  const refresh = useCallback(async () => {
    if (!iphone || inFlight.current) return
    inFlight.current = true
    try {
      setReady(await iphone.readiness())
    } finally {
      inFlight.current = false
    }
  }, [iphone])

  useEffect(() => {
    if (!iphone) return
    void refresh()
    void iphone.job().then(setJob)
    const off = iphone.onJob(setJob)
    const timer = window.setInterval(() => void refresh(), POLL_MS)
    return () => {
      off()
      window.clearInterval(timer)
    }
  }, [iphone, refresh])

  useEffect(() => {
    if (job?.done) void refresh()
  }, [job?.done, refresh])

  if (!iphone) return null
  const allOk = Boolean(ready?.steps.length) && ready!.steps.every((s) => s.ok)
  const firstMissing = ready?.steps.find((s) => !s.ok)
  const readyDevices = ready?.devices.filter((d) => d.ready) ?? []
  const running = job?.running === true

  return (
    <div className="space-y-3 text-sm" data-testid="desktop-app-iphone">
      <p>
        Puts Brain2 on your iPhone over a cable, signed with your own Apple ID (a free one works). The phone gets this
        same build.
      </p>
      {ready ? (
        <ol className="b2-steps">
          {ready.steps.map((s) => (
            <li key={s.id}>
              <Lamp on={s.ok} />
              <span>
                {s.label}
                {!s.ok && s.id === firstMissing?.id ? (
                  <span className="b2-step-need">
                    {s.need}
                    {s.action ? (
                      <>
                        {" "}
                        <button type="button" className="underline" onClick={() => void iphone.open(s.action!)}>
                          {s.action === "appStore" ? "Open the App Store" : "Open Xcode"}
                        </button>
                      </>
                    ) : null}
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="flex items-center gap-2">
          <Lamp on="busy" /> Looking for Xcode and the iPhone.
        </p>
      )}

      {ready && ready.teams.length > 1 ? (
        <label className="flex items-center gap-2">
          Apple ID
          <select className="rounded border px-1" value={teamId || ready.teams[0].id} onChange={(e) => setTeamId(e.target.value)}>
            {ready.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {readyDevices.length > 1 ? (
        <label className="flex items-center gap-2">
          iPhone
          <select className="rounded border px-1" value={deviceId || readyDevices[0].id} onChange={(e) => setDeviceId(e.target.value)}>
            {readyDevices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
                {d.cable ? " (cable)" : ""}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Keycap
          type="button"
          plastic="seafoam"
          disabled={!allOk || running}
          onClick={() => void iphone.install({ teamId: teamId || undefined, deviceId: deviceId || undefined })}
        >
          {running ? job?.step || "Installing" : ready?.installed ? "Install again" : "Install on iPhone"}
        </Keycap>
        <Keycap type="button" plastic="mod" disabled={running} onClick={() => void refresh()}>
          Check again
        </Keycap>
      </div>

      {job && (job.running || job.lines.length) ? <pre className="b2-log" aria-live="polite">{job.lines.slice(-14).join("\n")}</pre> : null}
      {job?.error ? (
        <p role="alert" className="whitespace-pre-wrap text-xs text-destructive">
          {job.error}
        </p>
      ) : null}
      {job?.done ? (
        <div className="space-y-1 rounded-md border p-3" data-testid="iphone-installed">
          <p className="font-semibold">On the iPhone, once:</p>
          <p>Settings → General → VPN &amp; Device Management → your Apple ID → Trust.</p>
          <p>Then open Brain2 and log in with the same account as here.</p>
        </div>
      ) : null}
      {ready?.installed ? (
        <p className="text-xs text-muted-foreground">
          Installed on {ready.installed.device} {buildTimeLabel(ready.installed.at)}.
          {ready.installed.daysLeft != null ? ` Opens for ${Math.floor(ready.installed.daysLeft)} more days.` : ""} While
          this app runs it installs again by itself after 4 days, or after an update, when the phone is plugged in or on
          the same Wi-Fi.
        </p>
      ) : null}
    </div>
  )
}

export function DesktopAppPanel() {
  return (
    <div className="space-y-4 rounded-lg border p-4" data-testid="desktop-app-panel">
      <div className="flex items-center gap-2">
        <MonitorDown className="h-4 w-4" />
        <h3 className="font-semibold">This app</h3>
      </div>
      <UpdateSection />
      {desktopIphone() ? (
        <>
          <div className="flex items-center gap-2 border-t pt-3">
            <Smartphone className="h-4 w-4" />
            <h3 className="font-semibold">iPhone app</h3>
          </div>
          <IphoneSection />
        </>
      ) : null}
    </div>
  )
}
