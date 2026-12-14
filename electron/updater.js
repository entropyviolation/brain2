/**
 * electron/updater.js — One-click updates from the hub
 *
 * A build made by `npm run release` carries `electron/release.json`: its
 * version, build time, the hub's address, and the hub's release public key.
 * This module asks that hub (and the hub the person signed in to, when the
 * window reports one) for `/api/releases/latest`, and offers the update when
 * the manifest is newer, is signed by the same key, and has a zip for this
 * Mac's chip.
 *
 * One click (`updateNow`): download the zip, check its SHA-512, unzip with
 * `ditto`, and hand a tiny shell script the swap. The script waits for this
 * app to quit, moves the new `.app` over the old one, clears the download
 * quarantine, and opens it again. The vault is in Application Support and is
 * not touched.
 *
 * Squirrel (Electron's own updater) is not used: it refuses an app without an
 * Apple Developer ID, and a free Apple ID cannot make one.
 *
 * A developer run (`electron:dev`, `electron:local`, an unpacked checkout)
 * has no `release.json` and reports `off`. Updates there come from git.
 */
const fs = require("fs")
const path = require("path")
const { spawn } = require("child_process")
const { verifyManifest, isNewerRelease, sha512File } = require("./release-sign")

const CHECK_EVERY_MS = 30 * 60 * 1000
const FIRST_CHECK_MS = 20 * 1000

/** The build's own release stamp, or null for a developer run. */
function readReleaseInfo(dir = __dirname) {
  try {
    const info = JSON.parse(fs.readFileSync(path.join(dir, "release.json"), "utf8"))
    return info && info.version && info.builtAt && info.publicKey ? info : null
  } catch {
    return null
  }
}

/** The public part of the release stamp, for `window.desktop.release` (no key). */
function publicReleaseInfo(release) {
  // The window gets the stamp only. `relay` (upload token and capture key) stays in main.
  return release ? { version: release.version, builtAt: release.builtAt, hubUrl: release.hubUrl } : null
}

/** The `.app` folder this process runs from, or "" when it is not inside one. */
function appBundlePath(execPath = process.execPath) {
  const bundle = path.resolve(execPath, "..", "..", "..")
  return bundle.endsWith(".app") ? bundle : ""
}

/** Why the app cannot replace itself where it sits, or "" when it can. */
function swapBlocker(bundle, { access = fs.accessSync } = {}) {
  if (!bundle) return "This copy is not a Mac app bundle."
  if (bundle.includes("/AppTranslocation/") || bundle.startsWith("/Volumes/")) {
    return "Brain2 is running from the download, not from Applications. Move it to Applications, open it from there, then update."
  }
  try {
    access(path.dirname(bundle), fs.constants.W_OK)
    access(bundle, fs.constants.W_OK)
  } catch {
    return `This Mac account cannot write to ${path.dirname(bundle)}. Move Brain2 to your Applications folder.`
  }
  return ""
}

/** The swap script. Waits for the old app to exit, swaps, rolls back on failure, opens the result. */
const SWAP_SCRIPT = `#!/bin/sh
pid="$1"; old="$2"; new="$3"
n=0
while kill -0 "$pid" 2>/dev/null; do
  sleep 0.2; n=$((n+1))
  [ "$n" -gt 600 ] && exit 1
done
backup="$old.brain2-old"
rm -rf "$backup"
if mv "$old" "$backup"; then
  if mv "$new" "$old"; then
    rm -rf "$backup"
  else
    mv "$backup" "$old"
  fi
fi
xattr -dr com.apple.quarantine "$old" 2>/dev/null
open "$old"
`

function hubCandidates(release, preferred) {
  const out = []
  for (const u of [preferred, release && release.hubUrl]) {
    try {
      const origin = u ? new URL(u).origin : ""
      if (origin && !out.includes(origin)) out.push(origin)
    } catch {
      /* not a url */
    }
  }
  return out
}

/** The newest signed manifest from the first hub that answers. Throws the last error. */
async function fetchLatest(release, preferredHub, fetchImpl = fetch) {
  let lastError = "No hub address in this build."
  for (const hub of hubCandidates(release, preferredHub)) {
    try {
      const res = await fetchImpl(`${hub}/api/releases/latest`, { cache: "no-store", signal: AbortSignal.timeout(15000) })
      const body = await res.json().catch(() => null)
      if (!res.ok || !body || !body.manifest) {
        lastError = (body && body.error) || `The hub at ${hub} answered ${res.status}.`
        continue
      }
      if (!verifyManifest(body.manifest, release.publicKey) || body.manifest.publicKey !== release.publicKey) {
        lastError = `The build on ${hub} is not signed by this app's hub. It was not installed.`
        continue
      }
      return { hub, manifest: body.manifest }
    } catch {
      lastError = `Can't reach the Brain2 hub at ${hub}. Check that the Mac is awake and on the same network.`
    }
  }
  throw new Error(lastError)
}

/**
 * Download `url` to `dest`, checking size and SHA-512. Calls `onProgress(received, total)`.
 * @param {string} url
 * @param {string} dest
 * @param {{ size: number, sha512: string }} file
 * @param {(received: number, total: number) => void} [onProgress]
 * @param {typeof fetch} [fetchImpl]
 */
async function downloadVerified(url, dest, { size, sha512 }, onProgress = () => {}, fetchImpl = fetch) {
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  if (fs.existsSync(dest) && fs.statSync(dest).size === size && (await sha512File(fs, dest)) === sha512) return dest
  const part = `${dest}.part`
  const res = await fetchImpl(url, { cache: "no-store" })
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}).`)
  const out = fs.createWriteStream(part)
  let received = 0
  try {
    const reader = res.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      received += value.length
      if (!out.write(Buffer.from(value))) await new Promise((r) => out.once("drain", r))
      onProgress(received, size)
    }
  } finally {
    await new Promise((r) => out.end(r))
  }
  if (received !== size) throw new Error("The download stopped early. Try again.")
  if ((await sha512File(fs, part)) !== sha512) {
    fs.rmSync(part, { force: true })
    throw new Error("The download does not match the signed build. It was deleted.")
  }
  fs.renameSync(part, dest)
  return dest
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "ignore", "pipe"] })
    let err = ""
    child.stderr.on("data", (d) => (err += d))
    child.on("error", reject)
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} failed: ${err.trim().slice(-300)}`))))
  })
}

function createUpdater({ app, BrowserWindow, shell, dialog }) {
  // A checkout never updates itself, even if a release left `release.json` beside this file.
  const release = app.isPackaged ? readReleaseInfo() : null
  const fileKey = `mac-${process.arch}-zip`
  const updatesDir = path.join(app.getPath("userData"), "updates")
  let preferredHub = ""
  let manifest = null
  let manifestHub = ""
  let busy = false
  let timer = null
  let state = release
    ? { phase: "idle", current: { version: release.version, builtAt: release.builtAt }, hubUrl: release.hubUrl }
    : { phase: "off", reason: "Developer build: updates come from git, not the hub." }

  function set(patch) {
    state = { ...state, ...patch }
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send("cogs:update:state", state)
    }
  }

  async function check() {
    if (!release || busy) return state
    set({ phase: "checking", error: "" })
    try {
      const found = await fetchLatest(release, preferredHub)
      manifest = found.manifest
      manifestHub = found.hub
      const latest = { version: manifest.version, builtAt: manifest.builtAt, notes: manifest.notes || [] }
      const file = manifest.files && manifest.files[fileKey]
      if (!isNewerRelease(manifest, release)) set({ phase: "current", latest, checkedAt: new Date().toISOString(), hubUrl: found.hub })
      else if (!file) set({ phase: "error", latest, error: `The new build has no copy for this Mac's chip (${process.arch}).` })
      else set({ phase: "available", latest, size: file.size, checkedAt: new Date().toISOString(), hubUrl: found.hub })
    } catch (err) {
      set({ phase: "error", error: err.message, checkedAt: new Date().toISOString() })
    }
    return state
  }

  /** The one click: download, check, swap, relaunch. */
  async function updateNow() {
    if (!release) return state
    if (busy) return state
    if (state.phase !== "available") await check()
    if (state.phase !== "available" || !manifest) return state
    const bundle = appBundlePath()
    const blocked = swapBlocker(bundle)
    if (blocked) {
      set({ phase: "error", error: blocked, canMove: process.platform === "darwin" && !app.isInApplicationsFolder() })
      return state
    }
    busy = true
    try {
      const file = manifest.files[fileKey]
      const dir = path.join(updatesDir, manifest.version)
      const zip = path.join(dir, file.name)
      let last = 0
      set({ phase: "downloading", progress: { received: 0, total: file.size }, error: "" })
      await downloadVerified(`${manifestHub}/api/releases/file/${encodeURIComponent(manifest.version)}/${encodeURIComponent(file.name)}`, zip, file, (received, total) => {
        const now = Date.now()
        if (now - last > 250 || received === total) {
          last = now
          set({ progress: { received, total } })
        }
      })
      set({ phase: "installing" })
      const unpack = path.join(dir, "app")
      fs.rmSync(unpack, { recursive: true, force: true })
      fs.mkdirSync(unpack, { recursive: true })
      await run("/usr/bin/ditto", ["-x", "-k", zip, unpack])
      const newApp = fs.readdirSync(unpack).find((n) => n.endsWith(".app"))
      if (!newApp || !fs.existsSync(path.join(unpack, newApp, "Contents", "Resources", "app.asar"))) {
        throw new Error("The new build unpacked without an app inside.")
      }
      const script = path.join(updatesDir, "swap.sh")
      fs.writeFileSync(script, SWAP_SCRIPT, { mode: 0o755 })
      const child = spawn("/bin/sh", [script, String(process.pid), bundle, path.join(unpack, newApp)], { detached: true, stdio: "ignore" })
      child.unref()
      // Older downloads are no longer needed once the swap is handed off.
      for (const n of fs.readdirSync(updatesDir)) {
        if (n !== manifest.version && n !== "swap.sh") fs.rmSync(path.join(updatesDir, n), { recursive: true, force: true })
      }
      setTimeout(() => app.quit(), 300)
      return state
    } catch (err) {
      set({ phase: "error", error: err.message })
      return state
    } finally {
      busy = false
    }
  }

  /** First launch from Downloads: offer to move into Applications so updates can replace it. */
  async function offerMoveToApplications(win) {
    if (!release || process.platform !== "darwin" || app.isInApplicationsFolder()) return
    const { response } = await dialog.showMessageBox(win, {
      type: "question",
      buttons: ["Move to Applications", "Not now"],
      defaultId: 0,
      cancelId: 1,
      message: "Move Brain2 to your Applications folder?",
      detail: "Updates replace the app where it is, so it needs to live in Applications. Your data is kept.",
    })
    if (response === 0) {
      try {
        app.moveToApplicationsFolder()
      } catch (err) {
        set({ phase: "error", error: `Could not move the app: ${err.message}` })
      }
    }
  }

  function moveToApplications() {
    if (process.platform !== "darwin" || app.isInApplicationsFolder()) return false
    return app.moveToApplicationsFolder()
  }

  function register(ipcMain) {
    ipcMain.handle("cogs:update:get", () => state)
    ipcMain.handle("cogs:update:check", () => check())
    ipcMain.handle("cogs:update:now", () => updateNow())
    ipcMain.handle("cogs:update:move", () => moveToApplications())
    ipcMain.handle("cogs:update:useHub", (_e, url) => {
      if (typeof url === "string" && /^https?:\/\//.test(url)) preferredHub = url
      return true
    })
    ipcMain.handle("cogs:update:openPage", () => {
      const hub = manifestHub || preferredHub || (release && release.hubUrl)
      if (hub) shell.openExternal(`${hub}/get`)
      return Boolean(hub)
    })
  }

  function start() {
    if (!release || timer) return
    setTimeout(() => void check(), FIRST_CHECK_MS)
    timer = setInterval(() => void check(), CHECK_EVERY_MS)
  }

  return {
    register,
    start,
    check,
    updateNow,
    offerMoveToApplications,
    get state() {
      return state
    },
    get release() {
      return release
    },
    hubs: () => hubCandidates(release, preferredHub),
  }
}

module.exports = { createUpdater, readReleaseInfo, publicReleaseInfo, appBundlePath, swapBlocker, hubCandidates, fetchLatest, downloadVerified, SWAP_SCRIPT }
