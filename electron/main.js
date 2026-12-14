/**
 * electron/main.js — Electron main process
 *
 * Boots the desktop shell around the static Next.js export. Registers the
 * privileged `app://` scheme, creates the BrowserWindow, and loads either the
 * Next dev server (development) or the bundled `out/` export via `app://`
 * (production). Resolves static file paths (including `trailingSlash` index.html
 * handling) and memoizes them for the life of the process. Routes external
 * links to the system browser, and manages the app/window lifecycle. The
 * Chrome persist hub is parsed once per file revision and reused for every
 * window.
 *
 * Spec: §2.1 "Option B — Electron". A future **MongoDB** connection + IPC layer
 * (spec §3; local `mongod` or Atlas) would be initialized here.
 */
const { app, BrowserWindow, shell, protocol, net, globalShortcut, ipcMain } = require("electron")
const { brain2Env } = require("../lib/brain2-env.cjs")
const path = require("path")
const fs = require("fs")
const { pathToFileURL } = require("url")
const { resolveElectronUserData } = require("./user-data-path")
const { createSharedPersistCache, hubRevArgument } = require("./persist-hub-cache")
const { createStaticFileResolver } = require("./static-file")
const { LINK_SCHEME_PRIVILEGES, registerFileLinkIpc } = require("./file-links")
const { INSTAGRAM_SCHEME_PRIVILEGES, registerInstagramIpc, reportWindowOpen, adoptReportWindow, isReportUrl } = require("./instagram-ipc")
const { isAppNavigationUrl, isBlankPopup, openExternalWeb } = require("./external-url")
const { registerDictateIpc, stopDictateWorker } = require("./dictate")
const { installSpellMenu, registerSpellIpc } = require("./spellcheck")

const isDev = !app.isPackaged

// A one-frame flash when a scroll starts is Chromium holding the frame for the
// next display tick. Turn that off before ready. Electron 33 on macOS 26 also
// rebuilt the window shadow on a loop; 45.7.0 leaves the shadow to AppKit.
if (process.platform === "darwin") {
  const drop = "VSyncAlignedPresentationForScrolling"
  const prior = app.commandLine.getSwitchValue("disable-features")
  const features = prior.split(",").map((name) => name.trim()).filter(Boolean)
  if (!features.includes(drop)) features.push(drop)
  app.commandLine.appendSwitch("disable-features", features.join(","))
}

// Pin userData before ready. package.json `name` is now brain2; the live vault
// still lives in Application Support/cogs. A rename that follows the product
// name would boot an empty profile (seed lists, missing habits).
// A downloaded build (packaged with `release.json`) keeps its own vault folder (`Brain2-app`), so it
// never opens the `cogs` vault a checkout uses, and updates keep finding the same folder.
const isReleaseBuild = app.isPackaged && Boolean(require("./updater").readReleaseInfo())
app.setPath("userData", resolveElectronUserData(app.getPath("appData"), { release: isReleaseBuild }))
console.log("[brain2] vault", app.getPath("userData"))
// One running copy per vault: a second copy (say, one left in Downloads) hands off to the first.
if (isReleaseBuild && !app.requestSingleInstanceLock()) {
  app.quit()
  process.exit(0)
}
app.on("second-instance", () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  }
})
// Must stay on localhost (not 127.0.0.1) — localStorage is origin-scoped and all
// persisted Zustand data lives under http://localhost:3000.
const DEV_SERVER_URL = "http://localhost:3000"

// Quick-capture global hotkey (Feature 10, Worker J). These MUST stay in sync
// with `QUICK_CAPTURE_GLOBAL_ACCELERATOR` / `QUICK_CAPTURE_IPC_CHANNEL` in
// `hooks/useQuickCaptureHotkey.ts` (duplicated here because the main process is
// plain CommonJS and the hook is bundled TS — same pattern as electron/ipc/channels.js).
const QUICK_CAPTURE_GLOBAL_ACCELERATOR = "CommandOrControl+Alt+Space"
const QUICK_CAPTURE_IPC_CHANNEL = "quick-capture:open"

// Optional PDF text-extraction channel (Workstream D). MUST match
// `extractPdfText` in electron/ipc/channels.js + `window.desktop.extractPdfText`
// bridged in electron/preload.js. Duplicated here because the main process is
// plain CommonJS (same convention as the quick-capture channel above).
const EXTRACT_PDF_TEXT_IPC_CHANNEL = "cogs:file:extractPdfText"

// Module pop-out channel (Workstream C). MUST match `openModulePopout` in
// electron/ipc/channels.js + `window.desktop.openModulePopout` bridged in
// electron/preload.js. Opens a module (or sheet) in its own BrowserWindow at
// `/popout/?module=<id>` or `/popout/?sheet=<id>` (legacy `#popout/…` hashes
// are still accepted and rewritten).
const OPEN_MODULE_POPOUT_IPC_CHANNEL = "cogs:window:openModulePopout"

// Apple Notes ingest. MUST match `fetchAppleNotes` in electron/ipc/channels.js +
// `window.desktop.fetchAppleNotes` in electron/preload.js.
const FETCH_APPLE_NOTES_IPC_CHANNEL = "cogs:notes:fetchAppleNotes"

// Google Drive docs import. MUST match preload `window.desktop.listGoogleDrive`.
const LIST_GOOGLE_DRIVE_IPC = "cogs:drive:listDocs"
const EXPORT_GOOGLE_DRIVE_IPC = "cogs:drive:exportDoc"

// ActivityWatch screen time. MUST match `fetchScreenTime` in electron/ipc/channels.js +
// `window.desktop.fetchScreenTime` in electron/preload.js.
const FETCH_SCREENTIME_IPC_CHANNEL = "cogs:screentime:fetchScreenTime"
// Data → Texts. MUST match the preload and electron/ipc/channels.js.
const TEXTS_ENSURE_SERVER_IPC_CHANNEL = "cogs:texts:ensureServer"
const TEXTS_STATUS_IPC_CHANNEL = "cogs:texts:status"
const TEXTS_REFRESH_IPC_CHANNEL = "cogs:texts:refresh"

// NFC tag shortcut. MUST match electron/nfc-shortcut.js + preload.
function registerNfcShortcutIpcHandlers() {
  const { registerNfcShortcutIpc } = require("./nfc-shortcut")
  registerNfcShortcutIpc()
}

function registerCodeDocsIpcHandlers() {
  const { registerCodeDocsIpcHandlers: register } = require("./code-docs")
  register()
}

/** Updates from the hub and the iPhone install (`updater.js`, `iphone-install.js`). Both are off in a developer run. */
function registerReleaseIpcHandlers() {
  const { dialog, Notification } = require("electron")
  const { createUpdater } = require("./updater")
  const { createIphoneInstaller } = require("./iphone-install")
  const updater = createUpdater({ app, BrowserWindow, shell, dialog })
  updater.register(ipcMain)
  const iphone = createIphoneInstaller({ app, BrowserWindow, shell, updater, Notification })
  iphone.register(ipcMain)
  // Friends' builds post sealed BIM chat lines to the relay (`relay-upload.js`); off without `release.relay`.
  require("./relay-upload").registerRelayIpc(ipcMain, require("./updater").readReleaseInfo())
  updater.start()
  iphone.startAuto()
  if (mainWindow && !mainWindow.isDestroyed()) void updater.offerMoveToApplications(mainWindow)
}

function registerSweepIpcHandlers() {
  const { registerSweepIpc } = require("./sweep")
  registerSweepIpc({ ipcMain, shell, app })
}

// Dev persist hub (Chrome localhost snapshot). MUST match preload.
const GET_SHARED_PERSIST_IPC_CHANNEL = "cogs:persist:getShared"

// Directory containing the static Next.js export (`next build` with
// `output: "export"`). In production this is bundled alongside the app.
const OUT_DIR = path.join(__dirname, "..", "out")
const sharedPersist = createSharedPersistCache(
  fs,
  path.join(__dirname, "..", "data", "shared-persist.json"),
)
const resolveStaticFile = createStaticFileResolver(fs, OUT_DIR)

// Register a privileged custom scheme so the renderer behaves like it is on a
// real origin (needed for things like localStorage, fetch, history API, etc.).
protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
  // Linked resources stream from disk into the preview well (`file-links.js`).
  LINK_SCHEME_PRIVILEGES,
  // Data → Sources → Instagram report, built from the export (`instagram-ipc.js`).
  INSTAGRAM_SCHEME_PRIVILEGES,
])

// Tracks the primary window so the global capture shortcut can focus it.
let mainWindow = null

// This build's release stamp for `window.desktop.release`, handed to preload on argv (no IPC).
const releaseArgument = (() => {
  const { readReleaseInfo, publicReleaseInfo } = require("./updater")
  const info = app.isPackaged ? publicReleaseInfo(readReleaseInfo()) : null
  return info ? [`--brain2-release=${encodeURIComponent(JSON.stringify(info))}`] : []
})()

function createWindow() {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: "BRAIN2",
    backgroundColor: "#ffffff",
    webPreferences: windowWebPreferences(),
  })

  win.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL) => {
    console.error(`[brain2] failed to load ${validatedURL}: ${errorDescription} (${errorCode})`)
    if (isDev) {
      console.error(`[brain2] expected the Next dev server at ${DEV_SERVER_URL}.`)
      console.error("[brain2] If another node process is stuck on port 3000, kill it and rerun npm run electron:dev.")
    }
  })

  if (isDev) {
    win.loadURL(DEV_SERVER_URL)
    // Detached DevTools on this vault doubles the renderer cost. Opt in with
    // BRAIN2_DEVTOOLS=1; otherwise Cmd-Opt-I still opens them.
    if (brain2Env("DEVTOOLS") === "1") {
      win.webContents.openDevTools({ mode: "detach" })
    }
  } else {
    win.loadURL("app://local/")
  }

  installAppNavigationGuard(win)
  installSpellMenu(win)

  mainWindow = win
  // Mac: the red close button hides the main window instead of destroying its page, so a BIM turn that is still
  // thinking (and its queue) keeps running and answers into its chat. Quit (Cmd-Q) still closes it for real.
  win.on("close", (event) => {
    if (process.platform !== "darwin" || appQuitting || mainWindow !== win) return
    event.preventDefault()
    win.hide()
  })
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null
  })
}

/** Set on quit, so the main window's close is a real close then (`createWindow`). */
let appQuitting = false
app.on("before-quit", () => {
  appQuitting = true
})

/**
 * Decode a `data:` URL (base64 or percent-encoded) into a Node Buffer. Returns
 * an empty Buffer for anything that isn't a usable data URL.
 */
function dataUrlToBuffer(dataUrl) {
  if (typeof dataUrl !== "string") return Buffer.alloc(0)
  const comma = dataUrl.indexOf(",")
  if (comma === -1 || !dataUrl.startsWith("data:")) return Buffer.alloc(0)
  const meta = dataUrl.slice(5, comma)
  const data = dataUrl.slice(comma + 1)
  if (/;base64/i.test(meta)) return Buffer.from(data, "base64")
  return Buffer.from(decodeURIComponent(data), "utf-8")
}

/**
 * Best-effort PDF → text extraction in the main process. Lazily requires
 * `pdf-parse` so the dependency is optional: if it isn't installed (or parsing
 * fails) we resolve to "" rather than crashing the desktop shell. The renderer
 * (lib/file-extract.ts) treats "" as "no text available".
 */
async function extractPdfText(dataUrl) {
  try {
    const buffer = dataUrlToBuffer(dataUrl)
    if (!buffer.length) return ""
    // eslint-disable-next-line global-require
    const pdfParse = require("pdf-parse")
    const result = await pdfParse(buffer)
    return (result && typeof result.text === "string" ? result.text : "").trim()
  } catch (err) {
    console.warn("[brain2] PDF text extraction unavailable:", err && err.message)
    return ""
  }
}

/** Register the optional PDF extraction IPC handler. */
function registerFileIpcHandlers() {
  ipcMain.handle(EXTRACT_PDF_TEXT_IPC_CHANNEL, (_event, dataUrl) => extractPdfText(dataUrl))
}

/**
 * Resolve a renderer pop-out target to a full load URL. Accepts the dedicated
 * `/popout/?module=` / `/popout/?sheet=` path (preferred) or the legacy
 * `#popout/module|sheet/<id>` hash. Anything else is rejected so the window
 * cannot be pointed at an arbitrary URL.
 */
function resolvePopoutLoadURL(target) {
  if (typeof target !== "string" || !target) return null

  let pathAndQuery = null

  if (target.startsWith("#popout/module/")) {
    const id = target.slice("#popout/module/".length)
    if (!id) return null
    pathAndQuery = `/popout/?module=${id}`
  } else if (target.startsWith("#popout/sheet/")) {
    const id = target.slice("#popout/sheet/".length)
    if (!id) return null
    pathAndQuery = `/popout/?sheet=${id}`
  } else if (target.startsWith("/popout")) {
    try {
      const parsed = new URL(target, "https://brain2.local")
      if (parsed.pathname !== "/popout" && parsed.pathname !== "/popout/") return null
      const moduleId = parsed.searchParams.get("module")
      const sheetId = parsed.searchParams.get("sheet")
      const view = parsed.searchParams.get("view")
      // Whole views that open on their own (Data → Texts). Named here, never free text.
      if (view && !moduleId && !sheetId) {
        if (view !== "texts") return null
        pathAndQuery = "/popout/?view=texts"
      } else if (moduleId && !sheetId) {
        pathAndQuery = `/popout/?module=${encodeURIComponent(moduleId)}`
      } else if (sheetId && !moduleId) {
        pathAndQuery = `/popout/?sheet=${encodeURIComponent(sheetId)}`
      } else {
        return null
      }
    } catch {
      return null
    }
  }

  if (!pathAndQuery) return null
  return isDev ? `${DEV_SERVER_URL}${pathAndQuery}` : `app://local${pathAndQuery}`
}

const popoutWindows = new Map()

/**
 * Open a module or spreadsheet in its own BrowserWindow at `/popout/…`.
 * Reuses an existing window for the same target instead of stacking duplicates.
 */
function openPopoutWindow(target) {
  const url = resolvePopoutLoadURL(target)
  if (!url) return

  const existing = popoutWindows.get(url)
  if (existing && !existing.isDestroyed()) {
    existing.focus()
    return
  }

  const win = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 700,
    minHeight: 500,
    title: "BRAIN2",
    backgroundColor: "#ffffff",
    webPreferences: windowWebPreferences(),
  })

  popoutWindows.set(url, win)
  win.on("closed", () => {
    if (popoutWindows.get(url) === win) popoutWindows.delete(url)
  })

  win.loadURL(url)
  installAppNavigationGuard(win)
  installSpellMenu(win)
}

/** Register the module pop-out IPC handler. */
function registerWindowIpcHandlers() {
  ipcMain.on(OPEN_MODULE_POPOUT_IPC_CHANNEL, (_event, hash) => openPopoutWindow(hash))
}

/**
 * Preload webPreferences, including the current hub revision. The renderer
 * compares that token to keys it already has and skips IPC when they match.
 * Read at window-creation time so a hub write between windows is visible
 * without another full parse when mtime and size are unchanged.
 */
function windowWebPreferences() {
  return {
    preload: path.join(__dirname, "preload.js"),
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    nodeIntegrationInSubFrames: false,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    webviewTag: false,
    // Default Blink waits until a script is hot, so each pop-out recompiles
    // the same Next bundles. Cache on the first compile instead.
    v8CacheOptions: "bypassHeatCheck",
    additionalArguments: [hubRevArgument(sharedPersist.revToken()), ...releaseArgument],
  }
}

/**
 * Keep the preload on the app origin. http(s) leaves via the system browser.
 * A print popup (`about:blank`) gets an empty preload, not `window.desktop`.
 * Login windows are separate and do not call this.
 */
function installAppNavigationGuard(win) {
  const stayOrLeave = (event, url) => {
    if (isAppNavigationUrl(url, { isDev })) return
    event.preventDefault()
    openExternalWeb(shell, url)
  }
  win.webContents.on("will-navigate", stayOrLeave)
  win.webContents.on("will-redirect", stayOrLeave)
  // The Instagram report's "Open in new window" opens its own report window.
  win.webContents.on("did-create-window", (child, { url }) => {
    if (isReportUrl(url)) adoptReportWindow(child, (u) => openExternalWeb(shell, u))
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    const report = reportWindowOpen(url)
    if (report) return report
    if (isBlankPopup(url)) {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          webPreferences: {
            preload: path.join(__dirname, "blank-preload.js"),
            contextIsolation: true,
            nodeIntegration: false,
            nodeIntegrationInWorker: false,
            nodeIntegrationInSubFrames: false,
            sandbox: true,
            webSecurity: true,
            webviewTag: false,
          },
        },
      }
    }
    openExternalWeb(shell, url)
    return { action: "deny" }
  })
  win.webContents.on("will-attach-webview", (event) => {
    event.preventDefault()
  })
}

/** Microphone, location, and clipboard prompts. Other prompts are refused. */
function installPermissionGuard(ses) {
  const allow = new Set([
    "media",
    "geolocation",
    "clipboard-read",
    "clipboard-sanitized-write",
    "fullscreen",
    "notifications",
  ])
  ses.setPermissionRequestHandler((_contents, permission, callback) => {
    callback(allow.has(permission))
  })
}

/** Read the Chrome-seeded hub file. Never writes Chrome's profile. */
function readSharedPersistSnapshot() {
  return sharedPersist.readSnapshot()
}

function registerPersistIpcHandlers() {
  const reply = () => readSharedPersistSnapshot()
  // Cold seed only: preload sendSync must finish before the boot script.
  // The parsed object is the in-memory cache (one parse per mtime+size).
  ipcMain.on(GET_SHARED_PERSIST_IPC_CHANNEL, (event) => {
    event.returnValue = reply()
  })
  // Hub revision changed, previous keys still present, localhost getItem
  // already waits: invoke the same cached snapshot instead of sendSync.
  ipcMain.handle(GET_SHARED_PERSIST_IPC_CHANNEL, () => reply())
}

/** Copy Chrome's localhost IndexedDB snapshot into Electron userData. Dev only. */
function hydrateIndexedDBFromChromeSnapshot() {
  if (!isDev) return
  const src = path.join(__dirname, "..", "data", "chrome-idb-snapshot")
  if (!fs.existsSync(src)) return
  const destDir = path.join(app.getPath("userData"), "IndexedDB")
  const dest = path.join(destDir, "http_localhost_3000.indexeddb.leveldb")
  if (fs.existsSync(dest)) return
  try {
    fs.mkdirSync(destDir, { recursive: true })
    fs.cpSync(src, dest, { recursive: true })
    const lock = path.join(dest, "LOCK")
    if (fs.existsSync(lock)) fs.rmSync(lock)
  } catch (err) {
    console.warn("[brain2] IndexedDB hydrate skipped:", err && err.message)
  }
}

/** Register the Apple Notes ingest IPC handler (macOS Notes.app via osascript). */
function registerNotesIpcHandlers() {
  ipcMain.handle(FETCH_APPLE_NOTES_IPC_CHANNEL, (_event, range) => {
    // eslint-disable-next-line global-require
    const { fetchAppleNotes } = require("./apple-notes")
    return fetchAppleNotes(range)
  })
}

function registerGoogleDriveIpcHandlers() {
  ipcMain.handle(LIST_GOOGLE_DRIVE_IPC, () => {
    const { listGoogleDriveDocs } = require("./google-drive-docs")
    return listGoogleDriveDocs()
  })
  ipcMain.handle(EXPORT_GOOGLE_DRIVE_IPC, (_event, id, kind, title) => {
    const { exportGoogleDriveDoc } = require("./google-drive-docs")
    return exportGoogleDriveDoc(id, kind, typeof title === "string" ? title : "")
  })
}

/** Register the ActivityWatch screen-time IPC handler (loopback aw-server only). */
function registerScreenTimeIpcHandlers() {
  ipcMain.handle(FETCH_SCREENTIME_IPC_CHANNEL, (_event, req) => {
    // eslint-disable-next-line global-require
    const { fetchScreenTime } = require("./activitywatch")
    return fetchScreenTime(req)
  })
}

/** Data → Texts: start the loopback report server, read status, refresh. Weekly run. */
function registerTextsIpcHandlers() {
  // eslint-disable-next-line global-require
  const texts = require("./texts-report")
  ipcMain.handle(TEXTS_ENSURE_SERVER_IPC_CHANNEL, () => texts.ensureTextsServer())
  ipcMain.handle(TEXTS_STATUS_IPC_CHANNEL, () => texts.textsStatus())
  ipcMain.handle(TEXTS_REFRESH_IPC_CHANNEL, () => texts.refreshTexts())
  texts.startTextsDailySchedule()
  app.on("will-quit", () => texts.stopTextsServer())
}

/** Item Expert folder watch: file save times in a folder tied to an item (`folder-watch.js`). */
function registerFolderWatchIpcHandlers() {
  // eslint-disable-next-line global-require
  require("./folder-watch").registerFolderWatchIpc(ipcMain)
}

/** Linked resources: pick, stat, follow a move, open, reveal, text, preview. */
function registerFileLinkIpcHandlers() {
  // eslint-disable-next-line global-require
  const { dialog } = require("electron")
  registerFileLinkIpc({ ipcMain, dialog, shell, protocol, net, getWindow: () => mainWindow })
}

/** Settings → Instagram accounts: login window, keychain-sealed sessions. */
function registerInstagramAccountsIpcHandlers() {
  // eslint-disable-next-line global-require
  const { safeStorage, session } = require("electron")
  // eslint-disable-next-line global-require
  const { registerInstagramAccountsIpc } = require("./instagram-accounts")
  registerInstagramAccountsIpc({ ipcMain, app, safeStorage, BrowserWindow, session, shell, getWindow: () => mainWindow })
}

/** Settings → Spotify accounts: PKCE login window, keychain-sealed refresh tokens. */
function registerSpotifyAccountsIpcHandlers() {
  // eslint-disable-next-line global-require
  const { safeStorage, session } = require("electron")
  // eslint-disable-next-line global-require
  const { registerSpotifyAccountsIpc } = require("./spotify-accounts")
  registerSpotifyAccountsIpc({ ipcMain, app, safeStorage, BrowserWindow, session, shell, getWindow: () => mainWindow })
}

/** Instagram export watcher + the `brain2-ig://` report scheme. */
let instagramWatcher = null
function registerInstagramIpcHandlers() {
  // eslint-disable-next-line global-require
  const { dialog } = require("electron")
  instagramWatcher = registerInstagramIpc({ app, ipcMain, dialog, protocol, net, getWindow: () => mainWindow })
}

function registerTelegramIpcHandlers() {
  // eslint-disable-next-line global-require
  const { registerTelegramIpc } = require("./telegram-ingest")
  registerTelegramIpc(() => mainWindow)
}

/**
 * Register the OS-wide quick-capture accelerator: focus (or restore) the window
 * and tell the renderer to open the capture surface over the IPC channel the
 * preload bridges to `window.electron.onQuickCapture`.
 */
function registerQuickCaptureShortcut() {
  globalShortcut.register(QUICK_CAPTURE_GLOBAL_ACCELERATOR, () => {
    if (!mainWindow) {
      createWindow()
    }
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
      mainWindow.webContents.send(QUICK_CAPTURE_IPC_CHANNEL)
    }
  })
}

app.whenReady().then(async () => {
  const { session } = require("electron")
  installPermissionGuard(session.defaultSession)
  if (!isDev) {
    protocol.handle("app", (request) => {
      const { pathname } = new URL(request.url)
      const filePath = resolveStaticFile(pathname)
      return net.fetch(pathToFileURL(filePath).toString())
    })
  }

  registerPersistIpcHandlers()
  // Parse once before the first window so its cold sendSync is a cache hit.
  await sharedPersist.warm()
  hydrateIndexedDBFromChromeSnapshot()
  createWindow()
  registerQuickCaptureShortcut()
  registerFileIpcHandlers()
  registerDictateIpc(ipcMain)
  registerSpellIpc(ipcMain, session.defaultSession)
  registerWindowIpcHandlers()
  // One broken registration must not leave the rest of the app unwired — the
  // renderer would only see "No handler registered" with no cause.
  for (const register of [
    registerNotesIpcHandlers,
    registerGoogleDriveIpcHandlers,
    registerScreenTimeIpcHandlers,
    registerTelegramIpcHandlers,
    registerFileLinkIpcHandlers,
    registerFolderWatchIpcHandlers,
    registerInstagramAccountsIpcHandlers,
    registerSpotifyAccountsIpcHandlers,
    registerTextsIpcHandlers,
    registerInstagramIpcHandlers,
    registerNfcShortcutIpcHandlers,
    registerCodeDocsIpcHandlers,
    registerSweepIpcHandlers,
    registerReleaseIpcHandlers,
  ]) {
    try {
      register()
    } catch (err) {
      console.error(`[brain2] ${register.name} failed:`, err)
    }
  }

  app.on("activate", () => {
    // The hidden main window (closed while the app runs) comes back as it was, chat and turns included.
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show()
      return
    }
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on("will-quit", () => {
  globalShortcut.unregisterAll()
  if (instagramWatcher) instagramWatcher.stop()
  stopDictateWorker()
})

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit()
  }
})
