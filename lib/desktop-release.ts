/**
 * lib/desktop-release.ts — The desktop app's release, update and iPhone bridges
 *
 * Typed access to `window.desktop.release`, `.updates` and `.iphone`
 * (`electron/preload.js`, `electron/updater.js`, `electron/iphone-install.js`).
 * In a browser, on the phone, or in a developer run without `release.json`,
 * every reader returns null and the screens that use it stay out of the way.
 *
 * The hub serves the builds (`scripts/releases-api.mjs`); `/get` is the
 * download page (`components/Get/GetPage.tsx`).
 */

export type ReleaseInfo = { version: string; builtAt: string; hubUrl: string }

export type UpdatePhase = "off" | "idle" | "checking" | "current" | "available" | "downloading" | "installing" | "error"

export type UpdateState = {
  phase: UpdatePhase
  reason?: string
  current?: { version: string; builtAt: string }
  latest?: { version: string; builtAt: string; notes: string[] }
  size?: number
  progress?: { received: number; total: number }
  error?: string
  canMove?: boolean
  checkedAt?: string
  hubUrl?: string
}

export type IphoneStep = { id: string; label: string; ok: boolean; need: string; action?: "appStore" | "openXcode" }
export type IphoneTeam = { id: string; name: string; free: boolean }
export type IphoneDevice = { id: string; udid: string; name: string; cable: boolean; ready: boolean; need: string }
export type IphoneReadiness = {
  steps: IphoneStep[]
  teams: IphoneTeam[]
  devices: IphoneDevice[]
  release: boolean
  installed?: { at: string; version: string; device: string; daysLeft: number | null } | null
}
export type IphoneJob = { running: boolean; step: string; lines: string[]; error: string; done: boolean }

type UpdatesBridge = {
  get: () => Promise<UpdateState>
  check: () => Promise<UpdateState>
  updateNow: () => Promise<UpdateState>
  moveToApplications: () => Promise<boolean>
  useHub: (url: string) => Promise<boolean>
  openPage: () => Promise<boolean>
  onState: (cb: (s: UpdateState) => void) => () => void
}

type IphoneBridge = {
  readiness: () => Promise<IphoneReadiness>
  install: (opts?: { teamId?: string; deviceId?: string }) => Promise<IphoneJob>
  job: () => Promise<IphoneJob>
  open: (what: "appStore" | "openXcode") => Promise<boolean>
  onJob: (cb: (j: IphoneJob) => void) => () => void
}

/** `electron/relay-upload.js`: seal a payload in main and drop it at the relay. */
export type RelayResult = { ok: true; seq?: number } | { ok: false; off?: boolean; tooBig?: boolean; error?: string }
type RelayBridge = {
  ready: () => Promise<boolean>
  upload: (kind: "bim-chats", payload: unknown) => Promise<RelayResult>
}

type DesktopReleaseApi = { release?: ReleaseInfo | null; updates?: UpdatesBridge; iphone?: IphoneBridge; relay?: RelayBridge }

function desktop(): DesktopReleaseApi | null {
  if (typeof window === "undefined") return null
  return ((window as unknown as { desktop?: DesktopReleaseApi }).desktop ?? null) || null
}

/** This app's release stamp, or null outside a released desktop build. */
export function desktopRelease(): ReleaseInfo | null {
  return desktop()?.release ?? null
}

export function desktopUpdates(): UpdatesBridge | null {
  return desktop()?.updates ?? null
}

export function desktopIphone(): IphoneBridge | null {
  return desktop()?.iphone ?? null
}

/** The relay mailbox in a downloaded build, or null (browser, phone, developer run). */
export function desktopRelay(): RelayBridge | null {
  return desktop()?.relay ?? null
}

/** "Dec 6, 2:35 PM" for a build time. Empty for a bad date. */
export function buildTimeLabel(iso: string | undefined): string {
  const d = new Date(iso ?? "")
  if (Number.isNaN(d.getTime())) return ""
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
}

/** "412 MB" for a byte count. */
export function sizeLabel(bytes: number | undefined): string {
  if (!bytes || bytes <= 0) return ""
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`
}

/** The words on the update key for a state, or null when no key belongs on screen. */
export function updateKeyLabel(s: UpdateState | null): string | null {
  if (!s) return null
  if (s.phase === "available") return "Update"
  if (s.phase === "downloading") {
    const p = s.progress
    return p && p.total ? `Updating ${Math.floor((p.received / p.total) * 100)}%` : "Updating"
  }
  if (s.phase === "installing") return "Restarting"
  return null
}
