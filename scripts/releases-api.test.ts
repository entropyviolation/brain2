import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { _setReleasesDirForTests, handleReleasesApi, readLatestForClient, releaseFilePath } from "./releases-api.mjs"

function fakeRes() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const res: any = {
    status: 0,
    headers: {},
    body: "",
    ended: false,
    writeHead(status: number, headers: Record<string, string>) {
      res.status = status
      Object.assign(res.headers, headers)
    },
    write(chunk: Buffer) {
      res.body += String(chunk)
      return true
    },
    end(chunk?: string) {
      if (chunk) res.body += chunk
      res.ended = true
      ;(res.listeners.finish ?? []).forEach((f: () => void) => f())
    },
    listeners: {} as Record<string, (() => void)[]>,
    on(ev: string, f: () => void) {
      ;((res.listeners as Record<string, (() => void)[]>)[ev] ??= []).push(f)
      return res
    },
    once(ev: string, f: () => void) {
      return (res.on as (e: string, f: () => void) => unknown)(ev, f)
    },
    emit() {
      return true
    },
    destroy() {},
  }
  return res
}

describe("/api/releases", () => {
  let dir = ""
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "brain2-releases-"))
    const v = "1.20261206.1435"
    fs.mkdirSync(path.join(dir, v))
    fs.writeFileSync(path.join(dir, v, "Brain2-1.20261206.1435-mac-arm64.zip"), "zipbytes")
    fs.writeFileSync(path.join(dir, v, "manifest.json"), "{}")
    fs.writeFileSync(path.join(dir, "secret.txt"), "no")
    const manifest = { version: v, builtAt: "2026-12-06T22:35:00Z", files: { "mac-arm64-zip": { name: "Brain2-1.20261206.1435-mac-arm64.zip", size: 8, sha512: "x" }, bad: { name: "../secret.txt" } }, signature: "s" }
    fs.writeFileSync(path.join(dir, "latest.json"), JSON.stringify(manifest))
    _setReleasesDirForTests(dir)
  })
  afterEach(() => {
    _setReleasesDirForTests()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it("gives the signed manifest unchanged, and a url per safe file", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const latest = readLatestForClient(dir) as any
    expect(latest.manifest.signature).toBe("s")
    expect(latest.manifest.files.bad).toBeTruthy()
    expect(latest.files["mac-arm64-zip"].url).toBe("/api/releases/file/1.20261206.1435/Brain2-1.20261206.1435-mac-arm64.zip")
    expect(latest.files.bad).toBeUndefined()
  })

  it("never leaves the releases folder", () => {
    expect(releaseFilePath("/api/releases/file/1.20261206.1435/Brain2-1.20261206.1435-mac-arm64.zip", dir)).toBeTruthy()
    expect(releaseFilePath("/api/releases/file/1.20261206.1435/manifest.json", dir)).toBeTruthy()
    expect(releaseFilePath("/api/releases/file/1.20261206.1435/..%2Fsecret.txt", dir)).toBeNull()
    expect(releaseFilePath("/api/releases/file/..%2F/secret.txt", dir)).toBeNull()
    expect(releaseFilePath("/api/releases/file/1.20261206.1435/missing.zip", dir)).toBeNull()
    expect(releaseFilePath("/api/releases/file/latest/secret.txt", dir)).toBeNull()
  })

  it("answers latest, a file, and refuses writes", async () => {
    const a = fakeRes()
    expect(await handleReleasesApi({ method: "GET" }, a, "/api/releases/latest")).toBe(true)
    expect(a.status).toBe(200)
    expect(JSON.parse(a.body).manifest.version).toBe("1.20261206.1435")

    const h = fakeRes()
    await handleReleasesApi({ method: "HEAD" }, h, "/api/releases/file/1.20261206.1435/Brain2-1.20261206.1435-mac-arm64.zip")
    expect(h.status).toBe(200)
    expect(h.headers["Content-Length"]).toBe("8")

    const p = fakeRes()
    await handleReleasesApi({ method: "POST" }, p, "/api/releases/latest")
    expect(p.status).toBe(405)

    fs.rmSync(path.join(dir, "latest.json"))
    const none = fakeRes()
    await handleReleasesApi({ method: "GET" }, none, "/api/releases/latest")
    expect(none.status).toBe(404)
  })
})
