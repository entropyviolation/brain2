/**
 * lib/ingest/scan-page.test.ts — scan deskew / contrast with a fake canvas
 *
 * Node has no canvas or Image, so the tests stub `document` and `Image` with
 * small fakes that record calls and hand back pixel buffers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { asJpegDataUrl, enhanceScan, jpegBytesFromDataUrl, jpegDataUrlFromBytes } from "./scan-page"

type Paint = (x: number, y: number) => number

interface FakeCtx {
  calls: { name: string; args: unknown[] }[]
  put: Uint8ClampedArray | null
}

/** Sizes and outcomes per src. */
const images = new Map<string, { w: number; h: number; fail?: boolean; hang?: boolean }>()
let paint: Paint = () => 255
let contexts: FakeCtx[] = []
let noContext = false

class FakeImage {
  naturalWidth = 0
  naturalHeight = 0
  width = 0
  height = 0
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  set src(value: string) {
    const spec = images.get(value)
    queueMicrotask(() => {
      if (!spec || spec.fail) return this.onerror?.()
      if (spec.hang) return
      this.naturalWidth = spec.w
      this.naturalHeight = spec.h
      this.onload?.()
    })
  }
}

function fakeCanvas() {
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => {
      if (noContext) return null
      const rec: FakeCtx = { calls: [], put: null }
      contexts.push(rec)
      const log = (name: string) => (...args: unknown[]) => void rec.calls.push({ name, args })
      return {
        set fillStyle(v: string) {
          rec.calls.push({ name: "fillStyle", args: [v] })
        },
        fillRect: log("fillRect"),
        save: log("save"),
        restore: log("restore"),
        translate: log("translate"),
        rotate: log("rotate"),
        drawImage: log("drawImage"),
        getImageData: (_x: number, _y: number, w: number, h: number) => {
          const data = new Uint8ClampedArray(w * h * 4)
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const g = paint(x, y)
              const i = (y * w + x) * 4
              data[i] = g
              data[i + 1] = g
              data[i + 2] = g
              data[i + 3] = 255
            }
          }
          return { data, width: w, height: h }
        },
        putImageData: (img: { data: Uint8ClampedArray }) => {
          rec.put = img.data
        },
      }
    },
    toDataURL: (mime: string, q: number) => `data:${mime};q=${q};fake`,
  }
  return canvas
}

function installDom() {
  vi.stubGlobal("Image", FakeImage)
  vi.stubGlobal("document", { createElement: (tag: string) => (tag === "canvas" ? fakeCanvas() : {}) })
}

beforeEach(() => {
  images.clear()
  contexts = []
  noContext = false
  paint = () => 255
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe("without a canvas (Node hub)", () => {
  it("enhanceScan passes the data URL through", async () => {
    expect(await enhanceScan("data:image/png;base64,AAAA")).toEqual({
      dataUrl: "data:image/png;base64,AAAA",
      width: 0,
      height: 0,
      mime: "image/jpeg",
    })
  })

  it("asJpegDataUrl passes a PNG through", async () => {
    expect(await asJpegDataUrl("data:image/png;base64,AAAA")).toBe("data:image/png;base64,AAAA")
  })
})

describe("enhanceScan with a canvas", () => {
  beforeEach(installDom)

  it("a non-data URL is passed through without decoding", async () => {
    const out = await enhanceScan("https://example.com/a.jpg")
    expect(out).toEqual({ dataUrl: "https://example.com/a.jpg", width: 0, height: 0, mime: "image/jpeg" })
    expect(contexts).toHaveLength(0)
  })

  it("a decode error falls back to the original", async () => {
    images.set("data:bad", { w: 10, h: 10, fail: true })
    expect(await enhanceScan("data:bad")).toEqual({ dataUrl: "data:bad", width: 0, height: 0, mime: "image/jpeg" })
  })

  it("a hung decode times out after two seconds and falls back", async () => {
    vi.useFakeTimers()
    images.set("data:hang", { w: 10, h: 10, hang: true })
    const pending = enhanceScan("data:hang")
    await vi.advanceTimersByTimeAsync(2001)
    expect(await pending).toEqual({ dataUrl: "data:hang", width: 0, height: 0, mime: "image/jpeg" })
  })

  it("a zero-size image is returned with its size", async () => {
    images.set("data:zero", { w: 0, h: 0 })
    expect(await enhanceScan("data:zero")).toEqual({ dataUrl: "data:zero", width: 0, height: 0, mime: "image/jpeg" })
  })

  it("no 2d context returns the original at source size", async () => {
    images.set("data:x", { w: 40, h: 20 })
    noContext = true
    expect(await enhanceScan("data:x")).toEqual({ dataUrl: "data:x", width: 40, height: 20, mime: "image/jpeg" })
  })

  it("a small page keeps its size and is re-encoded as JPEG 0.84", async () => {
    images.set("data:page", { w: 60, h: 40 })
    const out = await enhanceScan("data:page")
    expect(out).toEqual({ dataUrl: "data:image/jpeg;q=0.84;fake", width: 60, height: 40, mime: "image/jpeg" })
  })

  it("a big page is scaled so the long edge is 1800", async () => {
    images.set("data:big", { w: 3600, h: 900 })
    paint = () => 255
    const out = await enhanceScan("data:big")
    expect(out.width).toBe(1800)
    expect(out.height).toBe(450)
  })

  it("paints a white background before drawing", async () => {
    images.set("data:blank", { w: 30, h: 30 })
    await enhanceScan("data:blank")
    const main = contexts[1]!
    expect(main.calls[0]).toEqual({ name: "fillStyle", args: ["#ffffff"] })
    expect(main.calls.findIndex((c) => c.name === "fillRect")).toBeLessThan(main.calls.findIndex((c) => c.name === "drawImage"))
  })

  it("a blank page is not rotated", async () => {
    images.set("data:blank", { w: 30, h: 30 })
    await enhanceScan("data:blank")
    const main = contexts[1]!
    const rotate = main.calls.find((c) => c.name === "rotate")!
    expect(Math.abs(rotate.args[0] as number)).toBe(0)
  })

  it("horizontal lines of ink read as level (no skew)", async () => {
    images.set("data:lines", { w: 120, h: 80 })
    paint = (_x, y) => (y % 10 < 2 ? 0 : 255)
    await enhanceScan("data:lines")
    const rotate = contexts[1]!.calls.find((c) => c.name === "rotate")!
    expect(Math.abs(rotate.args[0] as number)).toBe(0)
  })

  it("stretches contrast into ink and paper", async () => {
    images.set("data:gray", { w: 20, h: 20 })
    paint = (x) => (x < 10 ? 100 : 200)
    await enhanceScan("data:gray")
    const put = contexts[1]!.put!
    const values = new Set<number>()
    for (let i = 0; i < put.length; i += 4) values.add(put[i]!)
    // min 100 maps to 0 (ink), max 200 maps to 255 (paper).
    expect([...values].sort((a, b) => a - b)).toEqual([0, 255])
  })

  it("a flat gray page does not divide by zero", async () => {
    images.set("data:flat", { w: 8, h: 8 })
    paint = () => 128
    await enhanceScan("data:flat")
    const put = contexts[1]!.put!
    expect(put.every((v, i) => i % 4 === 3 || v === 0)).toBe(true)
  })
})

describe("asJpegDataUrl with a canvas", () => {
  beforeEach(installDom)

  it("a JPEG is returned as is", async () => {
    expect(await asJpegDataUrl("data:image/JPEG;base64,AA")).toBe("data:image/JPEG;base64,AA")
    expect(contexts).toHaveLength(0)
  })

  it("re-encodes a PNG as JPEG 0.86", async () => {
    images.set("data:image/png;base64,AA", { w: 10, h: 10 })
    expect(await asJpegDataUrl("data:image/png;base64,AA")).toBe("data:image/jpeg;q=0.86;fake")
    expect(contexts[0]!.calls.map((c) => c.name)).toEqual(["fillStyle", "fillRect", "drawImage"])
  })

  it("no context or a decode error returns the input", async () => {
    images.set("data:image/png;base64,BB", { w: 10, h: 10 })
    noContext = true
    expect(await asJpegDataUrl("data:image/png;base64,BB")).toBe("data:image/png;base64,BB")
    noContext = false
    images.set("data:image/webp;base64,CC", { w: 1, h: 1, fail: true })
    expect(await asJpegDataUrl("data:image/webp;base64,CC")).toBe("data:image/webp;base64,CC")
  })
})

describe("byte helpers", () => {
  it("round-trips JPEG bytes through a data URL", () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x10])
    const url = jpegDataUrlFromBytes(bytes)
    expect(url.startsWith("data:image/jpeg;base64,")).toBe(true)
    expect([...jpegBytesFromDataUrl(url)]).toEqual([...bytes])
  })

  it("a non-data URL has no bytes", () => {
    expect(jpegBytesFromDataUrl("https://example.com/a.jpg")).toHaveLength(0)
  })

  it("empty bytes make an empty payload", () => {
    expect(jpegDataUrlFromBytes(new Uint8Array())).toBe("data:image/jpeg;base64,")
  })
})
