import fs from "fs"
import os from "os"
import path from "path"
import { describe, expect, it } from "vitest"

// eslint-disable-next-line @typescript-eslint/no-require-imports
const drive = require("./google-drive-docs.js")

describe("pickDownload", () => {
  const since = 1000
  it("waits for a size that held still, skips partial files, and prefers the title", () => {
    const entries = [
      { name: "Other.html", mtimeMs: 2000, size: 50 },
      { name: "Three Pages 5.html", mtimeMs: 1900, size: 80 },
      { name: "Three Pages 5.html.crdownload", mtimeMs: 2100, size: 10 },
      { name: "Old.html", mtimeMs: 500, size: 40 },
    ]
    const empty = new Map<string, number>()
    expect(drive.pickDownload(entries, { ext: ".html", since, stem: "Three Pages 5", lastSize: empty })).toBeNull()
    const seen = new Map(entries.map((e) => [e.name, e.size]))
    expect(drive.pickDownload(entries, { ext: ".html", since, stem: "Three Pages 5", lastSize: seen }).name).toBe("Three Pages 5.html")
    expect(drive.pickDownload(entries, { ext: ".html", since, stem: "Nope", lastSize: seen }).name).toBe("Other.html")
  })

  it("writes a title the way a browser names the file", () => {
    expect(drive.fileStem("Plans: 2026/27")).toBe("Plans_ 2026_27")
  })
})

describe("exportGoogleDriveDoc", () => {
  it("opens the export link, reads the download, and trashes it", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drive-dl-"))
    const opened: string[] = []
    const trashed: string[] = []
    const result = await drive.exportGoogleDriveDoc("abcdefgh1234", "doc", "Ada Lovelace notes", {
      dir,
      pollMs: 5,
      waitMs: 2000,
      openExternal: async (url: string) => {
        opened.push(url)
        setTimeout(() => fs.writeFileSync(path.join(dir, "Ada Lovelace notes.html"), "<html><body><p>Engine</p></body></html>"), 10)
      },
      trash: (p: string) => {
        trashed.push(p)
        fs.rmSync(p)
      },
      fetch: async () => {
        throw new Error("no images")
      },
    })
    expect(opened[0]).toBe("https://docs.google.com/document/d/abcdefgh1234/export?format=html")
    expect(result.ok).toBe(true)
    expect(result.html).toContain("Engine")
    expect(trashed).toHaveLength(1)
  })

  it("times out with a hint when nothing lands", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drive-dl-"))
    const result = await drive.exportGoogleDriveDoc("abcdefgh1234", "doc", "x", { dir, pollMs: 5, waitMs: 40, openExternal: async () => {} })
    expect(result.code).toBe("timeout")
  })

  it("opens the browser once when the same page is asked for twice, and trashes the extra copies", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drive-dl-"))
    const opened: string[] = []
    const trashed: string[] = []
    const deps = {
      dir,
      pollMs: 5,
      waitMs: 2000,
      openExternal: async (url: string) => {
        opened.push(url)
        setTimeout(() => {
          fs.writeFileSync(path.join(dir, "Carl Jung plan.html"), "<html><body><p>Plan</p></body></html>")
          fs.writeFileSync(path.join(dir, "Carl Jung plan (1).html"), "<html><body><p>Plan</p></body></html>")
        }, 10)
      },
      trash: (p: string) => {
        trashed.push(path.basename(p))
        fs.rmSync(p)
      },
      fetch: async () => {
        throw new Error("no images")
      },
    }
    const [a, b] = await Promise.all([
      drive.exportGoogleDriveDoc("ijklmnop5678", "doc", "Carl Jung plan", deps),
      drive.exportGoogleDriveDoc("ijklmnop5678", "doc", "Carl Jung plan", deps),
    ])
    expect(opened).toHaveLength(1)
    expect(a.ok && b.ok).toBe(true)
    expect(trashed.sort()).toEqual(["Carl Jung plan (1).html", "Carl Jung plan.html"])
  })
})
