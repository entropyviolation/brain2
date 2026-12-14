/**
 * electron/preload.js — Electron preload (context-isolated)
 *
 * Runs in the renderer before the web app loads and exposes a minimal, read-only
 * `window.desktop` API (`isElectron`, `platform`, `versions`, `fetchAppleNotes`, `fetchScreenTime`, `fileLinks`, `instagramAccounts`, `spotify`, `saveNfcShortcut`, `codeDocs`, …) via `contextBridge`.
 * This is the only privileged surface available to the renderer; all app data
 * stays in localStorage/Zustand in the renderer today; future MongoDB access
 * will go through IPC handlers exposed here (see docs/SPEC_MAPPING.md §3).
 *
 * Persist hub: seeds missing localStorage keys from data/shared-persist.json
 * before the boot script and Zustand read them. A relaunch or pop-out that
 * already has those keys for the current hub revision does no IPC. The first
 * seed is sendSync against the main-process cache. On localhost, a revision
 * change with the previous keys still present uses invoke, because persist
 * getItem already waits.
 */
const { contextBridge, ipcRenderer, webUtils } = require("electron")

// Sandbox: true blocks require() of app files, so this fallback is what actually
// runs. It used to return the hub value whenever one existed, and every refresh
// painted that over localStorage. The hub's home tab was stuck on "tracking"
// and its time grid was missing blocks that only this profile had saved, so
// Habits snapped back to Tracking and painted blocks disappeared.
function keepPresentLocal(local, hubValue) {
  if (typeof local === "string" && local !== "") return local
  return typeof hubValue === "string" && hubValue !== "" ? hubValue : null
}
let pickPersistItem = keepPresentLocal
let stampAppearancePins = (_blob, _name) => {}
let shouldSkipHubAppearanceCopy = () => false
try {
  ;({
    pickPersistItem,
    stampAppearancePins,
    shouldSkipHubAppearanceCopy,
  } = require("../lib/vault-guard.js"))
} catch {
  pickPersistItem = keepPresentLocal
}

// Quick-capture IPC channel (Feature 10). MUST match `QUICK_CAPTURE_IPC_CHANNEL`
// in `hooks/useQuickCaptureHotkey.ts` + `electron/main.js`.
const QUICK_CAPTURE_IPC_CHANNEL = "quick-capture:open"

// Optional PDF text-extraction channel (Workstream D). MUST match
// `EXTRACT_PDF_TEXT_IPC_CHANNEL` in electron/main.js + `extractPdfText` in
// electron/ipc/channels.js. Consumed by lib/file-extract.ts.
const EXTRACT_PDF_TEXT_IPC_CHANNEL = "cogs:file:extractPdfText"
// Must match the channel names in electron/dictate.js.
const TRANSCRIBE_AUDIO_IPC_CHANNEL = "cogs:dictate:transcribe"
// Right-click menu for fields (electron/spellcheck.js). Names duplicated: the sandboxed preload cannot require it.
const SPELL_MENU_IPC_CHANNEL = "cogs:spell:menu"
const SPELL_ACT_IPC_CHANNEL = "cogs:spell:act"
const DICTATE_PARTIAL_IPC_CHANNEL = "cogs:dictate:partial"
const DICTATE_WARM_IPC_CHANNEL = "cogs:dictate:warm"

// Code documentation reader. MUST match `CODE_DOCS_LIST` / `CODE_DOCS_READ`
// in electron/code-docs.js. The dev server answers the same files over HTTP;
// `app://` uses this bridge.
const CODE_DOCS_LIST = "cogs:code-docs:list"
const CODE_DOCS_READ = "cogs:code-docs:read"

// Linked resources (Item Detail → Resources). MUST match `FILE_LINK_CHANNELS`
// in electron/file-links.js. Consumed by lib/resource-links.ts.
const FILE_LINK_CHANNELS = {
  pick: "cogs:link:pick",
  stat: "cogs:link:stat",
  resolve: "cogs:link:resolve",
  open: "cogs:link:open",
  reveal: "cogs:link:reveal",
  extractText: "cogs:link:extractText",
  previewUrl: "cogs:link:previewUrl",
}

// Instagram report (Data → Sources → Instagram). MUST match
// `INSTAGRAM_CHANNELS` in electron/instagram-ipc.js. Consumed by lib/instagram-report.ts.
const INSTAGRAM_CHANNELS = {
  status: "cogs:instagram:status",
  scan: "cogs:instagram:scan",
  saveUi: "cogs:instagram:saveUi",
  pickFolder: "cogs:instagram:pickFolder",
  removed: "cogs:instagram:removed",
  summary: "cogs:instagram:summary",
  changed: "cogs:instagram:changed",
}

// Module pop-out channel (Workstream C). MUST match `OPEN_MODULE_POPOUT_IPC_CHANNEL`
// in electron/main.js + `openModulePopout` in electron/ipc/channels.js. Consumed
// by components/Modules/workspace/ModuleWorkspace.tsx (`openModulePopout`).
const OPEN_MODULE_POPOUT_IPC_CHANNEL = "cogs:window:openModulePopout"

// Apple Notes ingest (iCloud / iPhone + On My Mac). MUST match
// `FETCH_APPLE_NOTES_IPC_CHANNEL` in electron/main.js + `fetchAppleNotes` in
// electron/ipc/channels.js. Consumed by lib/apple-notes.ts.
const FETCH_APPLE_NOTES_IPC_CHANNEL = "cogs:notes:fetchAppleNotes"

// ActivityWatch screen time (loopback aw-server). MUST match
// `FETCH_SCREENTIME_IPC_CHANNEL` in electron/main.js + `fetchScreenTime` in
// electron/ipc/channels.js.
const FETCH_SCREENTIME_IPC_CHANNEL = "cogs:screentime:fetchScreenTime"

// Data → Texts (electron/texts-report.js). MUST match electron/main.js +
// electron/ipc/channels.js. Consumed by lib/texts-report.ts.
const TEXTS_ENSURE_SERVER_IPC_CHANNEL = "cogs:texts:ensureServer"
const TEXTS_STATUS_IPC_CHANNEL = "cogs:texts:status"
const TEXTS_REFRESH_IPC_CHANNEL = "cogs:texts:refresh"

// NFC tag shortcut. MUST match electron/nfc-shortcut.js.
const NFC_SIGN_SHORTCUT_IPC_CHANNEL = "cogs:nfc:signShortcut"

const TELEGRAM_SET_TOKEN = "cogs:telegram:setToken"
const TELEGRAM_CLEAR_TOKEN = "cogs:telegram:clearToken"
const TELEGRAM_HAS_TOKEN = "cogs:telegram:hasToken"
const TELEGRAM_START = "cogs:telegram:start"
const TELEGRAM_STOP = "cogs:telegram:stop"
const TELEGRAM_STATUS = "cogs:telegram:status"
const TELEGRAM_SEND = "cogs:telegram:send"
const TELEGRAM_PIN = "cogs:telegram:pin"
const TELEGRAM_EDIT = "cogs:telegram:edit"
const TELEGRAM_MESSAGE = "cogs:telegram:message"
const TELEGRAM_POLL_STATUS = "cogs:telegram:pollStatus"
const TELEGRAM_ACK = "cogs:telegram:ack"

// Settings → Instagram accounts. MUST match CHANNELS in electron/instagram-accounts.js
// (sandboxed preload cannot require it). No channel returns a cookie or password.
const INSTAGRAM_ACCOUNT_CHANNELS = {
  status: "cogs:instagram-accounts:status",
  list: "cogs:instagram-accounts:list",
  login: "cogs:instagram-accounts:login",
  update: "cogs:instagram-accounts:update",
  remove: "cogs:instagram-accounts:remove",
  setPassword: "cogs:instagram-accounts:setPassword",
  check: "cogs:instagram-accounts:check",
}

// Settings → Spotify accounts. MUST match CHANNELS in electron/spotify-accounts.js.
// No channel returns a token.
const SPOTIFY_CHANNELS = {
  status: "cogs:spotify:status",
  list: "cogs:spotify:list",
  setClientId: "cogs:spotify:setClientId",
  login: "cogs:spotify:login",
  update: "cogs:spotify:update",
  remove: "cogs:spotify:remove",
  check: "cogs:spotify:check",
}

// Sweep (electron/sweep.js). MUST match SWEEP_CHANNELS there. Sandboxed preload
// cannot require that file. Consumed by lib/sweep-bridge.ts.
const SWEEP_CHANNELS = {
  defaults: "cogs:sweep:defaults",
  scan: "cogs:sweep:scan",
  cancel: "cogs:sweep:cancel",
  clean: "cogs:sweep:clean",
  duplicates: "cogs:sweep:duplicates",
  cleanDuplicates: "cogs:sweep:cleanDuplicates",
  textHead: "cogs:sweep:textHead",
  progress: "cogs:sweep:progress",
}

// Chrome localhost persist snapshot. MUST match electron/main.js.
const GET_SHARED_PERSIST_IPC_CHANNEL = "cogs:persist:getShared"

// Opaque hub revision on process.argv (electron/persist-hub-cache.js). Must
// stay byte-for-byte identical to HUB_REV_PREFIX there. Sandbox blocks require
// of that file, so the prefix is duplicated.
const HUB_REV_PREFIX = "--brain2-hub-rev="

// Local manifest of hub keys already applied for that revision. Not a vault
// store. The `brain2-telegram` prefix is what phone vault push already skips,
// so this list is not written into data/shared-persist.json.
const HUB_SEED_MARKER = "brain2-telegram-hub-seed"

function hubRevFromArgv(argv) {
  const list = argv || (typeof process !== "undefined" && process.argv) || []
  for (let i = 0; i < list.length; i++) {
    const arg = list[i]
    if (typeof arg === "string" && arg.indexOf(HUB_REV_PREFIX) === 0) {
      try {
        return decodeURIComponent(arg.slice(HUB_REV_PREFIX.length))
      } catch {
        return ""
      }
    }
  }
  return null
}

function persistHubWaitLocation(protocol, hostname) {
  return protocol === "http:" && (hostname === "localhost" || hostname === "127.0.0.1")
}

function hydratePathWaits() {
  try {
    return persistHubWaitLocation(window.location.protocol, window.location.hostname)
  } catch {
    return false
  }
}

function readHubSeedMarker(raw) {
  if (typeof raw !== "string" || !raw) return null
  try {
    const marker = JSON.parse(raw)
    if (!marker || typeof marker !== "object" || !Array.isArray(marker.keys)) return null
    if (typeof marker.rev !== "string") return null
    return marker
  } catch {
    return null
  }
}

function seedKeyNames(items) {
  const names = []
  if (!items || typeof items !== "object") return names
  for (const name of Object.keys(items)) {
    const value = items[name]
    if (typeof name !== "string" || typeof value !== "string" || value === "") continue
    if (name === HUB_SEED_MARKER) continue
    // Hub dual-writes brain2-* and cogs-*. Applying both doubles quota and
    // can resurrect a stale cogs twin over a live brain2 vault.
    if (name.startsWith("cogs-")) {
      const twin = "brain2-" + name.slice("cogs-".length)
      if (typeof items[twin] === "string") continue
    }
    if (name.includes("friend-pic:")) continue
    names.push(name)
  }
  return names
}

function markerKeysPresent(marker, getItem) {
  const keys = marker.keys
  for (let i = 0; i < keys.length; i++) {
    const name = keys[i]
    if (typeof name !== "string") return false
    let local = null
    try {
      local = getItem(name)
    } catch {
      return false
    }
    if (typeof local !== "string" || local === "") return false
  }
  return true
}

function hubSeedCovered(raw, rev, getItem) {
  if (typeof rev !== "string") return false
  const marker = readHubSeedMarker(raw)
  if (!marker || marker.rev !== rev) return false
  return markerKeysPresent(marker, getItem)
}

function knownSeedStillPresent(raw, getItem) {
  const marker = readHubSeedMarker(raw)
  if (!marker || marker.keys.length === 0) return false
  return markerKeysPresent(marker, getItem)
}

function chooseHubSeedTransport({ vaultGuardLoaded, rev, waits, raw, getItem }) {
  if (!vaultGuardLoaded && hubSeedCovered(raw, rev, getItem)) return "skip"
  // Keys from the last seed are already here, and localhost persist getItem
  // waits on /api/persist for anything still missing. Don't sendSync.
  // app:// has no waiter, and a first seed (no marker) must land before the
  // boot script and Zustand read localStorage.
  if (!vaultGuardLoaded && rev !== null && waits && knownSeedStillPresent(raw, getItem)) return "invoke"
  return "sendSync"
}

function rememberHubSeed(rev, snapshot) {
  try {
    const keys = seedKeyNames(snapshot && snapshot.items)
    localStorage.setItem(HUB_SEED_MARKER, JSON.stringify({ rev: rev == null ? "" : String(rev), keys }))
  } catch {
    /* quota: next launch seeds again */
  }
}

/**
 * Hub keys that could not be copied in at launch because storage was full.
 * The profile keeps its older copy (or none). `window.desktop.hubSeedSkipped()`
 * hands the names to the renderer, which shows the save banner instead of a
 * green light (`recordHubSeedSkipped` in `lib/persist-storage.ts`).
 */
const skippedHubSeedKeys = []

function applyHubSnapshot(snapshot) {
  const items = snapshot && snapshot.items
  if (!items || typeof items !== "object") return
  for (const [name, value] of Object.entries(items)) {
    if (typeof name !== "string" || typeof value !== "string") continue
    if (name === HUB_SEED_MARKER) continue
    if (name.startsWith("cogs-")) {
      const twin = "brain2-" + name.slice("cogs-".length)
      if (typeof items[twin] === "string") continue
    }
    if (name.includes("friend-pic:")) continue
    const local = localStorage.getItem(name)
    // This profile's theme blob / PCB / LED pins are the last pick. A hub
    // snapshot (or a stale pin overlay on it) must not paint them back on launch.
    if (shouldSkipHubAppearanceCopy(name, local)) {
      if (typeof local === "string" && local && name.endsWith("theme-store")) {
        try {
          stampAppearancePins(local, name)
        } catch {
          /* pin restamp is best-effort */
        }
      }
      continue
    }
    const chosen = pickPersistItem(local, value, name)
    if (typeof chosen === "string" && chosen !== local) {
      try {
        localStorage.setItem(name, chosen)
      } catch {
        /* quota: skip this hub key; live keys already in the profile stay. Say so. */
        if (!skippedHubSeedKeys.includes(name)) skippedHubSeedKeys.push(name)
      }
    }
  }
}

function hydrateLocalStorageFromChromeHub() {
  try {
    // Another Brain2 user (`lib/user-scope.ts`): the main-process cache is
    // user 1's hub file. Skip it; persist getItem fetches this user's hub.
    // Preload runs in its own world, so read the raw selector here.
    const user = localStorage.getItem("brain2-user")
    if (user && user !== "1") return
    const rev = hubRevFromArgv()
    // Sandbox cannot load vault-guard, so a present local value always wins.
    // If the guard did load, a richer hub may replace a seed-sized local, and
    // that comparison still needs the snapshot.
    const vaultGuardLoaded = pickPersistItem !== keepPresentLocal
    let raw = null
    try {
      raw = localStorage.getItem(HUB_SEED_MARKER)
    } catch {
      raw = null
    }
    const getItem = (name) => localStorage.getItem(name)
    const transport = chooseHubSeedTransport({
      vaultGuardLoaded,
      rev,
      waits: hydratePathWaits(),
      raw,
      getItem,
    })
    if (transport === "skip") return

    const finish = (snapshot) => {
      try {
        applyHubSnapshot(snapshot)
        rememberHubSeed(rev, snapshot)
      } catch {
        /* hub is optional */
      }
    }

    if (transport === "invoke") {
      Promise.resolve(ipcRenderer.invoke(GET_SHARED_PERSIST_IPC_CHANNEL)).then(finish).catch(() => {})
      return
    }

    finish(ipcRenderer.sendSync(GET_SHARED_PERSIST_IPC_CHANNEL))
  } catch {
    // Hub is optional; never throw out of preload.
  }
}

hydrateLocalStorageFromChromeHub()

// Expose a minimal, read-only surface to the renderer. App data lives in
// localStorage/Zustand today; MongoDB IPC channels will be added here when the
// storage layer lands (see docs/SPEC_MAPPING.md §3).
const desktopApi = {
  isElectron: true,
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  // Best-effort PDF → text extraction in the main process (lib/file-extract.ts).
  // Resolves to "" when extraction is unavailable; never rejects in practice.
  extractPdfText: (dataUrl) => ipcRenderer.invoke(EXTRACT_PDF_TEXT_IPC_CHANNEL, dataUrl),
  // Dictation: recorded audio → local Whisper (electron/dictate.js). Resolves `{ ok, text | error }`.
  // Field right-click: main sends the misspelled word, suggestions and edit flags; the page draws the menu
  // (components/spell-menu.tsx) and sends the pick back. Actions: replace, learn, lookUp, undo, redo, cut, copy, paste, selectAll.
  spell: {
    onMenu: (cb) => {
      const listener = (_event, payload) => cb(payload)
      ipcRenderer.on(SPELL_MENU_IPC_CHANNEL, listener)
      return () => ipcRenderer.removeListener(SPELL_MENU_IPC_CHANNEL, listener)
    },
    act: (action, arg) => ipcRenderer.invoke(SPELL_ACT_IPC_CHANNEL, action, arg),
  },
  transcribeAudio: (bytes, mime) => ipcRenderer.invoke(TRANSCRIBE_AUDIO_IPC_CHANNEL, bytes, mime),
  // Live pass over the recording so far (warm worker only). Same reply shape.
  dictatePartial: (bytes, mime) => ipcRenderer.invoke(DICTATE_PARTIAL_IPC_CHANNEL, bytes, mime),
  // Load the Whisper model ahead of the first pass. Resolves true when ready.
  dictateWarm: () => ipcRenderer.invoke(DICTATE_WARM_IPC_CHANNEL),
  // Open a module (or sheet) in its own window at `/popout/?module=` /
  // `/popout/?sheet=` (legacy `#popout/…` hashes still accepted). Fire-and-forget;
  // the web build lacks this method so callers fall back to `window.open`.
  openModulePopout: (target) => ipcRenderer.send(OPEN_MODULE_POPOUT_IPC_CHANNEL, target),
  // Read Apple Notes for a date window. Resolves to `{ ok, notes }` or
  // `{ ok: false, error, code }`. Absent in the web build.
  fetchAppleNotes: (range) => ipcRenderer.invoke(FETCH_APPLE_NOTES_IPC_CHANNEL, range),
  // Google Drive docs. List is local. Export needs one Google sign-in in this app.
  listGoogleDrive: () => ipcRenderer.invoke("cogs:drive:listDocs"),
  exportGoogleDrive: (id, kind, title) => ipcRenderer.invoke("cogs:drive:exportDoc", id, kind, title),
  // Query local ActivityWatch. Resolves to health or window/afk/web events.
  fetchScreenTime: (req) => ipcRenderer.invoke(FETCH_SCREENTIME_IPC_CHANNEL, req),
  // Data → Texts: loopback report server. Each resolves to `{ ok, … }`.
  texts: {
    ensureServer: () => ipcRenderer.invoke(TEXTS_ENSURE_SERVER_IPC_CHANNEL),
    status: () => ipcRenderer.invoke(TEXTS_STATUS_IPC_CHANNEL),
    refresh: () => ipcRenderer.invoke(TEXTS_REFRESH_IPC_CHANNEL),
  },
  // Settings → NFC tags. Signs that tag's shortcut and writes it to Downloads.
  saveNfcShortcut: (spec) => ipcRenderer.invoke(NFC_SIGN_SHORTCUT_IPC_CHANNEL, spec),
  // Repo docs folder for the header CODE DOCUMENTATION reader.
  codeDocs: {
    list: () => ipcRenderer.invoke(CODE_DOCS_LIST),
    read: (rel) => ipcRenderer.invoke(CODE_DOCS_READ, rel),
  },
  // Linked resources: keep a file or folder where it is (docs/RESOURCE_LINKS.md).
  fileLinks: {
    // Electron 32 dropped File.path; webUtils reads it for a dropped or picked File.
    pathForFile: (file) => {
      try {
        return webUtils.getPathForFile(file) || ""
      } catch {
        return ""
      }
    },
    pick: (opts) => ipcRenderer.invoke(FILE_LINK_CHANNELS.pick, opts),
    stat: (p) => ipcRenderer.invoke(FILE_LINK_CHANNELS.stat, p),
    resolve: (link) => ipcRenderer.invoke(FILE_LINK_CHANNELS.resolve, link),
    open: (p) => ipcRenderer.invoke(FILE_LINK_CHANNELS.open, p),
    reveal: (p) => ipcRenderer.send(FILE_LINK_CHANNELS.reveal, p),
    extractText: (p) => ipcRenderer.invoke(FILE_LINK_CHANNELS.extractText, p),
    previewUrl: (p) => ipcRenderer.invoke(FILE_LINK_CHANNELS.previewUrl, p),
  },
  // Item Expert folder watch: file save times after a cursor (electron/folder-watch.js).
  folderWatch: {
    scan: (root, sinceMs) => ipcRenderer.invoke("cogs:folder-watch:scan", root, sinceMs),
  },
  // Instagram report: status, check for a new export, keep the report's ig-* keys.
  instagram: {
    status: () => ipcRenderer.invoke(INSTAGRAM_CHANNELS.status),
    scan: () => ipcRenderer.invoke(INSTAGRAM_CHANNELS.scan),
    saveUi: (key, value) => ipcRenderer.invoke(INSTAGRAM_CHANNELS.saveUi, key, value),
    pickFolder: (clear) => ipcRenderer.invoke(INSTAGRAM_CHANNELS.pickFolder, clear === true),
    removed: () => ipcRenderer.invoke(INSTAGRAM_CHANNELS.removed),
    summary: () => ipcRenderer.invoke(INSTAGRAM_CHANNELS.summary),
    onChange: (cb) => {
      const listener = (_event, payload) => cb(payload)
      ipcRenderer.on(INSTAGRAM_CHANNELS.changed, listener)
      return () => ipcRenderer.removeListener(INSTAGRAM_CHANNELS.changed, listener)
    },
  },
  telegram: {
    setToken: (token) => ipcRenderer.invoke(TELEGRAM_SET_TOKEN, token),
    clearToken: () => ipcRenderer.invoke(TELEGRAM_CLEAR_TOKEN),
    hasToken: () => ipcRenderer.invoke(TELEGRAM_HAS_TOKEN),
    start: () => ipcRenderer.invoke(TELEGRAM_START),
    stop: () => ipcRenderer.invoke(TELEGRAM_STOP),
    status: () => ipcRenderer.invoke(TELEGRAM_STATUS),
    send: (chatId, text, markup) => ipcRenderer.invoke(TELEGRAM_SEND, chatId, text, markup),
    pin: (chatId, messageId, previousId) => ipcRenderer.invoke(TELEGRAM_PIN, chatId, messageId, previousId),
    edit: (chatId, messageId, text, markup) => ipcRenderer.invoke(TELEGRAM_EDIT, chatId, messageId, text, markup),
    confirm: (updateIds) => ipcRenderer.send(TELEGRAM_ACK, updateIds),
    onMessage: (cb) => {
      const listener = (_event, payload) => cb(payload)
      ipcRenderer.on(TELEGRAM_MESSAGE, listener)
      return () => ipcRenderer.removeListener(TELEGRAM_MESSAGE, listener)
    },
    onStatus: (cb) => {
      const listener = (_event, payload) => cb(payload)
      ipcRenderer.on(TELEGRAM_POLL_STATUS, listener)
      return () => ipcRenderer.removeListener(TELEGRAM_POLL_STATUS, listener)
    },
  },
  instagramAccounts: {
    status: () => ipcRenderer.invoke(INSTAGRAM_ACCOUNT_CHANNELS.status),
    list: () => ipcRenderer.invoke(INSTAGRAM_ACCOUNT_CHANNELS.list),
    login: (req) => ipcRenderer.invoke(INSTAGRAM_ACCOUNT_CHANNELS.login, req),
    update: (id, patch) => ipcRenderer.invoke(INSTAGRAM_ACCOUNT_CHANNELS.update, id, patch),
    remove: (id) => ipcRenderer.invoke(INSTAGRAM_ACCOUNT_CHANNELS.remove, id),
    setPassword: (id, password) => ipcRenderer.invoke(INSTAGRAM_ACCOUNT_CHANNELS.setPassword, id, password),
    check: (id) => ipcRenderer.invoke(INSTAGRAM_ACCOUNT_CHANNELS.check, id),
  },
  spotify: {
    status: () => ipcRenderer.invoke(SPOTIFY_CHANNELS.status),
    list: () => ipcRenderer.invoke(SPOTIFY_CHANNELS.list),
    setClientId: (id) => ipcRenderer.invoke(SPOTIFY_CHANNELS.setClientId, id),
    login: (req) => ipcRenderer.invoke(SPOTIFY_CHANNELS.login, req),
    update: (id, patch) => ipcRenderer.invoke(SPOTIFY_CHANNELS.update, id, patch),
    remove: (id) => ipcRenderer.invoke(SPOTIFY_CHANNELS.remove, id),
    check: (id) => ipcRenderer.invoke(SPOTIFY_CHANNELS.check, id),
  },
  // Sweep: scan and duplicate search on this Mac. Absent in the web build.
  sweep: {
    defaults: () => ipcRenderer.invoke(SWEEP_CHANNELS.defaults),
    scan: () => ipcRenderer.invoke(SWEEP_CHANNELS.scan),
    cancel: () => ipcRenderer.send(SWEEP_CHANNELS.cancel),
    clean: (req) => ipcRenderer.invoke(SWEEP_CHANNELS.clean, req),
    duplicates: (roots) => ipcRenderer.invoke(SWEEP_CHANNELS.duplicates, roots),
    cleanDuplicates: (req) => ipcRenderer.invoke(SWEEP_CHANNELS.cleanDuplicates, req),
    textHead: (p) => ipcRenderer.invoke(SWEEP_CHANNELS.textHead, p),
    onProgress: (cb) => {
      const listener = (_event, payload) => cb(payload)
      ipcRenderer.on(SWEEP_CHANNELS.progress, listener)
      return () => ipcRenderer.removeListener(SWEEP_CHANNELS.progress, listener)
    },
  },
}

// Another Brain2 user on this Mac (`lib/user-scope.ts`) must never see user
// 1's data. These bridges read user 1's Mac and accounts directly (Apple
// Notes, Screen Time, iPhone texts, Instagram, Telegram, Spotify, sweep), so
// they are left out of `window.desktop` for anyone but user 1.
const OWNER_ONLY_BRIDGES = ["fetchAppleNotes", "fetchScreenTime", "texts", "instagram", "telegram", "instagramAccounts", "spotify", "sweep", "listGoogleDrive", "exportGoogleDrive"]
try {
  const user = localStorage.getItem("brain2-user")
  if (user && user !== "1") for (const name of OWNER_ONLY_BRIDGES) delete desktopApi[name]
} catch {
  /* storage unreadable: keep the bridges for user 1 */
}

desktopApi.hubSeedSkipped = () => skippedHubSeedKeys.slice()

// This build's release stamp (`electron/release.json`, written by `npm run release`), or null in a
// developer run. `lib/auth.ts` uses its hub as the sign-in default.
desktopApi.release = null
for (const arg of (typeof process !== "undefined" && process.argv) || []) {
  if (typeof arg !== "string" || arg.indexOf("--brain2-release=") !== 0) continue
  try {
    desktopApi.release = JSON.parse(decodeURIComponent(arg.slice("--brain2-release=".length)))
  } catch {
    desktopApi.release = null
  }
}
// One-click updates from the hub (`electron/updater.js`).
desktopApi.updates = {
  get: () => ipcRenderer.invoke("cogs:update:get"),
  check: () => ipcRenderer.invoke("cogs:update:check"),
  updateNow: () => ipcRenderer.invoke("cogs:update:now"),
  moveToApplications: () => ipcRenderer.invoke("cogs:update:move"),
  useHub: (url) => ipcRenderer.invoke("cogs:update:useHub", url),
  openPage: () => ipcRenderer.invoke("cogs:update:openPage"),
  onState: (cb) => {
    const listener = (_event, state) => cb(state)
    ipcRenderer.on("cogs:update:state", listener)
    return () => ipcRenderer.removeListener("cogs:update:state", listener)
  },
}
// The relay mailbox for a downloaded build (`electron/relay-upload.js`): sealed in main, never the token here.
desktopApi.relay = {
  ready: () => ipcRenderer.invoke("cogs:relay:ready").catch(() => false),
  upload: (kind, payload) => ipcRenderer.invoke("cogs:relay:upload", kind, payload).catch((err) => ({ ok: false, error: String(err) })),
}
// Put the iPhone app on a plugged-in phone (`electron/iphone-install.js`). Builds with the person's own Apple ID.
desktopApi.iphone = {
  readiness: () => ipcRenderer.invoke("cogs:iphone:readiness"),
  install: (opts) => ipcRenderer.invoke("cogs:iphone:install", opts || {}),
  job: () => ipcRenderer.invoke("cogs:iphone:job"),
  open: (what) => ipcRenderer.invoke("cogs:iphone:open", what),
  onJob: (cb) => {
    const listener = (_event, job) => cb(job)
    ipcRenderer.on("cogs:iphone:job", listener)
    return () => ipcRenderer.removeListener("cogs:iphone:job", listener)
  },
}

contextBridge.exposeInMainWorld("desktop", desktopApi)

// Bridge the main-process global quick-capture accelerator to the renderer hook
// (`useQuickCaptureHotkey` calls `window.electron.onQuickCapture(cb)`). Returns
// an unsubscribe function.
contextBridge.exposeInMainWorld("electron", {
  onQuickCapture: (cb) => {
    const listener = () => cb()
    ipcRenderer.on(QUICK_CAPTURE_IPC_CHANNEL, listener)
    return () => ipcRenderer.removeListener(QUICK_CAPTURE_IPC_CHANNEL, listener)
  },
})

try {
  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      HUB_SEED_MARKER,
      HUB_REV_PREFIX,
      hubRevFromArgv,
      persistHubWaitLocation,
      seedKeyNames,
      hubSeedCovered,
      knownSeedStillPresent,
      chooseHubSeedTransport,
      hydrateLocalStorageFromChromeHub,
    }
  }
} catch {
  /* sandboxed preload does not export */
}
