import path from "node:path"
import { describe, expect, it } from "vitest"
import fs from "node:fs"
import { ELECTRON_VAULT_DIR_NAME, RELEASE_VAULT_DIR_NAME, resolveElectronUserData } from "./user-data-path.js"
import { SWAP_SCRIPT } from "./updater.js"

describe("resolveElectronUserData", () => {
  it("always uses the historical cogs folder, not the package name", () => {
    expect(ELECTRON_VAULT_DIR_NAME).toBe("cogs")
    expect(resolveElectronUserData("/tmp/Application Support")).toBe(
      path.join("/tmp/Application Support", "cogs"),
    )
  })

  it("does not follow a brain2 or BRAIN2 product rename or a git folder rename", () => {
    const vault = resolveElectronUserData("/Users/me/Library/Application Support")
    expect(vault.endsWith(`${path.sep}cogs`)).toBe(true)
    expect(vault.includes("brain2")).toBe(false)
    expect(vault.includes("BRAIN2")).toBe(false)
    expect(vault.includes("cogs copy")).toBe(false)
  })
})

describe("downloaded builds keep their own vault across updates", () => {
  it("uses Brain2-app, never cogs or the leftover brain2 folder", () => {
    // Every installed copy reads this folder after each update. Renaming it strands each friend's data.
    expect(RELEASE_VAULT_DIR_NAME).toBe("Brain2-app")
    const dir = resolveElectronUserData("/Users/ada/Library/Application Support", { release: true })
    expect(path.basename(dir)).toBe("Brain2-app")
    expect(path.basename(dir).toLowerCase()).not.toBe("brain2")
    expect(path.basename(dir)).not.toBe(ELECTRON_VAULT_DIR_NAME)
    expect(path.basename(resolveElectronUserData("/x"))).toBe("cogs")
  })

  it("main picks the release folder only for a packaged build with release.json", () => {
    const main = fs.readFileSync(path.join(__dirname, "main.js"), "utf8")
    expect(main).toMatch(/const isReleaseBuild = app\.isPackaged && Boolean\(require\("\.\/updater"\)\.readReleaseInfo\(\)\)/)
    expect(main).toContain('resolveElectronUserData(app.getPath("appData"), { release: isReleaseBuild })')
    expect(main).toContain("requestSingleInstanceLock()")
  })

  it("the page origin stays app://local, so localStorage and IndexedDB carry over", () => {
    const main = fs.readFileSync(path.join(__dirname, "main.js"), "utf8")
    expect(main).toMatch(/app:\/\/local/)
  })

  it("the update swap touches only the app bundle, never Application Support", () => {
    expect(SWAP_SCRIPT).not.toMatch(/Application Support|userData|Library/)
    expect(SWAP_SCRIPT).toContain('mv "$new" "$old"')
  })
})
