import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { addScreenshot, captionSlug, parseArgs } from "@/scripts/screenshot-add.mjs"
import { readFeatureNotes } from "@/scripts/screenshot-archive.mjs"

const dirs: string[] = []
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("frame")])

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempDir() {
  const dir = mkdtempSync(path.join(tmpdir(), "screenshot-add-"))
  dirs.push(dir)
  return dir
}

function capture(dir: string, name = "capture.png", bytes = PNG) {
  const file = path.join(dir, name)
  writeFileSync(file, bytes)
  return file
}

function reel(dir: string) {
  const text = readFileSync(path.join(dir, "reel.js"), "utf8")
  const json = text.slice(text.indexOf("window.SCREENSHOT_REEL = ") + "window.SCREENSHOT_REEL = ".length).trim().replace(/;$/, "")
  return JSON.parse(json) as {
    shots: { file: string; view: string; area: string; frames: { src: string; kind: string }[] }[]
    groups: { area: string; files: string[] }[]
  }
}

describe("captionSlug", () => {
  it("makes a safe basename from a caption", () => {
    expect(captionSlug("Inventory → Closet: coat rail & packing rows.")).toBe("inventory-closet-coat-rail-packing-rows")
    expect(captionSlug("   ")).toBe("")
  })
})

describe("addScreenshot", () => {
  it("copies a capture, writes the sidecar and appearance log, and rebuilds the reel", () => {
    const root = tempDir()
    const src = capture(root, "closet.png")
    const outDir = path.join(root, "screenshots")

    const saved = addScreenshot({
      src,
      outDir,
      view: "Inventory → Closet",
      area: "Inventory",
      caption: "Closet with the coat rail and packing rows.",
      appearance: "Coat rail is now a cutout board.",
      sources: ["components/Inventory/closet-scene.tsx"],
      docPath: "components/Inventory/README.md",
      now: new Date("2026-12-05T10:00:00"),
    })

    expect(saved.file).toBe("13-inventory-closet-with-the-coat-rail-and-packing-rows.png")
    expect(readFileSync(saved.path)).toEqual(PNG)
    expect(existsSync(src)).toBe(true)

    const sidecar = readFileSync(saved.sidecar, "utf8")
    expect(sidecar).toContain("SCREENSHOT: 13-inventory-closet-with-the-coat-rail-and-packing-rows.png")
    expect(sidecar).toContain("VIEW: Inventory → Closet")
    expect(sidecar).toContain("AREA: Inventory")
    expect(sidecar).toContain("CAPTURED: 2026-12-05")
    expect(sidecar).toContain("APPEARANCE: Coat rail is now a cutout board.")
    expect(sidecar).toContain("  - components/Inventory/closet-scene.tsx")
    expect(sidecar).toContain("VIEW-SPECIFIC\nCloset with the coat rail and packing rows.")

    const log = readFileSync(saved.log, "utf8")
    expect(log).toContain("# Appearance log")
    expect(log).toContain("## 2026-12-05 · `13-inventory-closet-with-the-coat-rail-and-packing-rows.png`")
    expect(log).toContain("- Appearance: Coat rail is now a cutout board.")

    const index = reel(outDir)
    expect(index.shots).toHaveLength(1)
    expect(index.shots[0]).toMatchObject({ view: "Inventory → Closet", area: "Inventory" })
    expect(index.groups).toEqual([{ area: "Inventory", files: ["13-inventory-closet-with-the-coat-rail-and-packing-rows.png"] }])

    const notes = readFeatureNotes(outDir)
    expect(notes[saved.file].description).toContain("What changed: Coat rail is now a cutout board.")
  })

  it("archives the previous live frame when the same name is uploaded again", () => {
    const root = tempDir()
    const outDir = path.join(root, "screenshots")
    const first = capture(root, "one.png")
    const second = capture(root, "two.png", Buffer.concat([PNG, Buffer.from("-v2")]))

    addScreenshot({ src: first, outDir, name: "30-ios-home.png", view: "iPhone → Home", caption: "First", index: false })
    const saved = addScreenshot({
      src: second,
      outDir,
      name: "30-ios-home.png",
      view: "iPhone → Home",
      caption: "Second",
      now: new Date("2026-12-05T11:00:00"),
    })

    expect(saved.archived).toBeTruthy()
    expect(readFileSync(saved.path)).toEqual(readFileSync(second))
    const index = reel(outDir)
    expect(index.shots[0].frames.map((frame) => frame.kind)).toEqual(["history", "current"])
    expect(index.shots[0].view).toBe("iPhone → Home")
    expect(index.groups[0].area).toBe("iPhone")
  })

  it("uses the explicit name and can move the source", () => {
    const root = tempDir()
    const src = capture(root, "temp.png")
    const saved = addScreenshot({
      src,
      outDir: path.join(root, "screenshots"),
      name: "90-agent-kitchen.png",
      caption: "Kitchen stock",
      move: true,
      index: false,
    })
    expect(saved.file).toBe("90-agent-kitchen.png")
    expect(existsSync(src)).toBe(false)
    expect(existsSync(saved.path)).toBe(true)
  })

  it("rejects a missing source, a non-PNG, and a missing caption", () => {
    const root = tempDir()
    const outDir = path.join(root, "screenshots")
    expect(() => addScreenshot({ src: path.join(root, "missing.png"), outDir, caption: "x" })).toThrow(/source not found/)
    const jpg = path.join(root, "shot.jpg")
    writeFileSync(jpg, PNG)
    expect(() => addScreenshot({ src: jpg, outDir, caption: "x" })).toThrow(/must be a \.png/)
    const fake = capture(root, "fake.png", Buffer.from("not a png"))
    expect(() => addScreenshot({ src: fake, outDir, caption: "x" })).toThrow(/not a PNG/)
    const ok = capture(root, "ok.png")
    expect(() => addScreenshot({ src: ok, outDir, caption: "  " })).toThrow(/--caption/)
  })

  it("rejects an explicit name that escapes the folder", () => {
    const root = tempDir()
    const src = capture(root, "ok.png")
    expect(() =>
      addScreenshot({ src, outDir: path.join(root, "screenshots"), name: "../escape.png", caption: "x" }),
    ).toThrow(/bad target name/)
  })

  it("does not treat the target as a source when it is already in place", () => {
    const root = tempDir()
    const outDir = path.join(root, "screenshots")
    mkdirSync(outDir, { recursive: true })
    const target = path.join(outDir, "90-agent-here.png")
    writeFileSync(target, PNG)
    const saved = addScreenshot({ src: target, outDir, name: "90-agent-here.png", caption: "Here", index: false })
    expect(saved.archived).toBeNull()
    expect(readFileSync(saved.path)).toEqual(PNG)
  })
})

describe("parseArgs", () => {
  it("reads the quick upload flags", () => {
    const options = parseArgs([
      "/tmp/shot.png",
      "--view",
      "Inventory → Closet",
      "--caption=Closet",
      "--source",
      "a.tsx",
      "--sources",
      "b.tsx, c.tsx",
      "--move",
      "--no-index",
    ])
    expect(options).toMatchObject({
      src: "/tmp/shot.png",
      view: "Inventory → Closet",
      caption: "Closet",
      move: true,
      index: false,
      sources: ["a.tsx", "b.tsx", "c.tsx"],
    })
  })

  it("rejects unknown flags and a second positional", () => {
    expect(() => parseArgs(["a.png", "--wat", "x"])).toThrow(/unknown option/)
    expect(() => parseArgs(["a.png", "b.png"])).toThrow(/unexpected argument/)
  })
})
