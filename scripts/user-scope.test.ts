import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import {
  _resetSharedPersistForTests,
  flushSharedPersistSync,
  readSharedPersist,
  upsertSharedPersistItem,
} from "@/scripts/persist-api.mjs"
import { _setAccountsFileForTests } from "@/scripts/accounts.mjs"
import { requestUser, runAsUser, userDataDir, userScopedFile } from "@/scripts/user-scope.mjs"

let dir: string | null = null

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = null
  _setAccountsFileForTests()
  _resetSharedPersistForTests()
})

describe("user scope on the hub", () => {
  it("reads the user from the header or the beacon query, else user 1", () => {
    expect(requestUser({ headers: { "x-brain2-user": "2" }, url: "/api/persist" })).toBe("2")
    expect(requestUser({ headers: {}, url: "/api/persist?brain2User=2" })).toBe("2")
    expect(requestUser({ headers: {}, url: "/api/persist" })).toBe("1")
    expect(requestUser({ headers: { "x-brain2-user": "../etc" }, url: "/" })).toBe("1")
  })

  it("keeps user 1 in data/ and user 2 in data/users/2/", () => {
    dir = mkdtempSync(path.join(tmpdir(), "b2-users-"))
    writeFileSync(path.join(dir, "accounts.json"), JSON.stringify({ accounts: [], sessions: [], deviceOwnerId: "1" }))
    _setAccountsFileForTests(path.join(dir, "accounts.json"))
    expect(userDataDir("/r", "1")).toBe(path.join("/r", "data"))
    expect(userDataDir("/r", "2")).toBe(path.join("/r", "data", "users", "2"))
    expect(userScopedFile("/r/data/shared-persist.json", "2")).toBe(path.join("/r/data/users/2/shared-persist.json"))
  })

  it("keeps a device owner on data/ when their id is not 1", () => {
    dir = mkdtempSync(path.join(tmpdir(), "b2-users-"))
    const accounts = path.join(dir, "accounts.json")
    writeFileSync(accounts, JSON.stringify({ accounts: [], sessions: [], deviceOwnerId: "2" }))
    _setAccountsFileForTests(accounts)
    expect(userDataDir(dir, "2")).toBe(path.join(dir, "data"))
    expect(userScopedFile(path.join(dir, "data", "shared-persist.json"), "2")).toBe(path.join(dir, "data", "shared-persist.json"))
    expect(userDataDir(dir, "1")).toBe(path.join(dir, "data", "users", "1"))
    expect(userDataDir(dir, "3")).toBe(path.join(dir, "data", "users", "3"))

    const file = path.join(dir, "shared-persist.json")
    runAsUser("2", () => {
      _resetSharedPersistForTests(file)
      upsertSharedPersistItem("brain2-goals-store", '{"state":{"goals":["device-owner-kept"]}}', "test")
      flushSharedPersistSync()
    })
    expect(readFileSync(file, "utf8")).toContain("device-owner-kept")
    expect(existsSync(path.join(dir, "users", "2", "shared-persist.json"))).toBe(false)
  })

  it("gives each user a separate persist vault", () => {
    dir = mkdtempSync(path.join(tmpdir(), "b2-users-"))
    const file = path.join(dir, "shared-persist.json")
    _resetSharedPersistForTests(file)

    upsertSharedPersistItem("brain2-goals-store", '{"state":{"goals":["owner"]}}', "test")
    runAsUser("2", () => upsertSharedPersistItem("brain2-goals-store", '{"state":{"goals":["two"]}}', "test"))

    expect((readSharedPersist().items as Record<string, string>)["brain2-goals-store"]).toContain("owner")
    expect(runAsUser("2", () => (readSharedPersist().items as Record<string, string>)["brain2-goals-store"])).toContain("two")

    flushSharedPersistSync()
    runAsUser("2", () => flushSharedPersistSync())
    const userFile = path.join(dir, "users", "2", "shared-persist.json")
    expect(existsSync(userFile)).toBe(true)
    expect(readFileSync(file, "utf8")).not.toContain('"two"')
    expect(readFileSync(userFile, "utf8")).not.toContain('"owner"')
  })
})
