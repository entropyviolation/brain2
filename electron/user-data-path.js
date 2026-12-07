/**
 * electron/user-data-path.js — Stable Electron userData folder
 *
 * Electron derives `userData` from package.json `name` (dev) or
 * electron-builder `productName` (packaged). Renaming the product to BRAIN2
 * created `~/Library/Application Support/brain2` and left the live vault in
 * `cogs`. Pin the historical folder so a brand rename cannot orphan lists,
 * habits, tracking, or notes.
 *
 * The git/checkout folder name is independent. The checkout is `brain2`
 * (it was `cogs copy`). That rename does not move this vault. Never point
 * userData at the repo directory.
 */
const path = require("path")

/** Historical Application Support folder. Never derive this from package.json. */
const ELECTRON_VAULT_DIR_NAME = "cogs"

/**
 * The vault folder of a downloaded build (`npm run release`, `electron/updater.js`).
 * Its own folder, so the hub owner can open a downloaded build on the hub Mac
 * without touching the `cogs` vault that `electron:dev` has open. Never rename:
 * every update keeps reading this folder, so a rename would strand each
 * friend's lists and settings. Not `brain2`: that name holds an empty leftover
 * profile from 2026-09-21, and macOS folder names ignore case.
 */
const RELEASE_VAULT_DIR_NAME = "Brain2-app"

/** `release` is true only for a packaged build that carries `release.json`. */
function resolveElectronUserData(appDataDir, { release = false } = {}) {
  return path.join(appDataDir, release ? RELEASE_VAULT_DIR_NAME : ELECTRON_VAULT_DIR_NAME)
}

module.exports = { ELECTRON_VAULT_DIR_NAME, RELEASE_VAULT_DIR_NAME, resolveElectronUserData }
