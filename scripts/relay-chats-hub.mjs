/**
 * scripts/relay-chats-hub.mjs — Empty the relay's BIM chat queue into each account
 *
 * The hub servers (`cogs-dev-server.mjs`, `cogs-prod-server.mjs`) start this when they
 * listen. A downloaded build that cannot reach this Mac posts sealed lines to the relay
 * (`electron/relay-upload.js`). This opens them and files each under the account whose
 * session is inside (`lib/bim-chat-sync/relay-drain.mjs`).
 *
 * Off unless `BRAIN2_CAPTURE_BOX_URL` and `BRAIN2_CAPTURE_TOKEN` are set (env, else
 * `.env.local`). The private key is `BRAIN2_CAPTURE_PRIVATE_KEY_FILE` or
 * `~/.brain2/capture-private.key`, from `node scripts/capture-keygen.mjs`. Nothing
 * here is logged except the relay address and a missing key.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { brain2Env, brain2EnvLine } from "../lib/brain2-env.mjs"
import { startRelayChatsDrain } from "../lib/bim-chat-sync/relay-drain.mjs"
import { sessionAccount } from "./accounts.mjs"
import { loadBimChats, saveBimChats } from "./bim-chats-api.mjs"
import { open } from "./sealed-box.mjs"
import { userDataDir } from "./user-scope.mjs"

/** @typedef {{ env?: Record<string, string | undefined>, root?: string, readFile?: (path: string, encoding: "utf8") => string }} RelayRead */

/**
 * One setting: the env (BRAIN2_, then COGS_), else the same line in `.env.local` or `.env`.
 * @param {string} suffix
 * @param {RelayRead} [opts]
 */
export function relaySetting(suffix, { env = process.env, root = "", readFile = /** @type {any} */ (fs.readFileSync) } = {}) {
  const fromEnv = brain2Env(suffix, env)
  if (fromEnv !== undefined && String(fromEnv).trim() !== "") return String(fromEnv).trim()
  if (!root) return ""
  for (const name of [".env.local", ".env"]) {
    try {
      const value = brain2EnvLine(readFile(path.join(root, name), "utf8"), suffix)
      if (value) return value
    } catch {
      /* no file */
    }
  }
  return ""
}

/**
 * The relay this hub should drain, or null when none is configured.
 * `ready` is false when the address, the pull token, or the key file is missing.
 * @param {RelayRead & { homedir?: string }} [opts]
 */
export function relayChatsSettings({ env = process.env, root = "", readFile = /** @type {any} */ (fs.readFileSync), homedir = os.homedir() } = {}) {
  const boxUrl = relaySetting("CAPTURE_BOX_URL", { env, root, readFile }).replace(/\/+$/, "")
  const token = relaySetting("CAPTURE_TOKEN", { env, root, readFile })
  const keyFile = relaySetting("CAPTURE_PRIVATE_KEY_FILE", { env, root, readFile }) || path.join(homedir, ".brain2", "capture-private.key")
  if (!boxUrl && !token) return null
  const why = !boxUrl ? "BRAIN2_CAPTURE_BOX_URL" : !token ? "BRAIN2_CAPTURE_TOKEN" : ""
  return { boxUrl, token, keyFile, ready: !why, why }
}

/** Start the drain. Returns a stop function; a no-op when the relay is not configured. */
export function startRelayChatsHub({ root, env = process.env, log = console.log, readFile = fs.readFileSync, homedir = os.homedir() } = {}) {
  const settings = relayChatsSettings({ env, root, readFile, homedir })
  if (!settings) return () => {}
  if (!settings.ready) {
    log(`[relay-chats] set ${settings.why} to drain friends' chats`)
    return () => {}
  }
  let privateKey = ""
  try {
    privateKey = readFile(settings.keyFile, "utf8").trim()
  } catch {
    privateKey = ""
  }
  if (!privateKey) {
    log(`[relay-chats] private key missing at ${settings.keyFile} (node scripts/capture-keygen.mjs)`)
    return () => {}
  }
  const cursorFile = path.join(root, "data", "private", "relay-chats-cursor.json")
  const readCursor = () => {
    try {
      return Number(JSON.parse(readFile(cursorFile, "utf8")).seq) || 0
    } catch {
      return 0
    }
  }
  log(`[relay-chats] draining ${settings.boxUrl}`)
  return startRelayChatsDrain({
    boxUrl: settings.boxUrl,
    token: settings.token,
    privateKey,
    open,
    accountOf: (session) => {
      const account = sessionAccount(session)
      return account?.id ? { id: String(account.id) } : null
    },
    load: (userId) => loadBimChats(path.join(userDataDir(root, userId), "private", "bim-chats.json")),
    save: (userId, hub) => saveBimChats(hub, path.join(userDataDir(root, userId), "private", "bim-chats.json")),
    getCursor: readCursor,
    setCursor: (seq) => {
      fs.mkdirSync(path.dirname(cursorFile), { recursive: true })
      const tmp = `${cursorFile}.${process.pid}.tmp`
      fs.writeFileSync(tmp, JSON.stringify({ seq }))
      fs.renameSync(tmp, cursorFile)
    },
    log,
  })
}
