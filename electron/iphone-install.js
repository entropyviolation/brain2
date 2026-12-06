/**
 * electron/iphone-install.js — Put the Brain2 iPhone app on a plugged-in phone
 *
 * Settings → Desktop app and iPhone. A friend plugs their iPhone into this Mac
 * and presses one key. This module:
 *
 *   1. Checks each step and says the next thing to do (`readiness`): a Mac,
 *      Xcode installed and opened once, an Apple ID added to Xcode (a free one
 *      works), the iPhone plugged in, unlocked, trusted, Developer Mode on.
 *   2. Downloads this build's iPhone kit from the hub (`npm run release`
 *      packs it): the Xcode project and its pods, checked against the signed
 *      manifest. The web app inside is copied from this desktop app's own
 *      `out/`, so the phone runs the same build as the Mac.
 *   3. Builds with the person's own Apple ID team (`xcodebuild
 *      -allowProvisioningUpdates -allowProvisioningDeviceRegistration`),
 *      under a bundle id of their own (`com.cogs.mobile.<team>`), and installs
 *      it with `xcrun devicectl`.
 *
 * A free Apple ID build stops opening after 7 days. While this app runs it
 * reinstalls on its own when the last install is 4 days old or the desktop
 * app has updated since, whenever the phone is plugged in or on the same
 * Wi-Fi (`scripts/ios-reinstall.mjs` does the same for the hub's owner).
 *
 * Nothing here handles a password: the Apple ID lives in Xcode.
 */
const fs = require("fs")
const os = require("os")
const path = require("path")
const { spawn } = require("child_process")
const { verifyManifest } = require("./release-sign")
const { downloadVerified } = require("./updater")

const DAY = 24 * 60 * 60 * 1000
const REFRESH_DAYS = 4
const EXPIRY_DAYS = 7
const AUTO_EVERY_MS = 3 * 60 * 60 * 1000
const XCODE_STORE_URL = "macappstore://apps.apple.com/app/xcode/id497799835"
const BASE_BUNDLE_ID = "com.cogs.mobile"

/** Xcode's signed-in teams, from `defaults export com.apple.dt.Xcode` → JSON. */
function parseTeams(json) {
  const out = []
  for (const list of Object.values(json || {})) {
    for (const t of Array.isArray(list) ? list : []) {
      if (t && typeof t.teamID === "string" && !out.some((o) => o.id === t.teamID)) {
        out.push({ id: t.teamID, name: String(t.teamName || t.teamID), free: Boolean(t.isFreeProvisioningTeam) })
      }
    }
  }
  return out
}

/**
 * The iPhones `xcrun devicectl list devices --json-output` sees, with what each still needs.
 * `ready` means plugged in (or on Wi-Fi), paired, and in Developer Mode.
 */
function describeDevices(json) {
  return (json?.result?.devices ?? [])
    .filter((d) => /ios/i.test(d?.hardwareProperties?.platform ?? "") && /iphone|ipad/i.test(d?.hardwareProperties?.deviceType ?? "iPhone"))
    .map((d) => {
      const c = d.connectionProperties ?? {}
      const p = d.deviceProperties ?? {}
      const reachable = c.tunnelState !== "unavailable"
      const paired = c.pairingState === "paired"
      const devMode = p.developerModeStatus === "enabled"
      let need = ""
      if (!reachable) need = "Plug the iPhone in with a cable and unlock it."
      else if (!paired) need = "Unlock the iPhone, tap Trust, and enter its passcode."
      else if (!devMode) need = "On the iPhone: Settings → Privacy & Security → Developer Mode → On. It restarts; unlock it and tap Turn On."
      return {
        id: d.identifier,
        udid: d?.hardwareProperties?.udid ?? "",
        name: p.name ?? d.identifier,
        cable: c.transportType === "wired",
        ready: !need,
        need,
      }
    })
}

/** A bundle id of the person's own. A free team cannot sign an id another team already holds. */
function bundleIdFor(teamId) {
  return `${BASE_BUNDLE_ID}.t${String(teamId).toLowerCase().replace(/[^a-z0-9]/g, "")}`
}

/** Point the App target at `bundleId`. Pods keep their own ids. */
function patchBundleId(pbxproj, bundleId) {
  return pbxproj.replace(/PRODUCT_BUNDLE_IDENTIFIER = com\.cogs\.mobile;/g, `PRODUCT_BUNDLE_IDENTIFIER = ${bundleId};`)
}

/** Whether the phone app wants a fresh install: never installed, 4+ days old, or older than this desktop build. */
function refreshDue(state, { now = Date.now(), version = "" } = {}) {
  const at = Date.parse(state?.lastSuccessAt ?? "")
  if (!Number.isFinite(at)) return false
  if (now - at >= REFRESH_DAYS * DAY) return true
  return Boolean(version && state.version && state.version !== version)
}

/** Days left before a free-team install stops opening, or null when none is recorded. */
function daysLeft(state, now = Date.now()) {
  const at = Date.parse(state?.lastSuccessAt ?? "")
  return Number.isFinite(at) ? Math.max(0, EXPIRY_DAYS - (now - at) / DAY) : null
}

/** The xcodebuild lines worth showing a person. */
function interestingBuildLine(line) {
  return /error:|warning: .*provision|\*\* BUILD|Signing Identity|Provisioning Profile|Registering|No profiles|requires a provisioning|CodeSign /.test(line)
}

/** Run a tool off the main thread. `input` goes to stdin. Never throws. */
function runQuiet(cmd, args, { input, timeout = 60000 } = {}) {
  return new Promise((resolve) => {
    let out = ""
    let err = ""
    let child
    try {
      child = spawn(cmd, args, { stdio: [input == null ? "ignore" : "pipe", "pipe", "pipe"] })
    } catch {
      resolve({ ok: false, out, err })
      return
    }
    const timer = setTimeout(() => child.kill("SIGKILL"), timeout)
    child.stdout.on("data", (d) => (out += d))
    child.stderr.on("data", (d) => (err += d))
    child.on("error", () => {
      clearTimeout(timer)
      resolve({ ok: false, out, err })
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      resolve({ ok: code === 0, out, err })
    })
    if (input != null) child.stdin.end(input)
  })
}

async function readTeams() {
  const exp = await runQuiet("/usr/bin/defaults", ["export", "com.apple.dt.Xcode", "-"])
  if (!exp.ok) return []
  const json = await runQuiet("/usr/bin/plutil", ["-extract", "IDEProvisioningTeamByIdentifier", "json", "-o", "-", "-"], { input: exp.out })
  try {
    return json.ok ? parseTeams(JSON.parse(json.out)) : []
  } catch {
    return []
  }
}

async function listDevices() {
  const out = path.join(os.tmpdir(), `brain2-devices-${process.pid}-${Date.now()}.json`)
  const r = await runQuiet("/usr/bin/xcrun", ["devicectl", "list", "devices", "--json-output", out])
  try {
    return r.ok ? describeDevices(JSON.parse(fs.readFileSync(out, "utf8"))) : []
  } catch {
    return []
  } finally {
    fs.rmSync(out, { force: true })
  }
}

/** Copy a folder (asar-aware reads) and report progress by file count. */
async function copyTree(from, to, onFile) {
  const entries = []
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = path.join(rel, e.name)
      if (e.isDirectory()) walk(path.join(dir, e.name), r)
      else entries.push(r)
    }
  }
  walk(from, "")
  let done = 0
  for (const rel of entries) {
    const dest = path.join(to, rel)
    await fs.promises.mkdir(path.dirname(dest), { recursive: true })
    await fs.promises.writeFile(dest, await fs.promises.readFile(path.join(from, rel)))
    done += 1
    if (done % 200 === 0 || done === entries.length) onFile(done, entries.length)
  }
}

function createIphoneInstaller({ app, BrowserWindow, shell, updater, Notification }) {
  const stateFile = path.join(app.getPath("userData"), "iphone-install.json")
  const workRoot = path.join(os.homedir(), "Library", "Caches", "brain2-iphone")
  const release = updater.release
  let job = { running: false, step: "", lines: [], error: "", done: false }
  let autoTimer = null

  const readState = () => {
    try {
      return JSON.parse(fs.readFileSync(stateFile, "utf8"))
    } catch {
      return {}
    }
  }
  const writeState = (s) => fs.writeFileSync(stateFile, JSON.stringify(s, null, 2) + "\n")

  function broadcast() {
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send("cogs:iphone:job", job)
    }
  }
  function log(line, step) {
    if (step) job.step = step
    if (line) job.lines = [...job.lines, line].slice(-200)
    broadcast()
  }

  /** Each step, in order, with `ok` and what to do when it is not. */
  async function readiness() {
    const steps = []
    const mac = process.platform === "darwin"
    steps.push({ id: "mac", label: "A Mac", ok: mac, need: mac ? "" : "The iPhone install needs a Mac. On Windows or Linux, ask the hub's admin to install it from theirs." })
    if (!mac) return { steps, teams: [], devices: [], release: Boolean(release) }

    const sel = await runQuiet("/usr/bin/xcode-select", ["-p"])
    const hasXcodeApp = fs.existsSync("/Applications/Xcode.app")
    const xcodeSelected = sel.ok && /Xcode[^/]*\.app/.test(sel.out)
    steps.push({
      id: "xcode",
      label: "Xcode installed",
      ok: xcodeSelected,
      need: xcodeSelected
        ? ""
        : hasXcodeApp
          ? "Xcode is installed but not chosen. In Terminal run: sudo xcode-select -s /Applications/Xcode.app"
          : "Install Xcode from the App Store (free, about 10 GB). It is Apple's tool that puts apps on an iPhone.",
      action: xcodeSelected ? undefined : hasXcodeApp ? undefined : "appStore",
    })

    let firstLaunch = false
    let iosSdk = false
    if (xcodeSelected) {
      firstLaunch = (await runQuiet("/usr/bin/xcodebuild", ["-checkFirstLaunchStatus"])).ok
      iosSdk = /iphoneos/.test((await runQuiet("/usr/bin/xcodebuild", ["-showsdks"])).out)
    }
    const xcodeReady = xcodeSelected && firstLaunch && iosSdk
    steps.push({
      id: "xcodeReady",
      label: "Xcode opened once, iOS support added",
      ok: xcodeReady,
      need: xcodeReady ? "" : !firstLaunch ? "Open Xcode once and let it install its parts." : "In Xcode: Settings → Components → iOS → Get.",
      action: xcodeReady || !hasXcodeApp ? undefined : "openXcode",
    })

    const teams = xcodeSelected ? await readTeams() : []
    steps.push({
      id: "appleId",
      label: "Your Apple ID in Xcode",
      ok: teams.length > 0,
      need: teams.length ? "" : "In Xcode: Settings → Accounts → + → Apple ID, and sign in. A free Apple ID works.",
      action: teams.length || !hasXcodeApp ? undefined : "openXcode",
    })

    const devices = xcodeSelected ? await listDevices() : []
    const ready = devices.find((d) => d.ready)
    steps.push({
      id: "iphone",
      label: "iPhone plugged in, trusted, Developer Mode on",
      ok: Boolean(ready),
      need: ready ? "" : devices[0]?.need || "Plug the iPhone into this Mac with a cable and unlock it.",
    })
    const state = readState()
    return {
      steps,
      teams,
      devices,
      release: Boolean(release),
      installed: state.lastSuccessAt ? { at: state.lastSuccessAt, version: state.version, device: state.deviceName, daysLeft: daysLeft(state) } : null,
    }
  }

  function spawnLogged(cmd, args, opts = {}) {
    return new Promise((resolve, reject) => {
      const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], ...opts })
      const tail = []
      const onData = (d) => {
        for (const line of String(d).split("\n")) {
          if (!line.trim()) continue
          tail.push(line)
          if (tail.length > 40) tail.shift()
          if (interestingBuildLine(line)) log(line.trim().slice(0, 300))
        }
      }
      child.stdout.on("data", onData)
      child.stderr.on("data", onData)
      child.on("error", reject)
      child.on("close", (code) => {
        if (code === 0) resolve()
        else {
          const hint = tail.filter((l) => /error/i.test(l)).slice(-4).join("\n") || tail.slice(-6).join("\n")
          reject(new Error(`${path.basename(cmd)} ${args[0]} failed.\n${hint}`))
        }
      })
    })
  }

  /** The signed manifest for this desktop app's own version, from the hub. */
  async function ownManifest() {
    let lastError = "This build has no hub address."
    for (const hub of updater.hubs()) {
      try {
        const res = await fetch(`${hub}/api/releases/file/${encodeURIComponent(release.version)}/manifest.json`, { cache: "no-store", signal: AbortSignal.timeout(15000) })
        if (res.status === 404) {
          lastError = "The hub no longer has this build. Update the desktop app first (one click above), then install on the iPhone."
          continue
        }
        const manifest = await res.json()
        if (!verifyManifest(manifest, release.publicKey)) {
          lastError = `The iPhone kit on ${hub} is not signed by this app's hub.`
          continue
        }
        return { hub, manifest }
      } catch {
        lastError = `Can't reach the Brain2 hub at ${updater.hubs()[0] || "(none)"}.`
      }
    }
    throw new Error(lastError)
  }

  async function install({ teamId, deviceId, quiet = false } = {}) {
    if (job.running) return job
    if (!release) {
      job = { running: false, step: "", lines: [], error: "Install on iPhone runs from the downloaded Brain2 app. In the repo, use npm run ios:reinstall.", done: false }
      broadcast()
      return job
    }
    job = { running: true, step: "Checking", lines: [], error: "", done: false, quiet }
    broadcast()
    try {
      const teams = await readTeams()
      const team = teams.find((t) => t.id === teamId) || teams[0]
      if (!team) throw new Error("No Apple ID in Xcode yet. Xcode → Settings → Accounts → + → Apple ID.")
      const devices = await listDevices()
      const device = devices.find((d) => d.id === deviceId && d.ready) || devices.find((d) => d.ready)
      if (!device) throw new Error(devices[0]?.need || "No iPhone found. Plug it in with a cable and unlock it.")

      log(`Getting the iPhone kit for build ${release.version}`, "Downloading the iPhone kit")
      const { hub, manifest } = await ownManifest()
      const kitFile = manifest.files && manifest.files["iphone-kit"]
      if (!kitFile) throw new Error("This build was published without an iPhone kit.")
      const dir = path.join(workRoot, release.version)
      const kit = path.join(dir, kitFile.name)
      let lastPct = -1
      await downloadVerified(
        `${hub}/api/releases/file/${encodeURIComponent(release.version)}/${encodeURIComponent(kitFile.name)}`,
        kit,
        kitFile,
        (got, total) => {
          const pct = Math.floor((got / total) * 100)
          if (pct >= lastPct + 10) {
            lastPct = pct
            log(`Kit ${pct}%`)
          }
        },
      )

      log("Unpacking", "Unpacking")
      const src = path.join(dir, "src")
      fs.rmSync(src, { recursive: true, force: true })
      fs.mkdirSync(src, { recursive: true })
      await spawnLogged("/usr/bin/tar", ["-xzf", kit, "-C", src])
      const outDir = path.join(__dirname, "..", "out")
      await copyTree(outDir, path.join(src, "ios", "App", "App", "public"), (n, total) => log(`Web app ${n} / ${total} files`))

      const bundleId = bundleIdFor(team.id)
      const pbx = path.join(src, "ios", "App", "App.xcodeproj", "project.pbxproj")
      fs.writeFileSync(pbx, patchBundleId(fs.readFileSync(pbx, "utf8"), bundleId))

      log(`Building for ${team.name} as ${bundleId}. The first build takes a few minutes.`, "Building")
      const derived = path.join(workRoot, "DerivedData")
      await spawnLogged(
        "/usr/bin/xcodebuild",
        [
          "-workspace", path.join(src, "ios", "App", "App.xcworkspace"),
          "-scheme", "App",
          "-configuration", "Debug",
          "-destination", device.udid ? `platform=iOS,id=${device.udid}` : "generic/platform=iOS",
          "-derivedDataPath", derived,
          "-allowProvisioningUpdates",
          "-allowProvisioningDeviceRegistration",
          `DEVELOPMENT_TEAM=${team.id}`,
          "CODE_SIGN_STYLE=Automatic",
          "build",
        ],
        { env: { ...process.env, LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8" } },
      )

      log(`Installing on ${device.name}`, "Installing")
      const built = path.join(derived, "Build", "Products", "Debug-iphoneos", "App.app")
      await spawnLogged("/usr/bin/xcrun", ["devicectl", "device", "install", "app", "--device", device.id, built])

      writeState({ lastSuccessAt: new Date().toISOString(), version: release.version, teamId: team.id, deviceId: device.id, deviceName: device.name, bundleId })
      // Older kits are not needed; the build cache stays so the next build is quick.
      for (const n of fs.readdirSync(workRoot)) {
        if (n !== release.version && n !== "DerivedData") fs.rmSync(path.join(workRoot, n), { recursive: true, force: true })
      }
      fs.rmSync(src, { recursive: true, force: true })
      job = { ...job, running: false, done: true, step: "Installed" }
      log(`Installed on ${device.name}.`)
      if (quiet && Notification && Notification.isSupported()) {
        new Notification({ title: "Brain2", body: `The iPhone app on ${device.name} is up to date for 7 more days.` }).show()
      }
    } catch (err) {
      job = { ...job, running: false, error: err.message }
      broadcast()
      if (quiet && Notification && Notification.isSupported()) {
        new Notification({ title: "Brain2", body: "The iPhone app could not refresh. Plug the phone in and open Settings → Desktop app and iPhone." }).show()
      }
    }
    return job
  }

  /** Every 3 hours: reinstall when the install is old or older than this desktop build, if the phone is near. */
  function startAuto() {
    if (!release || process.platform !== "darwin" || autoTimer) return
    const tick = async () => {
      const state = readState()
      if (job.running || !refreshDue(state, { version: release.version })) return
      if (!(await listDevices()).some((d) => d.ready && d.id === state.deviceId)) return
      void install({ teamId: state.teamId, deviceId: state.deviceId, quiet: true })
    }
    setTimeout(() => void tick(), 2 * 60 * 1000)
    autoTimer = setInterval(() => void tick(), AUTO_EVERY_MS)
  }

  function register(ipcMain) {
    ipcMain.handle("cogs:iphone:readiness", () => readiness())
    ipcMain.handle("cogs:iphone:install", (_e, opts) => install(opts && typeof opts === "object" ? { teamId: opts.teamId, deviceId: opts.deviceId } : {}))
    ipcMain.handle("cogs:iphone:job", () => job)
    ipcMain.handle("cogs:iphone:open", (_e, what) => {
      if (what === "appStore") void shell.openExternal(XCODE_STORE_URL)
      else if (what === "openXcode") spawn("/usr/bin/open", ["-a", "Xcode"], { detached: true, stdio: "ignore" }).unref()
      return true
    })
  }

  return { register, startAuto, readiness, install }
}

module.exports = { createIphoneInstaller, parseTeams, describeDevices, bundleIdFor, patchBundleId, refreshDue, daysLeft, interestingBuildLine }
